import { describe, expect, it } from "vitest";

import { COAT_BODY, STRIDE, hookTube, inflate, insideDistance } from "@/components/home/rack/mesh";
import { RackModel, layout, type Layout, type Place } from "@/components/home/rack/model";

/**
 * The rail as numbers. The one promise that matters: nobody ever sees the
 * picture change. It changes while a coat is in front of it.
 */

const STEP = 1 / 240;
const DESKTOP = layout(1440, 900, 0.75);
const PHONE = layout(390, 844, 0.75);

const place = (id: string | null, worn = true): Place => ({ id, worn: worn && id !== null, picture: id ? `/${id}` : "/bare" });
const rail = (n: number): Place[] => [place(null), ...Array.from({ length: n }, (_, i) => place(`c${i + 1}`))];

interface Shown {
  at: number;
  /** How far the middle of the passing coat was from the person, and how open it was. */
  off: number;
  open: number;
}

function run(L = DESKTOP, places = rail(6), at = 3) {
  const shown: Shown[] = [];
  const worded: number[] = [];
  const model: RackModel = new RackModel(L, places, at, {
    show: (now) => shown.push({ at: now, off: Math.abs((model.fly?.xs ?? L.personX) - L.personX), open: model.fly?.open ?? 1 }),
    word: (now) => void worded.push(now),
  });
  const go = (seconds: number) => {
    for (let t = 0; t < seconds; t += STEP) model.step(STEP);
  };
  /** Until nothing moves. Fails if that never happens. */
  const settle = (limit = 14) => {
    let t = 0;
    while (!model.asleep) {
      if (t > limit) throw new Error(`Still moving after ${limit} s.`);
      model.step(STEP);
      t += STEP;
    }
    return t;
  };
  return { model, shown, worded, go, settle };
}

const everyNumber = (model: RackModel) => [
  ...model.hang.flatMap((h) => [h.x, h.vx, h.a, h.va, h.th, h.vth]),
  model.tag.p1.x, model.tag.p1.y, model.tag.p2.x, model.tag.p2.y, model.tag.tw, model.pan, model.zoom,
];

