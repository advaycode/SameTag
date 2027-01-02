import type { Card } from "@/lib/shared/contract";

/**
 * The pictures over the hooks, as outlines within 100 by 100. They have to be
 * told apart at the size of a stamp, so each of them is one dark shape.
 */

interface Shape {
  fill: string;
  /** What is only a line, with round ends. */
  line?: string;
}

export const SHAPES: Record<Card, Shape> = {
  star: { fill: "M48.1 13.5Q50 9 51.9 13.5L61.1 35.1Q62 37.4 64.5 37.6L87.9 39.7Q92.8 40.1 89.1 43.3L71.4 58.7Q69.5 60.3 70.1 62.7L75.3 85.6Q76.5 90.4 72.2 87.9L52.1 75.8Q50 74.5 47.9 75.8L27.8 87.9Q23.5 90.4 24.7 85.6L29.9 62.7Q30.5 60.3 28.6 58.7L10.9 43.3Q7.2 40.1 12.1 39.7L35.5 37.6Q38 37.4 38.9 35.1Z" },
  moon: { fill: "M41.5 12.3A40 40 0 1 0 85.4 58.8A32 32 0 1 1 41.5 12.3Z" },
  boat: { fill: "M10 64H90Q84 86 68 86H32Q16 86 10 64ZM47 56V12Q24 32 17 56ZM54 56V20Q74 34 80 56Z" },
  leaf: { fill: "M16 86C8 40 38 10 88 12C90 62 60 92 24 80Z" },
  fish: { fill: "M8 50C22 20 54 18 70 42L92 24Q84 50 92 76L70 58C54 82 22 80 8 50Z" },
  house: { fill: "M50 12L88 46H78V86H58V62H42V86H22V46H12Z" },
  cloud: { fill: "M26 76C4 76 4 48 26 48C26 22 60 18 66 40C90 36 98 76 72 76Z" },
  kite: { fill: "M60 6L90 34L56 66L32 26Z", line: "M56 66C50 78 38 70 32 78S16 84 12 94" },
  tree: { fill: "M50 8L72 36H62L82 62H66L88 84H56V96H44V84H12L34 62H18L38 36H28Z" },
  sun: { fill: "M50 28A22 22 0 1 1 50 72A22 22 0 1 1 50 28Z", line: "M82 50H94M72.6 72.6L81.1 81.1M50 82V94M27.4 72.6L18.9 81.1M18 50H6M27.4 27.4L18.9 18.9M50 18V6M72.6 27.4L81.1 18.9" },
  apple: { fill: "M50 36C40 26 12 26 12 56C12 76 30 94 41 94C46 94 47 91 50 91C53 91 54 94 59 94C70 94 88 76 88 56C88 26 60 26 50 36ZM52 27C52 13 62 6 74 6C74 20 64 27 52 27Z" },
  bell: { fill: "M45 12A5 5 0 0 1 55 12L54 15C68 18 73 30 73 44C73 60 79 66 86 74H14C21 66 27 60 27 44C27 30 32 18 46 15ZM38 80H62A12 12 0 0 1 38 80Z" },
};
