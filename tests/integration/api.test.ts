import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fromProvider } from "@/lib/server/http";
import { ProviderError } from "@/lib/server/providers/types";
import { LIMITS } from "@/lib/server/rate-limit";
import { ROUTES, handle } from "@/lib/server/routes";
import { CONSENT_HEADER, MAX_UPLOAD_REQUEST_BYTES, TERMS_DATE, WRITE_HEADER, type ClosetResponse, type ProviderCall, type TryOnResponse } from "@/lib/shared/contract";

import { ORIGIN, ScriptedProvider, Visitor, fixture, makeHarness, sessionOf } from "../helpers/harness";

/**
 * The real backend, in memory, through the same table of routes the app is
 * served from. The provider is the labelled simulation or a scripted
 * stand-in: no test here can reach Clothsy.
 */

const person = fixture("figure.jpg");
const HOUR = 60 * 60 * 1000;

async function body(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

/** A live closet with a scripted provider and one photographed coat on the rail. */
async function live(options: Parameters<typeof makeHarness>[0] = {}) {
  const provider = new ScriptedProvider();
  const harness = makeHarness({ ...options, config: { mode: "live", apiKey: "k", volunteerCode: "rack-code", ...options.config }, provider });
  const staff = new Visitor(harness.ctx);
  await staff.post("/api/volunteer", { code: "rack-code" });
  const coat = await staff.hang("Camel wool overcoat");
  return { ...harness, provider, staff, coat, visitor: new Visitor(harness.ctx) };
}

const jobOf = async (response: Response) => String((await body(response)).job);

describe("sessions and addresses", () => {
  it("shows the rail to anybody and sets an HttpOnly, SameSite=Strict cookie", async () => {
    const { ctx } = makeHarness();
    const response = await new Visitor(ctx).raw("/api/closet/rail");
    expect(await body(response)).toMatchObject({ practice: false, coats: [], bare: null, takes: null, tryOn: { mode: "simulation", available: true, locked: false } });
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^sametag_sid=[A-Za-z0-9_-]{40,};/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).not.toContain("Secure");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("marks the cookie Secure with the __Host- prefix behind HTTPS", async () => {
    const { ctx } = makeHarness();
    const response = await new Visitor(ctx).raw("/api/closet/rail", { headers: { "x-forwarded-proto": "https" } });
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^__Host-sametag_sid=/);
    expect(cookie).toContain("Secure");
  });

  it("does the same when the proxy says nothing, or that it was asked without, and whoever runs this said https", async () => {
    const { ctx } = makeHarness({ config: { publicOrigin: "https://sametag.example.com" } });
    for (const headers of [{}, { "x-forwarded-proto": "http" }] as Array<Record<string, string>>) {
      const visitor = new Visitor(ctx);
      const cookie = (await visitor.raw("/api/closet/rail", { headers })).headers.get("set-cookie")!;
      expect(cookie).toMatch(/^__Host-sametag_sid=.*; Secure$/);
      // And that visit is known again by it.
      expect((await visitor.raw("/api/closet/rail", { headers })).headers.get("set-cookie")).toBeNull();
    }
  });

  it("answers only at the addresses in its table", async () => {
    const { ctx } = makeHarness();
    const visitor = new Visitor(ctx);
    for (const path of ["/api/nothing", "/api/other/rail", "/api/closet/rail/extra", "/api/closet/tags/..%2F..%2Fx", "/api/closet/pictures/closet.json"]) {
      expect((await visitor.raw(path)).status, path).toBe(404);
    }
    expect((await visitor.raw("/api/closet/rail", { method: "POST", headers: { [WRITE_HEADER]: "1" } })).status).toBe(405);
  });

  it("says live is unavailable when there is no key, and simulates nothing", async () => {
    const { ctx } = makeHarness({ config: { mode: "live", apiKey: null }, provider: null });
    const visitor = new Visitor(ctx);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn).toMatchObject({ mode: "live", available: false, unavailableReason: "missing-key" });
    const upload = await visitor.upload(person);
    expect(upload.status).toBe(503);
    expect(await body(upload)).toMatchObject({ code: "LIVE_UNAVAILABLE" });
  });

  it("keeps production live mode off until a judge code is configured", async () => {
    const { provider, visitor } = await live({ config: { production: true, judgeCode: null } });
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn).toMatchObject({ available: false, unavailableReason: "missing-judge-code" });
    expect((await visitor.upload(person)).status).toBe(503);
    expect(provider.uploads).toHaveLength(0);
  });
});

describe("cross-site protection", () => {
  const writes = ROUTES.filter(([method]) => method !== "GET").flatMap(([method, path]) =>
    (path.includes(":where") ? ["closet", "practice"] : [""]).map((where) => [method, `/api/${path.replace(":where", where).replace(":value", "abcd1234abcd1234")}`] as const),
  );

  it.each(writes)("refuses %s %s without the app's own header, or from another site", async (method, path) => {
    const { ctx } = makeHarness();
    const visitor = new Visitor(ctx);
    const attempts: Array<Record<string, string>> = [
      { origin: ORIGIN },
      { [WRITE_HEADER]: "1", origin: "https://evil.example" },
      { [WRITE_HEADER]: "1", origin: ORIGIN, "sec-fetch-site": "cross-site" },
    ];
    for (const headers of attempts) {
      const response = await visitor.raw(path, { method, headers, body: method === "POST" ? "{}" : null });
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(await body(response)).toMatchObject({ code: "CROSS_SITE" });
    }
  });
});

describe("consent is enforced on the server", () => {
  it.each([
    [null, 403, "CONSENT_REQUIRED"],
    ["true", 403, "CONSENT_REQUIRED"],
    ["2026-01-01", 409, "TERMS_CHANGED"],
  ])("refuses a photo sent with terms %j before reading a byte of it", async (terms, status, code) => {
    const { ctx, provider } = await live();
    let read = false;
    const stream = new ReadableStream<Uint8Array>({ pull: (controller) => void ((read = true), controller.enqueue(new Uint8Array(1024))) }, { highWaterMark: 0 });
    const headers: Record<string, string> = { [WRITE_HEADER]: "1", origin: ORIGIN, "content-type": "multipart/form-data; boundary=x" };
    if (terms) headers[CONSENT_HEADER] = terms;
    const before = provider.uploads.length;
    const response = await handle(ctx, new Request(`${ORIGIN}/api/closet/photo`, { method: "POST", headers, body: stream, duplex: "half" } as RequestInit));
    expect(response.status).toBe(status);
    expect(await body(response)).toMatchObject({ code, field: "person" });
    expect(read).toBe(false);
    expect(provider.uploads).toHaveLength(before);
  });

  it.each([[false], ["true"], [1], [null], [undefined], ["2026-01-01"]])("refuses to start a try-on when the terms are %j", async (terms) => {
    const { provider, visitor, coat } = await live();
    const photo = await visitor.uploadOk(person);
    const response = await visitor.see(photo, coat, 1, "closet", { terms });
    expect(await body(response)).toMatchObject({ code: terms === "2026-01-01" ? "TERMS_CHANGED" : "CONSENT_REQUIRED" });
    expect(provider.creates).toHaveLength(0);
  });
});

