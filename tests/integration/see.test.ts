import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createApi } from "@/lib/client/api";
import { newId } from "@/lib/client/id";
import { SeeItOnMe, type PickedPhoto } from "@/lib/client/see";
import { keepPicture } from "@/lib/server/closet/pictures";
import type { AppContext } from "@/lib/server/context";
import { ProviderError } from "@/lib/server/providers/types";
import { TERMS_DATE, type ClosetResponse } from "@/lib/shared/contract";

import { ScriptedProvider, Visitor, cm, fixture, makeHarness, uuid } from "../helpers/harness";

/**
 * From the tap to the picture, end to end, with nothing real behind it: the
 * page's own controller drives the real server code in memory, and a stand-in
 * plays Clothsy. Time is a counter, so ten minutes take microseconds.
 */

const picked = (url = "blob:me", bytes: Uint8Array = fixture("figure.jpg")): PickedPhoto => ({
  blob: new Blob([bytes as BlobPart], { type: "image/jpeg" }),
  url,
  width: 900,
  height: 1200,
  wall: ["#8fc0dc", "#8fc0dc"],
  notes: [],
});

/** Another photo of somebody, as far as anybody here can tell. */
const BETTER = fixture("coat.jpg");

/** Two coats, two photos. Hung straight in the closet: how a volunteer does it is tested elsewhere. */
const COATS = [
  { title: "Camel overcoat", bytes: fixture("coat.jpg") },
  { title: "Rust puffer", bytes: new Uint8Array(await sharp(fixture("coat.jpg")).modulate({ hue: 140 }).jpeg().toBuffer()) },
];

async function hang({ closet }: AppContext, coat: (typeof COATS)[number]): Promise<string> {
  const photo = await keepPicture(closet.pictures, coat.bytes);
  return closet.store.hang({ title: coat.title, color: "#aa8855", lengths: cm(84, 56, 108), photo, cut: null, no: null, asks: true })!.id;
}

interface Options {
  practice?: boolean;
  wrapFetch?: (inner: typeof fetch) => typeof fetch;
  loadPicture?: (url: string) => Promise<{ width: number; height: number }>;
}

async function setup(options: Options = {}) {
  const clothsy = new ScriptedProvider();
  const harness = makeHarness({ config: { mode: "live", apiKey: "k", creditFloor: 0 }, provider: clothsy });
  const [one, two] = [await hang(harness.ctx, COATS[0]!), await hang(harness.ctx, COATS[1]!)];
  const visitor = new Visitor(harness.ctx);
  const where = options.practice ? ("practice" as const) : ("closet" as const);
  // Looking at the rail comes first, as it does on the page.
  const rail = await visitor.get<ClosetResponse>(`/api/${where}/rail`);
  visitor.requests.length = 0;

  const shown: string[] = [];
  const released: string[] = [];
  /** What happens while the page waits, one entry per wait. */
  const meanwhile: Array<() => void> = [];
  let ids = 0;
  /** A page that was just loaded, in the same browser. */
  const load = (on: "closet" | "practice" = where) => new SeeItOnMe({
    api: createApi(on, options.wrapFetch ? options.wrapFetch(visitor.fetch) : visitor.fetch),
    now: harness.clock.read,
    sleep: async (ms, signal) => {
      if (signal.aborted) throw new Error("stopped");
      harness.clock.advance(ms);
      meanwhile.shift()?.();
      await Promise.resolve();
      if (signal.aborted) throw new Error("stopped");
    },
    newId: () => uuid((ids += 1)),
    random: () => 0.5,
    loadPicture:
      options.loadPicture ??
      (async (url) => {
        shown.push(url);
        return { width: 1500, height: 2000 };
      }),
    release: (url) => released.push(url),
  });
  const me = load();
  const look = (coat: string) => me.store.get().looks[coat];
  const posts = (path: string) => visitor.requests.filter((request) => request.method === "POST" && request.path === `/api/${where}${path}`).length;
  const holds = async () => (await visitor.get<ClosetResponse>(`/api/${where}/rail`)).tryOn.holds;
  return { ...harness, clothsy, visitor, rail, one, two, me, load, holds, look, posts, shown, released, meanwhile, state: me.store.get };
}

/** Somebody who picked a photo and agreed. */
async function ready(options: Options = {}) {
  const t = await setup(options);
  t.me.pick(picked());
  t.me.agree();
  return t;
}

const pending = (id: string) => ({ id, status: "pending" as const, resultUrl: null, message: null });
const link = (id: string) => `https://api.clothsyai.fabricvton.com/i/${id}`;

