import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { cutGarment } from "@/lib/server/cutout";
import { COAT_CUFF, COAT_PATH, COAT_SIZE } from "@/lib/tag/shape";

/**
 * Synthetic "phone photos": the coat from the printed tag, in a known place
 * on different floors, with noise, uneven light and a soft shadow. Because the
 * shape is known, the cut can be scored exactly instead of judged by eye.
 */

const W = 720;
const H = 780;

/** A repeatable pseudo-random stream, so a failure can be reproduced. */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** The coat is 5.6 pixels per millimetre of the tag, and nowhere near the middle. */
const SCALE = 5.6;
const AT = { x: 340, y: 130 };
const shape = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path transform="translate(${AT.x} ${AT.y}) scale(${SCALE})" d="${COAT_PATH}" fill="${fill}"/></svg>`;

type Floor = "sheet" | "wood" | "boards" | "grey carpet" | "tiles";

async function floor(kind: Floor, seed: number): Promise<Buffer> {
  const next = noise(seed);
  const px = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      // Light falls off towards one corner, as it does under a ceiling lamp.
      const light = 1.04 - 0.22 * ((x / W) * 0.6 + (y / H) * 0.4);
      const grain = (next() - 0.5) * (kind === "grey carpet" ? 34 : 9);
      let base: [number, number, number];
      if (kind === "sheet") base = [236, 235, 230];
      else if (kind === "wood") base = Math.floor(x / 90) % 2 ? [176, 132, 90] : [160, 117, 78];
      else if (kind === "boards") {
        // Laid at an angle, with a dark gap of three pixels between two of them.
        const across = (x * 0.96 + y * 0.28) % 96;
        base = across < 3 ? [70, 48, 32] : Math.floor((x * 0.96 + y * 0.28) / 96) % 2 ? [178, 134, 92] : [164, 121, 82];
      } else if (kind === "tiles") base = x % 180 < 5 || y % 180 < 5 ? [150, 150, 148] : [214, 212, 206];
      else base = [128, 129, 131];
      for (let c = 0; c < 3; c += 1) px[(y * W + x) * 3 + c] = Math.max(0, Math.min(255, base[c]! * light + grain));
    }
  }
  return sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

async function photo(kind: Floor, garment: string, seed = 7): Promise<Uint8Array> {
  const shadow = await sharp(Buffer.from(shape("#000000"))).blur(9).ensureAlpha().linear([1, 1, 1, 0.3], [0, 0, 0, 0]).png().toBuffer();
  const cloth = Buffer.from(shape(garment));
  return new Uint8Array(
    await sharp(await floor(kind, seed))
      .composite([
        { input: shadow, left: 0, top: 0 },
        { input: cloth, left: 0, top: 0 },
      ])
      .jpeg({ quality: 88 })
      .toBuffer(),
  );
}

/** Overlap between the cut and the shape that was really there. */
async function score(bytes: Uint8Array, width: number, height: number): Promise<number> {
  const scale = Math.min(width / COAT_SIZE.width, height / COAT_SIZE.height);
  const drawn = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path transform="translate(${width / 2} 0) scale(${scale})" d="${COAT_PATH}" fill="#ffffff"/></svg>`;
  const truth = await sharp(Buffer.from(drawn)).ensureAlpha().extractChannel("alpha").raw().toBuffer();
  const alpha = await sharp(bytes).extractChannel("alpha").raw().toBuffer();
  let both = 0;
  let either = 0;
  for (let i = 0; i < width * height; i += 1) {
    const a = alpha[i]! > 127;
    const b = truth[i]! > 127;
    if (a && b) both += 1;
    if (a || b) either += 1;
  }
  return both / either;
}

const near = (hex: string, target: [number, number, number], slack: number) =>
  [1, 3, 5].every((at, index) => Math.abs(parseInt(hex.slice(at, at + 2), 16) - target[index]!) <= slack);