describe.each([
  ["a wide screen", DESKTOP],
  ["a phone", PHONE],
])("sliding a coat past somebody on %s", (_, L) => {
  it("changes what they wear once, while the coat covers them", () => {
    const { model, shown, worded, settle } = run(L);
    model.push(1);
    settle();
    expect(shown.map((one) => one.at)).toEqual([4]);
    expect(worded).toEqual([4]);
    // Open towards us, and in the middle of the picture.
    expect(shown[0]!.open).toBeGreaterThan(0.97);
    expect(shown[0]!.off).toBeLessThan(L.picture.w * 0.25);
    expect(model).toMatchObject({ k: 4, worn: true, picture: "/c4", mode: "rest", fly: null });
  });

  it("leaves every hanger in its own place, with only the front one empty", () => {
    const { model, settle } = run(L);
    model.push(-1);
    settle();
    expect(model.hang.map((h) => h.cloth)).toEqual([false, true, false, true, true, true, true]);
    const fresh = new RackModel(L, rail(6), 2, { show: () => undefined, word: () => undefined });
    model.hang.forEach((h, i) => {
      expect(h.x).toBeCloseTo(fresh.hang[i]!.x, 1);
      expect(h.th).toBeCloseTo(fresh.hang[i]!.th, 1);
    });
  });

  it("goes past every coat on a long way, in order, and stops at the one that was asked for", () => {
    const { model, shown, settle } = run(L, rail(6), 1);
    model.goTo(6);
    settle();
    expect(shown.map((one) => one.at)).toEqual([2, 3, 4, 5, 6]);
    expect(shown.every((one) => one.open > 0.97)).toBe(true);
    model.goTo(0);
    settle();
    expect(shown.slice(5).map((one) => one.at)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(model).toMatchObject({ k: 0, worn: false, picture: "/bare" });
  });

  it("is quick enough to do again and again", () => {
    const { model, go } = run(L);
    model.push(1);
    let t = 0;
    while (model.fly) {
      go(STEP);
      t += STEP;
    }
    expect(t).toBeLessThan(1.1);
  });
});

describe.each([
  ["a laptop", layout(1280, 720, 0.75)],
  ["a wide screen", DESKTOP],
  ["a phone", PHONE],
  ["a small phone", layout(360, 640, 0.75)],
  ["a very small phone", layout(320, 568, 0.75)],
])("while coats go by on %s", (_, L) => {
  const DEGREE = Math.PI / 180;
  const waits = rail(6).map((one) => ({ ...one, worn: false, picture: "/me" }));
  const but = (places: Place[], worn: boolean, picture: string) => places.map((one, i) => (i === 3 ? { ...one, worn, picture } : one));
  const ways: Array<[string, Place[], (model: RackModel) => void]> = [
    ["the next one", rail(6), (model) => model.push(1)],
    ["the one before", rail(6), (model) => model.push(-1)],
    ["three in a row", rail(6), (model) => model.goTo(6)],
    ["three back", rail(6), (model) => model.goTo(0)],
    ["the next one that nobody wears", waits, (model) => model.push(1)],
    ["the one before that nobody wears", waits, (model) => model.push(-1)],
    ["one that is taken off", rail(6), (model) => void model.update(but(rail(6), false, "/me"), 3)],
    ["one that is put on", waits, (model) => void model.update(but(waits, true, "/me-in-it"), 3)],
  ];

  it.each(ways)("%s does not throw the tag over the rail", (_name, places, act) => {
    const { model } = run(L, places, 3);
    act(model);
    let farthest = 0;
    let since = 1;
    for (let t = 0; t < 6; t += STEP) {
      model.step(STEP);
      // It comes in from the side by itself, and is allowed to.
      since = model.tagIn > 0 || model.tagSeen < 1 ? 0 : since + STEP;
      const { p0, p2 } = model.tag;
      if (since > 0.6) farthest = Math.max(farthest, Math.abs(Math.atan2(p2.x - p0.x, p2.y - p0.y)));
    }
    expect(farthest).toBeGreaterThan(2 * DEGREE);
    expect(farthest).toBeLessThan(40 * DEGREE);
  });

  it("ties the tag to bare wood, and it never slips off", () => {
    for (const act of [(m: RackModel) => m.push(1), (m: RackModel) => m.push(-1), (m: RackModel) => m.goTo(6), (m: RackModel) => m.goTo(1)]) {
      const { model } = run(L, rail(7), 4);
      act(model);
      for (let t = 0; t < 4; t += STEP) {
        model.step(STEP);
        const { fly, tag } = model;
        const holder = model.holder!;
        const at = model.notch(holder);
        // Behind the coat that goes by it changes hangers.
        if (fly && Math.abs(fly.xs - at.x) < 17 * L.S) continue;
        expect(holder.cloth).toBe(false);
        expect(Math.hypot(at.x - tag.p0.x, at.y - tag.p0.y)).toBeLessThan(0.5 * L.S);
      }
      expect(model.holder).toBe(model.hang[model.k]);
    }
  });

  it("keeps the bare hanger beside their face, not across it", () => {
    for (const act of [(m: RackModel) => m.push(1), (m: RackModel) => m.push(-1), (m: RackModel) => m.goTo(6), (m: RackModel) => m.goTo(1)]) {
      const { model } = run(L, rail(7), 4);
      act(model);
      for (let t = 0; t < 4; t += STEP) {
        model.step(STEP);
        const { fly, hang } = model;
        for (const h of hang) {
          // Those that wait at the side of the room, and those behind the coat that goes by.
          if (h.cloth || model.px(h.x) < L.personX) continue;
          if (fly && Math.abs(model.px(h.x) - fly.xs) < 20 * L.S) continue;
          expect(Math.abs(h.th)).toBeGreaterThan(58 * DEGREE);
          expect(Math.abs(h.a)).toBeLessThan(6 * DEGREE);
        }
      }
    }
  });
});

describe("the ends of the rail, and people who change their mind", () => {
  it("has nothing to push at either end", () => {
    const left = run(DESKTOP, rail(2), 0);
    left.model.push(-1);
    expect(left.model.fly).toBeNull();
    const right = run(DESKTOP, rail(2), 2);
    right.model.push(1);
    expect(right.model.fly).toBeNull();
    right.model.goTo(99);
    right.settle();
    expect(right.model.k).toBe(2);
  });

  it("counts every press, also while a coat is on its way", () => {
    const { model, settle } = run(DESKTOP, rail(6), 1);
    model.go(1);
    model.go(1);
    model.go(1);
    settle();
    expect(model.k).toBe(4);
  });

  it("ends at the first coat for whoever asked for coats, however quickly, and else at the empty hanger", () => {
    for (const [least, end] of [[1, 1], [0, 0], [undefined, 0]] as const) {
      const { model, settle } = run(DESKTOP, rail(6), 3);
      for (let press = 0; press < 5; press += 1) model.go(-1, least);
      settle();
      expect(model.k, `least ${least}`).toBe(end);
    }
  });

  it("puts a coat back that was pulled a little and let go", () => {
    const { model, shown, go, settle } = run();
    model.pull(1, 5);
    for (let px = 5; px < 70; px += 5) {
      model.pull(1, px);
      go(0.016);
    }
    expect(model.pulled).toBeGreaterThan(20);
    model.release(0);
    settle();
    expect(shown).toEqual([]);
    expect(model).toMatchObject({ k: 3, worn: true, picture: "/c3" });
    expect(model.hang.map((h) => h.cloth)).toEqual([false, true, true, false, true, true, true]);
  });

  it("lets it go on when it was thrown, or pulled far enough", () => {
    const thrown = run();
    thrown.model.pull(1, 12);
    thrown.go(0.05);
    thrown.model.pull(1, 40);
    thrown.go(0.02);
    thrown.model.release(900);
    thrown.settle();
    expect(thrown.model.k).toBe(4);

    const far = run();
    for (let px = 5; px < 420; px += 15) {
      far.model.pull(1, px);
      far.go(0.016);
    }
    far.model.release(0);
    far.settle();
    expect(far.model.k).toBe(4);
  });

  it("follows the finger back past the start and on to the other side", () => {
    const { model, go, settle } = run();
    model.pull(1, 60);
    go(0.1);
    model.pull(-1, 30);
    go(0.1);
    expect(model.direction).toBe(-1);
    model.release(800);
    settle();
    expect(model.k).toBe(2);
  });
});

describe("the page and the coat in front never disagree", () => {
  /** Slowly by hand, until the coat has covered the person and the page shows the next one. */
  const past = (t: ReturnType<typeof run>, at: number) => {
    for (let px = 5; px < 1200 && t.shown.at(-1)?.at !== at; px += 12) {
      t.model.pull(1, px);
      t.go(0.016);
    }
    expect(t.shown.at(-1)?.at).toBe(at);
  };

  it("when a finger turns round after the coat has passed the person", () => {
    const t = run();
    past(t, 4);
    // The other way, faster than the coat can follow.
    t.model.pull(-1, 10);
    t.go(0.016);
    expect(t.shown.at(-1)!.at).toBe(3);
    t.model.release(0);
    t.settle();
    expect(t.model.k).toBe(3);
    expect(t.shown.at(-1)!.at).toBe(3);
    if (t.worded.length > 0) expect(t.worded.at(-1)).toBe(3);
  });

  it("when a phone is turned while a coat is in front of the person", () => {
    const t = run(PHONE);
    past(t, 4);
    t.model.resize(DESKTOP);
    expect(t.shown.at(-1)!.at).toBe(3);
    expect(t.model).toMatchObject({ k: 3, fly: null, mode: "rest" });
  });

  it("when the window gets another size in the middle of a slide, however far it goes", () => {
    const t = run(DESKTOP, rail(6), 2);
    t.model.go(1);
    t.model.go(1);
    t.go(0.2);
    expect(t.model.fly).not.toBeNull();
    t.model.resize(layout(1425, 900, 0.75));
    expect(t.shown.at(-1)!.at).toBe(4);
    expect(t.worded.at(-1)).toBe(4);
    expect(t.model).toMatchObject({ k: 4, picture: "/c4", fly: null, mode: "rest" });
  });

  it("when the window gets another size while their own picture comes off the wall", () => {
    const mine = rail(4).map((one, i) => (i === 2 ? { ...one, picture: "/me" } : one));
    const t = run(DESKTOP, mine, 2);
    expect(t.model.update(rail(4), 2)).toBe(false);
    // The page still shows it: no coat has passed yet.
    expect(t.shown).toEqual([]);
    t.model.resize(layout(1425, 900, 0.75));
    expect(t.shown.map((one) => one.at)).toEqual([2]);
    expect(t.model).toMatchObject({ k: 2, picture: "/c2", fly: null, mode: "rest" });
    // At rest there is nothing to tell.
    t.model.resize(DESKTOP);
    expect(t.shown).toHaveLength(1);
  });

  it.each([
    ["one that is worn", true],
    ["one that nobody wears", false],
  ])("when a photo is removed while a coat is on its way to %s", (_name, worn) => {
    const with_ = (picture: string) => rail(6).map((one, i) => (i === 4 ? { ...one, worn, picture } : one));
    const t = run(DESKTOP, with_("/me"), 3);
    t.model.push(1);
    while (t.shown.length === 0) t.go(STEP);
    // The picture the page just showed is not there any more.
    expect(t.model.update(with_("/volunteer"), 4)).toBe(false);
    const before = t.shown.length;
    t.settle();
    expect(t.shown.length).toBeGreaterThan(before);
    expect(t.shown.at(-1)!.at).toBe(4);
    expect(t.model).toMatchObject({ k: 4, worn, picture: "/volunteer" });
  });

  it("ends where it began when somebody goes right and left again at once", () => {
    const t = run();
    t.model.go(1);
    t.go(0.1);
    t.model.go(-1);
    t.settle();
    expect(t.model.k).toBe(3);
    expect(t.shown.at(-1)?.at ?? 3).toBe(3);
  });
});

describe.each([
  ["another picture", "/bare"],
  // A simulation can answer with the very picture it was given.
  ["the same picture", "/c2"],
])("a coat that is put on while somebody watches, with %s", (_, before) => {
  const waiting = () => rail(4).map((one, i) => (i === 2 ? { ...place("c2", false), picture: before } : one));

  it("waits with the coat still on its hanger, and is put on by it", () => {
    const { model, shown, settle } = run(DESKTOP, waiting(), 2);
    expect(model.worn).toBe(false);
    expect(model.hang[2]!.cloth).toBe(true);
    // The page may not change the picture by itself.
    expect(model.update(rail(4), 2)).toBe(false);
    settle();
    expect(shown.map((one) => one.at)).toEqual([2]);
    expect(shown[0]!.open).toBeGreaterThan(0.97);
    expect(model).toMatchObject({ k: 2, worn: true, picture: "/c2" });
    expect(model.hang[2]!.cloth).toBe(false);
  });

  it.each([["a wide screen", DESKTOP, 1.2], ["a phone", PHONE, 0.3]] as const)("leaves its bare hanger beside their face on %s", (_, L, room) => {
    const { model } = run(L, waiting(), 2);
    model.update(rail(4), 2);
    let nearest = Infinity;
    for (let t = 0; t < 14 && !model.asleep; t += STEP) {
      model.step(STEP);
      if (model.worn && !model.hang[2]!.cloth) nearest = Math.min(nearest, model.notch(model.hang[2]!).x);
    }
    // In centimetres, and the end of its near arm: on a phone there is half a centimetre between that and their ear.
    expect((model.notch(model.hang[2]!).x - nearest) / L.S).toBeLessThan(room);
  });

  it("has the yarn of its tag lead to its hook on a phone, and bends it over there without a jump", () => {
    const { model } = run(PHONE, waiting(), 2);
    const aside = model.tag.lean;
    expect(aside).toBeGreaterThan(20);
    expect(run(DESKTOP, waiting(), 2).model.tag.lean).toBe(0);
    model.update(rail(4), 2);
    let [last, most] = [aside, 0];
    for (let t = 0; t < 14 && !model.asleep; t += STEP) {
      model.step(STEP);
      most = Math.max(most, Math.abs(model.tag.lean - last));
      last = model.tag.lean;
    }
    // On an empty hanger it hangs straight down.
    expect(last).toBeCloseTo(0, 1);
    expect(most).toBeLessThan(aside / 4);
  });

  it("comes off again the same way", () => {
    const { model, shown, settle } = run(DESKTOP, rail(4), 2);
    expect(model.update(waiting(), 2)).toBe(false);
    settle();
    expect(shown.map((one) => one.at)).toEqual([2]);
    expect(model.worn).toBe(false);
    expect(model.hang[2]!.cloth).toBe(true);
  });

  it("changes nothing in front when another coat gets its picture", () => {
    const { model, shown } = run(DESKTOP, waiting(), 4);
    expect(model.update(rail(4), 4)).toBe(true);
    expect(model.fly).toBeNull();
    expect(shown).toEqual([]);
  });

  it("does not lose a push made in that moment", () => {
    const { model, settle } = run(DESKTOP, waiting(), 2);
    model.update(rail(4), 2);
    model.step(STEP);
    model.push(1);
    settle();
    expect(model.k).toBe(3);
  });

  it("while its tag is held close, the tag is on the screen again as soon as the coat has gone by, and nothing jumps", () => {
    for (const L of [DESKTOP, PHONE]) {
      const { model, settle } = run(L, waiting(), 2);
      model.look(1, 0);
      settle();
      model.update(rail(4), 2);
      let aim = model.camera().near;
      let farthest = 0;
      let without = 0;
      for (let t = 0; t < 6; t += STEP) {
        model.step(STEP);
        const now = model.camera().near;
        farthest = Math.max(farthest, Math.hypot(now.x - aim.x, now.y - aim.y));
        aim = now;
        if (!model.fly && model.tagIn > 0) without += STEP;
      }
      expect(farthest).toBeLessThan(12);
      expect(without).toBeLessThan(0.05);
      settle();
      const { p1 } = model.tag;
      expect(p1.x * aim.s + aim.x).toBeCloseTo(L.tagAt.x, 0);
    }
  });

  it("starts over, without a flight, when the coats themselves are others", () => {
    const { model } = run(DESKTOP, rail(6), 3);
    model.push(1);
    model.step(STEP);
    expect(model.update(rail(5), 2)).toBe(true);
    expect(model).toMatchObject({ k: 2, fly: null, mode: "rest" });
    expect(model.hang).toHaveLength(6);
  });
});

describe("the first look at somebody in a coat", () => {
  /** In front hangs a coat on the volunteer. Then it is the visitor's own picture: first without the coat, then in it. */
  const seen = (picture: string, worn: boolean) => rail(4).map((one, i) => (i === 2 ? { ...one, worn, picture } : one));

  it.each([
    ["a wide screen", DESKTOP],
    ["a phone", PHONE],
  ])("ends with one coat, and the right picture, however soon the answer is there, on %s", (_name, L) => {
    for (let wait = 0; wait <= 1.6; wait += 0.05) {
      const t = run(L, rail(4), 2);
      expect(t.model.update(seen("/me", false), 2)).toBe(false);
      t.go(wait);
      t.model.update(seen("/me-in-it", true), 2);
      t.settle();
      expect(t.model, `after ${wait.toFixed(2)} s`).toMatchObject({ k: 2, worn: true, picture: "/me-in-it", fly: null, mode: "rest" });
      expect(t.model.hang.map((h) => h.cloth), `after ${wait.toFixed(2)} s`).toEqual([false, true, false, true, true]);
      // Nobody saw it change. A coat on its way back to the rail is already turning a little.
      for (const one of t.shown) {
        expect(one.open).toBeGreaterThan(0.8);
        expect(one.off).toBeLessThan(L.picture.w * 0.25);
      }
    }
  });

  it("is not disturbed by the tag for three seconds", () => {
    const { model, settle, go } = run(DESKTOP, seen("/me", false), 2);
    model.update(seen("/me-in-it", true), 2);
    while (!model.fly) go(STEP);
    while (model.fly) go(STEP);
    expect(model.tagIn).toBeCloseTo(3, 1);
    go(2.9);
    expect(model.tagIn).toBeGreaterThan(0);
    go(0.2);
    expect(model).toMatchObject({ tagIn: 0, tagSeen: expect.any(Number) as number });
    settle();
    expect(model.tagSeen).toBe(1);
  });

  it("can be had again: a push sends the tag to the side, and it comes back", () => {
    const { model, settle, go } = run(DESKTOP, rail(4), 2);
    const before = everyNumber(model);
    const { p2: at } = structuredClone(model.tag);
    model.lift();
    go(0.2);
    expect(model.tag.p2.x - at.x).toBeGreaterThan(120);
    expect(model.tagSeen).toBeLessThan(0.5);
    go(0.1);
    expect(model.tagIn).toBeCloseTo(4, 1);
    expect(model.asleep).toBe(false);
    settle();
    expect(model).toMatchObject({ tagIn: 0, tagSeen: 1 });
    everyNumber(model).forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 0));
  });

  it("is over at once when they push again, open the tag, or go on to the next coat", () => {
    const again = run(DESKTOP, rail(4), 2);
    again.model.lift();
    again.go(1);
    expect(again.model.tagIn).toBeGreaterThan(2);
    again.model.lift();
    again.go(0.2);
    expect(again.model).toMatchObject({ tagIn: 0, tagSeen: 1 });

    const opened = run(DESKTOP, rail(4), 2);
    const { p2 } = structuredClone(opened.model.tag);
    expect(opened.model.bring()).toBe(false);
    opened.model.lift();
    opened.go(1);
    expect(opened.model.bring()).toBe(true);
    expect(opened.model).toMatchObject({ tagIn: 0, tagSeen: 1 });
    expect(opened.model.tag.p2.x).toBeCloseTo(p2.x, 0);

    const next = run(DESKTOP, rail(4), 2);
    next.model.lift();
    next.go(1);
    next.model.push(1);
    while (next.shown.length === 0) {
      expect(next.model.tagIn).toBeGreaterThan(0);
      next.go(STEP);
    }
    // It is on the next coat already when that has gone by.
    expect(next.model).toMatchObject({ tagIn: 0, tagSeen: 1 });
    next.settle();
    expect(next.model.k).toBe(3);
  });
});

