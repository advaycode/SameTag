/**
 * Draws the sheets of the way through the hole over the page: white card and
 * the cloth of the coats, each with the same hole, its cut edge, and the
 * shadow it throws on the next one. Where nothing is drawn the page shows.
 */

import { FIELD, holeDistances, MIDDLE } from "@/lib/tag/distance";

import type { Moment } from "./flight";

export type Rgb = readonly [number, number, number];

export interface Look {
  /** Which cloth. -1: white card. */
  layer: number;
  /** What the cut edge looks like. */
  tone: Rgb;
}

/** The card of the tag, up to seven coats and the last card. */
export const MOST = 9;
/** A cloth picture is this many pixels, and lies on this many millimetres of a sheet. */
export const CLOTH = { pixels: 512, mm: 235, layers: 12 } as const;

export const CARD: Look = { layer: -1, tone: [0.81, 0.8, 0.765] };

const f = (value: number) => value.toFixed(4);

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform vec2 uSize, uAt;
uniform float uTurn, uVeil, uBare, uLeft;
uniform vec3 uWall;
uniform int uFirst, uLast;
uniform float uK[${MOST}], uOpen[${MOST}], uDim[${MOST}], uLayer[${MOST}];
uniform vec3 uTone[${MOST}];
uniform sampler2D uField;
uniform sampler2DArray uCloth;
out vec4 color;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), s = fract(p);
  s = s * s * (3. - 2. * s);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), s.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), s.x), s.y);
}

/** Millimetres to the edge of the hole. Less than nothing: in it. */
float field(vec2 mm) {
  return texture(uField, (vec2(abs(mm.x), mm.y + ${f(MIDDLE - FIELD.top)}) / ${f(FIELD.cell)} + .5) / vec2(${f(FIELD.cols)}, ${f(FIELD.rows)})).r;
}

