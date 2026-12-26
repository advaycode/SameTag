import "server-only";

import sharp from "sharp";

import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, MIN_IMAGE_SIDE } from "@/lib/shared/contract";

import type { ImageContentType } from "./providers/types";

/**
 * Checks an uploaded INPUT image and prepares the copy that is sent on:
 * real JPEG or PNG by signature, decodes fully, sane dimensions, orientation
 * baked in, and all metadata (EXIF, GPS, device details) dropped.
 *
 * This runs on inputs only. AI result images are never touched by this code
 * or any other encoder: they reach the screen as the provider made them.
 */

export type IntakeFailure = "UNSUPPORTED_IMAGE" | "IMAGE_UNREADABLE" | "IMAGE_TOO_SMALL" | "IMAGE_TOO_LARGE";

export type IntakeResult =
  | { ok: true; bytes: Uint8Array; contentType: ImageContentType; width: number; height: number }
  | { ok: false; code: IntakeFailure; message: string };

const SEND_MAX_SIDE = 2000;
/** The page never sends more than 4. A small file can unpack to very much more than it weighs. */
const MAX_PIXELS = 16_000_000;

/** Pictures are unpacked one after the other, so that several big ones cannot fill the memory together. */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const mine = line.then(work);
  line = mine.catch(() => undefined);
  return mine;
}

export function sniffImageType(bytes: Uint8Array): ImageContentType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((value, index) => bytes[index] === value)) return "image/png";
  return null;
}

const fail = (code: IntakeFailure, message: string): IntakeResult => ({ ok: false, code, message });

export function intakeImage(input: Uint8Array): Promise<IntakeResult> {
  return inLine(() => prepare(input));
}

async function prepare(input: Uint8Array): Promise<IntakeResult> {
  if (input.byteLength === 0) return fail("IMAGE_UNREADABLE", "The file is empty.");
  if (input.byteLength > MAX_IMAGE_BYTES) return fail("IMAGE_TOO_LARGE", "The file is larger than 4 MB.");

  const sniffed = sniffImageType(input);
  if (!sniffed) return fail("UNSUPPORTED_IMAGE", "The file is not a JPEG or PNG.");

  const open = () => sharp(input, { failOn: "error", limitInputPixels: MAX_IMAGE_SIDE * MAX_IMAGE_SIDE, animated: false });

  let width: number;
  let height: number;
  try {
    const meta = await open().metadata();
    const expected = sniffed === "image/jpeg" ? "jpeg" : "png";
    if (meta.format !== expected || !meta.width || !meta.height) return fail("IMAGE_UNREADABLE", "The file could not be read as an image.");
    const turned = (meta.orientation ?? 1) >= 5;
    width = turned ? meta.height : meta.width;
    height = turned ? meta.width : meta.height;
  } catch {
    return fail("IMAGE_UNREADABLE", "The file could not be read as an image.");
  }

  if (Math.min(width, height) < MIN_IMAGE_SIDE) return fail("IMAGE_TOO_SMALL", `The image is smaller than ${MIN_IMAGE_SIDE} pixels on one side.`);
  if (Math.max(width, height) > MAX_IMAGE_SIDE) return fail("IMAGE_TOO_LARGE", `The image is larger than ${MAX_IMAGE_SIDE} pixels on one side.`);

  if (width * height > MAX_PIXELS) return fail("IMAGE_TOO_LARGE", "The image has more than 16 million pixels.");

  // .rotate() with no angle applies the EXIF orientation, and sharp writes
  // no metadata unless asked to, so the copy carries pixels only.
  const attempts: Array<{ side: number; type: ImageContentType; quality: number }> = [
    { side: SEND_MAX_SIDE, type: sniffed, quality: 92 },
    { side: SEND_MAX_SIDE, type: "image/jpeg", quality: 88 },
    { side: 1600, type: "image/jpeg", quality: 84 },
  ];
  try {
    for (const attempt of attempts) {
      let pipeline = open().rotate().resize({ width: attempt.side, height: attempt.side, fit: "inside", withoutEnlargement: true });
      pipeline =
        attempt.type === "image/png"
          ? pipeline.png({ compressionLevel: 9 })
          : pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: attempt.quality });
      const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
      if (data.byteLength <= MAX_IMAGE_BYTES) {
        return { ok: true, bytes: new Uint8Array(data), contentType: attempt.type, width: info.width, height: info.height };
      }
    }
  } catch {
    return fail("IMAGE_UNREADABLE", "The file could not be decoded.");
  }
  return fail("IMAGE_TOO_LARGE", "The image is still larger than 4 MB after preparing it.");
}
