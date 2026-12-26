/**
 * A cut-out photo of a coat is flat. Hung on a rail and seen from the side it
 * would be a line. So it is given a body: thick in the middle, thin along its
 * edges, the way a coat on a hanger is. Only from its outline, so it works
 * for any coat that somebody photographs.
 */

export interface Mesh {
  /** x, y, z in centimetres from the hook, then u, v, then the normal. */
  vertices: Float32Array;
  /** Triangles from the left side to the right, and the other way round. */
  rightwards: Uint16Array;
  leftwards: Uint16Array;
}

export const STRIDE = 8;

interface Picture {
  width: number;
  height: number;
  ppcm: number;
  hook: readonly [number, number];
}

/**
 * How far every cell is from the outline, in cells. Two passes: near enough
 * for something that gets smoothed anyway. What is below does not count: a
 * coat is as thick at its hem as it is higher up.
 */
export function insideDistance(mask: ArrayLike<number>, cols: number, rows: number): Float32Array {
  const out = new Float32Array(cols * rows);
  const far = cols + rows;
  for (let i = 0; i < out.length; i += 1) out[i] = mask[i]! > 0.5 ? far : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : out[y * cols + x]!);
  const diagonal = Math.SQRT2;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x;
      if (out[i]! > 0) out[i] = Math.min(out[i]!, at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + diagonal, at(x + 1, y - 1) + diagonal);
    }
  }
  const below = (x: number, y: number, step: number) => at(x, y) === 0 ? Infinity : at(x, y) + step;
  for (let y = rows - 1; y >= 0; y -= 1) {
    for (let x = cols - 1; x >= 0; x -= 1) {
      const i = y * cols + x;
      if (out[i]! > 0) out[i] = Math.min(out[i]!, at(x + 1, y) + 1, below(x, y + 1, 1), below(x + 1, y + 1, diagonal), below(x - 1, y + 1, diagonal));
    }
  }
  return out;
}

export interface Body {
  /** Half as thick as this, in centimetres, once that far from the edge. */
  depth: number;
  round: number;
  /** Also bent as a whole, as if round somebody. */
  wrap: number;
}

export const COAT_BODY: Body = { depth: 7.5, round: 13, wrap: 4.5 };

/**
 * `mask`: how much of each cell the picture covers, 0 to 1, `cols` by `rows`
 * over the whole picture. Around it one more ring of cells, so that a
 * smeared picture has somewhere to go.
 */
export function inflate(mask: ArrayLike<number>, cols: number, rows: number, picture: Picture, { depth, round, wrap }: Body): Mesh {
  const [cellX, cellY] = [picture.width / picture.ppcm / cols, picture.height / picture.ppcm / rows];
  const distance = insideDistance(mask, cols, rows);
  const pad = Math.ceil(cols * 0.22);
  const [across, down] = [cols + 2 * pad + 1, rows + 3];
  const height = new Float32Array(across * down);
  const middle = (picture.width / 2 - picture.hook[0]) / picture.ppcm;
  const half = picture.width / picture.ppcm / 2;
  for (let j = 0; j < down; j += 1) {
    for (let i = 0; i < across; i += 1) {
      const cx = Math.min(cols - 1, Math.max(0, i - pad));
      const cy = Math.min(rows - 1, Math.max(0, j - 1));
      const outside = i - pad < 0 || i - pad > cols - 1 || j < 1;
      const d = outside ? 0 : (distance[cy * cols + cx]! * (cellX + cellY)) / 2;
      const t = Math.min(1, d / round);
      height[j * across + i] = depth * Math.sqrt(1 - (1 - t) ** 2);
    }
  }
  smoothen(height, across, down);
  smoothen(height, across, down);

  const vertices = new Float32Array(across * down * STRIDE);
  const place = (i: number, j: number): [number, number, number] => {
    const x = (i - pad) * cellX - picture.hook[0] / picture.ppcm;
    const y = (j - 1) * cellY - picture.hook[1] / picture.ppcm;
    const side = Math.min(1.3, Math.abs(x - middle) / half);
    return [x, y, height[j * across + i]! - wrap * side * side];
  };
  for (let j = 0; j < down; j += 1) {
    for (let i = 0; i < across; i += 1) {
      const [x, y, z] = place(i, j);
      const [l, r] = [place(Math.max(0, i - 1), j), place(Math.min(across - 1, i + 1), j)];
      const [t, b] = [place(i, Math.max(0, j - 1)), place(i, Math.min(down - 1, j + 1))];
      let nx = -(r[2] - l[2]) / Math.max(0.001, r[0] - l[0]);
      let ny = -(b[2] - t[2]) / Math.max(0.001, b[1] - t[1]);
      const length = Math.hypot(nx, ny, 1);
      nx /= length;
      ny /= length;
      vertices.set([x, y, z, (i - pad) / cols, (j - 1) / rows, nx, ny, 1 / length], (j * across + i) * STRIDE);
    }
  }

  const count = (across - 1) * (down - 1) * 6;
  const rightwards = new Uint16Array(count);
  const leftwards = new Uint16Array(count);
  let n = 0;
  for (let i = 0; i < across - 1; i += 1) {
    for (let j = 0; j < down - 1; j += 1) {
      const a = j * across + i;
      const quad = [a, a + 1, a + across, a + 1, a + across + 1, a + across];
      rightwards.set(quad, n);
      const m = (across - 2 - i) * (down - 1) * 6 + j * 6;
      leftwards.set(quad, m);
      n += 6;
    }
  }
  return { vertices, rightwards, leftwards };
}