describe("a button that is pressed while the rail still rolls", () => {
  it.each([
    ["a wide screen", DESKTOP],
    ["a phone", PHONE],
  ])("is about the coat whose name stands above it, on %s", (_name, L) => {
    for (let at = 0.05; at < 3.2; at += 0.15) {
      const { model, worded, go, settle } = run(L, rail(6), 1);
      model.goTo(6);
      go(at);
      const read = worded.at(-1) ?? 1;
      model.goTo(read);
      settle();
      expect(model.k, `after ${at.toFixed(2)} s`).toBe(read);
      expect(worded.at(-1) ?? 1, `after ${at.toFixed(2)} s`).toBe(read);
    }
  });
});

describe("how it moves", () => {
  it("does the same thing twice", () => {
    const moves = () => {
      const { model, go } = run();
      model.push(1);
      go(0.2);
      model.go(1);
      go(0.7);
      model.pull(-1, 50);
      go(0.1);
      return everyNumber(model);
    };
    expect(moves()).toEqual(moves());
  });

  it("stays finite and in bounds when somebody shakes it", () => {
    const { model, go, settle } = run(PHONE);
    for (let i = 0; i < 120; i += 1) {
      const d = i % 3 === 0 ? -1 : 1;
      if (i % 4 === 0) model.push(d, 9000);
      else if (i % 4 === 1) model.pull(d, (i * 37) % 500);
      else if (i % 4 === 2) model.release((i * 911) % 6000);
      else model.goTo(i % 8);
      model.touch(i % 7, 1.5);
      go(0.03);
      expect(everyNumber(model).every(Number.isFinite)).toBe(true);
      expect(model.hang.every((h) => Math.abs(h.a) <= 0.3)).toBe(true);
    }
    model.release(0);
    settle();
    expect(model.k).toBeGreaterThanOrEqual(0);
    expect(model.k).toBeLessThanOrEqual(6);
  });

  it("goes to sleep, so a page that nobody touches draws nothing", () => {
    const { model, settle } = run();
    model.push(1);
    expect(settle()).toBeLessThan(12);
    expect(model.asleep).toBe(true);
    model.touch(1, 1);
    expect(model.asleep).toBe(false);
  });

  it("opens inside the hole of the tag and ends in the room, or sooner if somebody is in a hurry", () => {
    const slow = run();
    slow.model.open();
    expect(slow.model.zoom).toBe(2);
    slow.go(1.5);
    // Long enough on the tag itself to read it.
    expect(slow.model.zoom).toBeCloseTo(1, 1);
    slow.go(2.3);
    expect(slow.model.opening).toBe(false);
    expect(slow.model.zoom).toBe(0);

    const quick = run();
    quick.model.open();
    quick.go(0.3);
    expect(quick.model.skip()).toBe(true);
    quick.go(0.4);
    expect(quick.model.zoom).toBe(0);
    expect(quick.model.skip()).toBe(false);
  });

  it("ends with the tag held close where that is what there is to read, a third of the way in", () => {
    const slow = run();
    slow.model.open(1);
    expect(slow.model.zoom).toBe(2);
    slow.go(8);
    expect(slow.model.zoom).toBe(1);
    expect(slow.model.opening).toBe(false);
    slow.model.look(0, 0.3);
    slow.go(2);
    expect(slow.model.zoom).toBe(0);

    const quick = run();
    quick.model.open(1);
    quick.go(0.3);
    expect(quick.model.skip()).toBe(true);
    quick.go(0.4);
    expect(quick.model.zoom).toBe(1);
  });
});

