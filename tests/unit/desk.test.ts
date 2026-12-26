import { afterEach, describe, expect, it, vi } from "vitest";

import { Budget } from "@/lib/server/budget";
import { DESK_LIMITS, Desk, type DeskJob, type Lane } from "@/lib/server/desk";
import { ProviderError } from "@/lib/server/providers/types";
import { Uploads } from "@/lib/server/uploads";

import { Clock, ScriptedProvider } from "../helpers/harness";

/** A desk on a clock the test turns by hand. No timer runs, nothing is sent. */
function setup(options: { floor?: number; cap?: number; takes?: number } = {}) {
  const clock = new Clock();
  const provider = new ScriptedProvider();
  const begun = new Map<string, number>();
  const takes = options.takes ?? 20_000;
  provider.onUpload = (index) => ({ id: `img_${index}`, expiresAt: new Date(clock.now + 24 * 3600_000).toISOString() });
  const times = { starts: [] as number[], reads: [] as number[] };
  provider.onCreate = (_input, _key, index) => {
    times.starts.push(clock.now);
    begun.set(`tryon-${index}`, clock.now);
    return { id: `tryon-${index}`, status: "pending", resultUrl: null, message: null };
  };
  provider.onGet = (id) => {
    times.reads.push(clock.now);
    const done = clock.now - (begun.get(id) ?? 0) >= takes;
    return { id, status: done ? "success" : "pending", resultUrl: done ? `https://api.clothsyai.fabricvton.com/i/${id}` : null, message: null };
  };
  const budget = new Budget({ provider, now: clock.read, cap: options.cap ?? 1000, floor: options.floor ?? 0 });
  const uploads = new Uploads({ now: clock.read });
  const make = () => new Desk({ provider, uploads, budget, now: clock.read, log: () => undefined, timers: false });
  const desk = make();
  const picture = (key: string) => ({ key, load: async () => ({ bytes: new Uint8Array(8), contentType: "image/jpeg" as const }) });
  const order = (n: number, lane: Lane = "rail", extra: { providerId?: string } = {}) => ({
    lane,
    idempotencyKey: `key-${lane}-${n}-xxxxxxxx`,
    person: lane === "rail" ? picture("volunteer") : { imageId: `img_visitor_${n}` },
    garment: picture(`coat-${n}`),
    title: `Coat ${n}`,
    ...extra,
  });
  /** Let time pass in small steps, doing whatever falls due. */
  const run = async (ms: number, on: Desk = desk) => {
    for (let passed = 0; passed < ms; passed += 500) {
      await on.tick();
      clock.advance(500);
    }
    await on.tick();
  };
  return { clock, provider, budget, uploads, desk, make, order, run, times };
}

/** The most that ever happened inside any one minute. */
const busiest = (times: number[]) => Math.max(0, ...times.map((from) => times.filter((time) => time >= from && time < from + 60_000).length));