describe("cutting a garment off its background", () => {
  const cases: Array<[Floor, string, string, [number, number, number]]> = [
    ["sheet", "a red coat", "#c8372b", [200, 55, 43]],
    ["sheet", "a pale shirt", "#cfc39a", [207, 195, 154]],
    ["wood", "a navy parka", "#24365e", [36, 54, 94]],
    ["wood", "a teal fleece", "#1f8a86", [31, 138, 134]],
    ["boards", "a navy parka", "#24365e", [36, 54, 94]],
    ["boards", "a black coat", "#1b1b1f", [27, 27, 31]],
    ["boards", "a yellow shell", "#f2c230", [242, 194, 48]],
    ["grey carpet", "a yellow shell", "#f2c230", [242, 194, 48]],
    ["tiles", "a plum hoodie", "#6b2f55", [107, 47, 85]],
  ];

  it.each(cases)("finds the garment on a %s: %s", async (kind, _name, fill, rgb) => {
    const result = await cutGarment(await photo(kind, fill));
    expect(result.cutout).not.toBeNull();
    const { bytes, width, height, points } = result.cutout!;
    if (process.env.SAVE_CUTOUTS) {
      mkdirSync(path.join("test-results", "cutouts"), { recursive: true });
      writeFileSync(path.join("test-results", "cutouts", `${kind.replace(" ", "-")}-${fill.slice(1)}.webp`), bytes);
      writeFileSync(path.join("test-results", "cutouts", `${kind.replace(" ", "-")}-${fill.slice(1)}-photo.jpg`), await photo(kind, fill));
    }
    expect(await score(bytes, width, height)).toBeGreaterThan(0.94);
    expect(near(result.color, rgb, 14)).toBe(true);
    // Cropped to the coat, with nothing of the floor left around it, so it can
    // be hung to scale.
    const scale = SCALE;
    expect(Math.abs(width - COAT_SIZE.width * scale)).toBeLessThan(14);
    expect(Math.abs(height - COAT_SIZE.height * scale)).toBeLessThan(14);
    // Hung by the top of the hood, with the mittens at the ends of the sleeves.
    const near2 = (point: [number, number], x: number, y: number) => Math.hypot(point[0] - (width / 2 + x * scale), point[1] - y * scale);
    expect(near2(points.hook, 0, 0)).toBeLessThan(20);
    expect(near2(points.cuffR, COAT_CUFF.x, COAT_CUFF.y)).toBeLessThan(45);
    expect(near2(points.cuffL, -COAT_CUFF.x, COAT_CUFF.y)).toBeLessThan(45);
    expect((await sharp(bytes).metadata()).hasAlpha).toBe(true);
  });

  it("has a smooth outline, with no rim of the floor around it", async () => {
    const { cutout } = await cutGarment(await photo("sheet", "#24365e"));
    const { bytes, width, height } = cutout!;
    const pixels = await sharp(bytes).raw().toBuffer();
    const alpha = (x: number, y: number) => pixels[(y * width + x) * 4 + 3]!;
    let [steps, rows, pale, rim] = [0, 0, 0, 0];
    const edge: number[] = [];
    for (let y = Math.round(height * 0.2); y < height * 0.9; y += 1) {
      let x = 0;
      while (x < width && alpha(x, y) <= 127) x += 1;
      // Between two pixels, where the outline really runs.
      edge.push(x - (alpha(x, y) - 127) / Math.max(1, alpha(x, y) - alpha(Math.max(0, x - 1), y)));
      for (let k = 0; k < 4; k += 1) {
        const at = (y * width + x + k) * 4;
        rim += 1;
        // The coat is dark blue, the sheet nearly white.
        if (pixels[at]! > 120) pale += 1;
      }
    }
    // How far each row is off the line through its neighbours. The end of the sleeve is a real corner.
    for (let y = 3; y < edge.length - 3; y += 1) {
      const off = Math.abs(edge[y]! - (edge[y - 3]! + edge[y + 3]!) / 2);
      if (off > 6) continue;
      steps += off;
      rows += 1;
    }
    expect(rows).toBeGreaterThan(300);
    expect(steps / rows).toBeLessThan(0.35);
    expect(pale / rim).toBeLessThan(0.02);
  });

  describe("leaves the shadow on the floor", () => {
    type RGB = { r: number; g: number; b: number };
    const CARPET: RGB = { r: 204, g: 192, b: 172 };
    const GREY: RGB = { r: 132, g: 133, b: 135 };
    const BLUE: RGB = { r: 120, g: 150, b: 190 };

    /** One of our own coats, on the floor, in the shadow that a lamp above it and a window beside it make. */
    async function lay(picture: string, background: RGB) {
      const [width, height] = [900, 1200];
      const coat = await sharp(path.join("public", "closet", `${picture}.webp`)).resize({ width: 730, height: 980, fit: "inside" }).png().toBuffer({ resolveWithObject: true });
      const [left, top] = [Math.round((width - coat.info.width) / 2), Math.round((height - coat.info.height) / 2)];
      const alpha = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input: coat.data, left, top }])
        .extractChannel("alpha")
        .raw()
        .toBuffer();
      const shadow = async (soft: number, dark: number, along = 0) => {
        const around = await sharp(alpha, { raw: { width, height, channels: 1 } }).blur(soft).toColourspace("b-w").raw().toBuffer();
        const black = Buffer.alloc(width * height * 4);
        for (let i = 0; i < around.length; i += 1) black[i * 4 + 3] = Math.round(around[Math.max(0, i - along * (width + 1))]! * dark);
        return { input: black, raw: { width, height, channels: 4 as const }, left: 0, top: 0 };
      };
      const photo = await sharp({ create: { width, height, channels: 3, background } })
        .composite([await shadow(6, 0.35), await shadow(20, 0.3), await shadow(10, 0.2, 9), { input: coat.data, left, top }])
        .jpeg({ quality: 90 })
        .toBuffer();
      return { photo: new Uint8Array(photo), alpha, width, height };
    }

    /** Pixels of floor that came along, and pixels of coat that did not, both more than three pixels off the true outline. */
    async function misses(picture: string, background: RGB) {
      const { photo, alpha, width, height } = await lay(picture, background);
      const { cutout } = await cutGarment(photo);
      expect(cutout, picture).not.toBeNull();
      // The photo is cut at 900 pixels on its longer side.
      const scale = 900 / height;
      const [w, h] = [Math.round(width * scale), 900];
      const real = await sharp(alpha, { raw: { width, height, channels: 1 } }).resize(w, h, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
      const cut = await sharp(cutout!.bytes).extractChannel("alpha").raw().toBuffer();
      const at = await place(real, w, h, cut, cutout!.width, cutout!.height);
      const inCut = (x: number, y: number) => x >= at.x && y >= at.y && x < at.x + cutout!.width && y < at.y + cutout!.height && cut[(y - at.y) * cutout!.width + x - at.x]! > 127;
      const inReal = (x: number, y: number) => real[y * w + x]! > 127;
      let [floor, coat] = [0, 0];
      const near = [-3, 0, 3];
      // The hook of the hanger may stay or go. It ends where the collar begins.
      const collar = Array.from({ length: h }, (_, y) => y).find((y) => Array.from({ length: w }, (_, x) => x).filter((x) => inReal(x, y)).length > 60)!;
      for (let y = collar + 4; y < h - 3; y += 1) {
        for (let x = 3; x < w - 3; x += 1) {
          if (inCut(x, y) && near.every((dy) => near.every((dx) => !inReal(x + dx, y + dy)))) floor += 1;
          if (!inCut(x, y) && near.every((dy) => near.every((dx) => inReal(x + dx, y + dy)))) coat += 1;
        }
      }
      return { floor, coat };
    }

    /** Where the cut lies in the photo: where the two have the most in common. */
    async function place(real: Buffer, w: number, h: number, cut: Buffer, cw: number, ch: number): Promise<{ x: number; y: number }> {
      const box = (of: Buffer, width: number, height: number) => {
        // The lowest row and the two sides do not depend on the hook.
        let [left, right, bottom] = [width, 0, 0];
        for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (of[y * width + x]! > 127) [left, right, bottom] = [Math.min(left, x), Math.max(right, x), y];
        return { left, right, bottom };
      };
      const [a, b] = [box(real, w, h), box(cut, cw, ch)];
      let best = { x: 0, y: 0, same: -1 };
      const [fx, fy] = [Math.round((a.left + a.right - b.left - b.right) / 2), a.bottom - b.bottom];
      for (let dy = -14; dy <= 14; dy += 1) {
        for (let dx = -14; dx <= 14; dx += 1) {
          let same = 0;
          for (let y = 0; y < ch; y += 9) for (let x = 0; x < cw; x += 3) {
            const [px, py] = [x + fx + dx, y + fy + dy];
            if (px >= 0 && py >= 0 && px < w && py < h && cut[y * cw + x]! > 127 === real[py * w + px]! > 127) same += 1;
          }
          if (same > best.same) best = { x: fx + dx, y: fy + dy, same };
        }
      }
      return best;
    }

    it.each([
      ["coats/navy-peacoat", "beige carpet", CARPET, 600],
      ["coats/green-plaid", "beige carpet", CARPET, 600],
      // Sleeves close to the body: the floor between them lies in the shadow of both.
      ["small/lilac-puffer", "blue sheet", BLUE, 600],
      // Here a dark wedge of it stays, as long as a sleeve and a few pixels wide.
      ["coats/rust-puffer", "grey carpet", GREY, 1600],
      // The colour of the shadow itself.
      ["coats/long-black-puffer", "beige carpet", CARPET, 600],
      ["coats/charcoal-herringbone", "beige carpet", CARPET, 600],
    ])("%s on a %s", async (picture, _floor, background, most) => {
      const { floor, coat } = await misses(picture, background);
      expect(floor).toBeLessThan(most);
      expect(coat).toBeLessThan(300);
    });
  });

  it("gives up honestly when there is no clean answer, but still knows the colour", async () => {
    // White on white: the edge looks like the middle.
    const lost = await cutGarment(await photo("sheet", "#eceae5"));
    expect(lost.cutout).toBeNull();
    expect(near(lost.color, [236, 234, 229], 30)).toBe(true);
    // The garment fills the picture and runs off every side.
    const filled = new Uint8Array(await sharp({ create: { width: 600, height: 600, channels: 3, background: "#204080" } }).jpeg().toBuffer());
    const close = await cutGarment(filled);
    expect(close.cutout).toBeNull();
    expect(near(close.color, [32, 64, 128], 6)).toBe(true);
  });

  it("gives up when the coat has the colour of the floor, instead of hanging up half a coat", async () => {
    // Two of our own coats, with all their folds and shadows, on one floor each that hides them and one that does not.
    const lay = async (coat: string, background: { r: number; g: number; b: number }) => {
      const on = await sharp(path.join("public", "closet", "coats", `${coat}.webp`)).resize({ width: 960, height: 1312, fit: "inside" }).png().toBuffer();
      const photo = await sharp({ create: { width: 1200, height: 1600, channels: 3, background } }).composite([{ input: on }]).jpeg({ quality: 88 }).toBuffer();
      return (await cutGarment(new Uint8Array(photo))).cutout;
    };
    const [tan, blue] = [{ r: 172, g: 128, b: 86 }, { r: 86, g: 96, b: 112 }];
    expect(await lay("camel-overcoat", tan)).toBeNull();
    expect(await lay("denim-sherpa", blue)).toBeNull();
    expect(await lay("camel-overcoat", blue)).not.toBeNull();
    expect(await lay("denim-sherpa", tan)).not.toBeNull();
  });

  it("does not depend on luck: the same photo gives the same cut", async () => {
    const same = await photo("wood", "#24365e");
    const [one, two] = [await cutGarment(same), await cutGarment(same)];
    expect(Buffer.from(one.cutout!.bytes).equals(Buffer.from(two.cutout!.bytes))).toBe(true);
    expect(one.color).toBe(two.color);
  });
});
