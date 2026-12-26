import "server-only";

import sharp from "sharp";

/**
 * Lifts a garment off the floor it was photographed on, so the real piece
 * can hang on the rail. No model and no outside service: the picture's own
 * edge says what the background looks like, and everything connected to the
 * edge that looks like it is removed.
 *
 * It is allowed to fail. A busy carpet or a piece that fills the frame gives
 * no clean cut, and then the page hangs up a paper shape in the coat's own
 * colour instead. The original photo is never changed.
 */

export interface Mask {
  width: number;
  height: number;
  /** 1 where the garment is. */
  data: Uint8Array;
}

export interface Cutout {
  /** WebP with transparency, trimmed to the garment. */
  bytes: Uint8Array;
  width: number;
  height: number;
  points: HangPoints;
}

/** Where a cut-out garment hangs from, and where its sleeves end, in pixels. */
export interface HangPoints {
  /** Top of the collar, in the middle. */
  hook: [number, number];
  cuffL: [number, number];
  cuffR: [number, number];
}

export interface CutoutResult {
  cutout: Cutout | null;
  /** The garment's main colour, as #rrggbb. Known even when the cut failed. */
  color: string;
}

const WORK_SIDE = 900;
const OUT_SIDE = 900;

/* ------------------------------- colour -------------------------------- */