describe("one picture", () => {
  it("sends the photo, starts one try-on, waits, and shows the picture", async () => {
    const t = await ready();
    const tapped = t.clock.now;
    await t.me.see(t.one);

    expect(t.look(t.one)).toMatchObject({ phase: "ready", ai: true, picture: { url: link("tryon-1"), width: 1500, height: 2000 } });
    expect(t.shown).toEqual([link("tryon-1")]);
    // Timed from the tap to the picture, on the same clock.
    expect(t.look(t.one)).toMatchObject({ startedAt: tapped, ms: t.clock.now - tapped });
    expect([t.posts("/photo"), t.posts("/tryons")]).toEqual([1, 1]);
    expect(t.clothsy.uploads).toHaveLength(2); // the photo and the coat
    expect(t.clothsy.creates).toHaveLength(1);
    expect(t.me.busy).toBe(false);
  });

  it("adds its own time to the closet's numbers, and shows them", async () => {
    const t = await ready();
    await t.me.see(t.one);
    const { ms } = t.look(t.one) as { ms: number };
    expect(t.state().takes).toMatchObject({ count: 1, middleMs: ms, slowestMs: ms, missed: 0 });
    await t.me.see(t.two);
    expect(t.state().takes).toMatchObject({ count: 2 });
  });

  it("sends nothing before there is a photo, an agreement and a tap", async () => {
    const t = await setup();
    await t.me.see(t.one); // no photo
    t.me.agree(); // nothing to agree about yet
    expect(t.state().agreed).toBeNull();
    t.me.pick(picked());
    await t.me.see(t.one); // not agreed
    t.me.agree(); // agreed, but no coat asked for
    expect(t.state().agreed).toBe(TERMS_DATE);
    expect(t.visitor.requests).toEqual([]);
    expect(t.clothsy.uploads).toHaveLength(0);
    expect(t.state().looks).toEqual({});
  });

  it("makes one picture out of three taps", async () => {
    const t = await ready();
    await Promise.all([t.me.see(t.one), t.me.see(t.one), t.me.see(t.one)]);
    await t.me.see(t.one); // and one more when it is there
    expect(t.posts("/tryons")).toBe(1);
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("goes through the real steps, in order, and never past one that has not happened", async () => {
    const t = await ready();
    const steps: string[] = [];
    t.me.store.subscribe(() => {
      const look = t.look(t.one);
      const now = look?.phase === "working" ? look.step : (look?.phase ?? "");
      if (steps.at(-1) !== now) steps.push(now);
      if (now === "making") expect(t.clothsy.creates).toHaveLength(1);
    });
    await t.me.see(t.one);
    expect(steps).toEqual(["sending", "asking", "making", "landing", "ready"]);
  });

  it("never lets a child's coat near the try-on", async () => {
    const t = await ready();
    const small = await (await t.visitor.form("/api/closet/counter/small", "coat", { title: "Yellow puffer", color: null, lengths: { sleeveReach: 640_000, flatWidth: 440_000, backLength: null }, no: null, already: null, example: null }, fixture("coat.jpg"))).json();
    const { id } = (small as { said: { id: string } }).said;
    await t.me.see(id);
    expect(t.look(id)).toMatchObject({ phase: "error", error: { code: "ADULTS_ONLY", action: "none" } });
    expect(t.clothsy.creates).toHaveLength(0);
    expect(t.clothsy.uploads).toHaveLength(1); // the grown-up's own photo, and not the child's coat
  });
});

describe("the back of the tag", () => {
  it("lists what was really asked of Clothsy, and what was used again", async () => {
    const t = await ready();
    await t.me.see(t.one);
    const calls = () => (t.look(t.one)?.calls ?? []).map((call) => [call.endpoint, call.what, call.reused]);
    expect(calls()).toEqual([
      ["POST /images", "photo", false],
      ["POST /images", "piece", false],
      ["POST /tryons", "start", false],
      ["GET /tryons/{id}", "check", false],
    ]);
    await t.me.see(t.two);
    expect(t.look(t.two)?.calls.map((call) => [call.what, call.reused]).slice(0, 3)).toEqual([["photo", true], ["piece", false], ["start", false]]);
    expect(calls()).toHaveLength(4); // the first tag did not change
  });
});

describe("more coats, one photo", () => {
  it("always starts from the original photo, never from a result", async () => {
    const t = await ready();
    await t.me.see(t.one);
    await t.me.see(t.two);
    expect(t.clothsy.uploads).toHaveLength(3); // the person once, each coat once
    const [first, second] = t.clothsy.creates;
    expect(second!.input.personImageId).toBe(first!.input.personImageId);
    expect(second!.input.garmentImageId).not.toBe(first!.input.garmentImageId);
    expect(second!.key).not.toBe(first!.key);
    for (const { input } of t.clothsy.creates) {
      expect(input.consent).toBe(true);
      expect(JSON.stringify(input)).not.toMatch(/tryon-|\/i\//);
    }
    expect(first!.input.title).toBe("Camel overcoat");
  });

  it("sends the photo once when two are asked for together", async () => {
    const t = await ready();
    await Promise.all([t.me.see(t.one), t.me.see(t.two)]);
    expect([t.look(t.one)?.phase, t.look(t.two)?.phase]).toEqual(["ready", "ready"]);
    expect(t.posts("/photo")).toBe(1);
    expect(t.clothsy.creates).toHaveLength(2);
  });

  it("keeps the first picture when the second one fails", async () => {
    const t = await ready();
    await t.me.see(t.one);
    t.clothsy.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." });
    await t.me.see(t.two);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.look(t.two)).toMatchObject({ phase: "error", error: { code: "TRYON_FAILED", action: "again", detail: expect.stringContaining("credit has been returned") as string } });
    // Another go is a new request on purpose, so it gets a new key.
    t.clothsy.onGet = (id) => ({ id, status: "success", resultUrl: link(id), message: null });
    await t.me.see(t.two);
    expect(t.look(t.two)?.phase).toBe("ready");
    expect(new Set(t.clothsy.creates.map((create) => create.key)).size).toBe(3);
  });
});

describe("when the photo changes", () => {
  it("throws a late answer away and asks for a new agreement", async () => {
    const t = await ready();
    await t.me.see(t.one);
    t.meanwhile.push(() => t.me.pick(picked("blob:other")));
    await t.me.see(t.two);
    expect(t.state()).toMatchObject({ looks: {}, agreed: null, refused: false, photo: { url: "blob:other" } });
    expect(t.shown).toHaveLength(1);
    expect(t.released).toEqual(["blob:me"]);
    expect(t.me.busy).toBe(false);
  });

  it("does not blame the new photo for what was wrong with the old one", async () => {
    const t = await ready();
    t.clothsy.onCreate = () => {
      t.me.pick(picked("blob:other"));
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "Please use a clear photo of one adult person.");
    };
    await t.me.see(t.one);
    expect(t.state()).toMatchObject({ refused: false, looks: {}, photo: { url: "blob:other" } });
  });

  it("does not mistake an upload of the old photo for the new one", async () => {
    const t = await ready();
    const send = t.clothsy.onUpload;
    let first = true;
    t.clothsy.onUpload = async (index) => {
      if (first) {
        first = false;
        t.me.pick(picked("blob:other", fixture("coat.jpg")));
      }
      return send(index);
    };
    await t.me.see(t.one);
    expect(t.clothsy.creates).toHaveLength(0);
    t.me.agree();
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.posts("/photo")).toBe(2);
  });

  it("removes the photo from the page and the pictures from the server", async () => {
    const t = await ready();
    t.clothsy.onGet = pending;
    let job = "";
    let gone: Promise<boolean> | undefined;
    t.meanwhile.push(
      () => undefined,
      () => {
        job = t.look(t.one)?.job ?? "";
        gone = t.me.forget();
      },
    );
    await t.me.see(t.one);
    await gone;
    expect(job).not.toBe("");
    expect(t.state()).toMatchObject({ photo: null, agreed: null, looks: {}, takes: null });
    expect(t.released).toEqual(["blob:me"]);
    expect((await t.visitor.poll(job)).status).toBe(404);
    const asked = t.visitor.requests.length;
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(t.visitor.requests).toHaveLength(asked);
  });

  it("puts one coat back without touching the others", async () => {
    const t = await ready();
    await t.me.see(t.one);
    t.clothsy.onGet = pending;
    t.meanwhile.push(() => t.me.putBack(t.two));
    await t.me.see(t.two);
    expect(Object.keys(t.state().looks)).toEqual([t.one]);
    expect(t.state()).toMatchObject({ photo: { url: "blob:me" }, agreed: TERMS_DATE });
  });
});

