import { describe, expect, it, vi } from "vitest";

import practice from "@/lib/practice/garments.json";
import { shaOf } from "@/lib/server/closet/disk";
import { practiceLook } from "@/lib/server/closet/practice";
import { isAllowedResultHost, liveState, readConfig, volunteerState } from "@/lib/server/config";
import { createAppContext } from "@/lib/server/context";
import { BARE_PICTURE, SimulationProvider, isPracticePicture } from "@/lib/server/providers/simulation";
import { RateLimiter } from "@/lib/server/rate-limit";
import { SessionStore } from "@/lib/server/session-store";
import { TERMS_DATE } from "@/lib/shared/contract";

import { Clock } from "../helpers/harness";

describe("configuration", () => {
  it("defaults to simulation in development and tests", () => {
    expect(readConfig({ NODE_ENV: "development" }).mode).toBe("simulation");
    expect(readConfig({ NODE_ENV: "test" }).mode).toBe("simulation");
  });

  it("never falls back to simulation in production", () => {
    const config = readConfig({ NODE_ENV: "production" });
    expect(config.mode).toBe("live");
    expect(liveState(config)).toEqual({ available: false, reason: "missing-key", gated: false });
    // A typo in the mode does not quietly select the mock either.
    expect(readConfig({ NODE_ENV: "production", SAMETAG_MODE: "simulaton" }).mode).toBe("live");
  });

  it("allows simulation in production only when asked for by name", () => {
    const config = readConfig({ NODE_ENV: "production", SAMETAG_MODE: "simulation" });
    expect(config.mode).toBe("simulation");
    expect(liveState(config).available).toBe(true);
  });

  it("guards the key in production: no judge code, no live generation", () => {
    const open = readConfig({ NODE_ENV: "production", CLOTHSY_API_KEY: "k" });
    expect(liveState(open)).toEqual({ available: false, reason: "missing-judge-code", gated: false });
    const gated = readConfig({ NODE_ENV: "production", CLOTHSY_API_KEY: "k", SAMETAG_JUDGE_CODE: "code" });
    expect(liveState(gated)).toEqual({ available: true, reason: null, gated: true });
    const local = readConfig({ NODE_ENV: "development", SAMETAG_MODE: "live", CLOTHSY_API_KEY: "k" });
    expect(liveState(local)).toEqual({ available: true, reason: null, gated: false });
  });

  it("keeps the counter shut on a public server until a volunteer code is set", () => {
    expect(volunteerState(readConfig({ NODE_ENV: "production" }))).toEqual({ available: false, gated: false });
    expect(volunteerState(readConfig({ NODE_ENV: "production", SAMETAG_VOLUNTEER_CODE: "code" }))).toEqual({ available: true, gated: true });
    expect(volunteerState(readConfig({ NODE_ENV: "development" }))).toEqual({ available: true, gated: false });
  });

  it("keeps the closet on disk unless told otherwise, and never in a test", () => {
    expect(readConfig({ NODE_ENV: "production" }).dataDir).toBe(".data");
    expect(readConfig({ NODE_ENV: "production", SAMETAG_DATA_DIR: "/var/closet" }).dataDir).toBe("/var/closet");
    expect(readConfig({ NODE_ENV: "production", SAMETAG_DATA_DIR: "memory" }).dataDir).toBeNull();
    expect(readConfig({ NODE_ENV: "test", SAMETAG_DATA_DIR: "/var/closet" }).dataDir).toBeNull();
  });

  it("says where and when to pick up a coat only if the closet has written it down", () => {
    expect(readConfig({}).closetPickup).toBeNull();
    expect(readConfig({ SAMETAG_CLOSET_PICKUP: "  " }).closetPickup).toBeNull();
    expect(readConfig({ SAMETAG_CLOSET_PICKUP: " 12 Main Street. Saturdays, 10 am to 2 pm. " }).closetPickup).toBe("12 Main Street. Saturdays, 10 am to 2 pm.");
    expect(readConfig({ SAMETAG_CLOSET_PICKUP: "a".repeat(999) }).closetPickup).toHaveLength(200);
  });

  it("asks for Clothsy's AI label unless somebody switches that off by name", () => {
    expect(readConfig({}).requireLabel).toBe(true);
    expect(readConfig({ SAMETAG_REQUIRE_LABEL: "no" }).requireLabel).toBe(true);
    expect(readConfig({ SAMETAG_REQUIRE_LABEL: "off" }).requireLabel).toBe(false);
  });

  it("reads spending guards", () => {
    const config = readConfig({ SAMETAG_SESSION_GENERATION_CAP: "3", SAMETAG_GLOBAL_GENERATION_CAP: "25", SAMETAG_CREDIT_FLOOR: " 50 " });
    expect([config.sessionGenerationCap, config.globalGenerationCap, config.creditFloor, config.unreadable]).toEqual([3, 25, 50, []]);
    const unset = readConfig({ SAMETAG_CREDIT_FLOOR: "" });
    expect([unset.sessionGenerationCap, unset.globalGenerationCap, unset.creditFloor, unset.unreadable]).toEqual([6, 40, 0, []]);
  });

  it.each(["50 credits", '"50"', "50.0", "5e1", "-4", "lots"])("spends nothing when a guard says %s, and names it in the log", (written) => {
    const names = ["SAMETAG_SESSION_GENERATION_CAP", "SAMETAG_GLOBAL_GENERATION_CAP", "SAMETAG_CREDIT_FLOOR"];
    const config = readConfig({ NODE_ENV: "test", ...Object.fromEntries(names.map((name) => [name, written])) });
    expect([config.sessionGenerationCap, config.globalGenerationCap]).toEqual([0, 0]);
    expect(config.creditFloor).toBeGreaterThanOrEqual(10_000);
    expect(config.unreadable).toEqual(names);
    const logs: unknown[] = [];
    createAppContext({ config, provider: null, deskTimers: false, log: (event, data) => logs.push([event, data]) });
    // The name of the setting, and never what is written there.
    expect(logs).toEqual(names.map((name) => ["setting-not-a-whole-number", { name }]));
  });

  it("treats blank settings as unset", () => {
    const config = readConfig({ CLOTHSY_API_KEY: "   ", SAMETAG_JUDGE_CODE: "" });
    expect(config.apiKey).toBeNull();
    expect(config.judgeCode).toBeNull();
    expect(config.resultHosts).toEqual(["*.fabricvton.com"]);
  });

  it("adds a host for pictures to Clothsy's own, for the server and for the browser", async () => {
    const more = "Pictures.example.net, *.cdn.example.org,";
    expect(readConfig({ SAMETAG_RESULT_HOSTS: more }).resultHosts).toEqual(["*.fabricvton.com", "pictures.example.net", "*.cdn.example.org"]);

    vi.stubEnv("SAMETAG_RESULT_HOSTS", more);
    vi.resetModules();
    try {
      const { default: next } = await import("../../next.config");
      const [everywhere] = await next.headers!();
      const policy = everywhere!.headers.find(({ key }) => key === "Content-Security-Policy")!.value;
      expect(policy).toContain("img-src 'self' blob: data: https://*.fabricvton.com https://pictures.example.net https://*.cdn.example.org;");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("matches result hosts exactly or by a leading wildcard", () => {
    const allowed = ["*.fabricvton.com", "cdn.example.org"];
    expect(isAllowedResultHost("api.clothsyai.fabricvton.com", allowed)).toBe(true);
    expect(isAllowedResultHost("API.ClothsyAI.FabricVTON.com", allowed)).toBe(true);
    expect(isAllowedResultHost("cdn.example.org", allowed)).toBe(true);
    expect(isAllowedResultHost("fabricvton.com", allowed)).toBe(false);
    expect(isAllowedResultHost("evilfabricvton.com", allowed)).toBe(false);
    expect(isAllowedResultHost("fabricvton.com.evil.example", allowed)).toBe(false);
    expect(isAllowedResultHost("x.cdn.example.org", allowed)).toBe(false);
  });
});

describe("rate limiter", () => {
  it("allows up to the limit in a window and says when to come back", () => {
    const clock = new Clock();
    const limiter = new RateLimiter({ now: clock.read });
    expect(limiter.take("k", 2, 60_000)).toEqual({ ok: true });
    clock.advance(10_000);
    expect(limiter.take("k", 2, 60_000)).toEqual({ ok: true });
    expect(limiter.take("k", 2, 60_000)).toEqual({ ok: false, retryAfterSeconds: 50 });
    expect(limiter.peek("k", 2, 60_000)).toEqual({ ok: false, retryAfterSeconds: 50 });
    expect(limiter.take("other", 2, 60_000)).toEqual({ ok: true });
    clock.advance(50_000);
    expect(limiter.take("k", 2, 60_000)).toEqual({ ok: true });
  });

  it("does not count a peek and stays bounded", () => {
    const clock = new Clock();
    const limiter = new RateLimiter({ now: clock.read, maxKeys: 10 });
    for (let index = 0; index < 5; index += 1) expect(limiter.peek("k", 1, 1000)).toEqual({ ok: true });
    for (let index = 0; index < 200; index += 1) limiter.take(`key-${index}`, 1, 1000);
    expect(limiter.take("key-199", 1, 1000).ok).toBe(false);
    expect(limiter.take("key-0", 1, 1000).ok).toBe(true); // long since evicted
  });
});

describe("session store", () => {
  it("expires idle and old sessions", () => {
    const clock = new Clock();
    const store = new SessionStore({ now: clock.read, idleMs: 1000, maxAgeMs: 5000 });
    const session = store.create();
    clock.advance(900);
    expect(store.get(session.id)).toBe(session);
    clock.advance(900);
    expect(store.get(session.id)).toBe(session);
    clock.advance(1001);
    expect(store.get(session.id)).toBeNull();

    const old = store.create();
    for (let index = 0; index < 6; index += 1) {
      clock.advance(900);
      store.get(old.id);
    }
    expect(store.get(old.id)).toBeNull();
    expect(store.get(null)).toBeNull();
    expect(store.get("made-up")).toBeNull();
  });

  it("is bounded and drops the quietest session first", () => {
    const clock = new Clock();
    const store = new SessionStore({ now: clock.read, maxSessions: 3 });
    const first = store.create();
    clock.advance(10);
    const second = store.create();
    clock.advance(10);
    const third = store.create();
    clock.advance(10);
    store.get(first.id); // first is now the most recently seen
    const fourth = store.create();
    expect(store.size).toBe(3);
    expect(store.get(second.id)).toBeNull();
    expect([first, third, fourth].every((session) => store.get(session.id) !== null)).toBe(true);
  });

  it("lets whoever never came back go before somebody who is using it", () => {
    const clock = new Clock();
    const store = new SessionStore({ now: clock.read, maxSessions: 3 });
    const visitor = store.create();
    clock.advance(10);
    store.get(visitor.id);
    clock.advance(60_000);
    // A crowd that throws its cookies away pushes out itself, not the visitor.
    for (let index = 0; index < 50; index += 1) {
      store.create();
      clock.advance(10);
    }
    expect(store.size).toBe(3);
    expect(store.get(visitor.id)).toBe(visitor);
  });

  it("says once that a visit is over, however it ended", () => {
    const clock = new Clock();
    const gone: string[] = [];
    const store = new SessionStore({ now: clock.read, idleMs: 1000, maxSessions: 2, onGone: (session) => gone.push(session.id) });
    const [first, second] = [store.create(), store.create()];
    store.destroy(first.id);
    store.destroy(first.id);
    clock.advance(1001);
    expect(store.get(second.id)).toBeNull();
    const [third] = [store.create(), store.create()];
    clock.advance(1);
    store.create();
    expect(gone).toEqual([first.id, second.id, third.id]);
  });

  it("keeps each session's maps small and ids unguessable", () => {
    const store = new SessionStore({ perSessionItems: 3 });
    const session = store.create();
    for (let index = 0; index < 10; index += 1) {
      session.images.set(`h${index}`, { where: "closet", sha: "one", providerId: `img_${index}`, expiresAt: 0, consentAt: 0, terms: "", ms: 0, used: false, refused: false, unanswered: new Map() });
    }
    store.bound(session);
    expect([...session.images.keys()]).toEqual(["h7", "h8", "h9"]);
    expect(session.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.create().id).not.toBe(session.id);
    store.destroy(session.id);
    expect(store.get(session.id)).toBeNull();
  });
});

describe("simulation provider", () => {
  const input = { personImageId: "", garmentImageId: "", title: "Camel wool overcoat", consent: true as const };

  async function prepared(options: { credits?: number; volunteer?: boolean } = {}) {
    const clock = new Clock();
    const volunteer = new Uint8Array([1, 2, 3]);
    const look = (title: string, person: string) => practiceLook(title, person === shaOf(volunteer));
    const provider = new SimulationProvider({ now: clock.read, delayMs: 3000, credits: options.credits ?? 5, look });
    const person = await provider.uploadImage(options.volunteer ? volunteer : new Uint8Array(10), "image/jpeg");
    const garment = await provider.uploadImage(new Uint8Array(10), "image/png");
    return { clock, provider, ids: { personImageId: person.id, garmentImageId: garment.id } };
  }

  /** Runs one try-on to its end and says which picture it gave. */
  async function picture(title: string, volunteer: boolean): Promise<string | null> {
    const { provider, ids, clock } = await prepared({ volunteer });
    const job = await provider.createTryOn({ ...input, ...ids, title }, "key-aaaaaaaa");
    clock.advance(3000);
    return (await provider.getTryOn(job.id)).resultUrl;
  }

  it("answers with this app's own pictures: one person for the volunteer, another one for everybody else", async () => {
    const worn = practice.garments.filter((garment) => garment.for === "adult");
    expect(worn.length).toBeGreaterThan(5);
    for (const garment of worn) {
      expect(await picture(garment.title, true)).toBe(garment.worn!.file);
      expect(await picture(garment.title, false)).toBe(garment.you!.file);
      expect(garment.you!.file).not.toBe(garment.worn!.file);
    }
  });

  it("shows a coat it has no render of on nobody, never another coat", async () => {
    expect(await picture("A coat somebody hung today", true)).toBe(practice.bare.file);
    expect(await picture("A coat somebody hung today", false)).toBe(practice.you.file);
    // Without a practice closet around it, it knows only the one person.
    const alone = new SimulationProvider({ delayMs: 0 });
    const [person, garment] = [await alone.uploadImage(new Uint8Array(10), "image/jpeg"), await alone.uploadImage(new Uint8Array(10), "image/png")];
    const job = await alone.createTryOn({ ...input, personImageId: person.id, garmentImageId: garment.id }, "key-aaaaaaaa");
    expect((await alone.getTryOn(job.id)).resultUrl).toBe(BARE_PICTURE);
    expect(BARE_PICTURE).toBe(practice.bare.file);
  });

  it("answers on the real rail as it does in the practice closet: the volunteer is one person, a visitor another", async () => {
    const clock = new Clock();
    const ctx = createAppContext({ config: { ...readConfig({ NODE_ENV: "test" }), simulationDelayMs: 1000 }, now: clock.read, deskTimers: false });
    const { provider, store } = ctx.closet;
    const [volunteer, visitor] = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])];
    const garment = await provider!.uploadImage(new Uint8Array(10), "image/png");
    const camel = practice.garments.find((one) => one.title === input.title)!;
    let n = 0;
    const seen = async (bytes: Uint8Array, title = input.title) => {
      const person = await provider!.uploadImage(bytes, "image/jpeg");
      const job = await provider!.createTryOn({ ...input, title, personImageId: person.id, garmentImageId: garment.id }, `key-aaaaaaa${(n += 1)}`);
      clock.advance(2000);
      return (await provider!.getTryOn(job.id)).resultUrl;
    };
    // Nobody has said yes to being the volunteer yet.
    expect(await seen(volunteer)).toBe(camel.you!.file);
    const photo = { sha: shaOf(volunteer), file: `${shaOf(volunteer)}.jpg`, type: "image/jpeg" as const, width: 3, height: 4, wall: ["#ffffff", "#ffffff"] as [string, string] };
    store.setModel({ photo, terms: TERMS_DATE, until: clock.now + 1e9 });
    expect(await seen(volunteer)).toBe(camel.worn!.file);
    expect(await seen(visitor)).toBe(camel.you!.file);
    // A coat of theirs that this app has no picture of is on nobody.
    expect(await seen(visitor, "A coat somebody hung today")).toBe(practice.you.file);
  });

  it("only ever names files that this app ships", () => {
    for (const file of [BARE_PICTURE, practice.you.file, practice.wrong.picture.file, ...practice.garments.flatMap((garment) => [garment.worn?.file, garment.you?.file])]) if (file) expect(isPracticePicture(file), file).toBe(true);
    for (const other of ["/closet/coats/camel-overcoat.webp", "/closet/worn/../../.env", "https://evil.example/closet/worn/bare.jpg", "/closet/worn/bare.jpg?x", "/closet/other/bare.jpg"]) expect(isPracticePicture(other), other).toBe(false);
  });

  it("gives back the same try-on for a repeated idempotency key and charges once", async () => {
    const { provider, ids, clock } = await prepared();
    const first = await provider.createTryOn({ ...input, ...ids }, "same-key-123");
    const again = await provider.createTryOn({ ...input, ...ids }, "same-key-123");
    expect(again.id).toBe(first.id);
    expect(await provider.getTryOn(first.id)).toMatchObject({ status: "pending", resultUrl: null });
    clock.advance(3000);
    expect((await provider.getTryOn(first.id)).status).toBe("success");
    await provider.getTryOn(first.id);
    expect((await provider.getAccount()).credits).toBe(4);
  });

  it("can fail, reject and run out of credits", async () => {
    const { provider, ids, clock } = await prepared({ credits: 1 });
    const failing = await provider.createTryOn({ ...input, ...ids, title: "Coat #fail" }, "key-fail-01");
    clock.advance(3000);
    expect(await provider.getTryOn(failing.id)).toMatchObject({ status: "failed", resultUrl: null });
    expect((await provider.getAccount()).credits).toBe(1); // a failed try-on costs nothing
    await expect(provider.createTryOn({ ...input, ...ids, title: "Coat #reject" }, "key-reject-1")).rejects.toMatchObject({ status: 422, code: "GARMENT_REJECTED" });

    const ok = await provider.createTryOn({ ...input, ...ids }, "key-ok-0001");
    clock.advance(3000);
    await provider.getTryOn(ok.id);
    await expect(provider.createTryOn({ ...input, ...ids }, "key-broke-01")).rejects.toMatchObject({ status: 402, code: "INSUFFICIENT_CREDITS" });
  });

  it("expires uploads after 24 hours and refuses unknown ids", async () => {
    const { provider, ids, clock } = await prepared();
    await expect(provider.createTryOn({ ...input, personImageId: "img_nope", garmentImageId: ids.garmentImageId }, "key-unknown1")).rejects.toMatchObject({ code: "INVALID_IMAGE_ID" });
    clock.advance(24 * 60 * 60 * 1000);
    await expect(provider.createTryOn({ ...input, ...ids }, "key-expired1")).rejects.toMatchObject({ status: 400, code: "INVALID_IMAGE_ID" });
    await expect(provider.getTryOn("missing")).rejects.toMatchObject({ status: 404 });
    await expect(provider.createTryOn({ ...input, ...ids, consent: false as unknown as true }, "key-consent1")).rejects.toMatchObject({ status: 403 });
  });
});
