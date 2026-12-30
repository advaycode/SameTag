import { describe, expect, it, vi } from "vitest";

import { Budget } from "@/lib/server/budget";
import { MemoryPictures, shaOf } from "@/lib/server/closet/disk";
import { keepPicture, pictureSource } from "@/lib/server/closet/pictures";
import { RailRun, tryOnKey } from "@/lib/server/closet/run";
import { ClosetStore, type ClosetState, type Photo } from "@/lib/server/closet/store";
import { DESK_LIMITS, Desk } from "@/lib/server/desk";
import { SimulationProvider } from "@/lib/server/providers/simulation";
import { ProviderError, type TryOnProvider } from "@/lib/server/providers/types";
import { Uploads } from "@/lib/server/uploads";
import { TERMS_DATE } from "@/lib/shared/contract";

import { Clock, ScriptedProvider, cm, fixture, labelled } from "../helpers/harness";

const DAY = 24 * 60 * 60 * 1000;

/** A closet with coats and a volunteer, and an engine the test decides about. */
async function setup(coats: number, options: { takes?: number; requireLabel?: boolean; cap?: number; floor?: number } = {}) {
  const clock = new Clock();
  const provider = new ScriptedProvider();
  const takes = options.takes ?? 20_000;
  const begun = new Map<string, number>();
  const answered = new Set<string>();
  provider.credits = 20;
  provider.onUpload = (index) => ({ id: `img_${index}`, expiresAt: new Date(clock.now + DAY).toISOString() });
  provider.onCreate = (_input, _key, index) => {
    begun.set(`tryon-${index}`, clock.now);
    return { id: `tryon-${index}`, status: "pending", resultUrl: null, message: null };
  };
  provider.onGet = (id) => {
    if (clock.now - (begun.get(id) ?? 0) < takes) return { id, status: "pending", resultUrl: null, message: null };
    // A credit goes when a picture succeeds, once.
    if (!answered.has(id)) provider.credits -= 1;
    answered.add(id);
    return { id, status: "success", resultUrl: `https://api.clothsyai.fabricvton.com/i/${id}`, message: null };
  };

  const pictures = new MemoryPictures();
  let saved: ClosetState | null = null;
  const logs: string[] = [];
  const details: unknown[] = [];
  /** A process: everything but the disk and the pictures is new. */
  const boot = ({ provider: asked = provider }: { provider?: TryOnProvider | null } = {}) => {
    const store = new ClosetStore({ now: clock.read, disk: { load: () => saved, save: (state) => (saved = structuredClone(state)) }, onDropped: (shas) => pictures.remove(shas) });
    const budget = new Budget({ provider: asked, now: clock.read, cap: options.cap ?? 1000, floor: options.floor ?? 0 });
    const uploads = new Uploads({ now: clock.read });
    const desk = new Desk({ provider: asked, uploads, budget, now: clock.read, log: () => undefined, timers: false });
    const run = new RailRun({ store, pictures, provider: asked, desk, uploads, budget, now: clock.read, log: (event, data) => (logs.push(event), details.push(data)), requireLabel: options.requireLabel ?? true });
    return { store, desk, run, budget };
  };
  const first = boot();
  const ids: string[] = [];
  for (let n = 0; n < coats; n += 1) {
    clock.advance(1000);
    const photo: Photo = { sha: pictures.put(new Uint8Array([...fixture("coat.jpg"), n]), "image/jpeg"), file: null, type: "image/jpeg", width: 900, height: 1200, wall: ["#ffffff", "#ffffff"] };
    ids.push(first.store.hang({ title: `Coat ${n + 1}`, color: "#334455", lengths: cm(84, 56, 108), photo, cut: null, no: null, asks: true })!.id);
  }
  const person = (await keepPicture(pictures, fixture("figure.jpg")))!;
  first.store.setModel({ photo: person, terms: TERMS_DATE, until: clock.now + 90 * DAY });

  /** Let time pass until the run is over, or until `stop` says so. */
  const dress = async (on = first, stop: () => boolean = () => false, limit = 15 * 60_000) => {
    for (let passed = 0; on.run.busy && !stop() && passed < limit; ) {
      await on.desk.tick();
      await new Promise((resolve) => setImmediate(resolve));
      // Reading a finished picture takes real time, not the test's.
      if (on.run.view()?.items.some((item) => item.state === "saving")) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        continue;
      }
      clock.advance(500);
      passed += 500;
    }
  };
  return { clock, provider, pictures, logs, details, boot, dress, ids, person, ...first };
}