describe("the server owns the rail", () => {
  it("looks up the picture and the title itself, and hands the browser nothing of the provider's", async () => {
    const { provider, visitor, coat } = await live();
    const photo = await visitor.uploadOk(person);
    const response = await visitor.see(photo, coat, 1);
    expect(response.status).toBe(202);
    const started = await body(response);
    expect(started).toMatchObject({ status: "pending", stage: "making", resultUrl: null, kind: "live" });
    expect(provider.creates[0]!.input).toEqual({ personImageId: "img_1", garmentImageId: "img_2", title: "Camel wool overcoat", consent: true });
    expect(provider.creates[0]!.key).toMatch(/^see-[a-f0-9]{48}$/);
    expect(JSON.stringify(started)).not.toContain("img_");
    expect(JSON.stringify(started)).not.toContain("tryon-1");
  });

  it("shows every call it made for the picture, in order", async () => {
    const { clock, staff, visitor, coat } = await live();
    const photo = await visitor.uploadOk(person);
    const job = await jobOf(await visitor.see(photo, coat, 1));
    clock.advance(4000);
    const done = (await (await visitor.poll(job)).json()) as TryOnResponse;
    expect(done.calls.map((call) => [call.endpoint, call.what, call.reused])).toEqual([
      ["POST /images", "photo", false],
      ["POST /images", "piece", false],
      ["POST /tryons", "start", false],
      ["GET /tryons/{id}", "check", false],
    ]);
    // The second coat on the same photo: the photo is not sent twice.
    const again = (await (await visitor.see(photo, await staff.hang("Navy peacoat"), 2)).json()) as TryOnResponse;
    expect(again.calls.map((call) => [call.what, call.reused])).toEqual([["photo", true], ["piece", expect.any(Boolean)], ["start", false]]);
  });

  it("refuses any attempt to supply another picture or title", async () => {
    const { provider, visitor, coat } = await live();
    const photo = await visitor.uploadOk(person);
    for (const extra of [{ title: "Something else" }, { garment: "A".repeat(32) }, { garmentImageUrl: "https://example.com/a.jpg" }, { personImageUrl: "https://example.com/a.jpg" }]) {
      expect((await visitor.see(photo, coat, 1, "closet", extra)).status, JSON.stringify(extra)).toBe(400);
    }
    expect((await visitor.see(photo, "../../etc/passwd", 1)).status).toBe(400);
    expect((await visitor.see(photo, "not-on-this-rail", 1)).status).toBe(404);
    expect((await visitor.see(photo, coat, 1, "closet", { requestId: "not-a-uuid" })).status).toBe(400);
    expect((await visitor.fetch("/api/closet/tryons", { method: "POST", headers: { [WRITE_HEADER]: "1" }, body: "{nope" })).status).toBe(400);
    expect(provider.creates).toHaveLength(0);
  });

  it("never sends a child's coat, whatever the browser asks for", async () => {
    const { ctx, provider, staff, visitor } = await live();
    const done = await (await staff.form("/api/closet/counter/small", "coat", { title: "Yellow puffer", color: null, lengths: { sleeveReach: 640_000, flatWidth: 440_000, backLength: null }, no: null, already: null, example: null }, fixture("coat.jpg"))).json();
    const small = (done as { said: { id: string } }).said.id;
    const response = await visitor.see(await visitor.uploadOk(person), small, 1);
    expect(response.status).toBe(403);
    expect(await body(response)).toMatchObject({ code: "ADULTS_ONLY" });
    const [example] = ctx.practice.untouched.store.pieces("child");
    const practice = await visitor.see(await visitor.uploadOk(person, "practice"), example!.id, 2, "practice");
    expect(await body(practice)).toMatchObject({ code: "ADULTS_ONLY" });
    expect(provider.creates).toHaveLength(0);
    expect(provider.uploads).toHaveLength(1); // the adult's own photo, and nothing else
  });

  it("uploads each coat once and lets every visitor reuse it for the day", async () => {
    const { ctx, clock, provider, coat } = await live();
    provider.onUpload = (index) => ({ id: `img_${index}`, expiresAt: new Date(clock.now + 24 * HOUR).toISOString() });
    const calls: ProviderCall[][] = [];
    const see = async (n: number) => {
      const someone = new Visitor(ctx);
      const response = await someone.see(await someone.uploadOk(person), coat, n);
      calls.push((await body(response)).calls as ProviderCall[]);
    };
    for (let n = 1; n <= 3; n += 1) await see(n);
    // Three people, three photos, one coat.
    expect(provider.uploads).toHaveLength(4);
    expect(new Set(provider.creates.map((create) => create.input.garmentImageId)).size).toBe(1);
    expect(calls.map((list) => list.find((call) => call.what === "piece")!.reused)).toEqual([false, true, true]);
    // A day later the id is dead, so the picture goes up once more.
    clock.advance(24 * HOUR);
    await see(9);
    expect(provider.uploads).toHaveLength(6);
  });

  it("sends the coat at the same time as the photo, and still only once", async () => {
    const { ctx, provider, visitor, coat } = await live();
    const arrived: number[] = [];
    let release: () => void = () => undefined;
    const photoIsSlow = new Promise<void>((resolve) => (release = resolve));
    const send = provider.onUpload;
    provider.onUpload = async (index) => {
      arrived.push(index);
      if (arrived.length === 2) release();
      await photoIsSlow; // the photo only gets through because the coat is already on its way
      return send(index);
    };
    const response = await visitor.upload(person, { coat });
    expect(response.status).toBe(201);
    expect(provider.uploads).toHaveLength(2);
    const { photo } = (await body(response)) as { photo: string };
    const started = (await (await visitor.see(photo, coat, 1)).json()) as TryOnResponse;
    expect(provider.uploads).toHaveLength(2);
    // Sent for this picture, so its tag says so. The next visitor finds it there.
    expect(started.calls.map((call) => [call.what, call.reused])).toEqual([["photo", false], ["piece", false], ["start", false]]);
    const other = new Visitor(ctx);
    const next = (await (await other.see(await other.uploadOk(person), coat, 2)).json()) as TryOnResponse;
    expect(next.calls.map((call) => [call.what, call.reused])).toEqual([["photo", false], ["piece", true], ["start", false]]);
  });

  it("does not send a coat ahead that may not be tried on", async () => {
    const { ctx, provider, staff } = await live();
    const done = await (await staff.form("/api/closet/counter/small", "coat", { title: "Yellow puffer", color: null, lengths: { sleeveReach: 640_000, flatWidth: 440_000, backLength: null }, no: null, already: null, example: null }, fixture("coat.jpg"))).json();
    for (const coat of [(done as { said: { id: string } }).said.id, "not-a-coat", "../../x"]) expect((await new Visitor(ctx).upload(person, { coat })).status).toBe(201);
    expect(provider.uploads).toHaveLength(3); // three visitors, three photos of their own
  });

  it("remembers a refused picture, so nobody else waits for the same answer", async () => {
    const { ctx, provider, coat } = await live();
    provider.onCreate = () => {
      throw new ProviderError(422, "GARMENT_REJECTED", "no");
    };
    const [one, two] = [new Visitor(ctx), new Visitor(ctx)];
    const first = await one.see(await one.uploadOk(person), coat, 1);
    expect(first.status).toBe(422);
    expect(await body(first)).toMatchObject({ code: "GARMENT_REJECTED", field: "garment" });
    // The page of the second one says which coat the picture will be of. Then not even their photo has a reason to leave.
    const uploads = provider.uploads.length;
    const second = await two.upload(person, { coat });
    expect(second.status).toBe(422);
    expect(await body(second)).toMatchObject({ code: "GARMENT_REJECTED", field: "garment" });
    expect(provider.uploads).toHaveLength(uploads);
    expect((await two.see(await two.uploadOk(person), coat, 2)).status).toBe(422);
    expect(provider.creates).toHaveLength(1);
  });

  it("shows a visitor a coat that is being kept for somebody else too, so no photo is sent for nothing", async () => {
    const { ctx, provider, coat } = await live();
    const [one, two] = [new Visitor(ctx), new Visitor(ctx)];
    expect((await one.post(`/api/closet/coats/${coat}/take`, {})).status).toBe(200);
    expect((await two.see(await two.uploadOk(person), coat, 1)).status).toBe(202);
    expect(provider.creates).toHaveLength(1);
    expect((await one.see(await one.uploadOk(person), coat, 2)).status).toBe(202);
  });
});