describe("a phone that loses its connection, and a photo that is removed", () => {
  it("goes on waiting through a connection that was gone for half a minute", async () => {
    let lostUntil = 0;
    const t = await ready({ wrapFetch: (inner) => async (input, init) => {
      if (/tryons\/[^/]+$/.test(String(input)) && t.clock.now < lostUntil) throw new TypeError("offline");
      return inner(input, init);
    } });
    t.clothsy.onGet = pending;
    const tapped = t.clock.now;
    const going = t.me.see(t.one);
    t.meanwhile.push(() => { lostUntil = t.clock.now + 30_000; });
    setTimeout(() => { t.clothsy.onGet = (id) => ({ id, status: "success", resultUrl: link(id), message: null }); }, 30);
    await going;
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.clock.now - tapped).toBeGreaterThan(20_000);
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("sends nothing when nothing was ever sent, and says so", async () => {
    const t = await ready();
    const asked = t.visitor.requests.length;
    expect(await t.me.forget()).toBe(false);
    expect(t.visitor.requests).toHaveLength(asked);
  });

  it("knows that the first photo is still at the server when a second one was picked", async () => {
    const t = await ready();
    await t.me.see(t.one);
    const job = t.look(t.one)!.job!;
    t.me.pick(picked("blob:other"));
    expect(await t.me.forget()).toBe(true);
    expect((await t.visitor.poll(job)).status).toBe(404);
  });

  it("says when the server could not be reached, and does it on the second try", async () => {
    let down = true;
    const t = await ready({ wrapFetch: (inner) => async (input, init) => {
      if (String(input).endsWith("/api/closet/clear") && down) throw new TypeError("offline");
      return inner(input, init);
    } });
    await t.me.see(t.one);
    const job = t.look(t.one)!.job!;
    await expect(t.me.forget()).rejects.toThrow();
    expect((await t.visitor.poll(job)).status).toBe(200);
    down = false;
    expect(await t.me.forget()).toBe(true);
    expect((await t.visitor.poll(job)).status).toBe(404);
  });

  it("also removes what was sent before the page was loaded anew", async () => {
    const t = await ready();
    await t.me.see(t.one);
    const job = t.look(t.one)!.job!;
    const page = t.load();
    expect(await t.holds()).toBe(true);
    expect(await page.forget(await t.holds())).toBe(true);
    expect((await t.visitor.poll(job)).status).toBe(404);
    expect(await t.holds()).toBe(false);
    expect(await page.forget(await t.holds())).toBe(false);
  });

  it("goes on with the same picture when the page was loaded anew during the wait", async () => {
    const t = await ready();
    const tapped = t.clock.now;
    t.clothsy.onGet = (id) => ({ id, status: t.clock.now - tapped < 20_000 ? "pending" : "success", resultUrl: t.clock.now - tapped < 20_000 ? null : link(id), message: null });
    t.meanwhile.push(() => undefined, () => t.me.close());
    await t.me.see(t.one);
    expect(t.look(t.one)).toBeUndefined();
    const left = t.clock.now;
    expect(left - tapped).toBeLessThan(20_000);

    const page = t.load();
    page.pick(picked("blob:again"));
    page.agree();
    await page.see(t.one);
    const look = page.store.get().looks[t.one] as { phase: string; ms: number };
    expect(look.phase).toBe("ready");
    // It took as long as it took, and not only since the second tap.
    expect(look.ms).toBeGreaterThanOrEqual(20_000);
    expect(look.ms).toBeGreaterThan(t.clock.now - left);
    expect([t.clothsy.uploads.length, t.clothsy.creates.length]).toEqual([2, 1]);
  });

  it("does not lose sight of a second photo that is sent while the first one is being removed", async () => {
    let answer = () => {};
    let hold = true;
    const t = await ready({ wrapFetch: (inner) => async (input, init) => {
      const response = await inner(input, init);
      if (String(input).endsWith("/api/closet/clear") && hold) await new Promise<void>((resolve) => (answer = resolve));
      return response;
    } });
    await t.me.see(t.one);
    const removing = t.me.forget();
    t.me.pick(picked("blob:other"));
    t.me.agree();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await t.me.see(t.two);
    const job = t.look(t.two)!.job!;
    answer();
    expect(await removing).toBe(true);
    hold = false;
    expect((await t.visitor.poll(job)).status).toBe(200);
    expect(await t.me.forget()).toBe(true);
    expect((await t.visitor.poll(job)).status).toBe(404);
  });

  it("does not speak of Clothsy's copy when the photo was never passed on", async () => {
    const t = await ready();
    t.clothsy.credits = 0;
    t.clock.advance(31_000); // the balance is read again
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "INSUFFICIENT_CREDITS" } });
    expect(t.clothsy.uploads).toHaveLength(0);
    expect(await t.me.forget()).toBe(false);
  });
});