const states = (run: RailRun) => run.view()!.items.map((item) => item.state);
const messages = (run: RailRun) => run.view()!.items.map((item) => item.message);

describe("dressing the rail", () => {
  it("dresses twelve coats: one first, then the rest, one volunteer photo sent once", async () => {
    const t = await setup(12);
    expect(t.run.start(null)).toBe("started");
    expect(t.run.start(null)).toBe("busy");
    await t.dress(t, () => t.provider.creates.length > 0 && t.provider.gets.length > 0);
    // Nothing else was asked for until one picture of this volunteer worked.
    expect(t.provider.creates).toHaveLength(1);

    await t.dress(t, () => t.provider.creates.length > 1);
    expect(states(t.run).filter((state) => state === "making").length + 1).toBe(DESK_LIMITS.railStarts);
    expect(states(t.run).filter((state) => state === "waiting")).toHaveLength(12 - DESK_LIMITS.railStarts);

    await t.dress();
    expect(states(t.run)).toEqual(Array.from({ length: 12 }, () => "done"));
    expect(t.run.view()).toMatchObject({ creditsBefore: 20, creditsAfter: 8 });
    expect(t.provider.creates).toHaveLength(12);
    // 12 coats and one photo of the volunteer.
    expect(t.provider.uploads).toHaveLength(13);
    expect(new Set(t.provider.creates.map((create) => create.input.personImageId)).size).toBe(1);
    // In the order they were hung.
    expect(t.run.view()!.items.map((item) => item.title)).toEqual(Array.from({ length: 12 }, (_, n) => `Coat ${n + 1}`));
    expect(t.run.start(null)).toBe("nothing");
  });

  it("shows what the film shows: seven being made, four waiting, and whoever taps now goes first", async () => {
    const t = await setup(12);
    const began = t.clock.now;
    const count = (state: string) => states(t.run).filter((one) => one === state).length;
    t.run.start(null);
    await t.dress(t, () => count("making") === DESK_LIMITS.railStarts - 1);
    expect([count("done"), count("making"), count("waiting")]).toEqual([1, 7, 4]);

    const piece = t.store.piece(t.ids[0]!)!;
    const visitor = t.desk.submit({ lane: "visitor", idempotencyKey: "somebody-on-a-phone", person: { imageId: "img_visitor" }, garment: pictureSource(t.pictures, piece.photo!), title: piece.title });
    await t.dress(t, () => visitor.phase === "done");
    expect(visitor.phase).toBe("done");
    expect(count("waiting")).toBe(4);
    // The next coat has to wait until a minute after the first one.
    expect(t.clock.now - began).toBeLessThan(60_000);

    await t.dress();
    expect(count("done")).toBe(12);
    // Twenty seconds each: a little under two minutes for all of them.
    expect(t.run.view()!.elapsedMs / 1000).toBeGreaterThan(95);
    expect(t.run.view()!.elapsedMs / 1000).toBeLessThan(115);
  });

  it("keeps every byte of what came back, and nobody sees it until it was checked", async () => {
    const t = await setup(1);
    t.run.start(null);
    await t.dress();
    const { worn } = t.store.piece(t.ids[0]!)!;
    const sent = labelled("https://api.clothsyai.fabricvton.com/i/tryon-1");
    expect(worn).toMatchObject({ by: "live", model: t.person.sha, verdict: null });
    expect(worn!.picture.sha).toBe(shaOf(sent));
    expect(Buffer.from(t.pictures.get(worn!.picture.sha)!.bytes).equals(Buffer.from(sent))).toBe(true);
    expect(worn!.calls.map((call) => call.endpoint).slice(0, 3)).toEqual(["POST /images", "POST /images", "POST /tryons"]);
    expect(worn!.ms).toBeGreaterThanOrEqual(20_000);
  });

  it("does not try twelve coats on a photo that does not work", async () => {
    const t = await setup(12);
    t.provider.onCreate = () => {
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "one adult please");
    };
    t.run.start(null);
    await t.dress();
    expect(t.provider.creates).toHaveLength(1);
    expect(states(t.run)).toEqual(["failed", ...Array.from({ length: 11 }, () => "stopped")]);
    expect(t.run.view()!.items[1]!.message).toContain("volunteer's photo");
  });

  it("skips a coat whose picture is refused and carries on with the next", async () => {
    const t = await setup(3);
    const make = t.provider.onCreate;
    t.provider.onCreate = (input, key, index) => {
      if (input.title === "Coat 1") throw new ProviderError(422, "GARMENT_REJECTED", "no");
      return make(input, key, index);
    };
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["failed", "done", "done"]);
    expect(t.run.view()!.items[0]!.message).toContain("photo of the coat");

    // It is not offered again. Picked on purpose, it says the same again, and nothing is sent.
    expect(t.run.missing()).toEqual([]);
    expect(t.run.start(null)).toBe("nothing");
    const asked = t.provider.creates.length;
    expect(t.run.start([t.ids[0]!])).toBe("started");
    await t.dress();
    expect(messages(t.run)).toEqual(["Clothsy could not use this photo of the coat. Take the coat off the rail and hang it again with another photo."]);
    expect(t.provider.creates).toHaveLength(asked);
  });

  it("stops after three that did not work before one ever did", async () => {
    const t = await setup(6);
    t.provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." });
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["failed", "failed", "failed", "stopped", "stopped", "stopped"]);
    expect(t.run.view()!.items[0]!.message).toContain("credit has been returned");
    expect(t.provider.creates).toHaveLength(3);
  });

  it("refuses a picture without Clothsy's AI label, and stops asking for more", async () => {
    const t = await setup(4);
    t.provider.onFetch = () => fixture("figure.jpg");
    t.run.start(null);
    await t.dress();
    expect(t.provider.creates).toHaveLength(1);
    expect(states(t.run)).toEqual(["failed", "stopped", "stopped", "stopped"]);
    expect(t.run.view()!.items[0]!.message).toContain("AI label");
    expect(t.store.piece(t.ids[0]!)!.worn).toBeNull();
  });

  it.each([
    ["came without the AI label", (t: Awaited<ReturnType<typeof setup>>) => (t.provider.onFetch = () => fixture("figure.jpg")), "The first one did not work, so this one was not sent."],
    [
      "came from a host nobody knows",
      (t: Awaited<ReturnType<typeof setup>>) =>
        (t.provider.onFetch = () => {
          throw new ProviderError(400, "RESULT_BLOCKED", "no");
        }),
      "The first one did not work, so this one was not sent.",
    ],
    [
      "could not be asked about, because the key was changed",
      (t: Awaited<ReturnType<typeof setup>>) =>
        (t.provider.onGet = () => {
          throw new ProviderError(401, "INVALID_API_KEY", "no");
        }),
      "Clothsy did not accept this server's key.",
    ],
  ])("does not say of the coats in line that they are free, when the first one %s", async (_name, spoil, line) => {
    const t = await setup(4);
    spoil(t);
    t.run.start(null);
    await t.dress();
    expect(t.provider.creates).toHaveLength(1);
    expect(messages(t.run)[0]).toMatch(/at no cost|costs nothing|not paid for twice/);
    // Nothing was ordered for these, so dressing them is three new try-ons.
    expect(messages(t.run).slice(1)).toEqual([line, line, line]);
  });

  it("stops when the credits run out, without another request", async () => {
    const t = await setup(12);
    const make = t.provider.onCreate;
    t.provider.onCreate = (input, key, index) => {
      if (index > 5) throw new ProviderError(402, "INSUFFICIENT_CREDITS", "no credits");
      return make(input, key, index);
    };
    t.run.start(null);
    await t.dress();
    const counted = states(t.run);
    expect(counted.filter((state) => state === "done")).toHaveLength(5);
    expect(counted.filter((state) => state === "waiting" || state === "making")).toHaveLength(0);
    expect(t.run.view()!.items.some((item) => item.message === "No Clothsy credits are left.")).toBe(true);
    // The ones that were still in line were never sent.
    expect(t.provider.creates.length).toBeLessThanOrEqual(1 + DESK_LIMITS.railStarts);
  });
});

