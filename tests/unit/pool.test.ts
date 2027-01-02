import { describe, expect, it } from "vitest";

import { reach, whatReaches } from "@/lib/closet/match";
import { moved, passDown, type Plan, type PoolCoat, type PoolKid } from "@/lib/closet/pool";
import { UM_PER_CM } from "@/lib/measure/units";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 400 * DAY;

const need = (sleeve: number, width: number) => ({ sleeveReach: sleeve * UM_PER_CM, flatWidth: width * UM_PER_CM });
const coat = (id: string, sleeve: number, width: number): PoolCoat => ({ id, lengths: { ...need(sleeve, width), backLength: null } });
const kid = (id: string, [sleeve, width]: readonly [number, number], wears: string | null, waited = 1, more: Partial<PoolKid> = {}): PoolKid => ({ id, need: need(sleeve, width), wears, waits: true, since: NOW - waited * DAY, ...more });

const said = ({ lines }: Pick<Plan, "lines">) => lines.map((line) => line.map(({ coat, from, to }) => `${coat}: ${from ?? "closet"} > ${to}`));

/** A row of kids, each in a coat that was the right size once. */
const TOWN = {
  kids: [kid("boat", [66, 46], "green"), kid("moon", [58, 42], "blue"), kid("leaf", [50, 38], "pink"), kid("star", [42, 34], null)],
  coats: [coat("green", 62, 48), coat("blue", 54, 44), coat("pink", 46, 40)],
};