describe("bad files", () => {
  const cases: Array<[string, Uint8Array, number, string]> = [
    ["plain text named .jpg", fixture("not-an-image.jpg"), 400, "UNSUPPORTED_IMAGE"],
    ["a JPEG signature with garbage after it", fixture("broken.jpg"), 400, "IMAGE_UNREADABLE"],
    ["a 64 pixel image", fixture("tiny.png"), 400, "IMAGE_TOO_SMALL"],
    ["an empty file", new Uint8Array(), 400, "IMAGE_UNREADABLE"],
    ["a GIF", new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]), 400, "UNSUPPORTED_IMAGE"],
  ];

  it.each(cases)("refuses %s", async (_name, bytes, status, code) => {
    const { provider, visitor } = await live();
    const response = await visitor.upload(bytes);
    expect(response.status).toBe(status);
    expect(await body(response)).toMatchObject({ code, field: "person" });
    expect(provider.uploads).toHaveLength(0);
  });

  const oversized = (headers: Record<string, string>, stream: ReadableStream<Uint8Array>) =>
    new Request(`${ORIGIN}/api/closet/photo`, {
      method: "POST",
      headers: { [WRITE_HEADER]: "1", origin: ORIGIN, [CONSENT_HEADER]: TERMS_DATE, "content-type": "multipart/form-data; boundary=x", ...headers },
      body: stream,
      duplex: "half",
    } as RequestInit);

  it("refuses an oversized upload from its declared length, without buffering it", async () => {
    const { ctx, provider } = await live();
    let read = false;
    // highWaterMark 0: the stream is pulled only when somebody really reads it.
    const stream = new ReadableStream<Uint8Array>({ pull: (controller) => void ((read = true), controller.enqueue(new Uint8Array(1024))) }, { highWaterMark: 0 });
    const response = await handle(ctx, oversized({ "content-length": String(MAX_UPLOAD_REQUEST_BYTES + 1) }, stream));
    expect(response.status).toBe(413);
    expect(await body(response)).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    expect(read).toBe(false);
    expect(provider.uploads).toHaveLength(0);
  });

  it("stops reading a body that lies about its length once it passes the limit", async () => {
    const { ctx, provider } = await live();
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(512 * 1024));
      },
    });
    expect((await handle(ctx, oversized({}, stream))).status).toBe(413);
    expect(sent).toBeLessThan(12);
    expect(provider.uploads).toHaveLength(0);
  });

  it("bakes in orientation and strips location and device details before sending", async () => {
    const sideways = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#7799aa" } })
      .jpeg()
      .withExif({ IFD0: { Make: "TestCam", Model: "Private Phone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 26/1 46/1" } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(sideways).metadata()).exif).toBeDefined();
    const { intakeImage } = await import("@/lib/server/image-intake");
    const result = await intakeImage(new Uint8Array(sideways));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = await sharp(result.bytes).metadata();
    expect(after.exif).toBeUndefined();
    expect(after.orientation).toBeUndefined();
    expect([after.width, after.height]).toEqual([600, 800]); // turned upright
    expect(result.contentType).toBe("image/jpeg");
    expect(Buffer.from(result.bytes).includes(Buffer.from("Private Phone"))).toBe(false);
  });

  it("shrinks a very large picture to a size the provider accepts", async () => {
    const big = await sharp({ create: { width: 5000, height: 3000, channels: 3, background: "#335577" } }).jpeg({ quality: 60 }).toBuffer();
    const { intakeImage } = await import("@/lib/server/image-intake");
    const result = await intakeImage(new Uint8Array(big));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Math.max(result.width, result.height)).toBe(2000);
    expect(result.bytes.byteLength).toBeLessThanOrEqual(4_000_000);
  });
});