describe("paying once", () => {
  it("picks a run up after a restart: started pictures are collected, not bought again", async () => {
    const t = await setup(5);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 5);
    expect(t.provider.creates).toHaveLength(5);
    // The process dies in the middle. A new one reads the same disk.
    const again = t.boot();
    again.run.resume();
    expect(again.run.busy).toBe(true);
    await t.dress(again);
    expect(states(again.run)).toEqual(Array.from({ length: 5 }, () => "done"));
    expect(t.provider.creates).toHaveLength(5);
    expect(again.store.pieces("adult").every((piece) => piece.worn !== null)).toBe(true);
  });

  it("asks with the same key until there is a final answer, and with a new one after it", async () => {
    const t = await setup(1);
    const piece = () => t.store.piece(t.ids[0]!)!;
    const before = tryOnKey(t.person.sha, piece());
    // The picture is ready, but fetching it fails: that is not a new try-on.
    t.provider.onFetch = () => {
      throw new ProviderError(503, "RESULT_UNAVAILABLE", "busy");
    };
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["failed"]);
    expect(t.run.view()!.items[0]!.message).toContain("costs nothing");
    expect(tryOnKey(t.person.sha, piece())).toBe(before);

    t.provider.onFetch = (url) => labelled(url);
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    expect(new Set(t.provider.creates.map((create) => create.key))).toEqual(new Set([before]));

    // Asked for again on purpose, after a "not true": a new picture, a new key.
    t.store.judge(t.ids[0]!, false, "collar");
    expect(tryOnKey(t.person.sha, piece())).not.toBe(before);
    expect(t.run.start([t.ids[0]!])).toBe("started");
    await t.dress();
    expect(new Set(t.provider.creates.map((create) => create.key)).size).toBe(2);
    expect(piece().worn!.verdict).toBeNull();
  });

  it.each([
    ["at this server's limit", { cap: 1 }],
    ["at the reserve", { floor: 19 }],
  ])("collects a late picture %s, because it is no new start", async (_name, limits) => {
    const t = await setup(1, { takes: 11 * 60_000, ...limits });
    t.run.start(null);
    await t.dress();
    expect(messages(t.run)[0]).toContain("Not ready after ten minutes.");
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    // Asked about, not ordered again.
    expect(t.provider.creates).toHaveLength(1);
    expect(t.provider.credits).toBe(19);
    // The seconds of the collecting are not the seconds of the picture.
    expect(t.store.piece(t.ids[0]!)!.worn!.ms).toBeNull();
  });
});

