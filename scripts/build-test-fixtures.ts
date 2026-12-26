/**
 * Draws the image files the automated tests upload. They are plain shapes
 * made in code: no photograph and no real person is involved.
 * Run with: npm run fixtures:build
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

/** A coat on a wooden floor, seen from above. */
const COAT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="900" height="1200">
<defs><pattern id="floor" width="75" height="800" patternUnits="userSpaceOnUse"><rect width="75" height="800" fill="#b3875c"/><rect width="2" height="800" fill="#8d6843"/></pattern></defs>
<rect width="600" height="800" fill="url(#floor)"/>
<path d="M262 92 L338 92 L352 116 C392 124 424 138 444 168 L512 512 L462 526 L418 330 L432 716 L168 716 L182 330 L138 526 L88 512 L156 168 C176 138 208 124 248 116 Z" fill="#27477a"/>
</svg>`;

const FIGURE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="900" height="1200">
<rect width="600" height="800" fill="#dcd6c8"/>
<ellipse cx="300" cy="120" rx="46" ry="56" fill="#b9b0a0" stroke="#2a2723" stroke-width="4"/>
<path d="M260,190 L190,220 L150,470 L190,480 L224,300 L220,520 L200,770 H270 L300,560 L330,770 H400 L380,520 L376,300 L410,480 L450,470 L410,220 L340,190 Z" fill="#b9b0a0" stroke="#2a2723" stroke-width="4" stroke-linejoin="round"/>
<text x="300" y="40" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" fill="#2a2723">TEST FIGURE, NOT A PERSON</text>
</svg>`;

async function main(): Promise<void> {
  const dir = path.join(process.cwd(), "tests", "fixtures");
  await mkdir(dir, { recursive: true });
  await sharp(Buffer.from(FIGURE)).jpeg({ quality: 88 }).toFile(path.join(dir, "figure.jpg"));
  await sharp(Buffer.from(FIGURE)).resize(1200, 900, { fit: "cover" }).jpeg({ quality: 88 }).toFile(path.join(dir, "figure-wide.jpg"));
  await sharp(Buffer.from(COAT)).jpeg({ quality: 90 }).toFile(path.join(dir, "coat.jpg"));
  await sharp({ create: { width: 64, height: 64, channels: 3, background: "#888888" } }).png().toFile(path.join(dir, "tiny.png"));
  await writeFile(path.join(dir, "not-an-image.jpg"), "This is plain text pretending to be a JPEG.\n", "utf8");
  // A file with a JPEG signature and nothing valid after it.
  await writeFile(path.join(dir, "broken.jpg"), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]));
  console.log("fixtures written to tests/fixtures");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