const linear = Float32Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** sRGB bytes to OKLab, where equal distances look equally different. */
function toLab(rgb: Uint8Array, count: number): Float32Array {
  const lab = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const r = linear[rgb[i * 3]!]!;
    const g = linear[rgb[i * 3 + 1]!]!;
    const b = linear[rgb[i * 3 + 2]!]!;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    lab[i * 3] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    lab[i * 3 + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    lab[i * 3 + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  return lab;
}

/** Shadows change lightness far more than colour, so lightness counts less. */
const L_WEIGHT = 0.55;

function distance(lab: Float32Array, i: number, centre: readonly number[]): number {
  const dl = (lab[i * 3]! - centre[0]!) * L_WEIGHT;
  const da = lab[i * 3 + 1]! - centre[1]!;
  const db = lab[i * 3 + 2]! - centre[2]!;
  return Math.sqrt(dl * dl + da * da + db * db);
}

/* ------------------------------ background ------------------------------ */

/** The few colours that make up the picture's edge. Deterministic. */
function backgroundColours(lab: Float32Array, ring: number[]): number[][] {
  const at = (i: number) => [lab[i * 3]!, lab[i * 3 + 1]!, lab[i * 3 + 2]!];
  const centres: number[][] = [at(ring[0]!)];
  // Farthest-point seeding, so a two-tone floor gets a centre for each tone.
  while (centres.length < 4) {
    let far = ring[0]!;
    let best = -1;
    for (const i of ring) {
      const d = Math.min(...centres.map((centre) => distance(lab, i, centre)));
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (best < 0.02) break;
    centres.push(at(far));
  }
  let counts = centres.map(() => 0);
  for (let round = 0; round < 6; round += 1) {
    const sums = centres.map(() => [0, 0, 0]);
    counts = centres.map(() => 0);
    for (const i of ring) {
      let near = 0;
      let best = Infinity;
      centres.forEach((centre, k) => {
        const d = distance(lab, i, centre);
        if (d < best) {
          best = d;
          near = k;
        }
      });
      counts[near]! += 1;
      for (let c = 0; c < 3; c += 1) sums[near]![c]! += lab[i * 3 + c]!;
    }
    centres.forEach((centre, k) => {
      if (counts[k]! > 0) for (let c = 0; c < 3; c += 1) centre[c] = sums[k]![c]! / counts[k]!;
    });
  }
  // A colour that only a sliver of the edge has is the garment poking out.
  return centres.filter((_, k) => counts[k]! >= ring.length * 0.08);
}

function ringOf(width: number, height: number): number[] {
  const depth = Math.max(2, Math.round(Math.min(width, height) * 0.02));
  const ring: number[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x < depth || y < depth || x >= width - depth || y >= height - depth) ring.push(y * width + x);
    }
  }
  return ring;
}

interface Regions {
  /** -1: in none of them. */
  label: Int32Array;
  sizes: number[];
}

/** Label connected regions where `inside` is true. */
function regions(inside: (i: number) => boolean, width: number, height: number): Regions {
  const label = new Int32Array(width * height).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < label.length; start += 1) {
    if (label[start] !== -1 || !inside(start)) continue;
    const id = sizes.length;
    let size = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      size += 1;
      const x = i % width;
      const y = (i - x) / width;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (label[n] === -1 && inside(n)) {
          label[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  return { label, sizes };
}

/** What is no wider than this many pixels is a line on the floor, and not cloth. */
const LINE = 6;

/**
 * The joint between two boards can be as far from the floor's colours as a
 * coat is, and it runs right under the coat, so the two would be one shape.
 * But it is thin. Made smaller by half a line and larger again, the mask loses
 * it and keeps everything that is as wide as cloth.
 */
function withoutLines(mask: Uint8Array, width: number, height: number): Uint8Array {
  /** 1 where every pixel within `reach` is `value`, or 0 with `value` 0: smaller, and larger. */
  const move = (from: Uint8Array, reach: number, value: 0 | 1): Uint8Array => {
    const along = (source: Uint8Array, step: number, length: number, next: number, lines: number): Uint8Array => {
      const to = new Uint8Array(source.length);
      for (let line = 0; line < lines; line += 1) {
        for (let at = 0; at < length; at += 1) {
          let all: number = value;
          for (let k = Math.max(0, at - reach); k <= Math.min(length - 1, at + reach); k += 1) {
            if (source[line * next + k * step] !== value) {
              all = 1 - value;
              break;
            }
          }
          to[line * next + at * step] = all;
        }
      }
      return to;
    };
    return along(along(from, 1, width, width, height), width, height, 1, width);
  };
  // One pixel more on the way back, so that round corners come back whole. Never more than there was.
  const back = move(move(mask, LINE / 2, 1), LINE / 2 + 1, 0);
  return back.map((value, i) => value & mask[i]!);
}

/**
 * The length of the outline, over the root of the area: 3.5 for a circle, 4.4
 * to 8.6 for our own coats on eight different floors. Where a coat has the
 * colour of the floor it is lost in patches, and what is left has 12 or more.
 */
const RAGGED = 10.5;

function outlineOf(mask: Uint8Array, width: number, height: number): number {
  let edge = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (!mask[i]) continue;
      if (x === 0 || !mask[i - 1]) edge += 1;
      if (x === width - 1 || !mask[i + 1]) edge += 1;
      if (y === 0 || !mask[i - width]) edge += 1;
      if (y === height - 1 || !mask[i + width]) edge += 1;
    }
  }
  return edge;
}

function areaOf(mask: Uint8Array): number {
  return mask.reduce((total, value) => total + value, 0);
}

function isRagged(mask: Uint8Array, width: number, height: number): boolean {
  return outlineOf(mask, width, height) > RAGGED * Math.sqrt(areaOf(mask));
}

/** The largest thing in the picture that is wider than a line. */
function largestPiece(mask: Uint8Array, width: number, height: number): Uint8Array {
  const cloth = withoutLines(mask, width, height);
  const pieces = regions((i) => cloth[i] === 1, width, height);
  const largest = pieces.sizes.indexOf(Math.max(...pieces.sizes));
  return cloth.map((_, i) => (pieces.label[i] !== -1 && pieces.label[i] === largest ? 1 : 0));
}

/** How far under the edge of what was found the true edge may lie, over its longer side. */
const UNDER = 0.03;
/** And how many pixels outside of it. */
const BEYOND = 6;
/** The least that a shadow leaves of the floor's light, as OKLab measures it. */
const DARKEST = 0.4;
/** How far a colour in that shadow may be from the floor's own. */
const TINT = 0.028;
/** With more than this in the colour of the shadow, it is the coat's own colour. */
const OWN = 0.25;
const LEVELS = 512;

/**
 * A coat is thick, so it lies in a soft shadow, and close to the cloth that
 * shadow is as far from the floor's colour as a coat is. The coat would hang
 * on the rail with a strip of floor around it. But a shadow fades, and a coat
 * ends. So the outline moves to where the picture changes most: everything
 * near it is flooded from outside and from inside, the calmest places first,
 * and it runs where the two meet. From outside, only what has the floor's own
 * colour with less light on it can be reached.
 */
function withoutShadow(mask: Uint8Array, width: number, height: number, lab: Float32Array, colours: number[][]): Uint8Array {
  const count = width * height;
  const steps = [-1, 1, -width, width];
  const box = boxAround(mask.map((value) => value * 255), width, height)!;
  const under = Math.max(4, Math.round(Math.max(box.width, box.height) * UNDER));

  const [OPEN, COAT, FLOOR] = [0, 1, 2];
  const side = mask.map((value) => (value ? COAT : FLOOR));
  /** The pixels around the picture's edge stay as they are, so everything that is open has neighbours. */
  const within = (i: number) => {
    const x = i % width;
    return x >= 3 && x < width - 3 && i >= width * 3 && i < count - width * 3;
  };
  const open = (was: number, deep: number) => {
    let front: number[] = [];
    for (let i = 0; i < count; i += 1) if (side[i] === was && within(i) && steps.some((step) => side[i + step] !== was)) front.push(i);
    for (let k = 0; k < deep; k += 1) {
      const next: number[] = [];
      for (const i of front) {
        if (side[i] !== was) continue;
        side[i] = OPEN;
        for (const step of steps) if (side[i + step] === was && within(i + step)) next.push(i + step);
      }
      front = next;
    }
  };
  open(COAT, under);
  open(FLOOR, BEYOND);

  const inShadow = (i: number): boolean => {
    const [l, a, b] = [lab[i * 3]!, lab[i * 3 + 1]!, lab[i * 3 + 2]!];
    return colours.some(([L, A, B]) => {
      const left = Math.min(1, Math.max(DARKEST, (l * L! + a * A! + b * B!) / (L! * L! + A! * A! + B! * B!)));
      return Math.hypot(l - left * L!, a - left * A!, b - left * B!) < TINT;
    });
  };
  // Between a sleeve and the body there is floor deep inside of what was
  // found. It is narrow, and it goes on to the outside.
  let deep = 0;
  const dark = mask.map((_, i) => {
    if (side[i] !== COAT) return 0;
    deep += 1;
    return inShadow(i) ? 1 : 0;
  });
  if (areaOf(dark) < deep * OWN) {
    const wide = withoutLines(dark, width, height);
    const gaps = regions((i) => wide[i] === 1, width, height);
    const [rim, ways] = [gaps.sizes.map(() => 0), gaps.sizes.map(() => 0)];
    gaps.label.forEach((id, i) => {
      if (id === -1) return;
      if (steps.some((step) => gaps.label[i + step] !== id)) rim[id]! += 1;
      if (steps.some((step) => side[i + step] === OPEN)) ways[id]! += 1;
    });
    gaps.label.forEach((id, i) => {
      if (id !== -1 && ways[id]! > 2 && gaps.sizes[id]! * 2 < rim[id]! * under) side[i] = OPEN;
    });
  }

  /** How different the two sides of a pixel are. A few rows together, so that a weave is not an edge. */
  const change = (i: number): number => {
    let sum = 0;
    for (const [out, along] of [[1, width], [width, 1]] as const) {
      for (let c = 0; c < 3; c += 1) {
        let d = 0;
        for (let k = -2; k <= 2; k += 1) for (let far = 1; far <= 2; far += 1) d += lab[(i + k * along + far * out) * 3 + c]! - lab[(i + k * along - far * out) * 3 + c]!;
        sum += (d / 10) ** 2;
      }
    }
    return Math.min(LEVELS - 1, Math.round(Math.sqrt(sum) * LEVELS));
  };
  const queue: number[][] = Array.from({ length: LEVELS }, () => []);
  side.forEach((value, i) => {
    if (value !== OPEN && within(i) && steps.some((step) => side[i + step] === OPEN)) queue[0]!.push(i);
  });
  for (let level = 0; level < LEVELS; level += 1) {
    const now = queue[level]!;
    for (let at = 0; at < now.length; at += 1) {
      const i = now[at]!;
      for (const step of steps) {
        const n = i + step;
        if (side[n] !== OPEN || (side[i] === FLOOR && mask[n] === 1 && !inShadow(n))) continue;
        side[n] = side[i]!;
        queue[Math.max(level, change(n))]!.push(n);
      }
    }
  }
  return side.map((value) => (value === COAT ? 1 : 0));
}

/** The wire of a hanger, with the shadow beside it, is no wider than this many pixels. */
const WIRE = 24;
/** What can be seen through its hook is at least this much of the picture. */
const HOOK = 0.0002;

/**
 * The floor inside the hook of a hanger is as small as the lining of a hood
 * or a check in the floor's colour. But those have cloth around them. In a
 * hook there is a wire on both sides and above, and behind it floor again.
 */
function throughHooks({ label, sizes }: Regions, outside: ReadonlySet<number>, width: number): number[] {
  const ends = new Map(sizes.flatMap((size, id) => (outside.has(id) || size < label.length * HOOK ? [] : [[id, { lefts: new Map<number, number>(), rights: new Map<number, number>(), tops: new Map<number, number>() }] as const])));
  label.forEach((id, i) => {
    const one = ends.get(id);
    if (!one) return;
    const x = i % width;
    if (!one.lefts.has(i - x)) one.lefts.set(i - x, i);
    one.rights.set(i - x, i);
    if (!one.tops.has(x)) one.tops.set(x, i);
  });
  const floorBehind = (i: number, step: number) => {
    for (let k = 1; k <= WIRE; k += 1) if (outside.has(label[i + k * step]!)) return true;
    return false;
  };
  const mostly = (edge: Map<number, number>, step: number) => [...edge.values()].filter((i) => floorBehind(i, step)).length * 2 >= edge.size;
  return [...ends].filter(([, { lefts, rights, tops }]) => mostly(lefts, -1) && mostly(rights, 1) && mostly(tops, -width)).map(([id]) => id);
}

/** Where is the garment? null when the picture gives no clean answer. */
export function findGarment(rgb: Uint8Array, width: number, height: number): Mask | null {
  const count = width * height;
  const lab = toLab(rgb, count);
  const ring = ringOf(width, height);
  const colours = backgroundColours(lab, ring);
  if (colours.length === 0) return null;

  const away = new Float32Array(count);
  for (let i = 0; i < count; i += 1) away[i] = Math.min(...colours.map((centre) => distance(lab, i, centre)));

  // How much the background varies by itself decides how much is allowed.
  const spread = ring.map((i) => away[i]!).sort((a, b) => a - b);
  const typical = spread[Math.floor(spread.length * 0.9)]!;
  const limit = Math.min(0.11, Math.max(0.035, typical * 1.7 + 0.012));

  const looksLikeFloor = regions((i) => away[i]! < limit, width, height);
  const outside = new Set<number>();
  for (const i of ring) if (looksLikeFloor.label[i]! >= 0) outside.add(looksLikeFloor.label[i]!);
  // Floor showing between a sleeve and the body never touches the edge.
  // Anything smaller is a button or a stripe, and belongs to the garment.
  looksLikeFloor.sizes.forEach((size, id) => {
    if (size > count * 0.004) outside.add(id);
  });
  for (const id of throughHooks(looksLikeFloor, outside, width)) outside.add(id);

  const found = largestPiece(
    Uint8Array.from({ length: count }, (_, i) => (looksLikeFloor.label[i]! >= 0 && outside.has(looksLikeFloor.label[i]!) ? 0 : 1)),
    width,
    height,
  );
  const touching = ring.reduce((total, i) => total + found[i]!, 0) / ring.length;
  const coverage = areaOf(found) / count;
  // Too little, too much, or running off the picture: not a clean cut.
  if (coverage < 0.08 || coverage > 0.82 || touching > 0.06) return null;
  if (isRagged(found, width, height)) return null;
  const exact = largestPiece(withoutShadow(found, width, height, lab, colours), width, height);
  return { width, height, data: isRagged(exact, width, height) ? found : exact };
}

/**
 * Reads the hanging points off the silhouette. Going down the outside of a
 * coat, the outline follows the sleeve and then jumps inwards to the body:
 * that jump is the end of the sleeve, whether the sleeves were laid along the
 * body or spread out. A coat without such a jump gets a sensible guess.
 */
export function hangPoints(alpha: Uint8Array, width: number, height: number, stride = 1, offset = 0): HangPoints {
  const solid = (x: number, y: number) => alpha[(y * width + x) * stride + offset]! > 127;
  const left = new Int32Array(height).fill(-1);
  const right = new Int32Array(height).fill(-1);
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width && left[y] === -1; x += 1) if (solid(x, y)) left[y] = x;
    if (left[y] === -1) continue;
    for (let x = width - 1; x >= 0 && right[y] === -1; x -= 1) if (solid(x, y)) right[y] = x;
    if (top === -1) top = y;
    bottom = y;
  }
  const guess: HangPoints = {
    hook: [Math.round(width / 2), Math.max(0, top)],
    cuffL: [Math.round(width * 0.12), Math.round(height * 0.72)],
    cuffR: [Math.round(width * 0.88), Math.round(height * 0.72)],
  };
  if (top === -1) return guess;

  const tall = bottom - top;
  const step = Math.max(2, Math.round(tall * 0.015));
  /** Half of a sleeve opening, seen from the front. */
  const half = Math.round(width * 0.06);
  const cuff = (edge: Int32Array, inwards: 1 | -1): [number, number] | null => {
    // The first jump counts. A rounded hem jumps too, at the very bottom.
    const last = bottom - Math.round(tall * 0.06) - step;
    const jump = (y: number) => (edge[y] === -1 || edge[y + step] === -1 ? 0 : (edge[y + step]! - edge[y]!) * inwards);
    let at = top + Math.round(tall * 0.3);
    while (at <= last && jump(at) < width * 0.05) at += 1;
    if (at > last) return null;
    while (at < last && jump(at + 1) >= jump(at)) at += 1;
    return [Math.round(edge[Math.max(top, at - step)]! + inwards * half), at];
  };
  let sum = 0;
  let count = 0;
  for (let y = top; y <= top + Math.round(tall * 0.03); y += 1) {
    if (left[y] === -1) continue;
    sum += (left[y]! + right[y]!) / 2;
    count += 1;
  }
  return { hook: [Math.round(sum / Math.max(1, count)), top], cuffL: cuff(left, 1) ?? guess.cuffL, cuffR: cuff(right, -1) ?? guess.cuffR };
}