describe("passDown", () => {
  it("lets one coat at the top move everybody up, down to the kid who had none", () => {
    const plan = passDown(TOWN.kids, [...TOWN.coats, coat("big", 70, 50)], NOW);
    expect(said(plan)).toEqual([["big: closet > boat", "green: boat > moon", "blue: moon > leaf", "pink: leaf > star"]]);
    expect(moved(plan)).toBe(4);
    expect(plan).toMatchObject({ left: [], spare: [], wanted: [] });
  });

  it("does nothing while nothing is there to start with, and says what would help most", () => {
    const plan = passDown(TOWN.kids, TOWN.coats, NOW);
    expect(plan).toMatchObject({ lines: [], left: ["boat", "leaf", "moon", "star"], spare: [] });
    expect(plan.wanted).toEqual([
      { kid: "boat", helps: 4, warms: 1 },
      { kid: "moon", helps: 3, warms: 1 },
      { kid: "leaf", helps: 2, warms: 1 },
      { kid: "star", helps: 1, warms: 1 },
    ]);
  });

  it("asks first for what ends with a kid who has none, and not for what only makes more sleeves longer", () => {
    const kids = [...TOWN.kids.slice(0, 3), kid("star", [30, 26], null)];
    expect(passDown(kids, TOWN.coats, NOW).wanted[0]).toEqual({ kid: "star", helps: 1, warms: 1 });
  });

  it("takes no coat from a kid who needs no other", () => {
    const kids = [kid("moon", [52, 40], "blue", 1, { waits: false }), kid("star", [50, 40], null)];
    expect(passDown(kids, [coat("blue", 54, 44)], NOW)).toMatchObject({ lines: [], left: ["star"], spare: [] });
    // Also not when there is something else that would fit.
    expect(said(passDown(kids, [coat("blue", 54, 44), coat("new", 53, 44)], NOW))).toEqual([["new: closet > star"]]);
  });

  it("takes no coat, also not one that is too small, before there is another", () => {
    const kids = [kid("boat", [66, 46], "green"), kid("moon", [58, 42], null)];
    expect(passDown(kids, [coat("green", 62, 48)], NOW).lines).toEqual([]);
  });

  it("gives the only coat to the kid who has none, and not to one whose coat is short, whoever waited longer", () => {
    const kids = [kid("moon", [60, 42], "blue", 200), kid("star", [58, 42], null, 0)];
    const plan = passDown(kids, [coat("blue", 50, 44), coat("new", 62, 46)], NOW);
    expect(said(plan)).toEqual([["new: closet > star"]]);
    expect(plan.left).toEqual(["moon"]);
  });

  it("lets a kid who has none wait for nobody, if there is one in the house", () => {
    // "new" fits both. Given to the moon first, both would get one, but the star would have to wait for the moon.
    const kids = [kid("moon", [60, 42], "blue", 30), kid("star", [57, 42], null, 1)];
    const plan = passDown(kids, [coat("blue", 58, 44), coat("new", 62, 46)], NOW);
    expect(said(plan)).toEqual([["new: closet > star"]]);
  });

  it("would rather help three than one", () => {
    const kids = [kid("sun", [66, 46], "torn", 3), ...TOWN.kids.slice(0, 3).map((one) => ({ ...one, since: NOW - 2 * DAY }))];
    const plan = passDown(kids, [...TOWN.coats, coat("torn", 40, 30), coat("big", 70, 50)], NOW);
    expect(plan.lines[0]!.map(({ to }) => to)).toEqual(["boat", "moon", "leaf"]);
    expect(plan.left).toEqual(["sun"]);
  });

  it("does not let one wait for ever because of that", () => {
    const kids = [kid("sun", [66, 46], "torn", 30), ...TOWN.kids.slice(0, 3)];
    const plan = passDown(kids, [...TOWN.coats, coat("torn", 40, 30), coat("big", 70, 50)], NOW);
    expect(said(plan)).toEqual([["big: closet > sun"]]);
  });

  it("goes by who came first when two are the same size", () => {
    const kids = [kid("b", [50, 40], null, 1), { ...kid("a", [50, 40], null, 1), since: NOW - DAY + 1 }];
    expect(said(passDown(kids, [coat("new", 52, 44)], NOW))).toEqual([["new: closet > b"]]);
  });

  it("keeps the big coat for the big kid", () => {
    const kids = [kid("moon", [56, 42], null, 9), kid("boat", [60, 44], null, 1)];
    expect(said(passDown(kids, [coat("fifty-seven", 57, 46), coat("sixty-two", 62, 48)], NOW)).sort()).toEqual([["fifty-seven: closet > moon"], ["sixty-two: closet > boat"]]);
    expect(said(passDown([kids[0]!], [coat("fifty-seven", 57, 46), coat("sixty-two", 62, 48)], NOW))).toEqual([["fifty-seven: closet > moon"]]);
  });

  it("offers nothing again that was no good", () => {
    const kids = [kid("star", [50, 40], null, 9, { not: ["new"] })];
    expect(passDown(kids, [coat("new", 52, 44)], NOW)).toMatchObject({ lines: [], left: ["star"], spare: ["new"] });
  });

  it("goes on from a coat that is kept for somebody already, and leaves that one alone", () => {
    const kids = [{ ...TOWN.kids[0]!, next: "big" }, TOWN.kids[1]!, kid("sun", [67, 46], null, 300)];
    const plan = passDown(kids, [...TOWN.coats, coat("big", 70, 50)], NOW);
    expect(said(plan)).toEqual([["big: closet > boat", "green: boat > moon"]]);
    expect(plan.left).toEqual(["sun"]);
  });

  it("gives what gets too small to a smaller kid in the same home first, and to others only what nobody there can wear", () => {
    const [boat, moon] = [kid("boat", [66, 46], "green", 1, { home: "ours" }), kid("moon", [58, 42], "blue", 1, { home: "ours" })];
    const longer = kid("sun", [58, 42], null, 200, { home: "theirs" });
    const coats = [coat("green", 62, 48), coat("blue", 54, 44), coat("big", 70, 50)];
    expect(said(passDown([boat, moon, longer], coats, NOW))).toEqual([["big: closet > boat", "green: boat > moon"]]);
    // Nobody at home needs it: then the pool gets it, and whoever has waited longest.
    expect(said(passDown([boat, { ...moon, waits: false }, longer], coats, NOW))).toEqual([["big: closet > boat", "green: boat > sun"]]);
  });

  it("passes coats only to a smaller kid, so no two families have to come at the same minute", () => {
    // Each of them would fit the other: the tall thin one and the short wide one.
    const kids = [kid("tall", [60, 36], "a"), kid("wide", [54, 46], "b")];
    expect(passDown(kids, [coat("a", 56, 48), coat("b", 62, 40)], NOW).lines).toEqual([]);
  });

  it("passes one on to a taller kid too, if that one has none and so the line ends there", () => {
    const kids = [kid("wide", [54, 46], "b"), kid("tall", [60, 36], null)];
    expect(said(passDown(kids, [coat("b", 62, 40), coat("new", 56, 48)], NOW))).toEqual([["new: closet > wide", "b: wide > tall"]]);
  });

  it("holds nothing back for a home where everybody gets one anyway", () => {
    const kids = [kid("boat", [66, 46], "green", 1, { home: "ours" }), kid("moon", [58, 42], "blue", 1, { home: "ours" }), kid("star", [61, 45], null)];
    const plan = passDown(kids, [coat("green", 62, 48), coat("blue", 54, 44), coat("big", 70, 50), coat("new", 60, 44)], NOW);
    expect(said(plan)).toEqual([["big: closet > boat", "green: boat > star"], ["new: closet > moon"]]);
    expect(plan.left).toEqual([]);
  });

  it("sends no coat out of the house that somebody there could wear, for a promise of another that is still on a kid", () => {
    const kids = [kid("boat", [66, 46], "green", 1, { home: "ours" }), kid("moon", [58, 42], "blue", 1, { home: "ours" }), kid("sun", [61, 45], "red", 100)];
    const worn = [coat("green", 62, 48), coat("blue", 54, 44), coat("red", 59, 44)];
    // The sun has waited longer, and the one it wears would be right for the moon. But if that family does not come, the moon has nothing.
    expect(said(passDown(kids, [...worn, coat("big", 70, 50)], NOW))).toEqual([["big: closet > boat", "green: boat > moon"]]);
  });

  it("keeps the same coat for a kid that the kids' page shows first", () => {
    const coats = [coat("long", 65, 41), coat("even", 64, 44)];
    const plan = passDown([kid("star", [60, 40], null)], coats, NOW);
    expect(plan.lines[0]![0]!.coat).toBe(whatReaches(need(60, 40), coats)[0]!.id);
    expect(plan.lines[0]![0]!.coat).toBe("even");
  });

  it("guesses nothing about a coat that nobody has taped", () => {
    const kids = [kid("moon", [58, 42], "old"), kid("star", [50, 40], null)];
    const coats = [{ id: "old", lengths: { sleeveReach: null, flatWidth: null, backLength: null } }, { id: "new", lengths: { sleeveReach: 52 * UM_PER_CM, flatWidth: null, backLength: null } }];
    expect(passDown(kids, coats, NOW)).toMatchObject({ lines: [], left: ["moon", "star"].sort(), spare: ["new"] });
  });

  it("has nothing to say about nobody", () => {
    expect(passDown([], [], NOW)).toEqual({ lines: [], left: [], spare: [], wanted: [] });
    expect(passDown([], [coat("new", 52, 44)], NOW).spare).toEqual(["new"]);
  });
});

