/**
 * Every page stands in front of the wall from the volunteer's photo. Text on
 * it has to be readable whatever colour that wall turns out to be.
 */

export const INK = "#15171a";

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two #rrggbb colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** What small letters need. */
const ENOUGH = 4.5;

/** Ink, black or white: the first that can be read on this wall. */
export function onWall(wall: string): string {
  if (contrast(INK, wall) >= ENOUGH) return INK;
  return contrast("#ffffff", wall) >= ENOUGH ? "#ffffff" : "#000000";
}

function mix(a: string, b: string, part: number): string {
  const [x, y] = [a, b].map((hex) => Number.parseInt(hex.slice(1), 16)) as [number, number];
  return `#${[16, 8, 0].map((bits) => Math.round(((x >> bits) & 255) * (1 - part) + ((y >> bits) & 255) * part).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Words have one ink from top to bottom, and the floor below a light wall may
 * be dark. Behind them it is as dark as that ink can stand, and no darker.
 */
export function behindInk(colour: string, wall: string): string {
  const ink = onWall(wall);
  if (contrast(ink, colour) >= ENOUGH) return colour;
  let [some, many] = [0, 1];
  for (let turn = 0; turn < 8; turn += 1) {
    const part = (some + many) / 2;
    if (contrast(ink, mix(wall, colour, part)) >= ENOUGH) some = part;
    else many = part;
  }
  return mix(wall, colour, some);
}
