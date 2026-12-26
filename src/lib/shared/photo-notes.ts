/**
 * Plain advice about a photo: its size, its shape and its light. It looks at
 * the file, not at who is in it. There is no face detection in this app.
 */

import { MIN_IMAGE_SIDE, type ImageKind } from "./contract";

export interface PhotoFacts {
  kind: ImageKind;
  /** Of the copy that would be sent. */
  bytes: number;
  /** As the photo was taken. */
  width: number;
  height: number;
  /** Average brightness, 0 to 255. */
  meanLuma: number;
}

export interface PhotoNote {
  /** A "problem" can't be sent. A "tip" can, and may give a worse picture. */
  level: "tip" | "problem";
  text: string;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function assessPhoto(facts: PhotoFacts): PhotoNote[] {
  const notes: PhotoNote[] = [];
  const shortSide = Math.min(facts.width, facts.height);
  if (shortSide < MIN_IMAGE_SIDE) notes.push({ level: "problem", text: `Too small: ${shortSide} pixels on its shorter side. It needs ${MIN_IMAGE_SIDE}.` });
  else if (shortSide < 600) notes.push({ level: "tip", text: "This photo is small. A sharper one gives a clearer picture." });
  if (facts.kind === "person" && facts.width > facts.height) notes.push({ level: "tip", text: "A photo that is taller than wide, from head to knees, works best." });
  if (facts.meanLuma < 55) notes.push({ level: "tip", text: "This photo is dark. More light works better." });
  else if (facts.meanLuma > 238) notes.push({ level: "tip", text: "This photo is very bright. Softer light works better." });
  return notes;
}