describe("a new key only when Clothsy is finished with the old one", () => {
  const key = (t: Awaited<ReturnType<typeof setup>>) => tryOnKey(t.person.sha, t.store.piece(t.ids[0]!)!);
  const message = (t: Awaited<ReturnType<typeof setup>>) => t.run.view()!.items[0]!.message!;

  it("says the credit came back only when Clothsy says that the picture failed", async () => {
    const t = await setup(1);
    const before = key(t);
    t.provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: null });
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe("Clothsy did not finish this one. The credit came back. Making it again is a new try-on.");
    expect(key(t)).not.toBe(before);
  });

  it.each([
    ["That try-on did not finish. Your credit has been returned.", "That try-on did not finish. Your credit has been returned. Making it again is a new try-on."],
    [" Nobody was found in the photo ", "Nobody was found in the photo. Making it again is a new try-on."],
  ])("passes on what Clothsy says about it, and what the next press is: %s", async (said, shown) => {
    const t = await setup(1);
    t.provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: said });
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe(shown);
  });

  it.each([
    ["a key that was changed", 401, "INVALID_API_KEY", "Clothsy did not accept this server's key."],
    ["an answer nobody can read", 418, "ODD", "Clothsy did not answer about this one."],
  ])("collects the same picture later after %s", async (_name, status, code, why) => {
    const t = await setup(1);
    const before = key(t);
    const read = t.provider.onGet;
    t.provider.onGet = () => {
      throw new ProviderError(status, code, "no");
    };
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe(`${why} Make the pictures again to collect it. It is not paid for twice.`);
    expect(message(t)).not.toContain("came back");
    expect(key(t)).toBe(before);

    t.provider.onGet = read;
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    expect(new Set(t.provider.creates.map((create) => create.key))).toEqual(new Set([before]));
  });

  it("collects a picture that took longer than ten minutes, with the same key", async () => {
    const t = await setup(1, { takes: 11 * 60_000 });
    const before = key(t);
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe("Not ready after ten minutes. Make the pictures again to collect it. It is not paid for twice.");
    expect(key(t)).toBe(before);
  });

  it("still collects it after another coat was dressed in between, and after a restart with nothing left to spend", async () => {
    const t = await setup(2, { floor: 18 });
    const slow = t.ids[1]!;
    const { onGet } = t.provider;
    t.provider.onGet = (id, n) => (id === "tryon-2" && t.clock.now < late ? { id, status: "pending", resultUrl: null, message: null } : onGet(id, n));
    const late = t.clock.now + 12 * 60_000;
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done", "failed"]);

    // "Make its picture again", for the other one. The list of that run has only one coat in it.
    t.run.start([t.ids[0]!]);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    expect([t.provider.creates.length, t.provider.credits]).toEqual([3, 18]);

    t.clock.advance(5 * 60_000);
    const later = t.boot();
    expect(later.run.start(null)).toBe("started");
    await t.dress(later);
    expect(states(later.run)).toEqual(["done"]);
    // Asked about, not ordered again. And nobody claims to know how long it took.
    expect([t.provider.creates.length, t.provider.credits]).toEqual([3, 17]);
    expect(later.store.piece(slow)!.worn).toMatchObject({ by: "live", ms: null });
    // It is done with, so its number is not kept any longer.
    later.run.start([slow]);
    expect(later.store.run!.begun).toEqual({});
  });

  it("collects the same picture for a coat that was away when it came", async () => {
    const t = await setup(1);
    const before = key(t);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 1);
    // The wrong number: this coat is still on the rail, but nobody here knows it.
    expect(t.store.handOver("1")).not.toBeNull();
    await t.dress();
    expect(t.pictures.size).toBe(2);
    expect(t.store.takeBack("1")).toBe(true);
    // It was made, and it is not here. That is not "not sent".
    expect(states(t.run)).toEqual(["failed"]);
    expect([...t.run.paid()]).toEqual(t.ids);
    expect(message(t)).toBe("This coat was off the rail when its picture came. Make the pictures again to collect it. It is not paid for twice.");
    expect(key(t)).toBe(before);
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    expect(new Set(t.provider.creates.map((create) => create.key))).toEqual(new Set([before]));
    expect(t.run.paid().size).toBe(0);
  });

  it("starts again with a new key when Clothsy does not know the picture any more", async () => {
    const t = await setup(1);
    const before = key(t);
    t.provider.onGet = () => {
      throw new ProviderError(404, "NOT_FOUND", "gone");
    };
    t.run.start(null);
    await t.dress();
    expect(message(t)).toContain("uses a new credit");
    expect(key(t)).not.toBe(before);
  });

  it("starts again with a new key when the link has expired, and says that it costs one", async () => {
    const t = await setup(1);
    const before = key(t);
    t.provider.onFetch = () => {
      throw new ProviderError(410, "RESULT_EXPIRED", "gone");
    };
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe("The link to this picture has expired. Making it again uses a new credit.");
    expect(key(t)).not.toBe(before);
  });

  it("says that a file which is no picture costs a new credit", async () => {
    const t = await setup(1, { requireLabel: false });
    const before = key(t);
    t.provider.onFetch = () => new TextEncoder().encode("<html>later</html>");
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe("The file could not be read as a picture. Making it again uses a new credit.");
    expect(key(t)).not.toBe(before);
  });

  it("says whose fault it is when Clothsy is down, sends the others nowhere, and goes on with the same key", async () => {
    const t = await setup(3);
    const before = key(t);
    const create = t.provider.onCreate;
    t.provider.onCreate = () => {
      throw new ProviderError(503, "UNAVAILABLE", "Safety screening is unavailable.");
    };
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["failed", "stopped", "stopped"]);
    expect(messages(t.run)).toEqual(Array(3).fill("Clothsy is not working right now. Make the pictures again later. It is not paid for twice."));
    expect(new Set(t.provider.creates.map((one) => one.key))).toEqual(new Set([before]));
    expect(t.provider.credits).toBe(20);

    t.provider.onCreate = create;
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done", "done", "done"]);
    expect(t.provider.credits).toBe(17);
  });

  it("does not say that nothing was charged when only the answer may have been lost", async () => {
    const t = await setup(1);
    const before = key(t);
    const create = t.provider.onCreate;
    t.provider.onCreate = () => {
      throw new ProviderError(504, "NETWORK", "no answer");
    };
    t.run.start(null);
    await t.dress();
    expect(message(t)).toBe("This one could not be started. Make the pictures again. It is not paid for twice.");
    expect(key(t)).toBe(before);

    t.provider.onCreate = create;
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    expect(new Set(t.provider.creates.map((one) => one.key))).toEqual(new Set([before]));
  });

  it("does not buy a file again that came without the label, or that could not be written down", async () => {
    const t = await setup(1);
    const before = key(t);
    t.provider.onFetch = () => fixture("figure.jpg");
    t.run.start(null);
    await t.dress();
    expect(message(t)).toContain("at no cost");
    expect(key(t)).toBe(before);

    t.provider.onFetch = (url) => labelled(url);
    const full = vi.spyOn(t.pictures, "put").mockImplementation(() => {
      throw new Error("ENOSPC: no space left on device");
    });
    t.run.start(null);
    await t.dress();
    expect(message(t)).toContain("costs nothing");
    expect(key(t)).toBe(before);

    full.mockRestore();
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done"]);
    expect(new Set(t.provider.creates.map((create) => create.key)).size).toBe(1);
  });

  it("names the host of a link it does not follow in the log, and never the link", async () => {
    const t = await setup(1);
    t.provider.onGet = (id) => ({ id, status: "success", resultUrl: "https://pictures.example-cdn.net/i/secret", message: null });
    // Where that link led in the end. It is this one that has to go on the list.
    t.provider.onFetch = () => {
      throw new ProviderError(400, "RESULT_BLOCKED", "no", undefined, "files.example-cdn.net");
    };
    t.run.start(null);
    await t.dress();
    expect(t.details).toContainEqual({ code: "RESULT_BLOCKED", host: "files.example-cdn.net" });
    expect(JSON.stringify(t.details)).not.toContain("secret");
  });
});