describe("one tap, one charge", () => {
  it("starts one job for a double tap and for a retry of the same tap", async () => {
    const { ctx, provider, visitor, coat } = await live();
    let release: () => void = () => undefined;
    provider.onCreate = async (_input, _key, index) => {
      await new Promise<void>((resolve) => (release = resolve));
      return { id: `tryon-${index}`, status: "pending", resultUrl: null, message: null };
    };
    const photo = await visitor.uploadOk(person);
    const [tapOne, tapTwo] = [visitor.see(photo, coat, 7), visitor.see(photo, coat, 7)];
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    const answers = [await tapOne, await tapTwo, await visitor.see(photo, coat, 7)];
    expect(answers.map((answer) => answer.status)).toEqual([202, 202, 202]);
    expect(new Set(await Promise.all(answers.map(jobOf))).size).toBe(1);
    expect(provider.creates).toHaveLength(1);
    expect(ctx.closet.budget.started).toBe(1);
  });

  it("says 'in line' instead of holding the page when a start takes long, and never starts twice", async () => {
    const { clock, provider, staff, visitor, coat } = await live();
    provider.onCreate = (_input, _key, index) => {
      if (index === 1) throw new ProviderError(503, "UNAVAILABLE", "busy");
      return { id: "tryon-ok", status: "pending", resultUrl: null, message: null };
    };
    const photo = await visitor.uploadOk(person);
    const waiting = await visitor.see(photo, coat, 9);
    expect(waiting.status).toBe(202);
    const first = await body(waiting);
    // Not "waiting for a free slot": it had one, and Clothsy did not take it.
    expect(first).toMatchObject({ status: "pending", stage: "again" });
    // The server tries again by itself, with the same key.
    clock.advance(4000);
    expect((await body(await visitor.poll(String(first.job)))).status).toBe("pending");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(provider.creates).toHaveLength(2);
    expect(provider.creates[0]!.key).toBe(provider.creates[1]!.key);
    expect((await body(await visitor.poll(String(first.job)))).stage).toBe("making");
    // Another coat gets another key.
    await visitor.see(photo, await staff.hang("Navy peacoat"), 10);
    expect(provider.creates[2]!.key).not.toBe(provider.creates[0]!.key);
  });

  it("knows the photo and the picture again after a reload in the middle of the wait", async () => {
    const { ctx, clock, provider, staff, visitor, coat } = await live();
    const first = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 1));
    clock.advance(9000);
    // The page has forgotten everything. They pick the same photo, agree, and ask for the same coat.
    const photo = await visitor.uploadOk(person);
    const again = await visitor.see(photo, coat, 2);
    expect([again.status, await jobOf(again)]).toEqual([202, first]);
    clock.advance(9000);
    expect(await body(await visitor.poll(first))).toMatchObject({ status: "success", took: 18_000 });
    // How long they waited in all, nobody knows. So it is not one of the times on the page.
    expect(await body(await visitor.post(`/api/closet/tryons/${first}/seen`, { ms: 18_000 }))).toEqual({ takes: null });
    // And once more when it has been there for a while.
    expect(await jobOf(await visitor.see(photo, coat, 3))).toBe(first);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(5);
    expect([provider.uploads.length, provider.creates.length]).toEqual([2, 1]);

    // Another photo, another coat or another visitor is another picture.
    const other = await visitor.uploadOk(fixture("coat.jpg"));
    expect(await jobOf(await visitor.see(other, coat, 4))).not.toBe(first);
    expect(await jobOf(await visitor.see(photo, await staff.hang("Navy peacoat"), 5))).not.toBe(first);
    const stranger = new Visitor(ctx);
    expect(await jobOf(await stranger.see(await stranger.uploadOk(person), coat, 6))).not.toBe(first);
    expect(provider.creates).toHaveLength(4);
  });

  it("orders a new one after one that failed, and after the photo was removed", async () => {
    const { clock, provider, visitor, coat } = await live();
    provider.onGet = (id) => ({ id, status: id === "tryon-1" ? "failed" : "success", resultUrl: id === "tryon-1" ? null : `https://api.clothsyai.fabricvton.com/i/${id}`, message: null });
    const photo = await visitor.uploadOk(person);
    const failed = await jobOf(await visitor.see(photo, coat, 1));
    clock.advance(4000);
    expect(await body(await visitor.poll(failed))).toMatchObject({ status: "failed", took: null });
    expect(await jobOf(await visitor.see(photo, coat, 2))).not.toBe(failed);
    await visitor.post("/api/closet/clear", {});
    await visitor.see(await visitor.uploadOk(person), coat, 3);
    expect(provider.creates).toHaveLength(3);
    expect(provider.uploads).toHaveLength(3); // the photo, the coat, and the photo again
  });

  it("asks once more about the same order when a picture took too long, also for a tap that joined it later", async () => {
    const { clock, provider, visitor, coat } = await live();
    provider.onGet = (id) => ({ id, status: "pending", resultUrl: null, message: null });
    const photo = await visitor.uploadOk(person);
    const job = await jobOf(await visitor.see(photo, coat, 1));
    expect(await jobOf(await visitor.see(photo, coat, 2))).toBe(job);
    clock.advance(11 * 60_000);
    expect(await body(await visitor.poll(job))).toMatchObject({ code: "TIMEOUT" });
    expect((await visitor.see(photo, coat, 2)).status).toBe(202);
    // Known by its key, so nothing is ordered, and nothing paid, a second time.
    expect(provider.creates).toHaveLength(1);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(5);
  });

  it("asks about the same order when Clothsy went quiet and the page was loaded anew", async () => {
    const { ctx, clock, provider, visitor, coat } = await live();
    provider.onGet = () => {
      throw new ProviderError(503, "UNAVAILABLE", "busy");
    };
    const first = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 1));
    for (let asked = 0; asked < 40 && (await visitor.poll(first)).status === 200; asked += 1) clock.advance(30_000);
    expect(ctx.closet.store.takes()).toBeNull();

    provider.onGet = (id) => ({ id, status: "success", resultUrl: `https://api.clothsyai.fabricvton.com/i/${id}`, message: null });
    const photo = await visitor.uploadOk(person);
    const again = await jobOf(await visitor.see(photo, coat, 2));
    expect(again).not.toBe(first);
    clock.advance(4000);
    const there = await body(await visitor.poll(again));
    expect(there.status).toBe("success");
    // It was ordered more than ten minutes ago, and that is what the page has to say.
    expect(there.took).toBeGreaterThan(10 * 60_000);
    // One photo, one coat, one order and one credit.
    expect([provider.uploads.length, provider.creates.length]).toEqual([2, 1]);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(5);
    // The first wait was in vain, and nobody knows how long this one was. A picture that came fast is not made of it.
    await visitor.post(`/api/closet/tryons/${again}/seen`, { ms: 4000 });
    expect(await jobOf(await visitor.see(photo, coat, 1))).toBe(again);
    expect(ctx.closet.store.takes()).toBeNull();
  });

  /** Clothsy as documented: the same key is the same order, whether or not anybody hears of it. */
  function books(provider: ScriptedProvider, clock: { now: number }, makes: number) {
    const orders = new Map<string, { id: string; at: number }>();
    const line = { orders, silent: true };
    provider.onCreate = (_input, key) => {
      if (!orders.has(key)) orders.set(key, { id: `tryon-${orders.size + 1}`, at: clock.now });
      if (line.silent) throw new ProviderError(504, "NETWORK", "Could not reach the try-on service.");
      return { id: orders.get(key)!.id, status: "pending", resultUrl: null, message: null };
    };
    provider.onGet = (id) => {
      const order = [...orders.values()].find((one) => one.id === id)!;
      const ready = clock.now - order.at >= makes;
      return { id, status: ready ? "success" : "pending", resultUrl: ready ? `https://api.clothsyai.fabricvton.com/i/${id}` : null, message: null };
    };
    return line;
  }

  it.each([6, 40])("orders once when the page was loaded anew while this server was still trying, %i seconds ago", async (seconds) => {
    const { ctx, clock, provider, visitor, coat } = await live();
    const line = books(provider, clock, 20_000);
    expect(await body(await visitor.see(await visitor.uploadOk(person), coat, 1))).toMatchObject({ status: "pending" });
    // That page is gone, so nobody asks any more. The desk goes on by itself, and then it gives up.
    for (let s = 0; s < seconds; s += 1) {
      clock.advance(1000);
      await ctx.closet.desk.tick();
    }
    line.silent = false;
    expect((await visitor.see(await visitor.uploadOk(person), coat, 2)).status).toBe(202);
    expect(line.orders.size).toBe(1);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(5);
  });

  it("gives the count back although nobody was there to hear that nothing was ordered", async () => {
    const { ctx, clock, provider, visitor, coat } = await live();
    provider.onCreate = () => {
      throw new ProviderError(503, "UNAVAILABLE", "down");
    };
    await visitor.see(await visitor.uploadOk(person), coat, 1);
    for (let s = 0; s < 40; s += 1) {
      clock.advance(1000);
      await ctx.closet.desk.tick();
    }
    // Loaded anew, they pick the same photo, and nothing else yet.
    await visitor.uploadOk(person);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(6);
  });

  it("finds the order again when the photo had to be sent twice", async () => {
    const { provider, visitor, coat } = await live();
    // The phone changed its network: the first answer never came, so the page sent it once more, and went on with the second one.
    const [lost, used] = await Promise.all([visitor.uploadOk(person), visitor.uploadOk(person)]);
    expect(used).not.toBe(lost);
    const first = await jobOf(await visitor.see(used, coat, 1));
    const again = await visitor.uploadOk(person);
    expect(again).toBe(used);
    expect(await jobOf(await visitor.see(again, coat, 2))).toBe(first);
    expect(provider.creates).toHaveLength(1);
  });

  it("gives the pictures of a visit back after its last one, and takes no other photo for nothing", async () => {
    const { provider, visitor, coat } = await live({ config: { sessionGenerationCap: 1 } });
    const job = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 1));
    const uploads = provider.uploads.length;
    // The page is loaded anew. The rail says that nothing is left, and that there is something to be had again.
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn).toMatchObject({ left: 0, holds: true });
    expect(await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 2))).toBe(job);
    // Somebody else's photo could not become a picture, so it does not leave this server.
    const other = await visitor.upload(await sharp(person).modulate({ hue: 90 }).jpeg().toBuffer());
    expect(other.status).toBe(403);
    expect(await body(other)).toMatchObject({ code: "GENERATION_CAP" });
    expect([provider.uploads.length, provider.creates.length]).toEqual([uploads, 1]);
  });

  it("refuses a retry that is not the same request", async () => {
    const { staff, visitor, coat } = await live();
    const other = await staff.hang("Navy peacoat");
    const photo = await visitor.uploadOk(person);
    expect((await visitor.see(photo, coat, 3)).status).toBe(202);
    const changed = await visitor.see(photo, other, 3);
    expect(changed.status).toBe(409);
    expect(await body(changed)).toMatchObject({ code: "REQUEST_MISMATCH" });
  });

  it("gives the count back when Clothsy refuses outright", async () => {
    const { ctx, provider, visitor, coat } = await live();
    provider.onCreate = () => {
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "one adult please");
    };
    const response = await visitor.see(await visitor.uploadOk(person), coat, 1);
    expect(response.status).toBe(422);
    expect(await body(response)).toMatchObject({ code: "PERSON_PHOTO_REJECTED", field: "person" });
    expect(ctx.closet.budget.started).toBe(0);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(6);
  });
});

