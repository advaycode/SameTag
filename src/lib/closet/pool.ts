/**
 * The pool: who gets which coat when many kids pass theirs on.
 *
 * Nobody can shrink a coat, but a line of kids can. The biggest one gets what
 * came in, their old one fits the next, and so on, until something small
 * comes out at the end. So this looks at all kids and all coats at once, and
 * never at one coat alone.
 *
 * What holds for every plan it makes:
 *
 *   1. Nobody gives up a coat before there is another one for them.
 *   2. What gets too small goes to a smaller kid in the same home first. The
 *      pool gets what nobody there can wear, or needs: if each of them gets
 *      one that hangs at the closet, and more kids are helped that way, the
 *      old one may leave the house.
 *   3. As few kids as possible are left without any coat. If there is one in
 *      the house for a kid who has none, they wait for nobody else.
 *   4. Then as many kids as possible get one that fits. Every week that
 *      somebody has waited counts like one more kid, for up to a year.
 *   5. Between plans that are as good: whoever came first, then coats that
 *      are in the house already, then the closest fit, so that the big ones
 *      stay for the big kids.
 *   6. Every line begins with a coat that is really here. Kids never trade in
 *      a ring, so two families never have to come at the same minute.
 *
 * The same kids and coats always get the same plan. Nothing here knows, or
 * could know, a name or an age, and nothing here looks at a picture.
 */

import { assign, type Worth } from "./assign";
import { DECIDES, reach, type Lengths, type Need } from "./match";

export interface PoolKid {
  id: string;
  /** What the tape says of something that fits them now. */
  need: Need;
  /** The coat they wear. null: they have none. */
  wears: string | null;
  /** They need another one: they have none, or theirs is too small. */
  waits: boolean;
  /** Since when. The place in line. */
  since: number;
  /** A coat that is kept for them at the closet already. */
  next?: string | null;
  /** Not these: they were on, and no good. */
  not?: readonly string[];
  /** Who looks after them: the same word for every kid in one home. */
  home?: string;
}

export interface PoolCoat {
  id: string;
  lengths: Lengths;
}

/** One coat goes from a hanger, or from a kid, to the next kid. */
export interface Pass {
  coat: string;
  /** Who wears it until then. null: it hangs at the closet. */
  from: string | null;
  to: string;
}

/** A size that is not here. */
export interface Wanted {
  /** The kid whose size it is. */
  kid: string;
  /** How many kids would get one that fits, if it came in. */
  helps: number;
  /** How many of those have no coat at all. */
  warms: number;
}

export interface Plan {
  /** Each begins with a coat at the closet, and every pass makes the next one possible. The longest comes first. */
  lines: Pass[][];
  /** Kids who need another coat, and there is none for them yet. Longest wait first. */
  left: string[];
  /** Coats at the closet that nobody who waits can use. */
  spare: string[];
  /** One for each who is left, the one that would help the most first. */
  wanted: Wanted[];
}

const DAY = 24 * 60 * 60 * 1000;
/** So many days of waiting count like one more kid. */
const A_KID = 7;
/** Nobody counts for more than a year. */
const MOST_DAYS = 365;
const MM = 1000;

const byWait = (a: PoolKid, b: PoolKid) => a.since - b.since || (a.id < b.id ? -1 : 1);

/** Is the second one smaller? By the sleeve, and with the same sleeve by the width. */
const goesDown = (from: Need, to: Need) => to.sleeveReach < from.sleeveReach || (to.sleeveReach === from.sleeveReach && to.flatWidth < from.flatWidth);

/** How much bigger than the kid, in whole millimetres: the length where it is most, as on the page that shows the coats. null: it does not fit. */
function room(coat: PoolCoat, kid: PoolKid): number | null {
  const { answer, delta } = reach(coat.lengths, kid.need);
  if (answer !== "reaches" || kid.not?.includes(coat.id)) return null;
  return Math.max(...DECIDES.map((dimension) => Math.round(delta[dimension]! / MM)));
}

export function passDown(kids: readonly PoolKid[], coats: readonly PoolCoat[], now: number): Plan {
  const first = draft(kids, coats, now, new Set());
  const homes = kids.flatMap(({ home }) => home ?? []);
  if (first.left.length === 0 || new Set(homes).size === homes.length) return planOf(first);
  // Keeping a coat in the house helps nobody if the smaller kid there gets another one anyway. So every home
  // may let go of everything, and each one where somebody would miss it is taken out again.
  for (const gives = new Set(homes); ; ) {
    const open = draft(kids, coats, now, gives);
    if (open.missed.size === 0) return planOf(open.worth > first.worth ? open : first);
    for (const home of open.missed) gives.delete(home);
  }
}

interface Draft extends Omit<Plan, "wanted"> {
  wanted: () => Wanted[];
  /** What `assign` has made as big as it can be, without what only settles a tie. */
  worth: number;
  /** Homes that lose a coat which a smaller kid there could wear, and that kid is not getting one that hangs at the closet. */
  missed: Set<string>;
}

/** What would help is looked up once, for the plan that it is going to be. */
const planOf = ({ lines, left, spare, wanted }: Draft): Plan => ({ lines, left, spare, wanted: wanted() });

