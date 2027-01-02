import { passDown, type Pass, type Wanted } from "@/lib/closet/pool";
import { reach, type Lengths, type Need, type Reach } from "@/lib/closet/match";
import { UM_PER_CM } from "@/lib/measure/units";
import type { Card, HungDTO } from "@/lib/shared/contract";

import garments from "./pool.json";

/**
 * The example on the page of the coat pool: a few kids, their coats, and one
 * that came in. The kids and the sizes are made up. Who gets which coat is
 * not: that is the plan the closet itself makes, for these numbers.
 */

export interface PoolCoat {
  id: string;
  title: string;
  color: string;
  lengths: Lengths;
  hung: HungDTO;
}

interface ExampleKid {
  card: Card;
  need: Need;
  /** null: they have none. */
  wears: string | null;
}

export interface Example {
  /** Everybody has grown since the beginning. */
  later: boolean;
  /** What came in. null: it is on a hook by now. */
  came: string | null;
  /** From the biggest to the smallest, as they hang there. */
  kids: ExampleKid[];
  /** How many of them have worn each coat. */
  worn: Record<string, number>;
}

const um = (cm: number) => Math.round(cm * UM_PER_CM);
const need = (sleeve: number, width: number): Need => ({ sleeveReach: um(sleeve), flatWidth: um(width) });

export const COATS: readonly PoolCoat[] = garments.map(({ id, title, color, sleeve, width, hung }) => ({
  id,
  title,
  color,
  lengths: { sleeveReach: um(sleeve), flatWidth: um(width), backLength: null },
  hung: hung as HungDTO,
}));
export const coatOf = (id: string): PoolCoat => COATS.find((coat) => coat.id === id)!;

/** What may come in, the biggest first. The bigger it is, the more kids get one. */
export const MAY_COME = ["yellow", "brown", "lilac", "olive"] as const;

const KIDS: readonly ExampleKid[] = [
  { card: "moon", need: need(62, 41), wears: "gray" },
  { card: "boat", need: need(54, 37), wears: "blue" },
  { card: "leaf", need: need(46, 33), wears: "mint" },
  { card: "star", need: need(38, 29), wears: null },
];
const NEW_KID: ExampleKid = { card: "fish", need: need(38, 29), wears: null };
/** One size up. */
const GROWN = need(8, 4);
const COMES_LATER = "green";

export const begin = (came: string = MAY_COME[0]): Example => ({
  later: false,
  came,
  kids: KIDS.map((kid) => ({ ...kid })),
  worn: Object.fromEntries(KIDS.flatMap(({ wears }) => (wears === null ? [] : [[wears, 1]]))),
});

/** Everybody is bigger, there is somebody new, and somebody has brought another coat. */
export const grow = (example: Example): Example => ({
  later: true,
  came: COMES_LATER,
  kids: [...example.kids.map((kid) => ({ ...kid, need: { sleeveReach: kid.need.sleeveReach + GROWN.sleeveReach, flatWidth: kid.need.flatWidth + GROWN.flatWidth } })), { ...NEW_KID }],
  worn: example.worn,
});

export const fitOf = ({ need }: ExampleKid, coat: string | null): Reach | null => (coat === null ? null : reach(coatOf(coat).lengths, need));

export interface ExamplePlan {
  /** One after the other, as they have to happen. */
  passes: Pass[];
  /** Pictures of those who have to wait on. */
  left: Card[];
  /** What would help the most of them. */
  wanted: (Wanted & { need: Need }) | null;
}

export function planOf({ kids, came }: Example): ExamplePlan {
  const coats = COATS.filter(({ id }) => id === came || kids.some(({ wears }) => wears === id));
  const waits = (kid: ExampleKid) => fitOf(kid, kid.wears)?.answer !== "reaches";
  // They all came on the same day, the biggest first.
  const { lines, left, wanted } = passDown(kids.map((kid, index) => ({ id: kid.card, need: kid.need, wears: kid.wears, waits: waits(kid), since: index })), coats, kids.length);
  const [most] = wanted;
  return { passes: lines.flat(), left: left as Card[], wanted: most ? { ...most, need: kids.find(({ card }) => card === most.kid)!.need } : null };
}

/** The same kids, once every coat is where it goes. */
export function passed(example: Example, { passes }: Pick<ExamplePlan, "passes">): Example {
  const gets = new Map(passes.map(({ coat, to }) => [to, coat]));
  const worn = { ...example.worn };
  for (const { coat } of passes) worn[coat] = (worn[coat] ?? 0) + 1;
  return { ...example, came: passes.some(({ coat }) => coat === example.came) ? null : example.came, kids: example.kids.map((kid) => ({ ...kid, wears: gets.get(kid.card) ?? kid.wears })), worn };
}
