import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SHAPES } from "@/lib/closet/cards";
import { COATS, MAY_COME, begin, coatOf, fitOf, grow, passed, planOf } from "@/lib/practice/pool";
import { CARDS } from "@/lib/shared/contract";

/** What the page of the coat pool shows, and says about it in words. */

const line = (...args: Parameters<typeof planOf>) => planOf(...args).passes.map(({ coat, from, to }) => `${coat}: ${from ?? "closet"} > ${to}`);

describe("the example on the page of the pool", () => {
  it("gives four kids a coat that fits when one comes in", () => {
    const start = begin();
    expect(start.kids.map((kid) => fitOf(kid, kid.wears)?.delta.sleeveReach ?? null)).toEqual([-60_000, -60_000, -60_000, null]);
    expect(line(start)).toEqual(["yellow: closet > moon", "gray: moon > boat", "blue: boat > leaf", "mint: leaf > star"]);
    const end = passed(start, planOf(start));
    expect(end.kids.map((kid) => fitOf(kid, kid.wears)!.answer)).toEqual(["reaches", "reaches", "reaches", "reaches"]);
    expect([end.came, planOf(end).passes, planOf(end).left]).toEqual([null, [], []]);
  });

  it("does it again when they have grown, and by then three coats are on their third kid", () => {
    const first = begin();
    const later = grow(passed(first, planOf(first)));
    expect(later.kids).toHaveLength(5);
    expect(planOf(later).left).toEqual([]);
    expect(line(later)).toEqual(["green: closet > moon", "yellow: moon > boat", "gray: boat > leaf", "blue: leaf > star", "mint: star > fish"]);
    const end = passed(later, planOf(later));
    expect(end.worn).toEqual({ green: 1, yellow: 2, gray: 3, blue: 3, mint: 3 });
  });

  it("helps fewer kids the smaller the coat is, and knows what is missing then", () => {
    const all = MAY_COME.map((came) => planOf(begin(came)));
    expect(all.map(({ passes }) => passes.length)).toEqual([4, 3, 2, 1]);
    expect(all.map(({ left }) => left)).toEqual([[], ["moon"], ["moon", "boat"], ["moon", "boat", "leaf"]]);
    expect(all.map(({ wanted }) => wanted && [wanted.need.sleeveReach / 10_000, wanted.helps])).toEqual([null, [62, 1], [62, 2], [62, 3]]);
  });

  it("never leaves a coat with nobody, whatever came in and however long it goes on", () => {
    for (const came of MAY_COME) {
      let now = begin(came);
      for (const next of [(example: typeof now) => example, grow]) {
        now = next(now);
        const plan = planOf(now);
        const hung = new Set([now.came, ...now.kids.map(({ wears }) => wears)].filter(Boolean));
        now = passed(now, plan);
        expect(new Set([now.came, ...now.kids.map(({ wears }) => wears)].filter(Boolean)), came).toEqual(hung);
      }
    }
  });

  it("has a picture of every coat, and an outline for every card", () => {
    for (const { hung } of COATS) expect(existsSync(path.join(process.cwd(), "public", hung.url)), hung.url).toBe(true);
    expect(Object.keys(SHAPES).sort()).toEqual([...CARDS].sort());
    expect(coatOf("yellow").title).toBe("Yellow puffer coat");
  });
});