describe("what it does not start", () => {
  it("makes no picture of a coat that went home while it waited for its turn, but still of one that is only kept for somebody", async () => {
    const t = await setup(11);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === DESK_LIMITS.railStarts);
    const waiting = t.run.view()!.items.filter((item) => item.state === "waiting");
    expect(waiting).toHaveLength(11 - DESK_LIMITS.railStarts);
    const [kept, gone] = waiting;
    expect(t.store.take(kept!.id, "somebody").ok).toBe(true);
    expect(t.store.handOver(gone!.no!)).not.toBeNull();
    await t.dress();
    const titles = t.provider.creates.map(({ input }) => input.title);
    expect(titles).toHaveLength(10);
    expect(titles).toContain(kept!.title);
    expect(titles).not.toContain(gone!.title);
    // Nine others and the kept one.
    expect(t.provider.credits).toBe(10);
  });

  it("dresses nothing with a volunteer who agreed to other terms than the ones that hold now", async () => {
    const t = await setup(2);
    t.store.setModel({ photo: t.person, terms: "2026-01-01", until: t.clock.now + 90 * DAY });
    expect(t.run.start(null)).toBe("old-terms");
    expect(t.provider.uploads).toHaveLength(0);
  });

  it("does not send a photo of the volunteer again that Clothsy refused", async () => {
    const t = await setup(2);
    t.provider.onCreate = () => {
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "one adult please");
    };
    t.run.start(null);
    await t.dress();
    expect(t.run.start(null)).toBe("photo-refused");
    expect(t.provider.creates).toHaveLength(1);
  });

  it("does not go on with a run that another engine began", async () => {
    const t = await setup(3);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 3);
    const [asked, sent] = [t.provider.gets.length, t.provider.creates.length];
    t.store.run!.engine = "simulation";
    t.store.touchRun();
    const again = t.boot();
    again.run.resume();
    expect(again.run.busy).toBe(false);
    expect(again.store.run!.items.map((item) => item.state)).toEqual(["done", "stopped", "stopped"]);
    await t.dress(again);
    expect([t.provider.gets.length, t.provider.creates.length]).toEqual([asked, sent]);
  });

  it("never shows a run of the simulation as a real one, with or without a key", async () => {
    const t = await setup(2);
    t.run.start(null);
    await t.dress();
    expect(states(t.run)).toEqual(["done", "done"]);
    t.store.run!.engine = "simulation";
    t.store.touchRun();
    expect(t.boot().run.view()).toBeNull();
    expect(t.boot({ provider: null }).run.view()).toBeNull();
    // The simulation itself still knows it.
    expect(t.boot({ provider: new SimulationProvider({ now: t.clock.read, delayMs: 3500 }) }).run.view()).not.toBeNull();
  });

  it("does not go on with a release that was signed for other terms", async () => {
    const t = await setup(3);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 1);
    const sent = t.provider.uploads.length;
    // A version with new terms was put in place while the first coat was being made.
    t.store.model!.terms = "2026-01-01";
    t.store.touchRun();
    const again = t.boot();
    again.run.resume();
    await t.dress(again);
    expect(states(again.run)).toEqual(["done", "stopped", "stopped"]);
    expect(t.provider.creates).toHaveLength(1);
    expect(t.provider.uploads).toHaveLength(sent);
  });

  it("does not count the minutes the server was off as Clothsy's", async () => {
    const t = await setup(2);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 2);
    t.clock.advance(10 * 60_000);
    const again = t.boot();
    again.run.resume();
    await t.dress(again);
    const [first, second] = t.ids.map((id) => again.store.piece(id)!.worn!);
    expect(first!.ms).toBeGreaterThanOrEqual(20_000);
    expect(second!.ms).toBeNull();
  });
});