describe("when it takes long", () => {
  it("says so after two minutes, and asking again never starts another one", async () => {
    const t = await ready();
    t.clothsy.onGet = pending;
    const tapped = t.clock.now;
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("stalled");
    expect(t.clock.now - tapped).toBeGreaterThanOrEqual(120_000);
    expect(t.clock.now - tapped).toBeLessThan(130_000);

    t.clothsy.onGet = (id) => ({ id, status: "success", resultUrl: link(id), message: null });
    // Both the button for it and another tap on the coat go on with the same one.
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "ready", ms: t.clock.now - tapped });
    expect(t.clothsy.creates).toHaveLength(1);
    expect(new Set(t.clothsy.gets)).toEqual(new Set(["tryon-1"]));
  });

  it("stops asking after ten minutes, and the next tap goes on with the same picture", async () => {
    const t = await ready();
    t.clothsy.onGet = pending;
    const tapped = t.clock.now;
    await t.me.see(t.one);
    t.clock.advance(9 * 60_000);
    await t.me.askAgain(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "TIMEOUT", action: "retry" } });
    expect(t.state().looks[t.one]!.job).toBeNull();

    t.clothsy.onGet = (id) => ({ id, status: "success", resultUrl: link(id), message: null });
    await t.me.retry(t.one);
    // Still timed from the first tap, however long ago that was.
    expect(t.look(t.one)).toMatchObject({ phase: "ready", ms: t.clock.now - tapped });
    expect(t.clothsy.creates).toHaveLength(1);
    expect(t.state().takes).toMatchObject({ count: 1, missed: 0 });
  });

  it("waits in line while Clothsy asks us to slow down, and pays once", async () => {
    const t = await ready();
    t.clothsy.onCreate = (_input, _key, index) => {
      if (index === 1) throw new ProviderError(429, "RATE_LIMITED", "slow", 9);
      return pending("tryon-ok");
    };
    const steps = new Set<string>();
    t.me.store.subscribe(() => {
      const look = t.look(t.one);
      if (look?.phase === "working") steps.add(look.step);
    });
    const tapped = t.clock.now;
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(steps).toContain("queued");
    expect(steps).not.toContain("again");
    expect(t.clock.now - tapped).toBeGreaterThanOrEqual(9000);
    expect(t.clothsy.creates).toHaveLength(2);
    expect(t.clothsy.creates[0]!.key).toBe(t.clothsy.creates[1]!.key);
  });

  it("says so while Clothsy takes photos but no orders, and one tap goes on once it does again", async () => {
    const t = await ready();
    const make = t.clothsy.onCreate;
    t.clothsy.onCreate = () => {
      throw new ProviderError(503, "UNAVAILABLE", "Safety screening is unavailable.");
    };
    const steps: string[] = [];
    t.me.store.subscribe(() => {
      const look = t.look(t.one);
      const now = look?.phase === "working" ? look.step : (look?.phase ?? "");
      if (steps.at(-1) !== now) steps.push(now);
    });
    await t.me.see(t.one);
    expect(steps).toEqual(["sending", "asking", "again", "error"]);
    const said = t.look(t.one);
    expect(said).toMatchObject({ phase: "error", error: { code: "UNAVAILABLE", action: "retry", title: "Clothsy is not working right now" } });
    expect(new Set(t.clothsy.creates.map((create) => create.key)).size).toBe(1);

    t.clothsy.onCreate = make;
    await t.me.retry(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    // One photo sent, one key, one picture paid for.
    expect(t.clothsy.uploads.length).toBeLessThanOrEqual(2);
    expect(new Set(t.clothsy.creates.map((create) => create.key)).size).toBe(1);
  });

  it("slows down when this server asks it to, then carries on", async () => {
    let answers = 0;
    const t = await ready({
      wrapFetch: (inner) => async (input, init) => {
        if (String(input).includes("/tryons/") && (init?.method ?? "GET") === "GET" && (answers += 1) === 1) {
          return Response.json({ error: "Too many requests.", code: "RATE_LIMITED", retryAfterSeconds: 6 }, { status: 429 });
        }
        return inner(input, init);
      },
    });
    const tapped = t.clock.now;
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.clock.now - tapped).toBe(6000);
  });
});