describe("what this server still has of a photo", () => {
  it("is said to whoever sent it, for the closet it was sent to, until they remove it", async () => {
    const { ctx, visitor, coat } = await live();
    const holds = async (who: Visitor, where: "closet" | "practice" = "closet") => (await who.get<ClosetResponse>(`/api/${where}/rail`)).tryOn.holds;
    expect(await holds(visitor)).toBe(false);
    await visitor.see(await visitor.uploadOk(person), coat, 1);
    expect(await holds(visitor)).toBe(true);
    expect(await holds(visitor, "practice")).toBe(false);
    expect(await holds(new Visitor(ctx))).toBe(false);
    await visitor.post("/api/closet/clear", {});
    expect(await holds(visitor)).toBe(false);
  });
});

describe("photos that expire", () => {
  it("refuses a photo once its upload has expired", async () => {
    const { clock, provider, visitor, coat } = await live();
    provider.onUpload = (index) => ({ id: `img_${index}`, expiresAt: new Date(clock.now + (index === 1 ? 2 : 24) * HOUR).toISOString() });
    const photo = await visitor.uploadOk(person);
    clock.advance(HOUR);
    expect((await visitor.see(photo, coat, 1)).status).toBe(202);
    clock.advance(59 * 60 * 1000 + 30_000); // 30 seconds before it expires
    const expired = await visitor.see(photo, coat, 2);
    expect(expired.status).toBe(400);
    expect(await body(expired)).toMatchObject({ code: "INVALID_IMAGE_ID", field: "person" });
    expect(provider.creates).toHaveLength(1);
  });

  it("caps an upload's life at 24 hours whatever the provider says", async () => {
    const { clock, provider, visitor } = await live();
    provider.onUpload = (index) => ({ id: `img_${index}`, expiresAt: new Date(clock.now + 90 * 24 * HOUR).toISOString() });
    expect(Date.parse(String((await body(await visitor.upload(person))).expiresAt)) - clock.now).toBe(24 * HOUR);
  });

  it("forgets a whole visit after six idle hours", async () => {
    const { clock, visitor, coat } = await live();
    const photo = await visitor.uploadOk(person);
    clock.advance(6 * HOUR + 1);
    expect(await body(await visitor.see(photo, coat, 1))).toMatchObject({ code: "INVALID_IMAGE_ID" });
  });

  it("forgets both uploads when Clothsy says an image id is no longer valid", async () => {
    const { provider, visitor, coat } = await live();
    provider.onCreate = (_input, _key, index) => {
      if (index === 1) throw new ProviderError(400, "INVALID_IMAGE_ID", "expired");
      return { id: "tryon-ok", status: "pending", resultUrl: null, message: null };
    };
    const photo = await visitor.uploadOk(person);
    expect(await body(await visitor.see(photo, coat, 1))).toMatchObject({ code: "INVALID_IMAGE_ID" });
    // The old one is dead. A fresh photo works, and the coat goes up again.
    expect(await body(await visitor.see(photo, coat, 2))).toMatchObject({ code: "INVALID_IMAGE_ID" });
    expect((await visitor.see(await visitor.uploadOk(person), coat, 3)).status).toBe(202);
    expect(provider.uploads).toHaveLength(4);
  });
});

