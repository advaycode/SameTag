/**
 * The words that go with a tape measure. Kept next to the rule they explain,
 * and free of any page, so every sentence can be tested.
 */

import { UM_PER_CM, UM_PER_IN, formatLength, formatNumber, type ParseFailure, type Unit } from "@/lib/measure/units";

import { WRONG_PARTS, type AskDTO, type CounterResponse, type ProviderCall, type TagDTO, type TakesDTO, type WrongPart } from "@/lib/shared/contract";

import { DECIDES, ROOM_TO_GROW, nearly, type Dimension, type Need, type Reach } from "./match";

/** What is looked at when a picture is held against the real coat, as a page says it. */
export const partName = (part: WrongPart): string => (part === "colour" ? "color" : part);
export const PARTS: readonly string[] = WRONG_PARTS.map(partName);

export const LENGTH_NAME: Record<Dimension, string> = {
  sleeveReach: "Sleeve",
  flatWidth: "Width",
  backLength: "Back",
};

/** In centimetres. What is outside is no coat but a slip of the finger, or a tape in the other unit: 24 inches is the sleeve of a child, 24 cm of nobody. */
export const LIMITS: Record<Dimension, readonly [least: number, most: number]> = {
  sleeveReach: [25, 120],
  flatWidth: [20, 100],
  backLength: [25, 160],
};

/** One way to lay the tape, for every coat and for every child. */
export const HOW_TO_TAPE: Record<Dimension, string> = {
  sleeveReach: "from the middle of the back of the neck, over the shoulder, to the end of the sleeve.",
  flatWidth: "zipped up and flat, armpit to armpit.",
  backLength: "neck seam to hem.",
};

/** For whoever looks at home for a coat in the size a tag asks for. Most people would start at the shoulder, and find that no coat of theirs is long enough. */
export const TAPE_LINE = `Measure ${HOW_TO_TAPE.sleeveReach}`;