describe("when something goes wrong", () => {
  it("repeats the same request after a lost answer, so one picture is made", async () => {
    const bodies: string[] = [];
    const t = await ready({
      wrapFetch: (inner) => async (input, init) => {
        const response = await inner(input, init);
        if (String(input).endsWith("/tryons") && bodies.push(String(init?.body)) === 1) throw new TypeError("connection reset");
        return response;
      },
    });
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toBe(bodies[1]);
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("orders a new one when Clothsy does not know the last one any more", async () => {
    const t = await ready();
    const known = t.clothsy.onGet;
    t.clothsy.onGet = (id, index) => {
      if (id === "tryon-1") throw new ProviderError(404, "NOT_FOUND", "gone");
      return known(id, index);
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "NOT_FOUND", action: "again" } });
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(new Set(t.clothsy.creates.map(({ key }) => key)).size).toBe(2);
    expect(t.posts("/photo")).toBe(1);
  });

  it("asks again before it believes that, because Clothsy may be a moment behind", async () => {
    const t = await ready();
    const known = t.clothsy.onGet;
    let behind = 2;
    t.clothsy.onGet = (id, index) => {
      if ((behind -= 1) >= 0) throw new ProviderError(404, "NOT_FOUND", "gone");
      return known(id, index);
    };
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("pays once when the order arrived, its answer did not, and the page was loaded anew", async () => {
    const t = await ready();
    const orders = new Map<string, string>();
    let losing = true;
    // As documented: the same key gives the same try-on.
    t.clothsy.onCreate = (_input, key) => {
      if (!orders.has(key)) orders.set(key, `tryon-${orders.size + 1}`);
      if (losing) throw new ProviderError(504, "NETWORK", "Could not reach the try-on service.");
      return pending(orders.get(key)!);
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { action: "retry" } });
    losing = false;

    const later = t.load();
    const phase = (coat: string) => later.store.get().looks[coat]?.phase;
    later.pick(picked("blob:again"));
    later.agree();
    await later.see(t.two);
    expect(phase(t.two)).toBe("ready");
    expect(orders.size).toBe(2);
    // The first order has failed meanwhile, and its credit came back. They hear of it, and then it is over.
    const known = t.clothsy.onGet;
    t.clothsy.onGet = (id, index) => (id === "tryon-1" ? { id, status: "failed", resultUrl: null, message: "It did not finish." } : known(id, index));
    await later.see(t.one);
    expect(later.store.get().looks[t.one]).toMatchObject({ phase: "error", error: { code: "TRYON_FAILED", action: "again" } });
    expect(orders.size).toBe(2);
    await later.see(t.one);
    expect(phase(t.one)).toBe("ready");
    expect(orders.size).toBe(3);
  });

  it("tries three times, and a later tap is still the same request", async () => {
    let down = true;
    const ids: string[] = [];
    const t = await ready({
      wrapFetch: (inner) => async (input, init) => {
        if (String(input).endsWith("/tryons")) {
          ids.push((JSON.parse(String(init?.body)) as { requestId: string }).requestId);
          if (down) throw new TypeError("offline");
        }
        return inner(input, init);
      },
    });
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "NETWORK", action: "retry" } });
    expect(ids).toHaveLength(3);
    down = false;
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(new Set(ids).size).toBe(1);
    expect(t.posts("/photo")).toBe(1);
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("does not wait a long time in silence", async () => {
    const t = await ready({
      wrapFetch: (inner) => async (input, init) =>
        String(input).endsWith("/photo") ? Response.json({ error: "Too many requests.", code: "RATE_LIMITED", retryAfterSeconds: 45 }, { status: 429, headers: { "Retry-After": "45" } }) : inner(input, init),
    });
    const tapped = t.clock.now;
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { action: "wait", retryAfterSeconds: 45, detail: "Try again in 45 seconds." } });
    expect(t.clock.now).toBe(tapped);
  });

  it("reads a gateway's own page as a server that is not there", async () => {
    const t = await ready({
      wrapFetch: (inner) => async (input, init) => (String(input).endsWith("/photo") ? new Response("<html>502</html>", { status: 502 }) : inner(input, init)),
    });
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "NETWORK", action: "retry" } });
  });

  it("stops when the credits are gone, and says the coat is still theirs", async () => {
    const t = await ready();
    t.clothsy.onCreate = () => {
      throw new ProviderError(402, "INSUFFICIENT_CREDITS", "No credits left.");
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "INSUFFICIENT_CREDITS", action: "none", detail: expect.stringContaining("still yours") as string } });
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("never sends a refused photo again, for any coat, until there is another one", async () => {
    const t = await ready();
    t.clothsy.onCreate = () => {
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "Please use a clear photo of one adult person.");
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "PERSON_PHOTO_REJECTED", action: "new-photo" } });
    expect(t.state()).toMatchObject({ refused: true, agreed: null });
    const sent = t.visitor.requests.length;
    t.me.agree();
    await t.me.retry(t.one);
    await t.me.see(t.one);
    await t.me.see(t.two);
    expect(t.visitor.requests).toHaveLength(sent);

    t.clothsy.onCreate = () => pending("tryon-ok");
    t.me.pick(picked("blob:better", BETTER));
    t.me.agree();
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
  });

  it("does not send a refused photo again on a page that was loaded anew either, until it was removed", async () => {
    const t = await ready();
    const make = t.clothsy.onCreate;
    t.clothsy.onCreate = () => {
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "Please use a clear photo of one adult person.");
    };
    await t.me.see(t.one);
    t.clothsy.onCreate = make;
    const sent = [t.clothsy.uploads.length, t.clothsy.creates.length];

    const later = t.load();
    later.pick(picked("blob:the-same"));
    later.agree();
    await later.see(t.two);
    expect(later.store.get()).toMatchObject({ refused: true, looks: { [t.two]: { phase: "error", error: { code: "PERSON_PHOTO_REJECTED" } } } });
    expect([t.clothsy.uploads.length, t.clothsy.creates.length]).toEqual(sent);
    // Clothsy has it all the same, so the way to have it removed stays.
    expect(await t.holds()).toBe(true);

    expect(await later.forget(true)).toBe(true);
    expect(await t.holds()).toBe(false);
    later.pick(picked("blob:the-same"));
    later.agree();
    await later.see(t.two);
    expect(later.store.get().looks[t.two]?.phase).toBe("ready");
  });

  it("keeps the photo when Clothsy does not say which of the two it could not use, and never sends the same two again", async () => {
    const t = await ready();
    t.clothsy.onCreate = (input, _key, index) => {
      if (input.title === "Camel overcoat") throw new ProviderError(422, "IMAGE_REJECTED", "An image can't be used for a try-on.");
      return pending(`tryon-${index}`);
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "IMAGE_REJECTED", action: "new-photo", detail: expect.stringContaining("or another coat") as string } });
    expect(t.state()).toMatchObject({ refused: false, agreed: TERMS_DATE });
    const asked = t.visitor.requests.length;
    await t.me.see(t.one);
    expect(t.visitor.requests).toHaveLength(asked);

    await t.me.see(t.two);
    expect(t.look(t.two)?.phase).toBe("ready");
    expect(t.posts("/photo")).toBe(1);
    t.me.pick(picked("blob:better", BETTER));
    t.me.agree();
    t.clothsy.onCreate = (_input, _key, index) => pending(`tryon-${index}`);
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
  });

  it("leaves the other coats alone when one coat's photo is refused", async () => {
    const t = await ready();
    t.clothsy.onCreate = (input, _key, index) => {
      if (input.title === "Camel overcoat") throw new ProviderError(422, "GARMENT_REJECTED", "Please use a clear product photo.");
      return pending(`tryon-${index}`);
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "GARMENT_REJECTED", action: "other-coat" } });
    expect(t.state()).toMatchObject({ refused: false, agreed: TERMS_DATE });
    await t.me.see(t.two);
    expect(t.look(t.two)?.phase).toBe("ready");
  });

  it("sends nobody's photo for a coat that Clothsy has refused, and still puts them in the next one", async () => {
    const t = await setup();
    t.clothsy.onCreate = (input, _key, index) => {
      if (input.title === "Camel overcoat") throw new ProviderError(422, "GARMENT_REJECTED", "Please use a clear product photo.");
      return pending(`tryon-${index}`);
    };
    const first = new Visitor(t.ctx);
    expect((await first.see(await first.uploadOk(BETTER), t.one, 90)).status).toBe(422);

    // Somebody else, later. Their page cannot know. They tap this coat and, without waiting, the next one.
    const uploads = t.clothsy.uploads.length;
    t.me.pick(picked());
    t.me.agree();
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "GARMENT_REJECTED", action: "other-coat" } });
    expect(t.clothsy.uploads).toHaveLength(uploads);
    expect(await t.me.forget(false)).toBe(false);

    t.me.pick(picked());
    t.me.agree();
    await Promise.all([t.me.see(t.one), t.me.see(t.two)]);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "GARMENT_REJECTED" } });
    expect(t.look(t.two)?.phase).toBe("ready");
    // The photo, once, and the coat it is for.
    expect(t.clothsy.uploads).toHaveLength(uploads + 2);
  });

  it("asks again before it sends a photo that Clothsy has let go of", async () => {
    const t = await ready();
    t.clothsy.onCreate = (_input, _key, index) => {
      if (index === 1) throw new ProviderError(400, "INVALID_IMAGE_ID", "expired");
      return pending("tryon-ok");
    };
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "INVALID_IMAGE_ID", action: "agree" } });
    expect(t.state()).toMatchObject({ agreed: null, photo: { url: "blob:me" } });
    await t.me.see(t.one); // not without an answer
    expect(t.posts("/photo")).toBe(1);

    t.me.agree();
    await t.me.see(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.posts("/photo")).toBe(2);
    expect(t.clothsy.creates[0]!.key).not.toBe(t.clothsy.creates[1]!.key);
  });

  it("sends the photo once more when a day has passed", async () => {
    const t = await ready();
    await t.me.see(t.one);
    t.clock.advance(25 * 60 * 60 * 1000);
    t.clothsy.onUpload = (index) => ({ id: `img_${index}`, expiresAt: new Date(t.clock.now + 24 * 60 * 60 * 1000).toISOString() });
    await t.me.see(t.two);
    expect(t.look(t.two)?.phase).toBe("ready");
    expect(t.posts("/photo")).toBe(2);
  });

  it("loads a finished picture again without making it again", async () => {
    let tries = 0;
    const t = await ready({
      loadPicture: async () => {
        if ((tries += 1) === 1) throw new Error("decode failed");
        return { width: 1500, height: 2000 };
      },
    });
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "RESULT_LOAD_FAILED", action: "retry" } });
    await t.me.retry(t.one);
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("does not show a picture from anywhere but Clothsy", async () => {
    const t = await ready();
    t.clothsy.onGet = (id) => ({ id, status: "success", resultUrl: "https://cdn.unknown.example/x.jpg", message: null });
    await t.me.see(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "RESULT_BLOCKED", action: "retry" } });
    expect(t.shown).toEqual([]);
    // Neither another tap nor the button orders it a second time.
    await t.me.see(t.one);
    await t.me.retry(t.one);
    expect(t.look(t.one)).toMatchObject({ phase: "error", error: { code: "RESULT_BLOCKED" } });
    expect(t.clothsy.creates).toHaveLength(1);
  });

  it("gives every tap an id of its own, also on a page without https", async () => {
    const random = crypto.randomUUID;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      const ids = Array.from({ length: 200 }, newId);
      for (const id of ids) expect(z.uuid().safeParse(id).success).toBe(true);
      expect(new Set(ids).size).toBe(200);
    } finally {
      Object.defineProperty(crypto, "randomUUID", { value: random, configurable: true });
    }
  });
});