describe("where things are", () => {
  it.each([
    [1440, 900], [1920, 1080], [1366, 768], [1280, 720], [1024, 768], [844, 544], [667, 544], [640, 544], [768, 1024], [390, 844], [390, 664], [360, 740], [320, 568], [320, 480], [630, 480],
  ])("the hanging tag and the held one are on a %i by %i screen, whether somebody wears the coat or not", (W, H) => {
    const L = layout(W, H, 0.75, { upright: W < 640 || W <= H * 1.02 });
    const nobody = rail(5).map(({ id }) => place(id, false));
    for (const places of [rail(5), nobody]) {
      const model = new RackModel(L, places, 3, { show: () => undefined, word: () => undefined });
      const { p1 } = model.tag;
      expect(p1.x - 90 * L.k).toBeGreaterThan(0);
      // On a phone, a tag that is tied to the coat itself may touch the edge of the screen.
      expect(p1.x + 90 * L.k).toBeLessThan(places === nobody ? W * 1.02 : W);
      expect(p1.y).toBeGreaterThan(0);
      model.look(1, 0);
      const { near } = model.camera();
      const [cx, top] = [p1.x * near.s + near.x, (p1.y - 14 * L.k) * near.s + near.y];
      expect(cx - 90 * L.mm).toBeGreaterThanOrEqual(0);
      expect(cx + 90 * L.mm).toBeLessThanOrEqual(W);
      expect(top).toBeGreaterThan(-20);
      expect(top + 260 * L.mm).toBeLessThan(H * 1.02);
      // The way in begins inside the hole in it.
      model.look(2, 0);
      const inside = model.camera().near;
      expect(p1.x * inside.s + inside.x).toBeCloseTo(W / 2, 0);
      expect((p1.y + (L.wide ? 60 : 63) * L.k) * inside.s + inside.y).toBeCloseTo(H / 2, 0);
    }
  });

  it("the picture leaves room for both buttons and two lines about it on a phone with its bars out, and is as big as ever on a tall one", () => {
    const wordsFrom = ({ picture }: ReturnType<typeof layout>) => picture.y + picture.h * 0.89;
    for (const [W, H] of [[390, 664], [375, 635], [412, 720], [360, 640]] as const) expect(H - wordsFrom(layout(W, H, 0.75))).toBeGreaterThanOrEqual(339);
    expect(layout(412, 915, 0.75).picture.h).toBeCloseTo(915 * 0.61, 5);
    // The tag gets smaller with it, and what is behind the hole in it is still the coat.
    const low = layout(390, 664, 0.75);
    expect((low.k * 180) / low.picture.w).toBeLessThan(((PHONE.k * 180) / PHONE.picture.w) * 1.1);
    expect((low.tagX - low.personX) / low.picture.h).toBeCloseTo((PHONE.tagX - PHONE.personX) / PHONE.picture.h, 2);
    // Larger letters take more of the screen, and the picture gives it to them.
    expect(844 - wordsFrom(layout(390, 844, 0.75, { rem: 24 }))).toBeGreaterThanOrEqual(21.25 * 24 - 0.1);
  });

  it("begins below the menu, and what is held close stays clear of it", () => {
    for (const [W, H] of [[1440, 900], [1280, 720], [1024, 768]] as const) {
      const [bare, below] = [layout(W, H, 0.75), layout(W, H, 0.75, { bar: 60 })];
      expect(below.railY).toBeGreaterThan(60 + 2 * below.S);
      expect(below.picture.y).toBeGreaterThan(below.railY);
      expect(below.picture.y + below.picture.h).toBeGreaterThanOrEqual(H);
      expect(below.S).toBeLessThan(bare.S);
      expect(below.tagAt.y - 130 * below.mm).toBeGreaterThan(60);
      expect(below.tagAt.y + 130 * below.mm).toBeLessThan(H);
    }
  });

  it("the tag in the hand leaves room for the question and both answers on a low phone, and is no smaller than it has to be", () => {
    // 60 of them belong to the menu, which is at the bottom there.
    for (const [W, H] of [[390, 664], [360, 640], [375, 667]] as const) {
      const L = layout(W, H - 60, 0.75);
      expect(H - 60 - (L.tagAt.y + 130 * L.mm)).toBeGreaterThan(275);
      expect(L.mm * 180).toBeGreaterThan(W * 0.44);
    }
    expect(layout(390, 844 - 60, 0.75).mm).toBeCloseTo(784 * 0.002, 5);
    // Whoever reads large letters can scroll. The tag does not shrink to a stamp.
    expect(layout(390, 784, 0.75, { rem: 32 }).mm * 180).toBeGreaterThan(180);
  });

  it("in a small window the coats on the left make room for the words beside the picture", () => {
    const words = (L: Layout) => L.personX - 0.21 * L.picture.h - L.bankL;
    const sleeve = (L: Layout) => L.cx + ((L.slotL + 2) * L.S * L.P) / (L.P + 28);
    for (const [W, H] of [[640, 544], [667, 544], [740, 544], [844, 544], [1024, 768], [1180, 820]] as const) {
      const L = layout(W, H, 0.75);
      expect(words(L), `${W} by ${H}`).toBeGreaterThan(200);
      expect(sleeve(L), `${W} by ${H}`).toBeLessThan(L.bankL);
    }
    for (const [W, H] of [[1280, 720], [1440, 900], [1920, 1080]] as const) {
      const L = layout(W, H, 0.75);
      expect(words(L)).toBeGreaterThan(220);
      expect(L.bankL).toBeCloseTo(W * 0.183, 5);
      expect(sleeve(L)).toBeCloseTo(W * 0.146, 5);
      expect(L.wordsX).toBeCloseTo(W * 0.3, 5);
    }
  });

  it("whether the words stand below the picture is for the stylesheet to say", () => {
    expect(layout(630, 480, 0.75).wide).toBe(true);
    expect(layout(630, 480, 0.75, { upright: true }).wide).toBe(false);
    expect(layout(630, 480, 0.75, { upright: true }).picture.h).toBeLessThan(480 * 0.62);
  });
});