/* ----------------------------- against everything ------------------------- */

function dice(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

type Score = readonly number[];
const over = (a: Score, b: Score) => {
  for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return a[index]! > b[index]!;
  return false;
};

const inLine = (kids: readonly PoolKid[]) => kids.filter(({ waits, next }) => waits && !next).sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1));

/** What a plan is worth, written out as the rules say it, in the order of the rules. */
function score(kids: readonly PoolKid[], coats: readonly PoolCoat[], gets: ReadonlyMap<string, string>): Score {
  const worn = new Set(kids.flatMap(({ wears }) => wears ?? []));
  const line = inLine(kids);
  const served = line.filter(({ id }) => gets.has(id));
  const bare = served.filter(({ wears }) => wears === null);
  const sum = (of: (one: PoolKid) => number, list = served) => list.reduce((all, one) => all + of(one), 0);
  const here = (one: PoolKid) => (worn.has(gets.get(one.id)!) ? 0 : 1);
  return [
    bare.length,
    sum(here, bare),
    sum(({ since }) => 7 + Math.min(365, Math.floor((NOW - since) / DAY))),
    sum((one) => line.length - line.indexOf(one)),
    sum(here),
    -sum((one) => {
      const { delta } = reach(coats.find(({ id }) => id === gets.get(one.id))!.lengths, one.need);
      return Math.max(Math.round(delta.sleeveReach! / 1000), Math.round(delta.flatWidth! / 1000));
    }),
  ];
}

const smaller = (a: PoolKid, b: PoolKid) => a.need.sleeveReach < b.need.sleeveReach || (a.need.sleeveReach === b.need.sleeveReach && a.need.flatWidth < b.need.flatWidth);

/**
 * Every plan that keeps the rules, one after the other, and the best of them.
 * A coat that a smaller kid at home could wear leaves the house only if each
 * of them gets one that hangs at the closet. `strict`: it never does.
 */