describe("reading a try-on", () => {
  async function started() {
    const harness = await live();
    const photo = await harness.visitor.uploadOk(person);
    return { ...harness, photo, job: await jobOf(await harness.visitor.see(photo, harness.coat, 1)) };
  }

  it("is pending first and succeeds later", async () => {
    const { clock, provider, visitor, job } = await started();
    expect(await body(await visitor.poll(job))).toMatchObject({ status: "pending", resultUrl: null });
    // Asked too early: answered from memory, without bothering Clothsy.
    expect(provider.gets).toHaveLength(0);
    clock.advance(4000);
    expect(await body(await visitor.poll(job))).toMatchObject({ status: "success", resultUrl: "https://api.clothsyai.fabricvton.com/i/tryon-1", kind: "live" });
    await visitor.poll(job);
    await visitor.poll(job);
    expect(provider.gets).toHaveLength(1);
  });

  it("reports a failure that arrives under HTTP 200", async () => {
    const { clock, provider, visitor, job } = await started();
    provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." });
    clock.advance(4000);
    const response = await visitor.poll(job);
    expect(response.status).toBe(200);
    expect(await body(response)).toMatchObject({ status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." });
  });

  it("holds the question open and answers the moment there is news", async () => {
    const { ctx, clock, provider, visitor, coat } = await live({ holdMs: 5000 });
    const job = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 1));
    provider.onGet = (id) => ({ id, status: "success", resultUrl: `https://api.clothsyai.fabricvton.com/i/${id}`, message: null });
    const began = performance.now();
    const question = visitor.poll(job);
    await new Promise((resolve) => setTimeout(resolve, 60));
    clock.advance(4000);
    await ctx.closet.desk.tick();
    expect(await body(await question)).toMatchObject({ status: "success" });
    // Asked once, answered at once: not after the five seconds it may be held.
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it.each([
    ["it never gets ready", () => ({ id: "x", status: "pending" as const, resultUrl: null, message: null })],
    [
      "Clothsy never answers",
      () => {
        throw new ProviderError(503, "UNAVAILABLE", "busy");
      },
    ],
  ])("stops asking after ten minutes when %s, and looks again when the same tap is sent again", async (_name, onGet) => {
    const { ctx, clock, provider, visitor, job, photo, coat } = await started();
    const tapped = clock.now;
    const left = async () => (await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left;
    const before = await left();
    const answer = provider.onGet;
    provider.onGet = onGet;
    for (let n = 0; n < 700; n += 1) {
      clock.advance(1000);
      await ctx.closet.desk.tick();
    }
    const response = await visitor.poll(job);
    // Not a status that means "ask me again".
    expect(response.status).toBe(409);
    expect(await body(response)).toMatchObject({ code: "TIMEOUT" });
    expect(ctx.closet.store.takes()).toBeNull();
    const asked = provider.gets.length;
    await visitor.poll(job);
    expect(provider.gets).toHaveLength(asked);

    // Clothsy had it all along. Paid for once, and counted once.
    provider.onGet = answer;
    const again = await jobOf(await visitor.see(photo, coat, 1));
    expect(again).not.toBe(job);
    const found = await body(await visitor.poll(again));
    expect(found).toMatchObject({ status: "success", resultUrl: "https://api.clothsyai.fabricvton.com/i/tryon-1" });
    // The back of the tag goes on with the same list.
    expect((found.calls as Array<{ what: string }>).filter((call) => call.what === "start")).toHaveLength(1);
    expect(provider.creates).toHaveLength(1);
    expect(await left()).toBe(before);
    expect((await visitor.poll(job)).status).toBe(404);
    // It came in the end, so it is not one of those that gave no picture.
    const seen = await visitor.post(`/api/closet/tryons/${again}/seen`, { ms: clock.now - tapped });
    expect(await body(seen)).toMatchObject({ takes: { count: 1, slowestMs: clock.now - tapped, missed: 0 } });
  });

  it("does not let another visitor read a picture, guess at one, or use somebody's photo", async () => {
    const { ctx, job, photo, coat } = await started();
    const stranger = new Visitor(ctx);
    expect((await stranger.poll(job)).status).toBe(404);
    await stranger.uploadOk(person);
    const response = await stranger.poll(job);
    expect(response.status).toBe(404);
    expect(await body(response)).toMatchObject({ code: "NOT_FOUND" });
    expect(await body(await stranger.see(photo, coat, 5))).toMatchObject({ code: "INVALID_IMAGE_ID" });
  });

  it("keeps the practice closet and the real one apart", async () => {
    const { visitor, job, photo } = await started();
    expect((await visitor.poll(job, "practice")).status).toBe(404);
    // A photo that was sent to Clothsy is not one the practice closet knows.
    expect(await body(await visitor.see(photo, "camel-overcoat", 8, "practice"))).toMatchObject({ code: "INVALID_IMAGE_ID" });
  });

  it("says so when the photo was removed while it was on its way", async () => {
    const { ctx, provider, visitor } = await live();
    await visitor.get("/api/closet/rail");
    let arrive = () => {};
    const sent = new Promise<void>((resolve) => {
      provider.onUpload = async () => {
        resolve();
        await new Promise<void>((done) => (arrive = done));
        return { id: "img_late", expiresAt: new Date(ctx.now() + 24 * HOUR).toISOString() };
      };
    });
    const upload = visitor.upload(person);
    await sent;
    await visitor.post("/api/closet/clear", {});
    arrive();
    const response = await upload;
    expect(response.status).toBe(410);
    expect(await body(response)).toMatchObject({ code: "WITHDRAWN" });
    // The id Clothsy gave it is not kept, so nothing can be made from it.
    expect(JSON.stringify([...(ctx.sessions.get(visitor.cookie.split("=")[1]!)?.images.values() ?? [])])).not.toContain("img_late");
  });

  it("loses access to old pictures after Clear", async () => {
    const { visitor, job, ctx } = await started();
    const oldCookie = visitor.cookie;
    const cleared = await visitor.post("/api/closet/clear", {});
    expect(cleared.status).toBe(200);
    expect(cleared.headers.get("set-cookie")).toBeNull();
    expect(visitor.cookie).toBe(oldCookie);
    expect((await visitor.poll(job)).status).toBe(404);
    // Not only out of reach: the server does not have it any more.
    expect(ctx.closet.desk.get(job)).toBeNull();
    // Even replaying the old cookie finds nothing.
    const replay = new Visitor(ctx);
    replay.cookie = oldCookie;
    expect((await replay.poll(job)).status).toBe(404);
  });

  it.each([
    ["https://evil.example/i/abc"],
    ["http://api.clothsyai.fabricvton.com/i/a"],
    ["https://user:pw@api.clothsyai.fabricvton.com/i/a"],
    ["https://fabricvton.com.evil.example/i/a"],
    ["javascript:alert(1)"],
  ])("does not pass on a result link to %s", async (url) => {
    const { clock, provider, visitor, job, logs } = await started();
    provider.onGet = (id) => ({ id, status: "success", resultUrl: url, message: null });
    clock.advance(4000);
    const response = await visitor.poll(job);
    expect(response.status).toBe(502);
    expect(await body(response)).toMatchObject({ code: "RESULT_BLOCKED" });
    // The log names the host only, never the link.
    expect(JSON.stringify(logs)).not.toContain("/i/a");
  });

  it("never repeats the key, even when Clothsy's own message does", async () => {
    const { clock, provider, visitor, coat, logs } = await live({ config: { apiKey: "SECRET-KEY-VALUE" } });
    const job = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 1));
    provider.onGet = () => {
      throw new ProviderError(401, "INVALID_API_KEY", "The key SECRET-KEY-VALUE is revoked");
    };
    clock.advance(4000);
    const response = await visitor.poll(job);
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ code: "PROVIDER_AUTH" });
    expect(text + JSON.stringify(logs)).not.toContain("SECRET-KEY-VALUE");
  });

  describe("in the built server", () => {
    afterEach(() => void vi.resetModules());

    it("is known as Clothsy's answer, although the pages and the API each hold a copy of this code", async () => {
      vi.resetModules();
      const other = (await import("@/lib/server/providers/types")).ProviderError;
      const busy = new other(429, "RATE_LIMITED", "Too many at once.", 40);
      expect(busy).not.toBeInstanceOf(ProviderError);
      const { ctx, logs } = makeHarness();
      const said = fromProvider(ctx, busy);
      expect([said.status, said.headers.get("retry-after")]).toEqual([429, "40"]);
      expect(await body(said)).toMatchObject({ code: "RATE_LIMITED" });
      expect(logs.some(({ event }) => event === "unexpected-error")).toBe(false);
      expect((await body(fromProvider(ctx, new other(422, "GARMENT_REJECTED", "no"), "garment"))).code).toBe("GARMENT_REJECTED");
    });
  });
});

