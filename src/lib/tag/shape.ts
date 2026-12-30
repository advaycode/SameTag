/**
 * The tag, as one drawing. The paper one that gets printed and cut, and the
 * one on the screen, are the same shape at the same proportions, so the film,
 * the closet and the app all show the same object.
 *
 * Everything is in millimetres of the printed tag.
 */

type Segment = readonly number[];

/**
 * A small hooded coat, right half, from the top of the hood round to the
 * middle of the hem. x is measured from the centre line.
 */
const COAT_HALF: readonly Segment[] = [
  [11.5, 0, 18.6, 6.5, 19, 16.5], // hood
  [19.2, 22, 17.4, 26, 15.2, 28.8], // down to the neck
  [21.5, 30, 27.5, 32, 31.4, 36.4], // shoulder
  [37.5, 43.5, 44.8, 58.5, 50.4, 72.4], // outside of the sleeve
  [50.8, 73.4, 50.5, 74.2, 49.6, 74.6], // corner of the cuff
  [46.6, 76, 43.8, 77.2, 41, 78.4], // cuff
  [40.1, 78.8, 39.3, 78.4, 38.9, 77.6], // inside corner
  [35.6, 69.8, 32, 62.4, 27.6, 55.2], // inside of the sleeve
  [28, 68, 29.6, 83, 32, 96.4], // side
  [32.2, 97.6, 31.6, 98.6, 30.4, 98.8], // corner of the hem
  [21, 100.8, 10.5, 101.8, 0, 101.8], // hem
];

function mirrored(half: readonly Segment[]): string {
  let path = "M0 0";
  for (const [a, b, c, d, e, f] of half) path += `C${a} ${b} ${c} ${d} ${e} ${f}`;
  // Back up the other side: the same curves, reversed and mirrored.
  for (let index = half.length - 1; index >= 0; index -= 1) {
    const [a, b, c, d] = half[index]!;
    const start = index === 0 ? [0, 0] : half[index - 1]!.slice(4);
    path += `C${-c!} ${d} ${-a!} ${b} ${start[0] === 0 ? 0 : -start[0]!} ${start[1]}`;
  }
  return `${path}Z`;
}

/** Centred on x = 0, hood at y = 0. 101 wide, 102 tall: ten centimetres of missing coat. */
export const COAT_PATH = mirrored(COAT_HALF);

/** The right half again as points, from the top of the hood round to the middle of the hem. */
export function coatEdge(steps = 10): Array<[number, number]> {
  const points: Array<[number, number]> = [[0, 0]];
  for (const [a, b, c, d, e, f] of COAT_HALF as ReadonlyArray<readonly [number, number, number, number, number, number]>) {
    const [x, y] = points.at(-1)!;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const u = 1 - t;
      points.push([u * u * u * x + 3 * u * u * t * a + 3 * u * t * t * c + t * t * t * e, u * u * u * y + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * f]);
    }
  }
  return points;
}
export const COAT_SIZE = { width: 101.2, height: 101.8 } as const;
/** Middle of each cuff opening, where the yarn comes out. */
export const COAT_CUFF = { x: 45.3, y: 76.5 } as const;

/** A mitten hanging by its cuff at 0,0, thumb to the right. 15 wide, 19 tall. */
export const MITTEN_PATH =
  "M-4.4 0H4.4C5 0 5.3 .4 5.2 1L4.9 4.2C5.6 4.6 6.3 5.6 7.2 6.9C8.6 8.9 9.2 10.6 8.2 11.6C7 12.7 5.3 11.8 4.6 10.6C5 14.6 3.6 18.8 -.2 18.8C-4.6 18.8 -5.9 14.4 -5.6 10L-4.9 4.2L-5.2 1C-5.3 .4 -5 0 -4.4 0Z";
export const MITTEN_CUFF_PATH = "M-4.4 0H4.4C5 0 5.3 .4 5.2 1L4.9 4.2H-4.9L-5.2 1C-5.3 .4 -5 0 -4.4 0Z";

export const TAG = {
  width: 180,
  height: 260,
  /** The clipped corners that make it read as a price tag. */
  corner: 24,
  radius: 5,
  /** Where the yarn goes through. */
  eyelet: { x: 90, y: 14, r: 3 },
  /** Top of the hood. */
  coat: { x: 90, y: 27 },
  /** Two halves, the same number on both. */
  tear: 152,
  /** Keeps the lower half on the big coat after the tear. */
  lowerEyelet: { x: 165, y: 164, r: 3 },
} as const;

/** Outline of the whole tag, clockwise from the top left clip. */
export function tagOutline(): string {
  const { width: w, height: h, corner: c, radius: r } = TAG;
  return `M${c + r * 0.4} 0H${w - c - r * 0.4}Q${w - c + r * 0.3} 0 ${w - c + r} ${r * 0.8}L${w - r * 0.8} ${c - r * 0.2}Q${w} ${c + r * 0.5} ${w} ${c + r * 1.6}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${c + r * 1.6}Q0 ${c + r * 0.5} ${r * 0.8} ${c - r * 0.2}L${c - r} ${r * 0.8}Q${c - r * 0.3} 0 ${c + r * 0.4} 0Z`;
}

/** The coat-shaped hole, where it sits on the tag. */
export function tagHole(): string {
  return COAT_PATH.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x: string, y: string) => `${round(Number(x) + TAG.coat.x)} ${round(Number(y) + TAG.coat.y)}`);
}

const round = (value: number) => Math.round(value * 100) / 100;

const ring = ({ x, y, r }: { x: number; y: number; r: number }) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/** Everything that is cut or punched out of the card, for an even-odd fill. */
export function tagHoles(coat: boolean): string {
  return `${ring(TAG.eyelet)}${ring(TAG.lowerEyelet)}${coat ? tagHole() : ""}`;
}

/** What the tag says, in one line, for next to it: nobody there has read the tag yet. */
export function priceLine(sleeve: { from: number; to: number } | null): string {
  return sleeve ? "Free. Bring a small one for a kid, if you have one." : "Free. Just take it.";
}

/** The words on it, one line each, all the same size. */
export function tagLines(sleeve: { from: number; to: number } | null): string[] {
  return sleeve
    ? ["This coat is free.", "Bring a small one", "if you have one:", `sleeve ${sleeve.from} to ${sleeve.to} cm.`]
    : ["This one is free.", "Just take it."];
}
