import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import type { PictureSource } from "../uploads";
import type { PictureStore, PictureType } from "./disk";
import type { Photo } from "./store";

/** What the closet needs to know about a picture, read without changing a byte. */

export function sniffPicture(bytes: Uint8Array): PictureType | null {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(16, bytes.byteLength));
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");

/**
 * The colour of the wall at the left and right edge, so the page can carry
 * the wall on past the picture. The median of a thin strip in the upper
 * half: a sleeve or a door frame that touches the edge does not tint it.
 */
export async function wallOf(bytes: Uint8Array): Promise<[string, string]> {
  const { data, info } = await sharp(bytes, { failOn: "error" }).rotate().removeAlpha().toColourspace("srgb").resize({ width: 60, height: 80, fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const strip = (from: number, to: number) => {
    const channels: [number[], number[], number[]] = [[], [], []];
    for (let y = 0; y < info.height / 2; y += 1) {
      for (let x = from; x < to; x += 1) {
        for (let c = 0; c < 3; c += 1) channels[c]!.push(data[(y * info.width + x) * info.channels + c]!);
      }
    }
    return `#${channels.map((list) => hex(list.sort((a, b) => a - b)[Math.floor(list.length / 2)]!)).join("")}`;
  };
  return [strip(0, 2), strip(info.width - 2, info.width)];
}

/** Keep the exact bytes and note what is needed to show them. null when it is not a picture. */
export async function keepPicture(pictures: PictureStore, bytes: Uint8Array): Promise<Photo | null> {
  const type = sniffPicture(bytes);
  if (!type) return null;
  let photo: Omit<Photo, "sha">;
  try {
    const meta = await sharp(bytes, { failOn: "error", limitInputPixels: 8000 * 8000 }).metadata();
    if (!meta.width || !meta.height) return null;
    const turned = (meta.orientation ?? 1) >= 5;
    const wall = await wallOf(bytes);
    photo = { file: null, type, width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height, wall };
  } catch {
    return null;
  }
  // Out here, because a full disk is not a broken picture.
  return { sha: pictures.put(bytes, type), ...photo };
}

/** Where a picture's bytes come from when it is sent for a try-on. */
export function pictureSource(pictures: PictureStore, photo: Photo): PictureSource {
  return {
    key: photo.sha,
    load: async () => {
      if (photo.file) {
        // Practice pictures only ever go to the simulation, which sends nothing.
        const file = path.join(/* turbopackIgnore: true */ process.cwd(), "public", ...photo.file.split("/").filter(Boolean));
        return { bytes: new Uint8Array(await readFile(file)), contentType: "image/jpeg" };
      }
      const kept = pictures.get(photo.sha);
      if (!kept || kept.type === "image/webp") return null;
      return { bytes: kept.bytes, contentType: kept.type };
    },
  };
}
