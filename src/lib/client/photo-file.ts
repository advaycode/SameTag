/**
 * Reads a photo somebody picked, on their own device, without sending it
 * anywhere: is it a photo, is it good enough, and a smaller copy to send.
 *
 * The copy has no place, no date and no camera in it, because a picture that
 * is drawn again carries none of that.
 */

import type { ImageKind } from "@/lib/shared/contract";
import { assessPhoto, type PhotoNote } from "@/lib/shared/photo-notes";
import { toUiError, type UiError } from "@/lib/shared/errors";

import type { PickedPhoto } from "./see";

export type ReadResult = { ok: true; photo: PickedPhoto } | { ok: false; error: UiError; notes: PhotoNote[] };

/** Big enough for every detail the try-on can show, small enough to send in a moment. */
const LONGEST_SIDE = 2000;
const QUALITY = 0.9;

async function isPhoto(blob: Blob): Promise<"image/jpeg" | "image/png" | null> {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return png.every((value, index) => head[index] === value) ? "image/png" : null;
}

function draw(source: CanvasImageSource, width: number, height: number, willRead = false): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: willRead });
  if (!context) throw new Error("No canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return context;
}

interface Opened {
  picture: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

/** Upright, however the phone was held. Older iPhones can't do that away from the page, so there is a second way. */
async function open(file: Blob): Promise<Opened> {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { picture, width: picture.width, height: picture.height, close: () => picture.close() };
  } catch {
    const picture = new Image();
    picture.src = URL.createObjectURL(file);
    const close = () => URL.revokeObjectURL(picture.src);
    try {
      await picture.decode();
    } catch (cause) {
      close();
      throw cause;
    }
    return { picture, width: picture.naturalWidth, height: picture.naturalHeight, close };
  }
}

/** Average brightness, and the colour of the wall at both edges. */
function look(picture: CanvasImageSource): { meanLuma: number; wall: [string, string] } {
  const [width, height] = [60, 80];
  const { data } = draw(picture, width, height, true).getImageData(0, 0, width, height);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) total += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
  // The middle value of a thin strip in the upper half, like the server does.
  const strip = (from: number) => {
    const middle = [0, 1, 2].map((channel) => {
      const values: number[] = [];
      for (let y = 0; y < height / 2; y += 1) for (let x = from; x < from + 2; x += 1) values.push(data[(y * width + x) * 4 + channel]!);
      return values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
    });
    return `#${middle.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  };
  return { meanLuma: total / (data.length / 4), wall: [strip(0), strip(width - 2)] };
}

export async function readPhoto(file: Blob, kind: ImageKind): Promise<ReadResult> {
  const failed = (code: string, notes: PhotoNote[] = []): ReadResult => ({ ok: false, error: toUiError({ code }), notes });
  const mime = await isPhoto(file);
  if (!mime) return failed("UNSUPPORTED_IMAGE");
  let opened: Opened;
  try {
    opened = await open(file);
  } catch {
    return failed("IMAGE_UNREADABLE");
  }
  try {
    const { picture, width, height } = opened;
    const { meanLuma, wall } = look(picture);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
    const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    const { canvas } = draw(picture, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob) return failed("IMAGE_UNREADABLE");
    const notes = assessPhoto({ kind, bytes: blob.size, width, height, meanLuma });
    if (notes.some((note) => note.level === "problem")) return failed("IMAGE_TOO_SMALL", notes);
    return { ok: true, photo: { blob, url: URL.createObjectURL(blob), width: w, height: h, wall, notes } };
  } catch {
    return failed("IMAGE_UNREADABLE");
  } finally {
    opened.close();
  }
}
