/**
 * Which coat reaches which child. Pure functions over tape measurements,
 * used by the server when a small coat comes over the counter and by the
 * browser when a parent types two numbers or somebody checks an outgrown
 * coat at home, so they always give the same answer.
 *
 * A waiting child is a sleeve and a width. Nothing here knows, or could
 * know, a name, an age or a size label.
 */

import { UM_PER_CM, isValidLengthUm } from "@/lib/measure/units";

/** What the tape measures, always in this order and always the same way. */
export const DIMENSIONS = ["sleeveReach", "flatWidth", "backLength"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** Tape lengths of a coat in µm. null: not taped yet. It is never guessed. */
export type Lengths = Record<Dimension, number | null>;

/** Back length is shown and never refuses a coat: a long coat is still warm. */
export const DECIDES = ["sleeveReach", "flatWidth"] as const;
export type Decides = (typeof DECIDES)[number];

/** What a child needs: how far the sleeve must reach, and how wide. */
export type Need = Record<Decides, number>;

/**
 * Never smaller, and only this much bigger. A coat goes over a jumper, so it
 * needs more room than a shirt: with 4 cm on every length, only 9 of 40
 * same-size pairs of a light top and a warm jacket passed on published youth
 * spec sheets. These two limits passed 27. Not yet checked on real coats.
 */
export const ROOM_TO_GROW: Need = { sleeveReach: 6 * UM_PER_CM, flatWidth: 12 * UM_PER_CM };

export type Answer =
  | "reaches" // sleeve and width taped, neither short, neither far too big
  | "short" // at least one length is too small
  | "big" // nothing is too small, at least one is too big
  | "unknown"; // something still needs the tape

export interface Reach {
  answer: Answer;
  /** Coat minus child, in µm. null: that one is not taped. */
  delta: Record<Decides, number | null>;
  /** The first length that decides it, in the order they are taped. */
  because: Decides | null;
}

export function reach(coat: Lengths, child: Need): Reach {
  const delta: Reach["delta"] = { sleeveReach: null, flatWidth: null };
  let [short, big, unknown]: Array<Decides | null> = [null, null, null];
  for (const dimension of DECIDES) {
    const taped = coat[dimension];
    if (!isValidLengthUm(taped)) {
      unknown ??= dimension;
      continue;
    }
    const more = taped - child[dimension];
    delta[dimension] = more;
    // Both ends count as fitting.
    if (more < 0) short ??= dimension;
    else if (more > ROOM_TO_GROW[dimension]) big ??= dimension;
  }
  // A known miss outranks a gap: a length nobody has taped cannot rescue a
  // sleeve that is already known to be too short.
  if (short) return { answer: "short", delta, because: short };
  if (big) return { answer: "big", delta, because: big };
  if (unknown) return { answer: "unknown", delta, because: unknown };
  return { answer: "reaches", delta, because: null };
}

/**
 * Too small, but by no more than this on either length. Somebody with the
 * child in front of them may still want it, so the page says by how much and
 * leaves it to them. The closet itself never offers one.
 */
export const NEARLY = 2 * UM_PER_CM;

export const nearly = ({ answer, delta }: Reach): boolean =>
  answer === "short" && DECIDES.every((dimension) => delta[dimension] !== null && delta[dimension] >= -NEARLY && delta[dimension] <= ROOM_TO_GROW[dimension]);

export interface Waiting {
  id: string;
  lengths: Need;
  /** When the hanger went up. The place in line. */
  since: number;
}

/** Everyone a coat reaches, longest wait first. */
export function whoItReaches<T extends Waiting>(coat: Lengths, waiting: readonly T[]): T[] {
  return waiting.filter((child) => reach(coat, child.lengths).answer === "reaches").sort((a, b) => a.since - b.since || a.id.localeCompare(b.id));
}

/** Coats that reach a child, closest first: smallest largest difference. */
export function whatReaches<T extends { id: string; lengths: Lengths }>(child: Need, coats: readonly T[]): T[] {
  return coats
    .map((coat) => ({ coat, result: reach(coat.lengths, child) }))
    .filter(({ result }) => result.answer === "reaches")
    .map(({ coat, result }) => ({ coat, worst: Math.max(...DECIDES.map((dimension) => result.delta[dimension]!)) }))
    .sort((a, b) => a.worst - b.worst || a.coat.id.localeCompare(b.coat.id))
    .map(({ coat }) => coat);
}