/* --------------------------------- output -------------------------------- */

/** The smallest box with every visible pixel in it. */
function boxAround(alpha: Uint8Array, width: number, height: number): { left: number; top: number; width: number; height: number } | null {
  let [left, right, top, bottom] = [width, -1, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[y * width + x]! < 8) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (top === -1) top = y;
      bottom = y;
    }
  }
  return right === -1 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** Pixels this close to the outline are part coat and part floor. */
const MIXED = 2;

/**
 * A dark coat photographed on a sheet would get a light line around it, and a
 * pale one on wood a dark line. So the outermost pixels take the colour of the
 * cloth right next to them. Anything too thin to have an inside, like a cord,
 * keeps its own.
 */
function cleanEdge(cut: Uint8Array, width: number, height: number): void {
  const count = width * height;
  // Solid all around: along the rows first, then down the columns.
  const across = new Uint8Array(count);
  const known = new Uint8Array(count);
  for (let y = 0; y < height; y += 1) {
    for (let x = MIXED; x < width - MIXED; x += 1) {
      let solid = 1;
      for (let k = -MIXED; k <= MIXED && solid; k += 1) if (cut[(y * width + x + k) * 4 + 3]! < 250) solid = 0;
      across[y * width + x] = solid;
    }
  }
  for (let y = MIXED; y < height - MIXED; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let solid = 1;
      for (let k = -MIXED; k <= MIXED && solid; k += 1) if (!across[(y + k) * width + x]) solid = 0;
      known[y * width + x] = solid;
    }
  }
  let rest: number[] = [];
  for (let i = 0; i < count; i += 1) if (!known[i] && cut[i * 4 + 3]! > 0) rest.push(i);
  // One pixel further out each time.
  for (let round = 0; round < MIXED * 3 && rest.length > 0; round += 1) {
    const found: number[] = [];
    const left: number[] = [];
    for (const i of rest) {
      const x = i % width;
      const y = (i - x) / width;
      let [r, g, b, n] = [0, 0, 0, 0];
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
          const at = ny * width + nx;
          if (!known[at]) continue;
          r += cut[at * 4]!;
          g += cut[at * 4 + 1]!;
          b += cut[at * 4 + 2]!;
          n += 1;
        }
      }
      if (n === 0) {
        left.push(i);
        continue;
      }
      cut[i * 4] = Math.round(r / n);
      cut[i * 4 + 1] = Math.round(g / n);
      cut[i * 4 + 2] = Math.round(b / n);
      found.push(i);
    }
    for (const i of found) known[i] = 1;
    rest = left;
  }
}