/** "Sleeve 84 cm, width 56 cm". A length nobody has taped is said, not guessed. */
export function sizeLine(lengths: Partial<Record<Dimension, number | null>>, unit: Unit, whose?: string): string {
  const parts = (["sleeveReach", "flatWidth"] as const).map((dimension) => {
    const um = lengths[dimension] ?? null;
    return `${LENGTH_NAME[dimension].toLowerCase()} ${um === null ? "not measured yet" : formatLength(um, unit)}`;
  });
  const line = whose ? `${whose}: ${parts.join(", ")}` : parts.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** "62 to 68 cm", from whole centimetres. */
function range({ from, to }: { from: number; to: number }, unit: Unit): string {
  if (unit === "cm") return `${from} to ${to}\u00a0cm`;
  // Rounded to a quarter inch, towards the inside, so it never asks for less.
  const quarter = (cm: number, round: (value: number) => number) => round((cm / 2.54) * 4) / 4;
  return `${quarter(from, Math.ceil)} to ${quarter(to, Math.floor)}\u00a0in`;
}

/** What a tag asks for. The paper one is in centimetres, so that is what it is stored in. */
export const askLine = (ask: { from: number; to: number }, unit: Unit): string => `Sleeve ${range(ask, unit)}.`;

/** What a coat has to measure to fit somebody who needs this much. */
export const spanLine = (um: number, dimension: keyof Need, unit: Unit): string =>
  range({ from: Math.ceil(um / UM_PER_CM), to: Math.floor((um + ROOM_TO_GROW[dimension]) / UM_PER_CM) }, unit);

/** The one coat that would help the most, for whoever asks what to look out for. */
export const bestLine = ({ sleeveReach, flatWidth, helps }: NonNullable<CounterResponse["best"]>, unit: Unit): string =>
  `One coat could help up to ${helps} kids: sleeve ${spanLine(sleeveReach, "sleeveReach", unit)}, width ${spanLine(flatWidth, "flatWidth", unit)}.`;

/** What one small coat sets off. Nobody is told who. */
export const movesLine = (moves: number): string | null => (moves > 1 ? `Because of it, up to ${moves} kids can get one that fits, one after the other.` : null);

/** The same inside a sentence, after a colon. */
const askedFor = (ask: AskDTO, unit: Unit): string => askLine(ask, unit).replace("Sleeve", "sleeve");

/** What has to be written on the paper tag of a big coat. */
export const paperLine = (ask: AskDTO, unit: Unit): string => `This coat is free. Bring a small one if you have one: ${askedFor(ask, unit)}`;

/** For somebody who keeps a coat: which small one would help, and that it can also be none. */
export function bringLine({ ask, printed }: Pick<TagDTO, "ask" | "printed">, unit: Unit): string {
  if (!ask) return printed ? "The size on your half is here already. Just come." : "";
  if (asPrinted(ask, printed)) return `Bring a small coat if you have one: ${askedFor(ask, unit)} If not, come anyway.`;
  return `The size on your half is here already. Still missing: ${askedFor(ask, unit)} If you have none, come anyway.`;
}

const asPrinted = (ask: AskDTO, printed: AskDTO | null): boolean => !printed || (printed.from === ask.from && printed.to === ask.to);

/** The same with the tag right before them. Its size needs no saying then, but what it is for does. */
export function wantedLine(tag: Pick<TagDTO, "ask" | "printed">, unit: Unit, practice: boolean): string {
  if (!tag.ask || !asPrinted(tag.ask, tag.printed)) return bringLine(tag, unit);
  return `${practice ? "In a real closet, a kid this size is waiting for a coat." : "There is no coat here yet for a kid this size."} If you have none, come anyway.`;
}

/** Paper keeps its words. These tags have to say something else from now on, one line for each size. */
export function rewriteLines(tags: ReadonlyArray<{ no: string | null; ask: AskDTO | null }>, unit: Unit): string[] {
  const numbers = new Map<string, string[]>();
  for (const { no, ask } of tags) {
    if (no === null) continue;
    const words = ask ? askLine(ask, unit) : "This one is free. Just take it.";
    numbers.set(words, [...(numbers.get(words) ?? []), no]);
  }
  return [...numbers].map(([words, nos]) => `Write the paper ${nos.length === 1 ? "tag" : "tags"} of ${listOf(nos)} again: ${words}`);
}

/** Where a small coat belongs that did not go to the child it was kept for. Another one may be waiting for it already. */
export const placeLine = ({ title, keptFor }: { title: string; keptFor: string | null }): string =>
  keptFor ? `${title} fits ${keptFor} too, so it stays behind the counter.` : `Hang ${title} on the rail for kids.`;

/** "24", "24 and 26", "24, 26 and 27" */
export const listOf = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** Why coats have no picture. What happened to several of them is said once. */
export function reasonsOf(items: ReadonlyArray<{ no: string | null; title: string; message: string | null }>): Array<{ coats: string; why: string }> {
  const reasons = new Map<string, string[]>();
  for (const { no, title, message } of items) if (message) reasons.set(message, [...(reasons.get(message) ?? []), no ?? title]);
  return [...reasons].map(([why, coats]) => ({ coats: coats.length > 8 ? `${coats.length} coats` : listOf(coats), why }));
}

/**
 * How a coat reaches a child, in a few words. The rule is exact, but nobody
 * tapes a coat to the millimetre, so this says whole centimetres or half
 * inches: never more room than there is, and never a coat that is too long by
 * what another one next to it has to grow.
 */
export function reachLine(reach: Reach, unit: Unit): string {
  const { answer, because, delta } = reach;
  const step = unit === "cm" ? UM_PER_CM : UM_PER_IN / 2;
  const about = (um: number, round: (steps: number) => number) => {
    const steps = round(Math.abs(um) / step);
    return steps === 0 ? null : formatLength(steps * step, unit);
  };
  const off = because === null ? 0 : (delta[because] ?? 0);
  switch (answer) {
    case "reaches": {
      const grow = about(delta.sleeveReach ?? 0, Math.floor);
      return grow ? `Fits, ${grow} to grow` : "Just fits";
    }
    case "short": {
      const short = DECIDES.flatMap((dimension) => (delta[dimension]! < 0 ? { by: delta[dimension]!, too: dimension === "sleeveReach" ? "too short" : "too narrow" } : []));
      // Whoever may keep it all the same has to know both. Of one that nobody will want, the bigger one says enough.
      const said = nearly(reach) ? short : short.sort((a, b) => a.by - b.by).slice(0, 1);
      const line = said.map(({ by, too }) => `${about(by, Math.round) ?? "just"} ${too}`).join(" and ");
      return line.charAt(0).toUpperCase() + line.slice(1);
    }
    case "big":
      return `${about(off, Math.ceil)} too ${because === "sleeveReach" ? "long" : "wide"}`;
    case "unknown":
      return `${because === "sleeveReach" ? "Sleeve" : "Width"} not measured yet`;
  }
}

/** What is wrong with a number somebody typed. */
export function lengthProblem(reason: ParseFailure | "out-of-range", unit: Unit, dimension: Dimension): string {
  const [least, most] = LIMITS[dimension].map((limit) => formatNumber(limit * UM_PER_CM, unit, 0));
  switch (reason) {
    case "empty":
      return "Type a number.";
    case "not-a-number":
      return unit === "cm" ? "Digits only, like 62 or 62.5." : "Digits only, like 24 or 24.5.";
    case "too-precise":
      return "One or two digits after the point are plenty.";
    default:
      return `That has to be between ${least} and ${most} ${unit}.`;
  }
}

/** "19.2 s", "1 min 31 s". Rounded down for a clock that is running. */
export function seconds(ms: number, digits: 0 | 1 = 1): string {
  const total = ms / 1000;
  if (total >= 100) {
    const whole = Math.round(total);
    return `${Math.floor(whole / 60)}\u00a0min ${whole % 60}\u00a0s`;
  }
  return `${digits === 1 ? (Math.round(total * 10) / 10).toFixed(1) : Math.floor(total)}\u00a0s`;
}

/** "0:47", for the clock of a whole rail. */
export function clock(ms: number): string {
  const whole = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "Sat, Dec 26, 6 pm", in the reader's own time. A date without a time is that day everywhere. No line ends between "Dec" and "26", or before "pm". */
export function day(iso: string, options: { time?: boolean; year?: boolean } = {}): string {
  const at = new Date(iso.includes("T") ? iso : `${iso}T00:00:00`);
  const date = at.toLocaleDateString("en-US", { weekday: options.year ? undefined : "short", day: "numeric", month: "short", year: options.year ? "numeric" : undefined }).replace(/(\p{L}) (\d)/u, "$1\u00a0$2");
  if (!options.time) return date;
  const minutes = at.getMinutes();
  const hours = at.getHours();
  return `${date}, ${hours % 12 || 12}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}\u00a0${hours < 12 ? "am" : "pm"}`;
}

/** Until when somebody can come for something. Only on the last day does the hour matter. */
export function beforeLine(iso: string, now = Date.now()): string {
  const last = day(iso);
  return last === day(new Date(now).toISOString()) ? `today before ${day(iso, { time: true }).split(", ").at(-1)}` : `before ${last}`;
}

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "6 of 7 match", "1 of 7 pictures matches": how many pictures look like the coat they are of. */
export const matching = (n: number, all: string): string => `${n} of ${all} ${n === 1 ? "matches" : "match"}`;

/** Of the small coats that came in: those that were not on their way to a charity already. */
export function extraLine({ smallIn, extra }: Pick<CounterResponse["counts"], "smallIn" | "extra">): string | null {
  if (extra === 0) return null;
  if (smallIn === 1) return "It was not on its way to a charity.";
  return extra === 1 ? "1 of them was not on its way to a charity." : `${extra} of them were not on their way to a charity.`;
}

/** One line on the back of a tag, and the call it stands for. */
export interface BackLine {
  text: string;
  call: ProviderCall["endpoint"];
}

/**
 * How a picture was made, from the calls that made it. Calls that failed on
 * the way are not in the list, so it never claims to be all of them.
 */
export function backLines(calls: readonly ProviderCall[], ms: number | null): BackLine[] {
  const lines: BackLine[] = [];
  const of = (what: ProviderCall["what"]) => calls.filter((call) => call.what === what);
  const [photo, piece, start, checks] = [of("photo")[0], of("piece")[0], of("start")[0], of("check")];
  const sent = (call: ProviderCall) => (call.reused ? "sent earlier" : "sent once");
  if (photo) lines.push({ text: `Person photo, ${sent(photo)}.`, call: photo.endpoint });
  if (piece) lines.push({ text: `Coat photo, ${sent(piece)}.`, call: piece.endpoint });
  if (start) lines.push({ text: `Try-on started in ${seconds(start.ms)}.`, call: start.endpoint });
  const [check] = checks;
  if (check) lines.push({ text: `Asked ${checks.length === 1 ? "once" : `${checks.length} times`}${ms === null ? "" : `, ready within ${seconds(ms)}`}.`, call: check.endpoint });
  return lines;
}

/** Broken into two lines as evenly as it goes: how many letters the longer one has. */
export function halved(title: string): number {
  const words = title.split(" ");
  const longer = words.slice(1).map((_, i) => Math.max(words.slice(0, i + 1).join(" ").length, words.slice(i + 1).join(" ").length));
  return Math.min(title.length, ...longer);
}

/** What every live picture takes, for one that was made without any of it. */
export const LIVE_CALLS: readonly BackLine[] = [
  { text: "Person photo, sent once.", call: "POST /images" },
  { text: "Coat photo, sent once.", call: "POST /images" },
  { text: "Try-on started.", call: "POST /tryons" },
  { text: "Asked until it is ready.", call: "GET /tryons/{id}" },
];

/** How long visitors have waited for live pictures: all of them together, never only the best one. */
export function takesLine(takes: TakesDTO | null): string | null {
  if (!takes) return null;
  const missed = takes.missed > 0 ? ` ${takes.missed} more gave no picture.` : "";
  if (takes.count === 1) return `The first wait so far.${missed}`;
  return `All ${takes.count} waits so far: middle ${seconds(takes.middleMs)}, slowest ${seconds(takes.slowestMs)}.${missed}`;
}
