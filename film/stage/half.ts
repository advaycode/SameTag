/**
 * The tag as a flat picture with nothing round it, for when it hangs on a coat: all of it, or only the half that
 * stays at the coat drive. The snow has the same one with a thickness, in hole.ts.
 */
import { COAT_CUFF, TAG, tagHoles, tagLines, tagOutline } from "@/lib/tag/shape";

import { printed } from "./hole";

/** Millimetres round it, so that nothing touches the edge of the picture. */
const ROOM = 6;
export const TAG_ROOM = ROOM;
export const tagSize = (half: boolean) => ({ width: TAG.width + 2 * ROOM, height: (half ? TAG.tear + 4 : TAG.height) + 2 * ROOM });

const MITTENS = [
  { w: 279, h: 431, x: 119.8, y: 9.1 },
  { w: 295, h: 429, x: 206.5, y: 9.2 },
] as const;

export async function tagPicture(paper: ImageBitmap, mittens: readonly ImageBitmap[], half: boolean): Promise<HTMLCanvasElement> {
  const K = half ? 8 : 10;
  const { width, height } = tagSize(half);
  const print = await printed({ torn: half });
  const canvas = document.createElement("canvas");
  canvas.width = width * K;
  canvas.height = height * K;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.scale(K, K);
  g.translate(ROOM, ROOM);
  const card = new Path2D(tagOutline() + tagHoles(true));
  g.save();
  if (half) {
    // Along the pin holes, as in hole.ts.
    const jag = (x: number) => Math.abs((((x / 3) % 1) + 1) % 1 - 0.5) * 1.7 - 0.4 + Math.sin(x * 1.7) * 0.28 + Math.sin(x * 0.37 + 1) * 0.5;
    const above = new Path2D("M-9 -9H200V0");
    for (let x = TAG.width + 6; x >= -6; x -= 0.4) above.lineTo(x, TAG.tear + jag(x) * 0.75);
    above.closePath();
    g.clip(above);
  }
  g.save();
  g.clip(card, "evenodd");
  for (let y = 0; y < TAG.height; y += 150) for (let x = 0; x < TAG.width; x += 100) g.drawImage(paper, x, y, 100.1, 150.1);
  // The light comes from the upper left, and card is bent a little by its own weight.
  const light = g.createLinearGradient(0, 0, TAG.width, half ? TAG.tear : TAG.height);
  light.addColorStop(0, "#fff0");
  light.addColorStop(1, "#4a43381f");
  g.fillStyle = light;
  g.fillRect(0, 0, TAG.width, TAG.height);
  g.restore();
  // Its cut edge: dark where it faces down, light where it faces up.
  g.lineWidth = 0.9;
  g.strokeStyle = "#57504433";
  g.stroke(card);
  g.drawImage(print, 0, 0, TAG.width, TAG.height);
  g.restore();
  MITTENS.forEach(({ w, h, x: ox, y: oy }, n) => {
    const [cx, cy] = [TAG.coat.x + (n ? 1 : -1) * COAT_CUFF.x, TAG.coat.y + COAT_CUFF.y];
    const mm = 23 / h;
    g.save();
    g.shadowColor = "#1a120a66";
    g.shadowBlur = 1.6 * K;
    g.shadowOffsetX = 1.2 * K;
    g.shadowOffsetY = 2 * K;
    g.strokeStyle = "#c5221c";
    g.lineWidth = 1.7;
    g.beginPath();
    g.moveTo(cx, cy - 1);
    g.lineTo(cx, cy + 9);
    g.stroke();
    g.drawImage(mittens[n]!, cx - ox * mm, cy + 8 - oy * mm, w * mm, h * mm);
    g.restore();
  });
  return canvas;
}

/** Where a line under each line of its words goes, in millimetres of the tag. The letters are those of `printed`. */
export function wordLines(): Array<{ x: number; y: number; w: number }> {
  const g = document.createElement("canvas").getContext("2d")!;
  g.font = '720 146px "Archivo 108"';
  g.letterSpacing = "-2.5px";
  return tagLines({ from: 62, to: 68 }).map((line, i) => ({ x: 14, y: TAG.tear + 38 + i * 16 + 3.1, w: g.measureText(line).width / 10 }));
}

/** Its shape, blurred, for the shadow it throws. */
export function soft(of: HTMLCanvasElement, blur: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = of.width >> 2;
  canvas.height = of.height >> 2;
  const g = canvas.getContext("2d")!;
  g.filter = `blur(${blur}px)`;
  g.drawImage(of, 0, 0, canvas.width, canvas.height);
  return canvas;
}