function best(kids: readonly PoolKid[], coats: readonly PoolCoat[], strict = false): { score: Score; gets: Map<string, string> } {
  const wearer = new Map(kids.flatMap((one) => (one.wears ? [[one.wears, one] as const] : [])));
  const kept = new Set(kids.flatMap(({ next }) => next ?? []));
  const line = inLine(kids);
  const may = new Map(line.map((one) => [one.id, new Set<string>()]));
  const atHome = new Map<string, string[]>();
  for (const each of coats) {
    const from = wearer.get(each.id);
    if (kept.has(each.id) || (from && !from.waits && !from.next)) continue;
    const fits = line.filter((one) => one !== from && reach(each.lengths, one.need).answer === "reaches" && (!from || one.wears === null || smaller(one, from)));
    atHome.set(each.id, fits.filter(({ home }) => from?.home !== undefined && home === from.home).map(({ id }) => id));
    for (const one of fits) may.get(one.id)!.add(each.id);
  }
  const gets = new Map<string, string>();
  const used = new Set<string>();
  let found: { score: Score; gets: Map<string, string> } | null = null;
  const go = (index: number): void => {
    if (index === line.length) {
      // Whoever gives a coat away has got another.
      for (const id of used) if (wearer.has(id) && !wearer.get(id)!.next && !gets.has(wearer.get(id)!.id)) return;
      for (const [to, id] of gets) {
        const own = atHome.get(id)!;
        if (own.length > 0 && !own.includes(to) && (strict || own.some((one) => !gets.has(one) || wearer.has(gets.get(one)!)))) return;
      }
      const worth = score(kids, coats, gets);
      if (!found || over(worth, found.score)) found = { score: worth, gets: new Map(gets) };
      return;
    }
    go(index + 1);
    const one = line[index]!;
    for (const id of may.get(one.id)!) {
      if (used.has(id)) continue;
      used.add(id);
      gets.set(one.id, id);
      go(index + 1);
      gets.delete(one.id);
      used.delete(id);
    }
  };
  go(0);
  return found!;
}

/** Most of them wear one that was right a year or two ago. That is where lines come from. */
function town(roll: (below: number) => number, most: number, sameDay = false): { kids: PoolKid[]; coats: PoolCoat[] } {
  const kids = Array.from({ length: 1 + roll(most) }, (_, index): PoolKid => {
    const wears = roll(4) ? `w${index}` : null;
    return { id: `k${index}`, need: need(42 + roll(18), 36 + roll(8)), wears, waits: wears === null || roll(5) > 0, since: sameDay ? NOW - index : NOW - roll(40) * DAY - roll(3), home: roll(2) ? `h${roll(2)}` : undefined };
  });
  const coats = [
    ...kids.flatMap(({ wears, need: { sleeveReach, flatWidth } }) => (wears ? [coat(wears, sleeveReach / UM_PER_CM - 5 + roll(7), flatWidth / UM_PER_CM - 1 + roll(9))] : [])),
    ...Array.from({ length: roll(4) }, (_, index) => coat(`c${index}`, 44 + roll(18), 38 + roll(12))),
  ];
  // Now and then one of them has something waiting at the closet already.
  const ready = kids.find(({ waits }) => waits);
  const fits = ready && roll(4) === 0 ? coats.find(({ id, lengths }) => id.startsWith("c") && reach(lengths, ready.need).answer === "reaches") : undefined;
  if (ready && fits) ready.next = fits.id;
  return { kids, coats };
}