describe("whoever stands in for the visitor in the practice closet", () => {
  it("is timed from the tap, not from when its photo had come", async () => {
    const t = await setup({ practice: true });
    const tapped = t.clock.now;
    let during: unknown;
    await t.me.pretend(t.rail.coats[0]!.id, async () => {
      during = t.look(t.rail.coats[0]!.id);
      t.clock.advance(900);
      return picked("blob:stand-in");
    });
    expect(during).toMatchObject({ phase: "working", step: "fetching", startedAt: tapped });
    const look = t.look(t.rail.coats[0]!.id);
    expect(look).toMatchObject({ phase: "ready", startedAt: tapped, ms: t.clock.now - tapped });
    expect((look as { ms: number }).ms).toBeGreaterThan(900);
  });

  it("comes once for two coats, and each has its own clock", async () => {
    const t = await setup({ practice: true });
    const [one, two] = [t.rail.coats[0]!.id, t.rail.coats[1]!.id];
    let fetched = 0;
    let come = () => {};
    const standIn = () => {
      fetched += 1;
      return new Promise<PickedPhoto>((resolve) => (come = () => resolve(picked("blob:stand-in"))));
    };
    const first = t.me.pretend(one, standIn);
    t.clock.advance(300);
    const second = t.me.pretend(two, standIn);
    const twice = t.me.pretend(two, standIn);
    t.clock.advance(300);
    come();
    await Promise.all([first, second, twice]);
    expect(fetched).toBe(1);
    expect([t.posts("/photo"), t.posts("/tryons")]).toEqual([1, 2]);
    const [a, b] = [t.look(one), t.look(two)];
    expect([a?.phase, b?.phase]).toEqual(["ready", "ready"]);
    expect(b!.startedAt - a!.startedAt).toBe(300);
  });

  it("is let go of when nobody waits for it any more, and nothing is sent", async () => {
    const t = await setup({ practice: true });
    let come = () => {};
    const waiting = t.me.pretend(t.rail.coats[0]!.id, () => new Promise((resolve) => (come = () => resolve(picked("blob:stand-in")))));
    t.me.close();
    come();
    await waiting;
    expect(t.released).toEqual(["blob:stand-in"]);
    expect(t.state()).toMatchObject({ photo: null, looks: {} });
    expect(t.posts("/photo")).toBe(0);
  });

  it("can be asked for again when it could not come", async () => {
    const t = await setup({ practice: true });
    const coat = t.rail.coats[0]!.id;
    await expect(t.me.pretend(coat, () => Promise.reject(new Error("no connection")))).rejects.toThrow("no connection");
    expect(t.state().looks).toEqual({});
    await t.me.pretend(coat, async () => picked("blob:stand-in"));
    expect(t.look(coat)?.phase).toBe("ready");
  });
});