vec3 sheet(int i, vec2 px) {
  float k = uK[i];
  vec2 mm = px / k;
  if (uLayer[i] < 0.) return vec3(.976, .973, .962) * (1. + (noise(mm * 2.3) - .5) * .03) * uDim[i];
  vec3 c = textureLod(uCloth, vec3(mm / ${f(CLOTH.mm)} + .5, uLayer[i]), max(0., log2(${f(CLOTH.pixels / CLOTH.mm)} / k))).rgb;
  // Close by one sees that it is woven.
  float near = smoothstep(1.4, 6., k);
  c *= 1. + near * ((noise(vec2(mm.x + mm.y, (mm.x - mm.y) * .35) * 3.4) - .5) * .2 + (noise(mm * 9.) - .5) * .1);
  return c * uDim[i];
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) - uAt;
  vec4 done = uFirst > 0 ? vec4(sheet(uFirst, px), 1.) : vec4(0.);
  for (int i = uFirst; i <= uLast; i++) {
    float k = uK[i] * uOpen[i];
    if (k < .02) break;
    vec2 mm = px / k;
    if (i == 0) { float c = cos(uTurn), s = sin(uTurn); mm = vec2(mm.x * c + mm.y * s, mm.y * c - mm.x * s); }
    bool cloth = uLayer[i] >= 0.;
    float d = field(mm);
    // Scissors leave wool a little ragged.
    if (cloth) d += (noise(mm * 1.9 + float(i) * 7.) - .5) * .55 + (noise(mm * 8.) - .5) * .4;
    float one = .75 / k;
    float inside = 1. - smoothstep(-one, one, d);
    if (inside <= 0.) break;

    // The light comes from the upper left, and the next sheet is a hand's width behind this one.
    float wide = smoothstep(-15., 3., field(mm - vec2(4.6, 7.2)));
    float close = smoothstep(-3., .8, field(mm - vec2(1.1, 1.7)));
    float dark = .52 * wide + .3 * close;

    vec4 next;
    if (i < uLast) next = vec4(sheet(i + 1, px) * (1. - dark), 1.);
    else { dark *= .55 * uLeft; next = vec4(uWall * (1. - dark) * uBare, uBare + (1. - uBare) * dark); }

    float thick = cloth ? 1.7 : .85;
    if (d > -thick - one) {
      vec2 out2 = vec2(field(mm + vec2(.8, 0.)) - field(mm - vec2(.8, 0.)), field(mm + vec2(0., .8)) - field(mm - vec2(0., .8)));
      float lit = dot(out2 / (length(out2) + 1e-4), vec2(.55, .835));
      vec3 cut = uTone[i] * uDim[i] * (.78 + .42 * lit);
      if (cloth) cut *= .86 + .4 * noise(mm * 6.);
      next = mix(next, vec4(cut, 1.), smoothstep(-thick - one, -thick + one, d));
    }
    done = mix(done, next, inside);
  }
  // The last edges go while they are still in the corners of the screen, and not all at once.
  color = (uFirst == 0 ? done * uVeil : done) * smoothstep(0., .4, uLeft);
}`;

const NAMES = ["uSize", "uAt", "uTurn", "uVeil", "uBare", "uLeft", "uWall", "uFirst", "uLast", "uK", "uOpen", "uDim", "uLayer", "uTone", "uField", "uCloth"] as const;
type Places = Record<(typeof NAMES)[number], WebGLUniformLocation | null>;

export class HolePainter {
  readonly canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  #at: Places | null = null;

  /** null: this device cannot. */
  static async make(): Promise<HolePainter | null> {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true });
    if (!gl) return null;
    const painter = new HolePainter(canvas, gl);
    // Asking too early makes the page wait for the driver.
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    while (parallel && !gl.isContextLost() && !gl.getProgramParameter(painter.#program, parallel.COMPLETION_STATUS_KHR)) await new Promise((resolve) => setTimeout(resolve, 30));
    if (gl.isContextLost() || !gl.getProgramParameter(painter.#program, gl.LINK_STATUS)) return null;
    painter.#at = Object.fromEntries(NAMES.map((name) => [name, gl.getUniformLocation(painter.#program, name)])) as Places;
    return painter;
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.#gl = gl;
    canvas.width = canvas.height = 1;
    canvas.addEventListener("webglcontextlost", () => (this.#at = null));

    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    this.#program = program;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, FIELD.cols, FIELD.rows, 0, gl.RED, gl.FLOAT, holeDistances());
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(CLOTH.pixels) + 1, gl.RGBA8, CLOTH.pixels, CLOTH.pixels, CLOTH.layers);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]] as const) gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, value);
  }

  get ready(): boolean {
    return this.#at !== null;
  }

  cloth(layer: number, picture: HTMLCanvasElement): void {
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, CLOTH.pixels, CLOTH.pixels, 1, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }

  /**
   * One frame. `veil` 0 to 1: the cloth behind the tag comes out of the page.
   * `bare` 1: behind the last hole is only the wall. 0: the page itself.
   * `left` 1 to 0: how much there still is of the last card and its shadow.
   */
  draw({ at, turn, sheets, first }: Moment, looks: readonly Look[], { ratio, veil, bare, left, wall }: { ratio: number; veil: number; bare: number; left: number; wall: Rgb }): void {
    const gl = this.#gl;
    const to = this.#at;
    if (!to) return;
    const { width, height } = this.canvas;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (first >= sheets.length) return;
    gl.useProgram(this.#program);
    gl.uniform2f(to.uSize, width, height);
    gl.uniform2f(to.uAt, at.x * ratio, at.y * ratio);
    gl.uniform1f(to.uTurn, turn);
    gl.uniform1f(to.uVeil, veil);
    gl.uniform1f(to.uBare, bare);
    gl.uniform1f(to.uLeft, left);
    gl.uniform3f(to.uWall, ...(wall as [number, number, number]));
    gl.uniform1i(to.uFirst, first);
    gl.uniform1i(to.uLast, sheets.length - 1);
    // A sheet that is behind us is never asked for.
    gl.uniform1fv(to.uK, sheets.map(({ k }) => Math.min(k, 1e5) * ratio));
    gl.uniform1fv(to.uOpen, sheets.map(({ open }) => open));
    // It gets darker inside. The last card already has light from the other side.
    gl.uniform1fv(to.uDim, sheets.map(({ away }, i) => lighter(away, i === sheets.length - 1 ? 0.3 : 0.75)));
    gl.uniform1fv(to.uLayer, looks.map(({ layer }) => layer));
    gl.uniform3fv(to.uTone, looks.flatMap(({ tone }) => tone));
    gl.uniform1i(to.uField, 0);
    gl.uniform1i(to.uCloth, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

const lighter = (away: number, by: number) => 1 / (1 + by * Math.max(0, away - 0.25));