describe("the times on the page", () => {
  const seen = (visitor: Visitor, job: string, ms: number, where = "closet") => visitor.post(`/api/${where}/tryons/${job}/seen`, { ms });

  async function finished(took: number) {
    const harness = await live();
    const { clock, provider, visitor, coat } = harness;
    const photo = await visitor.uploadOk(person);
    const job = await jobOf(await visitor.see(photo, coat, 1));
    clock.advance(took);
    expect(await body(await visitor.poll(job))).toMatchObject({ status: "success" });
    return { ...harness, provider, job };
  }

  it("come from what a visitor really waited for, once per picture", async () => {
    const { visitor, job } = await finished(18_000);
    expect(await body(await seen(visitor, job, 19_200))).toEqual({ takes: { count: 1, middleMs: 19_200, slowestMs: 19_200, missed: 0 } });
    expect(await body(await seen(visitor, job, 18_100))).toMatchObject({ takes: { count: 1, middleMs: 19_200 } });
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).takes).toMatchObject({ count: 1, middleMs: 19_200 });
  });

  it.each([[900], [500_000]])("are not believed when they cannot be true: %i ms", async (ms) => {
    const { visitor, job } = await finished(18_000);
    expect(await body(await seen(visitor, job, ms))).toEqual({ takes: null });
  });

  it("count the misses too", async () => {
    const { ctx, clock, provider, visitor, coat } = await live();
    const photo = await visitor.uploadOk(person);
    const job = await jobOf(await visitor.see(photo, coat, 1));
    provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: null });
    clock.advance(4000);
    await visitor.poll(job);
    await visitor.poll(job);
    ctx.closet.store.addTake(20_000);
    expect(ctx.closet.store.takes()).toMatchObject({ count: 1, missed: 1 });
  });

  it("leave out a picture whose order was found again, because Clothsy began it long before the tap", async () => {
    const { ctx, clock, provider, visitor, coat } = await live();
    const made = clock.now + 60_000;
    let silent = true;
    const keys = new Set<string>();
    provider.onCreate = (_input, key) => {
      keys.add(key);
      if (silent) throw new ProviderError(504, "NETWORK", "Could not reach the try-on service.");
      return { id: "tryon-1", status: "pending", resultUrl: null, message: null };
    };
    provider.onGet = (id) => ({ id, status: clock.now < made ? "pending" : "success", resultUrl: clock.now < made ? null : `https://api.clothsyai.fabricvton.com/i/${id}`, message: null });
    const first = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 1));
    let heard = 200;
    for (let s = 0; s < 40 && heard === 200; s += 1) {
      clock.advance(1000);
      await ctx.closet.desk.tick();
      heard = (await visitor.poll(first)).status;
    }
    expect(heard).not.toBe(200);
    silent = false;
    clock.now = made - 4000;
    const again = await jobOf(await visitor.see(await visitor.uploadOk(person), coat, 2));
    clock.advance(5000);
    expect(await body(await visitor.poll(again))).toMatchObject({ status: "success" });
    expect(keys.size).toBe(1);
    expect(await body(await seen(visitor, again, 5000))).toEqual({ takes: null });
  });

  it("never include a simulated picture", async () => {
    const { ctx, clock } = makeHarness();
    const visitor = new Visitor(ctx);
    const job = await jobOf(await visitor.see(await visitor.uploadOk(person, "practice"), "camel-overcoat", 1, "practice"));
    // On a busy computer it has not started yet.
    await ctx.practice.known(sessionOf(visitor))!.desk.get(job)!.started;
    // The simulation takes a little longer for one coat than for another.
    clock.advance(6000);
    expect(await body(await visitor.poll(job, "practice"))).toMatchObject({ status: "success", kind: "simulation" });
    expect(await body(await seen(visitor, job, 6100, "practice"))).toEqual({ takes: null });
  });

  it("cannot be sent for somebody else's picture", async () => {
    const { ctx, job } = await finished(18_000);
    const stranger = new Visitor(ctx);
    await stranger.get("/api/closet/rail");
    expect((await seen(stranger, job, 19_000)).status).toBe(404);
  });
});