describe("against every plan there is", () => {
  it("is as good as the best of them, and breaks no rule, in 4000 small towns", () => {
    const roll = dice(31);
    let [lines, longest, kept, home, open, taller, missed] = [0, 0, 0, 0, 0, 0, 0];
    for (let round = 0; round < 4000; round += 1) {
      const { kids, coats } = town(roll, 6);
      const of = new Map(kids.map((one) => [one.id, one]));
      const plan = passDown(kids, coats, NOW);
      const all = plan.lines.flat();
      const gets = new Map(all.map(({ coat, to }) => [to, coat]));
      expect(new Set(all.map((pass) => pass.coat)).size).toBe(all.length);
      expect(gets.size).toBe(all.length);
      for (const line of plan.lines) {
        expect(line[0]!.from).toBeNull();
        line.forEach((pass, index) => {
          const to = of.get(pass.to)!;
          expect(reach(coats.find(({ id }) => id === pass.coat)!.lengths, to.need).answer).toBe("reaches");
          expect(to.waits).toBe(true);
          if (index === 0) return;
          const from = of.get(pass.from!)!;
          expect([pass.from, pass.coat]).toEqual([line[index - 1]!.to, from.wears]);
          if (to.wears !== null) expect(smaller(to, from)).toBe(true);
          else if (!smaller(to, from)) taller += 1;
          if (from.home !== undefined && from.home === to.home) home += 1;
        });
        longest = Math.max(longest, line.length);
        if (line.length > 1) lines += 1;
      }
      for (const { id, next } of kids) if (next) {
        expect(gets.get(id)).toBe(next);
        kept += 1;
      }
      const planned = new Map([...gets].filter(([id]) => !of.get(id)!.next));
      const [ours, strict, free] = [score(kids, coats, planned), best(kids, coats, true).score, best(kids, coats).score];
      // A coat leaves a home that could use it only if more kids are helped that way. Otherwise it is the best plan in which none does.
      if (!over(free.slice(0, 3), strict.slice(0, 3))) expect(ours).toEqual(strict);
      else {
        open += 1;
        expect(over(strict, ours)).toBe(false);
        if (over(free, ours)) missed += 1;
      }
      // Everybody and everything is accounted for.
      expect([...planned.keys(), ...plan.left].sort()).toEqual(inLine(kids).map(({ id }) => id).sort());
      // The order in which they are written down does not matter.
      const again = passDown([...kids].reverse(), [...coats].reverse(), NOW);
      expect(new Map(again.lines.flat().map(({ coat, to }) => [to, coat]))).toEqual(gets);
      expect(again.wanted).toEqual(plan.wanted);
    }
    // And there was something to get wrong.
    expect(lines).toBeGreaterThan(300);
    expect(longest).toBeGreaterThan(3);
    expect(kept).toBeGreaterThan(50);
    expect(home).toBeGreaterThan(50);
    expect(open).toBeGreaterThan(3);
    expect(taller).toBeGreaterThan(3);
    // And wherever it is better that a coat leaves the house, it finds the best plan for that, too.
    expect(missed).toBe(0);
  });

  it("knows what one more coat would do, as well as planning it all again, in 1500 small towns", () => {
    const roll = dice(77);
    let most = 0;
    for (let round = 0; round < 1500; round += 1) {
      // Everybody has waited the same number of days, so the best plan also says how many it helps.
      const { kids: some, coats } = town(roll, 6, true);
      // With homes it is a good guess: one more coat can also change what has to stay in the house.
      const kids = some.map((one) => ({ ...one, home: undefined }));
      const plan = passDown(kids, coats, NOW);
      expect(plan.wanted.map(({ kid }) => kid).sort()).toEqual([...plan.left].sort());
      const before = best(kids, coats);
      for (const { kid: id, helps, warms } of plan.wanted) {
        const one = kids.find((each) => each.id === id)!;
        const after = best(kids.map((each) => (each === one ? { ...each, next: "extra" } : each)), [...coats, { id: "extra", lengths: { ...one.need, backLength: null } }]);
        expect(helps).toBe(1 + (after.score[2]! - before.score[2]!) / 7);
        expect(warms).toBe((one.wears === null ? 1 : 0) + after.score[0]! - before.score[0]!);
        most = Math.max(most, helps);
      }
    }
    expect(most).toBeGreaterThan(3);
  });

  it("is quick for a whole town", () => {
    const roll = dice(5);
    const kids = Array.from({ length: 400 }, (_, index): PoolKid => {
      const wears = roll(4) ? `w${index}` : null;
      return { id: `k${index}`, need: need(36 + roll(40), 30 + roll(20)), wears, waits: wears === null || roll(2) === 0, since: NOW - roll(90) * DAY, home: roll(3) ? undefined : `h${roll(60)}` };
    });
    const coats = [
      ...kids.flatMap((one) => (one.wears ? [coat(one.wears, one.need.sleeveReach / UM_PER_CM - 4 + roll(6), one.need.flatWidth / UM_PER_CM + roll(6))] : [])),
      ...Array.from({ length: 60 }, (_, index) => coat(`r${index}`, 36 + roll(40), 32 + roll(26))),
    ];
    const started = performance.now();
    const plan = passDown(kids, coats, NOW);
    const took = performance.now() - started;
    expect(moved(plan)).toBeGreaterThan(80);
    expect(plan.wanted.length).toBeGreaterThan(20);
    expect(took).toBeLessThan(2000);
  });
});
