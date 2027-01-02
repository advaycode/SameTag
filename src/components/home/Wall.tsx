"use client";

import { useEffect, useRef, useState } from "react";

import { behindInk, contrast, onWall } from "@/lib/client/wall";

import styles from "./home.module.css";

/**
 * The wall in the photo goes on past its edges. Painted from the photo's own
 * left and right edge, row by row, and smoothed, so a lamp or a shadow on
 * the wall goes on too. Nothing here leaves the device or is ever saved.
 */

const ROWS = 40;
/** Columns on either side. One side turns into the other within a quarter of the picture, right behind the person: below the rail, words stand on one side only. */
const SIDE = 12;
/** A sleeve reaches this far from the middle of the picture, as a part of its height. What is further out is the room they stand in. */
const SLEEVE = 0.23;
/** Nobody can read letters that stand out less than this. A shadow on a plain wall is no darker than that. */
const TOO_LITTLE = 3;

type Sides = readonly [left: string, right: string];

interface Painted {
  /** The colour at the floor. */
  floor: string;
  /** There is a dark door beside a light wall, say, so no one ink can be read all over this photo. */
  mixed: boolean;
}

export function Wall({ url, on, wall: [left, right] }: { url: string; on: boolean; wall: Sides }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState<Painted | null>(null);
  useEffect(() => {
    let gone = false;
    const image = new Image();
    image.src = url;
    void image.decode().then(
      () => {
        if (gone || !canvas.current) return;
        setPainted(paint(canvas.current, image, [left, right]));
        canvas.current.style.setProperty("--wide", String(image.naturalWidth / image.naturalHeight));
      },
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [url, left, right]);
  // Below the picture the page goes on in the colour of the floor that is showing, with an ink that can be read on it.
  useEffect(() => {
    const room = canvas.current?.closest<HTMLElement>("[data-room]");
    if (!on || !painted || !room) return;
    room.style.setProperty("--floor", painted.floor);
    room.style.setProperty("--on-floor", onWall(painted.floor));
    room.toggleAttribute("data-mixed", painted.mixed);
    return () => {
      room.style.removeProperty("--floor");
      room.style.removeProperty("--on-floor");
      room.removeAttribute("data-mixed");
    };
  }, [on, painted]);
  return <canvas ref={canvas} className={styles.wall} data-on={on || undefined} width={1} height={1} aria-hidden="true" />;
}

const hex = (colour: readonly number[]) => `#${colour.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/** Paints the wall, and says what it has seen on the way. */
function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, wall: Sides): Painted | null {
  const probe = document.createElement("canvas");
  const wide = 50;
  probe.width = wide;
  probe.height = ROWS;
  const g = probe.getContext("2d", { willReadFrequently: true });
  const out = canvas.getContext("2d");
  if (!g || !out) return null;
  g.imageSmoothingQuality = "high";
  g.drawImage(image, 0, 0, wide, ROWS);
  const { data } = g.getImageData(0, 0, wide, ROWS);

  const edge = (from: number): string[] => {
    const rows = Array.from({ length: ROWS }, (_, y) => [0, 1, 2].map((c) => (data[(y * wide + from) * 4 + c]! + data[(y * wide + from + 1) * 4 + c]!) / 2));
    // A hand or a plant at the edge is not the wall. Smoothed, it is only a tint.
    return rows.map((_, y) =>
      hex(
        [0, 1, 2].map((c) => {
          let [sum, weight] = [0, 0];
          for (let k = -7; k <= 7; k += 1) {
            const w = Math.exp(-((k / 3.4) ** 2));
            sum += rows[Math.min(ROWS - 1, Math.max(0, y + k))]![c]! * w;
            weight += w;
          }
          return sum / weight;
        }),
      ),
    );
  };
  const sides = [edge(0), edge(wide - 2)] as const;

  // One photo's height above it and below it, so that nothing ends when the picture comes closer.
  canvas.width = SIDE * 2;
  canvas.height = ROWS * 3;
  sides.forEach((side, i) => {
    const fill = (colour: string, from: number, to: number) => {
      out.fillStyle = colour;
      out.fillRect(i * SIDE, from, SIDE, to - from);
    };
    // Over the rail is the menu, and it goes on from the left wall to the right one with one ink.
    fill(behindInk(side[0]!, wall[0]), 0, ROWS);
    side.forEach((colour, row) => fill(behindInk(colour, wall[i]!), ROWS + row, row === ROWS - 1 ? canvas.height : ROWS + row + 1));
  });
  const [a, b] = sides.map((side) => Number.parseInt(side[ROWS - 1]!.slice(1), 16)) as [number, number];
  const floor = hex([16, 8, 0].map((bits) => (((a >> bits) & 255) + ((b >> bits) & 255)) / 2));

  const ink = onWall(wall[0]);
  const shape = image.naturalWidth / image.naturalHeight;
  let [all, lost] = [0, 0];
  for (let y = 0; y < ROWS * 0.85; y += 1) {
    for (let x = 0; x < wide; x += 1) {
      if (Math.abs((x + 0.5) / wide - 0.5) * shape < SLEEVE) continue;
      all += 1;
      if (contrast(ink, hex([...data.slice((y * wide + x) * 4, (y * wide + x) * 4 + 3)])) < TOO_LITTLE) lost += 1;
    }
  }
  // A light switch is not a second wall.
  return { floor, mixed: lost > all * 0.02 };
}