describe("a body for a flat picture", () => {
  const [cols, rows] = [40, 60];
  // A box in the middle, down to the lower edge.
  const mask = Float32Array.from({ length: cols * rows }, (_, i) => (i % cols >= 8 && i % cols < 32 && Math.floor(i / cols) >= 6 ? 1 : 0));

  it("measures from the outline inwards, and does not count the hem", () => {
    const distance = insideDistance(mask, cols, rows);
    const at = (x: number, y: number) => distance[y * cols + x]!;
    expect(at(2, 30)).toBe(0);
    expect(at(8, 30)).toBe(1);
    expect(at(19, 40)).toBeGreaterThan(at(12, 40));
    expect(at(19, rows - 1)).toBeCloseTo(at(19, rows - 6), 0);
  });

  it("is thick in the middle, thin at the edges, and never leaves a hole", () => {
    const { vertices, rightwards, leftwards } = inflate(mask, cols, rows, { width: 800, height: 1200, ppcm: 10, hook: [400, 20] }, COAT_BODY);
    const count = vertices.length / STRIDE;
    expect([...vertices].every(Number.isFinite)).toBe(true);
    const z = Array.from({ length: count }, (_, i) => vertices[i * STRIDE + 2]!);
    expect(Math.max(...z)).toBeGreaterThan(5);
    expect(Math.max(...z)).toBeLessThanOrEqual(COAT_BODY.depth + 0.01);
    expect(Math.max(...rightwards)).toBeLessThan(count);
    expect(count).toBeLessThan(65_536);
    const triangles = (list: Uint16Array) => Array.from({ length: list.length / 3 }, (_, i) => list.slice(i * 3, i * 3 + 3).join()).sort();
    expect(triangles(leftwards)).toEqual(triangles(rightwards));
  });

  it("has a hook that goes round the rail", () => {
    const { vertices, indices, loop } = hookTube();
    expect([...vertices].every(Number.isFinite)).toBe(true);
    expect(Math.max(...indices)).toBeLessThan(vertices.length / 6);
    expect(loop).toBeGreaterThan(0);
    expect(loop).toBeLessThan(indices.length);
  });
});
