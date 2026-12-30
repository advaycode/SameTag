/**
 * The four little pictures in the menu of a phone: a coat, a small coat, the
 * tag and a hanger, from the app's own things.
 *
 *   npx tsx scripts/build-places.ts
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

import sharp, { type Sharp } from "sharp";

import { TAG, tagHoles, tagOutline } from "../src/lib/tag/shape";

const CLOSET = path.join(process.cwd(), "public", "closet");
const TO = path.join(CLOSET, "places");
const SIZE = 96;

const NOTHING = { r: 0, g: 0, b: 0, alpha: 0 };
/** `air`: pixels kept free above and below. A small coat is smaller here, too. */
const save = async (name: string, picture: Sharp, air = 0) => {
  const inside = await picture.resize(SIZE, SIZE - 2 * air, { fit: "contain", background: NOTHING }).png().toBuffer();
  return sharp(inside).extend({ top: air, bottom: air, background: NOTHING }).webp({ quality: 88 }).toFile(path.join(TO, `${name}.webp`));
};

/** On white card a white tag needs an edge. The hole shows what the tag is about: a coat that is not there. */
const tag = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -34 ${TAG.width + 28} ${TAG.height + 40}" width="416" height="600">
  <path d="M${TAG.eyelet.x} ${TAG.eyelet.y}C${TAG.eyelet.x - 5} -6 ${TAG.eyelet.x + 6} -16 ${TAG.eyelet.x} -34" fill="none" stroke="#c5221c" stroke-width="8"/>
  <path d="${tagOutline()}${tagHoles(true)}" fill="#fbfaf7" fill-rule="evenodd" stroke="#15171a" stroke-width="7" stroke-linejoin="round"/>
</svg>`;

mkdirSync(TO, { recursive: true });
void Promise.all([
  save("coat", sharp(path.join(CLOSET, "coats", "camel-overcoat.webp")).trim()),
  save("small", sharp(path.join(CLOSET, "small", "yellow-raincoat.webp")).trim(), 13),
  save("hanger", sharp(path.join(CLOSET, "props", "hanger.webp")).trim()),
  save("tag", sharp(Buffer.from(tag))),
]).then((made) => console.log(made.map(({ size }) => `${size} bytes`).join(", ")));