describe("spending guards", () => {
  it("reports out of credits without retrying", async () => {
    const { ctx, provider, visitor, coat } = await live();
    provider.onCreate = () => {
      throw new ProviderError(402, "INSUFFICIENT_CREDITS", "none");
    };
    const response = await visitor.see(await visitor.uploadOk(person), coat, 1);
    expect(response.status).toBe(402);
    expect(await body(response)).toMatchObject({ code: "INSUFFICIENT_CREDITS" });
    expect(provider.creates.length).toBeLessThanOrEqual(1);
    expect(ctx.closet.budget.started).toBe(0);
  });

  it("stops at the per-visit cap", async () => {
    const { provider, staff, visitor, coat } = await live({ config: { sessionGenerationCap: 1 } });
    const photo = await visitor.uploadOk(person);
    expect((await visitor.see(photo, coat, 1)).status).toBe(202);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(0);
    const capped = await visitor.see(photo, await staff.hang("Navy peacoat"), 2);
    expect(capped.status).toBe(403);
    expect(await body(capped)).toMatchObject({ code: "GENERATION_CAP" });
    // Repeating the first tap is still fine: it starts nothing new.
    expect((await visitor.see(photo, coat, 1)).status).toBe(202);
    expect(provider.creates).toHaveLength(1);
  });

  it("stops at the cap for the whole server", async () => {
    const { ctx, provider, coat } = await live({ config: { globalGenerationCap: 1 } });
    const [one, two, three] = [new Visitor(ctx), new Visitor(ctx), new Visitor(ctx)];
    const [first, second] = [await one.uploadOk(person), await two.uploadOk(person)];
    const sent = provider.uploads.length;
    expect((await one.see(first, coat, 1)).status).toBe(202);
    const capped = await two.see(second, coat, 2);
    expect(capped.status).toBe(403);
    expect(await body(capped)).toMatchObject({ code: "GENERATION_CAP" });
    expect(provider.creates).toHaveLength(1);
    // And from now on nobody's photo leaves this server for nothing. The coat had to be sent once.
    const late = await three.upload(person);
    expect(late.status).toBe(403);
    expect(await body(late)).toMatchObject({ code: "GENERATION_CAP" });
    expect(provider.uploads).toHaveLength(sent + 1);
  });

  it.each([
    ["when no credits are left", { creditFloor: 0 }, 0, "INSUFFICIENT_CREDITS"],
    ["when the last credits are kept in reserve", { creditFloor: 50 }, 50, "CREDIT_RESERVE"],
  ])("sends nobody's photo %s", async (_name, config, credits, code) => {
    const { clock, provider, visitor } = await live({ config });
    provider.credits = credits;
    clock.advance(31_000);
    const response = await visitor.upload(person);
    expect(response.status).toBe(402);
    expect(await body(response)).toMatchObject({ code });
    expect(provider.uploads).toHaveLength(0);
    // The page is told, too, so it does not even ask for a photo.
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBe(0);
    // And it hears of it when there are credits again.
    provider.credits = 90;
    clock.advance(31_000);
    await visitor.get("/api/closet/rail");
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.left).toBeGreaterThan(0);
    expect((await visitor.upload(person)).status).toBe(201);
  });

  it("holds credits in reserve at the configured floor, also against a burst", async () => {
    const { ctx, clock, provider, coat } = await live({ config: { creditFloor: 50 } });
    provider.credits = 52; // two may start, not five
    clock.advance(31_000); // the balance is read again after half a minute
    const people = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const someone = new Visitor(ctx);
        return { someone, photo: await someone.uploadOk(person) };
      }),
    );
    const answers = await Promise.all(people.map(({ someone, photo }, n) => someone.see(photo, coat, n)));
    expect(answers.filter((answer) => answer.status === 202)).toHaveLength(2);
    expect(answers.filter((answer) => answer.status === 402)).toHaveLength(3);
    expect(provider.creates).toHaveLength(2);
    expect(await body(answers.find((answer) => answer.status === 402)!)).toMatchObject({ code: "CREDIT_RESERVE" });
    // Read again while both are still being made: they stay held back.
    clock.advance(31_000);
    const late = new Visitor(ctx);
    expect(await body(await late.upload(person))).toMatchObject({ code: "CREDIT_RESERVE" });
  });

  it("limits starts per visit and answers with Retry-After", async () => {
    const { ctx, clock, visitor, coat } = await live({ config: { sessionGenerationCap: 50 } });
    const photo = await visitor.uploadOk(person);
    const { store } = ctx.closet;
    const { photo: picture, cut, color, lengths } = store.piece(coat)!;
    for (let index = 0; index < LIMITS.startsPerSession; index += 1) {
      const { id } = store.hang({ title: `Coat ${index}`, color, lengths, photo: picture, cut, no: null, asks: false })!;
      expect((await visitor.see(photo, id, index)).status).toBe(202);
    }
    const limited = await visitor.see(photo, coat, 99);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    clock.advance(61_000);
    expect((await visitor.see(photo, coat, 99)).status).toBe(202);
  });

  it("lets the practice closet be used without any of the real limits being touched", async () => {
    const { ctx, provider } = await live({ config: { sessionGenerationCap: 0, globalGenerationCap: 0 } });
    const visitor = new Visitor(ctx);
    const before = provider.uploads.length;
    const photo = await visitor.uploadOk(person, "practice");
    // The whole rail, one after the other, within one minute.
    const { coats } = await visitor.get<ClosetResponse>("/api/practice/rail");
    expect(coats.length).toBeGreaterThan(LIMITS.startsPerSession);
    for (const [n, coat] of coats.entries()) expect((await visitor.see(photo, coat.id, n, "practice")).status, coat.title).toBe(202);
    expect(provider.uploads).toHaveLength(before);
    expect(provider.creates).toHaveLength(0);
    expect(ctx.closet.budget.started).toBe(0);
  });
});

describe("codes", () => {
  const config = { production: true, judgeCode: "tailor-chalk-91" };

  it("lock the live try-on, not the rail, until the code is typed", async () => {
    const { ctx, provider, visitor } = await live({ config });
    const rail = await visitor.get<ClosetResponse>("/api/closet/rail");
    expect(rail.coats).toHaveLength(1);
    expect(rail.tryOn).toMatchObject({ mode: "live", available: true, locked: true });
    const upload = await visitor.upload(person);
    expect(upload.status).toBe(401);
    expect(await body(upload)).toMatchObject({ code: "JUDGE_CODE_REQUIRED" });
    expect(provider.uploads).toHaveLength(0);

    expect((await visitor.post("/api/judge", { code: "guess" })).status).toBe(401);
    expect((await visitor.post("/api/judge", { code: " tailor-chalk-91 " })).status).toBe(200);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).tryOn.locked).toBe(false);
    expect((await visitor.upload(person)).status).toBe(201);
    // It belongs to that visit only, and the practice closet never asked.
    const other = new Visitor(ctx);
    expect((await other.upload(person)).status).toBe(401);
    expect((await other.upload(person, { where: "practice" })).status).toBe(201);
  });

  it.each([["judge", "tailor-chalk-91"], ["volunteer", "rack-code"]])("limit guesses at the %s code and never echo it", async (door, secret) => {
    const { visitor } = await live({ config });
    const statuses: number[] = [];
    for (let index = 0; index < LIMITS.codeTriesPerSession + 2; index += 1) {
      const response = await visitor.post(`/api/${door}`, { code: `guess-${index}` });
      statuses.push(response.status);
      expect(await response.text()).not.toContain(secret);
    }
    expect(statuses.filter((status) => status === 401)).toHaveLength(LIMITS.codeTriesPerSession);
    expect(statuses.slice(-2)).toEqual([429, 429]);
  });

  const counter = ROUTES.filter(([, path]) => path.includes("counter")).map(([method, path]) => [method, `/api/${path.replace(":where", "closet")}`] as const);

  it.each(counter)("keep %s %s for volunteers", async (method, path) => {
    const { ctx } = await live();
    const stranger = new Visitor(ctx);
    const response = await stranger.fetch(path, { method, body: method === "POST" ? "{}" : null });
    expect(response.status).toBe(401);
    expect(await body(response)).toMatchObject({ code: "VOLUNTEER_CODE_REQUIRED" });
  });

  it("keep the counter shut on a public server until a volunteer code is set", async () => {
    const { ctx } = makeHarness({ config: { production: true, volunteerCode: null } });
    const response = await new Visitor(ctx).fetch("/api/closet/counter");
    expect(response.status).toBe(503);
    expect(await body(response)).toMatchObject({ code: "VOLUNTEER_UNAVAILABLE" });
    expect((await new Visitor(ctx).fetch("/api/practice/counter")).status).toBe(200);
  });
});
