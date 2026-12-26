/**
 * For every point of a sheet: how far it is from the edge of the coat that is
 * cut out of it. Less than nothing is inside the hole. From this a graphics
 * card draws the edge sharp at any size, and the shadow it throws.
 */

import { coatEdge, COAT_SIZE } from "./shape";

/** The shape is the same on both sides, so only the right half is worked out. Millimetres. */
export const FIELD = { cols: 88, rows: 168, cell: 0.75, top: -12 } as const;

/** The middle of the hole: in its middle, and halfway between hood and hem. */
export const MIDDLE = COAT_SIZE.height / 2 + 1;

export function holeDistances(): Float32Array<ArrayBuffer> {
  const { cols, rows, cell, top } = FIELD;
  // One and a half million times round the inside of this. So: plain numbers, and nothing made on the way.
  const edge = new Float64Array(coatEdge(8).flat());
  const field = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    const y = top + row * cell;
    for (let col = 0; col < cols; col += 1) {
      const x = col * cell;
      let nearest = Infinity;
      let inside = false;
      let ax = edge[0]!;
      let ay = edge[1]!;
      for (let i = 2; i < edge.length; i += 2) {
        const bx = edge[i]!;
        const by = edge[i + 1]!;
        const dx = bx - ax;
        const dy = by - ay;
        let along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
        along = along < 0 ? 0 : along > 1 ? 1 : along;
        const ox = ax + along * dx - x;
        const oy = ay + along * dy - y;
        const far = ox * ox + oy * oy;
        if (far < nearest) nearest = far;
        if (ay > y !== by > y && x < ax + ((y - ay) / dy) * dx) inside = !inside;
        ax = bx;
        ay = by;
      }
      field[row * cols + col] = (inside ? -1 : 1) * Math.sqrt(nearest);
    }
  }
  return field;
}
