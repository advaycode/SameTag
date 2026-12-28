/**
 * Collects the rendered coats into the one file the practice closet reads:
 *
 *   npm run practice:build
 *
 * Each art folder writes a garments.json next to its renders. This checks
 * that every picture is really there, measures it, and refuses to build a
 * practice closet that would not work. Nothing is sent anywhere.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public", "closet");
const OUT = path.join(ROOT, "src", "lib", "practice", "garments.json");
/** Later folders replace earlier ones where an id appears twice. */
const FOLDERS = ["garments", "puffers"];

interface Entry {
  id: string;
  for: "adult" | "child";
  title: string;
  color: string;
  cm: { sleeve: number; width: number; back: number };
  worn: { file: string } | null;
  hung: { file: string; ppcm: number; hook: [number, number]; cuffL: [number, number]; cuffR: [number, number]; hanger?: boolean };
}

/** The picture that comes out wrong on purpose, so whoever practises checking has something to find (art/people/wear.py). */
const WRONG = { id: "olive-parka", part: "colour", file: "worn/olive-parka-wrong.jpg" };

/** The order on the rail, from left to right. Whatever is not named comes after. */
const ORDER = [
  "denim-sherpa", "charcoal-herringbone", "green-plaid", "camel-overcoat", "navy-peacoat", "olive-parka", "long-black-puffer", "rust-puffer",
  "yellow-raincoat", "navy-duffle", "lilac-puffer", "navy-parka", "sunny-puffer", "teal-fleece",
];

function inPublic(file: string): string {
  const clean = file.replace(/^(public\/)?closet\//, "").replace(/^\/+/, "");
  const full = path.join(PUBLIC, clean);
  if (!existsSync(full)) throw new Error(`Missing picture: public/closet/${clean}`);
  return clean;
}

const hex = (value: number) => Math.round(value).toString(16).padStart(2, "0");

async function picture(file: string, walls: boolean) {
  const clean = inPublic(file);
  const bytes = readFileSync(path.join(PUBLIC, clean));
  const { width, height } = await sharp(bytes).metadata();
  let wall: [string, string] = ["#ffffff", "#ffffff"];
  if (walls) {
    const { data, info } = await sharp(bytes).removeAlpha().resize({ width: 60, height: 80, fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    const side = (x0: number) =>
      `#${[0, 1, 2]
        .map((c) => {
          const list: number[] = [];
          for (let y = 0; y < 40; y += 1) for (let x = x0; x < x0 + 2; x += 1) list.push(data[(y * info.width + x) * info.channels + c]!);
          return hex(list.sort((a, b) => a - b)[Math.floor(list.length / 2)]!);
        })
        .join("")}`;
    wall = [side(0), side(58)];
  }
  return { sha: createHash("sha256").update(bytes).digest("hex"), file: `/closet/${clean.replaceAll(path.sep, "/")}`, width: width!, height: height!, wall };
}

async function main() {
  const found = new Map<string, Entry>();
  let bareFile: string | null = null;
  for (const folder of FOLDERS) {
    const file = path.join(ROOT, "art", folder, "garments.json");
    if (!existsSync(file)) continue;
    const raw = JSON.parse(readFileSync(file, "utf8")) as Entry[] | { bare?: string; garments: Entry[] };
    if (!Array.isArray(raw) && raw.bare) bareFile = raw.bare;
    for (const entry of Array.isArray(raw) ? raw : raw.garments) {
      if (entry.for && entry.title && entry.color && entry.cm && entry.hung) found.set(entry.id, entry);
      else console.log(`${entry.id} in art/${folder} is not finished yet, so it is left out.`);
    }
  }
  if (existsSync(path.join(PUBLIC, "worn", "bare.jpg"))) bareFile = "worn/bare.jpg";
  if (!bareFile) throw new Error("There is no picture of the dummy without a coat.");

  const place = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  const entries = [...found.values()].sort((a, b) => place(a.id) - place(b.id) || a.id.localeCompare(b.id));
  const garments = [];
  for (const entry of entries) {
    if (entry.for === "adult" && !entry.worn) throw new Error(`${entry.id} has no picture on the dummy.`);
    garments.push({
      id: entry.id,
      for: entry.for,
      title: entry.title,
      color: entry.color.toLowerCase(),
      cm: entry.cm,
      worn: entry.worn ? await picture(entry.worn.file, true) : null,
      // The same coat on the dummy that stands in for the visitor (art/garments/you.py).
      you: entry.for === "adult" ? await picture(`you/${entry.id}.jpg`, true) : null,
      hung: { ...(await picture(entry.hung.file, false)), ppcm: entry.hung.ppcm, hook: entry.hung.hook, cuffL: entry.hung.cuffL, cuffR: entry.hung.cuffR, hanger: entry.hung.hanger ?? true },
    });
  }
  const wrong = { id: WRONG.id, part: WRONG.part, picture: await picture(WRONG.file, true) };
  if (!garments.some((one) => one.id === wrong.id && one.for === "adult")) throw new Error(`There is no ${wrong.id} to go with the wrong picture.`);
  writeFileSync(OUT, `${JSON.stringify({ bare: await picture(bareFile, true), you: await picture("you/bare.jpg", true), wrong, garments }, null, 2)}\n`);
  console.log(`${garments.filter((one) => one.for === "adult").length} grown-ups' coats, ${garments.filter((one) => one.for === "child").length} small coats -> ${path.relative(ROOT, OUT)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