function hex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
}

/** The middle colour of the garment, or of the middle of the picture. */
function mainColour(rgb: Uint8Array, width: number, height: number, mask: Mask | null): string {
  const channels: [number[], number[], number[]] = [[], [], []];
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = y * width + x;
      const central = x > width * 0.35 && x < width * 0.65 && y > height * 0.3 && y < height * 0.7;
      if (mask ? mask.data[i] !== 1 : !central) continue;
      for (let c = 0; c < 3; c += 1) channels[c]!.push(rgb[i * 3 + c]!);
    }
  }
  const middle = channels.map((values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 128);
  return hex(middle[0]!, middle[1]!, middle[2]!);
}

export async function cutGarment(input: Uint8Array): Promise<CutoutResult> {
  const small = await sharp(input)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: WORK_SIDE, height: WORK_SIDE, fit: "inside", withoutEnlargement: true })
    .blur(0.8)
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = small.info;
  let rgb = new Uint8Array(small.data);
  if (channels !== 3) {
    const packed = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i += 1) for (let c = 0; c < 3; c += 1) packed[i * 3 + c] = rgb[i * channels + Math.min(c, channels - 1)]!;
    rgb = packed;
  }

  const mask = findGarment(rgb, width, height);
  const color = mainColour(rgb, width, height, mask);
  if (!mask) return { cutout: null, color };

  const big = await sharp(input)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: OUT_SIDE, height: OUT_SIDE, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Growing the small mask with a soft resample gives a smooth edge. Pulling
  // the edge in a little keeps the floor's colour from showing as a halo.
  const alpha = await sharp(Buffer.from(mask.data.map((value) => value * 255)), { raw: { width, height, channels: 1 } })
    .resize(big.info.width, big.info.height, { fit: "fill", kernel: "cubic" })
    .blur(1.1)
    .linear(3.2, -390)
    .toColourspace("b-w")
    .raw()
    .toBuffer();

  // Colour and outline are put together by hand. In one sharp pipeline the
  // cropping runs before the outline is added, in whatever order it is written.
  const box = boxAround(alpha, big.info.width, big.info.height);
  if (!box) return { cutout: null, color };
  const size = { width: box.width, height: box.height };
  const cut = new Uint8Array(size.width * size.height * 4);
  for (let y = 0, to = 0; y < size.height; y += 1) {
    for (let x = 0, from = (box.top + y) * big.info.width + box.left; x < size.width; x += 1, from += 1, to += 4) {
      cut[to] = big.data[from * 3]!;
      cut[to + 1] = big.data[from * 3 + 1]!;
      cut[to + 2] = big.data[from * 3 + 2]!;
      cut[to + 3] = alpha[from]!;
    }
  }
  cleanEdge(cut, size.width, size.height);
  const points = hangPoints(cut, size.width, size.height, 4, 3);
  const bytes = await sharp(cut, { raw: { ...size, channels: 4 } }).webp({ quality: 86, alphaQuality: 92 }).toBuffer();
  return { cutout: { bytes: new Uint8Array(bytes), ...size, points }, color };
}