function smoothen(values: Float32Array, across: number, down: number): void {
  const was = values.slice();
  for (let j = 1; j < down - 1; j += 1) {
    for (let i = 1; i < across - 1; i += 1) {
      const at = j * across + i;
      let sum = 0;
      for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) sum += was[at + y * across + x]! * (x === 0 && y === 0 ? 4 : x === 0 || y === 0 ? 2 : 1);
      values[at] = sum / 16;
    }
  }
}

/** The hook of a hanger, as points of its middle line, from the hook's own zero: the top of the rail. */
export const HOOK_LINE: ReadonlyArray<readonly [number, number]> = (() => {
  const points: Array<[number, number]> = [];
  const [R, cy] = [2.15, 1.95];
  points.push([-2.18, 3.35]);
  for (let a = 196; a >= -38; a -= 9) points.push([R * Math.cos((a * Math.PI) / 180), cy - R * Math.sin((a * Math.PI) / 180)]);
  const [ex, ey] = points[points.length - 1]!;
  for (let t = 0.12; t < 1; t += 0.16) {
    const u = 1 - t;
    points.push([u * u * ex + 2 * u * t * 0.12, u * u * ey + 2 * u * t * (ey + 0.75) + t * t * (ey + 1.75)]);
  }
  points.push([0, ey + 1.8], [0, 7]);
  return points;
})();

export interface Tube {
  /** x, y, z, then the normal. */
  vertices: Float32Array;
  indices: Uint16Array;
  /** How many of the indices, from the start, belong to the loop round the rail. */
  loop: number;
}

export function hookTube(radius = 0.2, sides = 8): Tube {
  const line = HOOK_LINE;
  const vertices = new Float32Array(line.length * sides * 6);
  line.forEach(([x, y], i) => {
    const [px, py] = line[Math.max(0, i - 1)]!;
    const [nx, ny] = line[Math.min(line.length - 1, i + 1)]!;
    const length = Math.hypot(nx - px, ny - py) || 1;
    // Across the wire, in the plane of the hanger. The other direction is straight at us.
    const across = [-(ny - py) / length, (nx - px) / length] as const;
    for (let s = 0; s < sides; s += 1) {
      const a = (s / sides) * Math.PI * 2;
      const [c, z] = [Math.cos(a), Math.sin(a)];
      vertices.set([x + across[0] * c * radius, y + across[1] * c * radius, z * radius, across[0] * c, across[1] * c, z], (i * sides + s) * 6);
    }
  });
  const indices: number[] = [];
  let loop = 0;
  for (let i = 0; i < line.length - 1; i += 1) {
    for (let s = 0; s < sides; s += 1) {
      const [a, b] = [i * sides + s, i * sides + ((s + 1) % sides)];
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
    if (line[i + 1]![1] < 3.2 || i < 2) loop = indices.length;
  }
  return { vertices, indices: new Uint16Array(indices), loop };
}