describe("the practice closet", () => {
  it("comes back by itself when the server has forgotten it, and is never asked whether it agrees", async () => {
    const t = await setup({ practice: true });
    const [one, two] = [t.rail.coats[0]!.id, t.rail.coats[1]!.id];
    let fetched = 0;
    const standIn = async () => picked(`blob:stand-in-${(fetched += 1)}`);
    await t.me.pretend(one, standIn);
    // The server let go of everything: it was started again, or they removed their own photo in the real closet.
    await t.visitor.post("/api/closet/clear", {});
    await t.me.pretend(two, standIn);
    expect(t.look(two)?.phase).toBe("ready");
    expect(t.state().agreed).toBe(TERMS_DATE);
    expect(fetched).toBe(1);
  });

  it("works at the first tap after it was started again, on a page that was loaded anew", async () => {
    const t = await setup({ practice: true });
    const coat = t.rail.coats[0]!.id;
    await t.me.pretend(coat, async () => picked());
    await t.visitor.act({ act: "start-again" }, "practice");
    t.visitor.requests.length = 0;
    const page = t.load();
    await page.pretend(coat, async () => picked());
    expect(page.store.get().looks[coat]?.phase).toBe("ready");
    // Without an answer in between that says no.
    expect([t.posts("/photo"), t.posts("/tryons")]).toEqual([1, 1]);
  });

  it("removes its own picture, and leaves a real one alone that is being made meanwhile", async () => {
    const t = await ready();
    const making = t.me.see(t.one);
    const practice = t.load("practice");
    const coat = (await t.visitor.get<ClosetResponse>("/api/practice/rail")).coats[0]!.id;
    await practice.pretend(coat, async () => picked("blob:stand-in", fixture("figure-wide.jpg")));
    const first = practice.store.get().looks[coat]!;
    expect(first.phase).toBe("ready");
    expect(await practice.forget()).toBe(true);
    expect(practice.store.get()).toMatchObject({ photo: null, looks: {} });
    // The server has forgotten it as well, so the next one is made from the start.
    expect((await t.visitor.fetch(`/api/practice/tryons/${first.job}`)).status).toBe(404);
    await practice.pretend(coat, async () => picked("blob:stand-in", fixture("figure-wide.jpg")));
    const second = practice.store.get().looks[coat]!;
    expect(second.phase).toBe("ready");
    expect(second.job).not.toBe(first.job);
    await making;
    expect(t.look(t.one)?.phase).toBe("ready");
    expect(await t.holds()).toBe(true);
    await t.me.see(t.two);
    expect(t.look(t.two)?.phase).toBe("ready");
    // One photo and two coats, and two pictures.
    expect([t.clothsy.uploads.length, t.clothsy.creates.length]).toEqual([3, 2]);
  });

  it("goes through the same steps, asks no AI, and says so", async () => {
    const t = await ready({ practice: true });
    const coat = t.rail.coats[0]!.id;
    await t.me.see(coat);
    expect(t.look(coat)).toMatchObject({ phase: "ready", ai: false });
    expect(t.clothsy.uploads).toHaveLength(0);
    expect(t.clothsy.creates).toHaveLength(0);
    expect(t.state().takes).toBeNull(); // a simulation is never counted
  });
});