describe("dressing a whole rail", () => {
  it("finishes twenty coats inside every published limit, paying for each once", async () => {
    const t = setup();
    const jobs = Array.from({ length: 20 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(6 * 60_000);
    expect(jobs.every((job) => job.phase === "done")).toBe(true);
    expect(new Set(t.provider.creates.map((create) => create.key)).size).toBe(20);
    expect(t.provider.creates).toHaveLength(20);
    // Published for one account: 12 starts and 60 reads a minute.
    expect(busiest(t.times.starts)).toBeLessThanOrEqual(12);
    expect(busiest(t.times.reads)).toBeLessThanOrEqual(60);
    // One poll loop per picture would have read 8 times for each of them.
    expect(t.times.reads.length).toBeLessThan(20 * 8);
    expect(t.budget.started).toBe(20);
    // One photo of the volunteer, sent once, and each coat sent once.
    expect(t.provider.uploads).toHaveLength(21);
    expect(new Set(t.provider.creates.map((create) => create.input.personImageId)).size).toBe(1);
  });

  it("always leaves room for a person at the door", async () => {
    const t = setup();
    for (let n = 0; n < 20; n += 1) t.desk.submit(t.order(n));
    await t.run(1000);
    expect(t.provider.creates).toHaveLength(DESK_LIMITS.railStarts);
    // The rail has used its share of this minute. A visitor starts at once.
    const visitor = t.desk.submit(t.order(1, "visitor"));
    await t.desk.tick();
    expect(visitor.phase).toBe("making");
    expect(t.provider.creates[DESK_LIMITS.railStarts]!.input.personImageId).toBe("img_visitor_1");
  });

  it("puts visitors ahead of the rail and says how many are in front", async () => {
    const t = setup();
    const visitors = Array.from({ length: 14 }, (_, n) => t.desk.submit(t.order(n, "visitor")));
    const rail = t.desk.submit(t.order(50));
    await t.desk.tick();
    expect(visitors.filter((job) => job.phase === "making")).toHaveLength(DESK_LIMITS.starts);
    expect(rail.phase).toBe("queued");
    expect(t.desk.ahead(visitors[13]!)).toBe(2);
    expect(t.desk.ahead(rail)).toBe(3);
    await t.run(61_000);
    expect(rail.phase).not.toBe("queued");
  });

  it("spreads its reads, so nobody is left waiting for the next minute", async () => {
    const t = setup({ takes: 21_000 });
    const rail = Array.from({ length: 8 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(6000);
    const visitor = t.desk.submit(t.order(1, "visitor"));
    await t.run(60_000);
    expect(rail.every((job) => job.phase === "done")).toBe(true);
    // Nobody waits long after their picture is really there.
    const late = (job: DeskJob) => job.finishedAt! - job.startedAt! - 21_000;
    expect(late(visitor)).toBeLessThanOrEqual(3000);
    expect(Math.max(...rail.map(late))).toBeLessThanOrEqual(12_000);
    expect(busiest(t.times.reads)).toBeLessThanOrEqual(DESK_LIMITS.reads);
  });

  it("learns how long pictures take and stops asking too early", async () => {
    const t = setup({ takes: 24_000 });
    const first = t.desk.submit(t.order(1, "visitor"));
    await t.run(40_000);
    const readsFirst = first.calls.filter((call) => call.what === "check").length;
    expect(first.phase).toBe("done");
    const second = t.desk.submit(t.order(2, "visitor"));
    await t.run(40_000);
    const readsSecond = second.calls.filter((call) => call.what === "check").length;
    expect(second.phase).toBe("done");
    expect(readsSecond).toBeLessThan(readsFirst / 2);
  });

  it("learns nothing from a picture that it only collected", async () => {
    const t = setup({ takes: 24_000 });
    const first = t.desk.submit(t.order(1, "visitor"));
    await t.run(40_000);
    // Started before a restart, and ready long ago: that it was there at once says nothing about the next one.
    const old = t.desk.submit(t.order(1, "rail", { providerId: first.providerId! }));
    await t.run(1000);
    expect(old.phase).toBe("done");
    const next = t.desk.submit(t.order(2, "visitor"));
    await t.run(40_000);
    expect(next.calls.filter((call) => call.what === "check").length).toBeLessThanOrEqual(6);
  });
});

describe("seconds that are Clothsy's, not ours", () => {
  /** Pictures that take as long as the test says, one after the other. */
  async function visitors(...takes: number[]) {
    const t = setup();
    const begun = new Map<string, { at: number; takes: number }>();
    t.provider.onCreate = (_input, _key, index) => {
      begun.set(`tryon-${index}`, { at: t.clock.now, takes: takes[index - 1]! });
      return { id: `tryon-${index}`, status: "pending", resultUrl: null, message: null };
    };
    t.provider.onGet = (id) => {
      t.times.reads.push(t.clock.now);
      const { at, takes: needed } = begun.get(id)!;
      const done = t.clock.now - at >= needed;
      return { id, status: done ? "success" : "pending", resultUrl: done ? `https://api.clothsyai.fabricvton.com/i/${id}` : null, message: null };
    };
    const late: number[] = [];
    for (const [n, needed] of takes.entries()) {
      const job = t.desk.submit(t.order(n, "visitor"));
      await t.run(needed + 60_000);
      late.push(job.finishedAt! - job.startedAt! - needed);
    }
    return late;
  }

  it("notices a finished picture within a moment, also right after a slow one", async () => {
    for (const waited of await visitors(15_000, 75_000, 15_000, 15_000, 15_000)) expect(waited).toBeLessThanOrEqual(2500);
    for (const waited of await visitors(75_000, 15_000, 15_000)) expect(waited).toBeLessThanOrEqual(2500);
  });

  it("looks at a visitor's picture after sixteen seconds at the latest, however slow the last ones were", async () => {
    const [, second] = await visitors(75_000, 16_000);
    expect(second).toBeLessThanOrEqual(2500);
  });

  it.each([6200, 10_400, 20_800, 33_000])("writes down the seconds of a whole rail to within a moment, when a picture takes %i ms", async (takes) => {
    const t = setup({ takes });
    // The way a rail is dressed: one picture has to work, then all the others.
    const first = t.desk.submit(t.order(0));
    await t.run(60_000);
    const rail = Array.from({ length: 11 }, (_, n) => t.desk.submit(t.order(n + 1)));
    await t.run(4 * 60_000);
    const late = [first, ...rail].map((job) => job.finishedAt! - job.startedAt! - takes).sort((a, b) => a - b);
    expect(late[6]).toBeLessThanOrEqual(2000);
    expect(late[11]).toBeLessThanOrEqual(4000);
    expect(busiest(t.times.reads)).toBeLessThanOrEqual(DESK_LIMITS.reads);
  });

  it("does the same when it has not learned anything yet", async () => {
    const t = setup({ takes: 10_400 });
    const rail = Array.from({ length: 8 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(60_000);
    const late = rail.map((job) => job.finishedAt! - job.startedAt! - 10_400);
    expect(Math.max(...late)).toBeLessThanOrEqual(2000);
    expect(busiest(t.times.reads)).toBeLessThanOrEqual(DESK_LIMITS.railReads);
  });

  it("keeps up with coats that take very different times", async () => {
    const t = setup();
    const begun = new Map<string, number>();
    const make = t.provider.onCreate;
    t.provider.onCreate = async (input, key, index) => {
      const state = await make(input, key, index);
      begun.set(state.id, t.clock.now);
      return state;
    };
    // The first one needs 12 seconds, the others 18, 24 … and 54.
    const needs = (id: string) => 6000 + 6000 * Number(id.split("-")[1]);
    t.provider.onGet = (id) => {
      t.times.reads.push(t.clock.now);
      const done = t.clock.now - begun.get(id)! >= needs(id);
      return { id, status: done ? "success" : "pending", resultUrl: done ? `https://api.clothsyai.fabricvton.com/i/${id}` : null, message: null };
    };
    const first = t.desk.submit(t.order(0));
    await t.run(20_000);
    const rail = [first, ...Array.from({ length: 7 }, (_, n) => t.desk.submit(t.order(n + 1)))];
    await t.run(4 * 60_000);
    const late = rail.map((job) => job.finishedAt! - job.startedAt! - needs(job.providerId!));
    expect(late.reduce((sum, one) => sum + one, 0) / late.length).toBeLessThanOrEqual(5000);
    expect(Math.max(...late)).toBeLessThanOrEqual(15_000);
    expect(busiest(t.times.reads)).toBeLessThanOrEqual(DESK_LIMITS.railReads);
  });

  it("asks about the others as soon as one is ready, but never twice within two seconds", async () => {
    const t = setup({ takes: 31_000 });
    const asked = new Map<string, number[]>();
    const read = t.provider.onGet;
    t.provider.onGet = (id, index) => {
      asked.set(id, [...(asked.get(id) ?? []), t.clock.now]);
      return read(id, index);
    };
    const rail = Array.from({ length: 8 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(3 * 60_000);
    expect(rail.every((job) => job.phase === "done")).toBe(true);
    for (const times of asked.values()) for (const [n, time] of times.entries()) if (n > 0) expect(time - times[n - 1]!).toBeGreaterThanOrEqual(2000);
  });

  it("never lets the rail use up the questions a visitor needs", async () => {
    const t = setup({ takes: 10 * 60_000 });
    const mine = new Set<string>();
    const make = t.provider.onCreate;
    t.provider.onCreate = async (input, key, index) => {
      const state = await make(input, key, index);
      if (key.includes("visitor")) mine.add(state.id);
      return state;
    };
    const rail: number[] = [];
    const visitor: number[] = [];
    const read = t.provider.onGet;
    t.provider.onGet = (id, index) => {
      (mine.has(id) ? visitor : rail).push(t.clock.now);
      return read(id, index);
    };
    for (let n = 0; n < 30; n += 1) t.desk.submit(t.order(n));
    await t.run(4 * 60_000);
    t.desk.submit(t.order(1, "visitor"));
    await t.run(60_000);
    expect(busiest(rail)).toBeLessThanOrEqual(DESK_LIMITS.railReads);
    expect(busiest(t.times.reads)).toBeLessThanOrEqual(DESK_LIMITS.reads);
    // Their picture is looked at every few seconds, with thirty others being made.
    const gaps = visitor.map((time, n) => time - (visitor[n - 1] ?? time));
    expect(visitor.length).toBeGreaterThan(15);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(3000);
  });

  it("counts a start when it leaves, so slow uploads never bunch two minutes into one", async () => {
    const t = setup({ takes: 5000 });
    const upload = t.provider.onUpload;
    // Every picture needs nine seconds to be sent.
    t.provider.onUpload = async (index) => {
      const until = t.clock.now + 9000;
      while (t.clock.now < until) await new Promise((resolve) => setImmediate(resolve));
      return upload(index);
    };
    for (let n = 0; n < 24; n += 1) t.desk.submit(t.order(n));
    for (let n = 0; n < 6; n += 1) t.desk.submit(t.order(n, "visitor"));
    for (let passed = 0; passed < 5 * 60_000; passed += 500) {
      void t.desk.tick();
      for (let n = 0; n < 4; n += 1) await new Promise((resolve) => setImmediate(resolve));
      t.clock.advance(500);
    }
    expect(t.times.starts).toHaveLength(30);
    expect(busiest(t.times.starts)).toBeLessThanOrEqual(12);
  });
});

describe("paying once", () => {
  it("gives back the same job for the same key, however often it is asked", async () => {
    const t = setup();
    const [one, two] = [t.desk.submit(t.order(1)), t.desk.submit(t.order(1))];
    expect(one).toBe(two);
    await t.run(30_000);
    expect(t.desk.submit(t.order(1))).toBe(one);
    expect(t.provider.creates).toHaveLength(1);
  });

  it("picks a run up after a restart: finished keys are not paid again", async () => {
    const t = setup();
    const before = Array.from({ length: 5 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(3000);
    expect(t.provider.creates).toHaveLength(5);
    // The process dies here. A new desk knows only what was written down.
    const restarted = t.make();
    const after = before.map((job, n) => restarted.submit({ ...t.order(n), providerId: job.providerId }));
    await t.run(30_000, restarted);
    expect(after.every((job) => job.phase === "done")).toBe(true);
    expect(t.provider.creates).toHaveLength(5);
    // A job that had not been written down yet is sent again with the same key.
    const lost = t.make();
    const again = lost.submit(t.order(0));
    await t.run(30_000, lost);
    expect(again.phase).toBe("done");
    expect(t.provider.creates[5]!.key).toBe(t.provider.creates[0]!.key);
  });

  it("retries with the same key and counts the picture once", async () => {
    const t = setup();
    const make = t.provider.onCreate;
    t.provider.onCreate = (input, key, index) => {
      if (index <= 2) throw new ProviderError(503, "UNAVAILABLE", "busy");
      return make(input, key, index);
    };
    const job = t.desk.submit(t.order(1, "visitor"));
    await t.run(1000);
    expect(job).toMatchObject({ phase: "queued", again: true });
    await t.run(60_000);
    expect(job.phase).toBe("done");
    expect(t.provider.creates).toHaveLength(3);
    expect(new Set(t.provider.creates.map((create) => create.key)).size).toBe(1);
    expect(t.budget.started).toBe(1);
  });

  it("gives up after a few tries, and gives the count back", async () => {
    const t = setup();
    t.provider.onCreate = () => {
      throw new ProviderError(502, "START_FAILED", "no");
    };
    const job = t.desk.submit(t.order(1, "visitor"));
    await t.run(60_000);
    expect(job).toMatchObject({ phase: "refused", error: { code: "START_FAILED" } });
    expect(t.provider.creates).toHaveLength(3);
    expect(t.budget.started).toBe(0);
  });
});

describe("when Clothsy says no", () => {
  it("pauses the whole account on a 429, for as long as it says", async () => {
    const t = setup();
    const make = t.provider.onCreate;
    let refused = false;
    t.provider.onCreate = (input, key, index) => {
      if (!refused) {
        refused = true;
        throw new ProviderError(429, "RATE_LIMITED", "slow", 20);
      }
      return make(input, key, index);
    };
    const one = t.desk.submit(t.order(1));
    await t.desk.tick();
    const two = t.desk.submit(t.order(2, "visitor"));
    await t.run(15_000);
    expect(t.provider.creates).toHaveLength(1);
    expect(two.phase).toBe("queued");
    await t.run(60_000);
    expect([one.phase, two.phase]).toEqual(["done", "done"]);
  });

  it("never sends a refused photo or picture again", async () => {
    const t = setup();
    t.provider.onCreate = () => {
      throw new ProviderError(422, "GARMENT_REJECTED", "not this one");
    };
    const job = t.desk.submit(t.order(1));
    await t.run(60_000);
    expect(job).toMatchObject({ phase: "refused", error: { code: "GARMENT_REJECTED" } });
    expect(t.provider.creates).toHaveLength(1);
    expect(t.uploads.isRefused("coat-1")).toBe(true);
  });

  it("treats a picture that failed under HTTP 200 as failed, not finished", async () => {
    const t = setup();
    t.provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." });
    const job = t.desk.submit(t.order(1));
    await t.run(15_000);
    expect(job).toMatchObject({ phase: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." });
  });

  it("stops at the reserve and says so, without starting anything", async () => {
    const t = setup({ floor: 50 });
    t.provider.credits = 53;
    const jobs = Array.from({ length: 6 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(5000);
    expect(t.provider.creates).toHaveLength(3);
    expect(jobs.filter((job) => job.held === "reserve")).toHaveLength(3);
  });

  it("keeps asking after a hiccup while reading", async () => {
    const t = setup();
    const read = t.provider.onGet;
    let hiccups = 2;
    t.provider.onGet = (id, index) => {
      if (hiccups > 0) {
        hiccups -= 1;
        throw new ProviderError(503, "UNAVAILABLE", "busy");
      }
      return read(id, index);
    };
    const job = t.desk.submit(t.order(1, "visitor"));
    await t.run(50_000);
    expect(job.phase).toBe("done");
  });

  it("asks again when Clothsy does not find an order it has only just taken", async () => {
    const t = setup();
    const read = t.provider.onGet;
    let behind = 3;
    t.provider.onGet = (id, index) => {
      if ((behind -= 1) >= 0) throw new ProviderError(404, "NOT_FOUND", "No try-on with that id.");
      return read(id, index);
    };
    const job = t.desk.submit(t.order(1, "visitor"));
    await t.run(50_000);
    expect(job.phase).toBe("done");
    expect(t.provider.creates).toHaveLength(1);
  });

  it("believes that an order is lost when it hears so five times in a row, and not before", async () => {
    const t = setup();
    t.provider.onGet = () => {
      throw new ProviderError(404, "NOT_FOUND", "No try-on with that id.");
    };
    const job = t.desk.submit(t.order(1, "visitor"));
    await t.run(15_000);
    expect(job.phase).toBe("making");
    await t.run(15_000);
    expect(job).toMatchObject({ phase: "failed", error: { code: "NOT_FOUND" } });
    expect(t.provider.gets).toHaveLength(5);
    expect(t.desk.nextAt()).toBeNull();
  });

  it("does not wait for ever", async () => {
    const t = setup({ takes: 10 ** 9 });
    const job = t.desk.submit(t.order(1, "visitor"));
    await t.run(11 * 60_000);
    expect(job).toMatchObject({ phase: "failed", error: { code: "TIMEOUT" } });
  });

  it("does not ask for ever either, when every answer is an error", async () => {
    const t = setup();
    t.provider.onGet = () => {
      throw new ProviderError(500, "INTERNAL_ERROR", "broken");
    };
    const job = t.desk.submit(t.order(1));
    await t.run(11 * 60_000);
    expect(job).toMatchObject({ phase: "failed", error: { code: "TIMEOUT" } });
    expect(t.desk.nextAt()).toBeNull();
  });

  it("takes the same order again after it lost sight of a picture, and not after a picture that failed", async () => {
    const t = setup();
    const read = t.provider.onGet;
    t.provider.onGet = () => {
      throw new ProviderError(401, "INVALID_API_KEY", "changed");
    };
    const lost = t.desk.submit(t.order(1));
    await t.run(20_000);
    expect(lost).toMatchObject({ phase: "failed", error: { code: "INVALID_API_KEY" } });
    t.provider.onGet = read;
    const again = t.desk.submit(t.order(1));
    expect(again).not.toBe(lost);
    await t.run(30_000);
    expect(again.phase).toBe("done");
    // The same key both times, so Clothsy gives the same picture.
    expect(new Set(t.provider.creates.map((create) => create.key)).size).toBe(1);

    t.provider.onGet = (id) => ({ id, status: "failed", resultUrl: null, message: null });
    const failed = t.desk.submit(t.order(2));
    await t.run(30_000);
    expect(failed).toMatchObject({ phase: "failed", error: null });
    expect(t.desk.submit(t.order(2))).toBe(failed);
  });
});

describe("the reserve, when people leave or the server starts again", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Clothsy takes the credit when a picture is finished: the worst case for a reserve. */
  function charging(t: ReturnType<typeof setup>, takes: number) {
    const begun = new Map<string, number>();
    const make = t.provider.onCreate;
    t.provider.onCreate = async (input, key, index) => {
      const state = await make(input, key, index);
      begun.set(state.id, t.clock.now);
      return state;
    };
    const start = t.provider.credits;
    t.provider.getAccount = async () => {
      t.provider.credits = start - [...begun.values()].filter((at) => t.clock.now - at >= takes).length;
      return { credits: t.provider.credits, scope: "key" };
    };
  }

  it("holds although everybody removes their photo while their picture is being made", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const t = setup({ floor: 50, takes: 40_000 });
    t.provider.credits = 52;
    charging(t, 40_000);
    for (let n = 0; n < 14; n += 1) {
      const job = t.desk.submit(t.order(n, "visitor"));
      await t.run(3000);
      t.desk.forget([job.id]);
      await t.run(1500);
    }
    await t.run(120_000);
    await t.provider.getAccount();
    expect(t.provider.credits).toBe(50);
    // Ten minutes later it is certain that they are finished.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    t.clock.advance(60_000);
    expect(await t.budget.mayStart()).toBe("reserve");
  });

  it("holds after a restart in the middle of a rail", async () => {
    const t = setup({ floor: 50, takes: 40_000 });
    t.provider.credits = 55;
    charging(t, 40_000);
    const before = Array.from({ length: 4 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(2000);
    expect(t.provider.creates).toHaveLength(4);
    // A new process: a new count, and four pictures that are still being made.
    const budget = new Budget({ provider: t.provider, now: t.clock.read, cap: 1000, floor: 50 });
    const desk = new Desk({ provider: t.provider, uploads: t.uploads, budget, now: t.clock.read, log: () => undefined, timers: false });
    for (const [n, job] of before.entries()) desk.submit({ ...t.order(n), providerId: job.providerId });
    for (let n = 10; n < 16; n += 1) desk.submit(t.order(n));
    await t.run(3 * 60_000, desk);
    await t.provider.getAccount();
    expect(t.provider.credits).toBe(50);
    expect(t.provider.creates).toHaveLength(5);
  });
});

describe("somebody watching", () => {
  it("asks at once when a watched picture is due, and not before", async () => {
    const t = setup({ takes: 5000 });
    const job: DeskJob = t.desk.submit(t.order(1, "visitor"));
    await job.started;
    await t.desk.nudge(job);
    expect(t.provider.gets).toHaveLength(0);
    t.clock.advance(5000);
    await t.desk.nudge(job);
    expect(job.phase).toBe("done");
    await t.desk.nudge(job);
    expect(t.provider.gets).toHaveLength(1);
  });

  it("can drop what is still waiting on the rail and let the rest finish", async () => {
    const t = setup();
    const jobs = Array.from({ length: 12 }, (_, n) => t.desk.submit(t.order(n)));
    await t.run(1000);
    t.desk.clearRail();
    await t.run(60_000);
    expect(jobs.filter((job) => job.phase === "done")).toHaveLength(DESK_LIMITS.railStarts);
    expect(jobs.filter((job) => job.phase === "refused")).toHaveLength(12 - DESK_LIMITS.railStarts);
    expect(t.budget.started).toBe(DESK_LIMITS.railStarts);
  });
});