/** `gives`: homes that may let go of a coat although somebody there could wear it. */
function draft(kids: readonly PoolKid[], coats: readonly PoolCoat[], now: number, gives: ReadonlySet<string>): Draft {
  const who = new Map(kids.map((kid) => [kid.id, kid]));
  const wearer = new Map(kids.flatMap((kid) => (kid.wears === null ? [] : [[kid.wears, kid] as const])));
  const kept = new Map(kids.flatMap((kid) => (kid.next ? [[kid.next, kid] as const] : [])));

  const line = kids.filter((kid) => kid.waits && !kid.next).sort(byWait);
  /** At the closet and free, or on somebody who is about to get another. */
  const going = coats
    .filter(({ id }) => {
      const kid = wearer.get(id);
      return !kept.has(id) && (!kid || kid.waits || Boolean(kid.next));
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));

  // What counts more is worth more than everything after it can add up to.
  const n = line.length;
  const near = n * 1000 + 1;
  const early = (n + 1) * near;
  const all = n * (A_KID + MOST_DAYS) + 1;
  const first = (n + 1) * all;

  const worth = line.map((): Array<Worth | null> => going.map(() => null));
  /** Who could wear a coat in the home that it would leave. */
  const atHome = new Map<string, PoolKid[]>();
  going.forEach((coat, column) => {
    const from = wearer.get(coat.id);
    // Whoever has none passes nothing on, so a line that reaches them ends there and can never become a ring.
    const rooms = line.map((kid) => (kid === from || (from && kid.wears !== null && !goesDown(from.need, kid.need)) ? null : room(coat, kid)));
    const kin = from?.home === undefined ? [] : line.filter((kid, index) => kid.home === from.home && rooms[index] !== null);
    const stays = kin.length > 0 && !gives.has(from!.home!);
    if (kin.length > 0) atHome.set(coat.id, kin);
    line.forEach((kid, index) => {
      // Nothing changes for them, and then nobody else can have it.
      if (kid === from) worth[index]![column] = [0, 0];
      const loose = rooms[index];
      if (loose == null || (stays && kid.home !== from!.home)) return;
      const days = Math.min(MOST_DAYS, Math.max(0, Math.floor((now - kid.since) / DAY)));
      worth[index]![column] = [(kid.wears === null ? first + (from ? 0 : all) : 0) + A_KID + days, (n - index) * early + (from ? 0 : near) - Math.min(loose, 999)];
    });
  });
  // To go on without one, for those who have none to keep.
  line.forEach((kid, index) => line.forEach((_, other) => worth[index]!.push(other === index && kid.wears === null ? [0, 0] : null)));

  const { given, without } = assign(worth);
  const getsOne = (index: number, place: number) => place < going.length && going[place]!.id !== line[index]!.wears;
  const gets = new Map<string, string>([...kept].map(([coat, kid]) => [coat, kid.id]));
  given.forEach((place, index) => {
    if (getsOne(index, place)) gets.set(going[place]!.id, line[index]!.id);
  });

  const lines = coats
    .filter(({ id }) => gets.has(id) && !wearer.has(id))
    .map(({ id }) => {
      const passes: Pass[] = [];
      for (let [coat, from]: [string | null, string | null] = [id, null]; coat !== null && gets.has(coat); ) {
        const to: string = gets.get(coat)!;
        passes.push({ coat, from, to });
        [coat, from] = [who.get(to)!.wears, to];
      }
      return passes;
    })
    .sort((a, b) => b.length - a.length || byWait(who.get(a[0]!.to)!, who.get(b[0]!.to)!));

  // What if one came in that only this kid can wear? Then their old one is free, and the others move up.
  const wanted = () =>
    line
      .flatMap((kid, index) => {
        if (getsOne(index, given[index]!)) return [];
        const own = { kid: kid.id, helps: 1, warms: kid.wears === null ? 1 : 0, since: kid.since };
        for (const [other, place] of without(index)) {
          const more = Number(getsOne(other, place)) - Number(getsOne(other, given[other]!));
          own.helps += more;
          if (line[other]!.wears === null) own.warms += more;
        }
        return [own];
      })
      .sort((a, b) => b.warms - a.warms || b.helps - a.helps || a.since - b.since || (a.kid < b.kid ? -1 : 1))
      .map(({ kid, helps, warms }) => ({ kid, helps, warms }));

  const sure = new Set(lines.map(([first]) => first!.to));
  const missed = lines.flat().flatMap(({ coat, from, to }) => {
    const home = who.get(from ?? "")?.home;
    return home !== undefined && who.get(to)!.home !== home && atHome.get(coat)?.some(({ id }) => !sure.has(id)) ? [home] : [];
  });
  return {
    lines,
    left: line.filter((_, index) => !getsOne(index, given[index]!)).map(({ id }) => id),
    spare: coats.filter(({ id }) => !wearer.has(id) && !gets.has(id)).map(({ id }) => id),
    wanted,
    worth: given.reduce((sum, place, index) => sum + worth[index]![place]![0], 0),
    missed: new Set(missed),
  };
}

/** How many kids get another coat. */
export const moved = ({ lines }: Pick<Plan, "lines">): number => lines.reduce((sum, line) => sum + line.length, 0);