describe("the volunteer can always say no", () => {
  it("drops everything when they withdraw in the middle of a run", async () => {
    const t = await setup(6);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 6);
    t.run.stop();
    t.store.removeModel();
    await t.dress();
    expect(t.run.busy).toBe(false);
    expect(t.store.model).toBeNull();
    expect(t.store.pieces("adult").every((piece) => piece.worn === null)).toBe(true);
    // Only the photos of the coats are left. What finished later was never fetched.
    expect(t.pictures.size).toBe(6);
    expect(t.pictures.get(t.person.sha)).toBeNull();
    expect(t.provider.fetched).toHaveLength(1);
    expect(t.run.start(null)).toBe("no-model");
  });

  it("starts nothing more after Stop, and keeps what was already made", async () => {
    const t = await setup(12);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === DESK_LIMITS.railStarts);
    t.run.stop();
    await t.dress();
    expect(t.provider.creates).toHaveLength(DESK_LIMITS.railStarts);
    expect(states(t.run).filter((state) => state === "done")).toHaveLength(DESK_LIMITS.railStarts);
    expect(states(t.run).filter((state) => state === "stopped")).toHaveLength(12 - DESK_LIMITS.railStarts);
  });
});

describe("Stop", () => {
  it("is on the screen at once, and still holds after a restart", async () => {
    const t = await setup(5);
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 1);
    expect(t.run.stop()).toBe(true);
    expect(states(t.run)).toEqual(["making", "stopped", "stopped", "stopped", "stopped"]);

    // The process ends before the picture is ready. Nobody presses anything in the new one.
    const again = t.boot();
    again.run.resume();
    await t.dress(again);
    // What was ordered is collected. Nothing else is.
    expect(states(again.run)).toEqual(["done", "stopped", "stopped", "stopped", "stopped"]);
    expect(t.provider.creates).toHaveLength(1);
    expect(t.provider.credits).toBe(19);

    // Until somebody asks for them.
    expect(again.run.start(null)).toBe("started");
    await t.dress(again);
    expect(again.store.pieces("adult").every((piece) => piece.worn !== null)).toBe(true);
    expect(t.provider.credits).toBe(15);
  });

  it("also holds for a coat that Clothsy had just sent back into the line", async () => {
    const t = await setup(5);
    const make = t.provider.onCreate;
    t.provider.onCreate = (input, key, index) => {
      if (index !== 2) return make(input, key, index);
      t.run.stop();
      throw new ProviderError(503, "UNAVAILABLE", "busy");
    };
    t.run.start(null);
    await t.dress();
    expect(t.run.busy).toBe(false);
    // The first, and the one that did not start. Its second try would have been a new order.
    expect(t.provider.creates).toHaveLength(2);
    expect(states(t.run)).toEqual(["done", "stopped", "stopped", "stopped", "stopped"]);
    expect(t.provider.credits).toBe(19);
  });

  it("does not stop the collecting of what was ordered before", async () => {
    const t = await setup(4);
    const get = t.provider.onGet;
    let slow = true;
    t.provider.onGet = (id, index) => (slow && id !== "tryon-1" ? { id, status: "pending", resultUrl: null, message: null } : get(id, index));
    t.run.start(null);
    await t.dress(t, undefined, 30 * 60_000);
    expect(states(t.run)).toEqual(["done", "failed", "failed", "failed"]);
    // The one that worked goes home with somebody. Now nothing on the rail shows that this volunteer's photo works.
    t.store.remove(t.ids[0]!);
    slow = false;
    expect(t.run.start(null)).toBe("started");
    expect(t.run.stop()).toBe(true);
    await t.dress();
    expect(states(t.run)).toEqual(["done", "done", "done"]);
    expect(t.provider.creates).toHaveLength(4);
    expect(t.provider.credits).toBe(16);
  });

  it("does not take a picture that is only being made for one that worked", async () => {
    const t = await setup(4);
    t.provider.onFetch = () => fixture("figure.jpg");
    t.run.start(null);
    await t.dress(t, () => t.provider.creates.length === 1);
    const again = t.boot();
    again.run.resume();
    await t.dress(again);
    // Collected first, looked at first: it has no AI label, so the others are never ordered.
    expect(states(again.run)).toEqual(["failed", "stopped", "stopped", "stopped"]);
    expect(t.provider.creates).toHaveLength(1);
    expect(t.provider.credits).toBe(19);
  });
});
