/**
 * From the grown-ups' rail to the children's, through the hole in the tag.
 * Sheets stand one behind the other: the card of the tag, the cloth of the
 * coats on the rail, and one last card. Every one has the same hole in it, in
 * the shape of a child's coat, and the eye goes through all of them.
 *
 * Only numbers in here. On the screen lengths are in pixels, on a sheet in
 * millimetres. Into the depth, 1 is how far the eye is from the tag before it
 * starts.
 */

import { MIDDLE } from "@/lib/tag/distance";
import { COAT_SIZE } from "@/lib/tag/shape";

export const SECONDS = 1.7;
/** As far as it goes while the next page is not there yet. */
export const GATE = 0.74;

/** From one sheet to the next. */
const GAP = 0.2;
/** From the tag to the wall behind the person, and from the last card to the children's rail. */
const WALL = 2.4;
const BEYOND = 1.35;

/** A rectangle that lies inside the shape, from the middle of the hole: sideways, up and down. */
export const FREE = { side: 27, up: 19, down: COAT_SIZE.height - MIDDLE - 5 } as const;

const clamp = (value: number, from = 0, to = 1) => Math.min(to, Math.max(from, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, value: number) => {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface Point {
  x: number;
  y: number;
}

/** What was at 0,0 is now at x,y, and everything is s times as big. */
export interface View extends Point {
  s: number;
}

export interface Hole extends Point {
  /** Pixels per millimetre. */
  k: number;
  /** How the tag hangs, in radians. */
  turn: number;
  /** false: nothing is cut out there yet. */
  open: boolean;
}

export interface Way {
  W: number;
  H: number;
  /** The hole in the tag, where it is on the screen. */
  from: Hole;
  /** How many coats to go through. */
  cloths: number;
}

export interface Sheet {
  /** Pixels per millimetre. Infinity: it is behind us. */
  k: number;
  /** How far its hole is cut, 0 to 1. */
  open: number;
  /** From the eye. */
  away: number;
}

export interface Moment {
  /** Where the middle of every hole is on the screen. */
  at: Point;
  turn: number;
  /** The card of the tag, then the coats, then the last card. */
  sheets: Sheet[];
  /** The first sheet of which anything can be seen. */
  first: number;
  /** The page we leave: the tag, and the person and the wall behind it. null: out of sight. */
  near: View | null;
  far: View;
  /** The page we are going to. */
  next: View;
}

/** Where the way ends on the screen. The hood is the narrow part, so the middle of the hole ends up high. */
export const landing = ({ W, H }: Pick<Way, "W" | "H">): Point => ({ x: W / 2, y: H * lerp(0.31, 0.42, clamp((W / H - 0.6) / 0.9)) });

/** From how many pixels per millimetre on nothing of a sheet is left on the screen. */
export const filling = ({ W, H }: Pick<Way, "W" | "H">, { x, y }: Point): number =>
  Math.max(Math.max(x, W - x) / FREE.side, y / FREE.up, (H - y) / FREE.down);

/** How much there still is of the last card and its shadow. Its edges are in the corners of the screen when the way ends. */
export const remains = (time: number): number => 1 - smooth(0.8, 1, time);

/** Slow at the hole. At the end the page already stands still, and only the last card still goes past. */
const travel = (t: number) => t * t * (2.35 - 1.35 * t);

export function moment(way: Way, time: number): Moment {
  const { W, H, from, cloths } = way;
  const t = clamp(time);
  const to = landing(way);
  const last = cloths + 1;
  const deep = GAP * last;
  // It ends where the last hole is bigger than the screen.
  const end = from.k / filling(way, to);
  // The way to the last hole gets shorter by the same share in every moment: that looks steady.
  const left = Math.exp(lerp(Math.log(1 + deep), Math.log(end), travel(t)));
  const w = left - deep;

  const over = smooth(0, 0.62, t);
  const at = { x: lerp(from.x, to.x, over), y: lerp(from.y, to.y, over) };
  const full = filling(way, at);

  const sheets = Array.from({ length: last + 1 }, (_, i): Sheet => {
    const away = w + GAP * i;
    const open = i === 0 ? (from.open ? 1 : 1 - (1 - clamp(t / 0.16)) ** 3) : 1 - (1 - clamp((t - 0.02 - (i - 1) * 0.026) / 0.25)) ** 3;
    return { k: away > 1e-3 ? from.k / away : Infinity, open, away };
  });
  const seen = sheets.findIndex(({ k, open }) => k * open < full * 0.9999);
  const first = seen < 0 ? sheets.length : seen;

  const middle = { x: W / 2, y: H / 2 };
  // The eye moves sideways too, or the hole would not stay in front of it.
  const side = { x: from.x - middle.x - w * (at.x - middle.x), y: from.y - middle.y - w * (at.y - middle.y) };
  const s = (1 + WALL) / (w + WALL);
  const q = (end + BEYOND) / (left + BEYOND);
  return {
    at,
    turn: from.turn,
    sheets,
    first,
    near: first > 0 ? null : { x: at.x - from.x / w, y: at.y - from.y / w, s: 1 / w },
    far: { x: middle.x * (1 - s) - side.x / (w + WALL), y: middle.y * (1 - s) - side.y / (w + WALL), s },
    next: { x: at.x - q * to.x, y: at.y - q * to.y, s: q },
  };
}
