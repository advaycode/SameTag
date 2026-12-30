/**
 * Draws the rail over the page: steel, hooks, wood, coats, yarn and their
 * shadows, in one transparent canvas. The person behind it and the tag are
 * ordinary parts of the page. If this cannot run, everything else still works.
 */

import { asset } from "@/lib/client/address";
import type { HungDTO } from "@/lib/shared/contract";
import { COAT_PATH, COAT_SIZE } from "@/lib/tag/shape";

import { COAT_BODY, hookTube, inflate, STRIDE, type Body } from "./mesh";
import { clamp, smooth, type Hang, type RackModel } from "./model";

export interface RailCoat {
  id: string;
  title: string;
  color: string;
  hung: HungDTO | null;
}

const RAIL_TOP = 1.4;
const PROP = asset("/closet/props/");
const RAIL = { src: `${PROP}rail.webp`, tall: 3.15, repeat: 105 };
const YARN = { src: `${PROP}yarn.webp`, tall: 0.63, repeat: 26.95 };
const WOOD = { src: `${PROP}hanger.webp`, width: 900, height: 353, ppcm: 20.27, hook: [450.1, 11.8] as const, top: 151 };
const WOOD_BODY: Body = { depth: 0.75, round: 0.9, wrap: 0 };

/* ----------------------------------------- shaders ---------------------------------------- */

const LENS = `#version 300 es
precision highp float;
uniform vec2 uSize; uniform vec3 uCam; uniform float uS, uP, uCx, uCy, uRailY;
vec4 onScreen(vec2 s, float w) {
  s = uCam.xy + uCam.z * s;
  return vec4((s.x / uSize.x * 2. - 1.) * w, (1. - s.y / uSize.y * 2.) * w, 0., w);
}
vec4 lens(vec3 p) {
  float w = max(.05, (uP - p.z) / uP);
  return onScreen(vec2(uCx + p.x * uS / w, uCy + (uRailY + p.y * uS - uCy) / w), w);
}
uniform vec3 uAt; uniform float uTurn, uSwing;
vec3 hang(vec3 p) {
  float c = cos(uTurn), s = sin(uTurn);
  p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  c = cos(uSwing); s = sin(uSwing);
  return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}`;

const LIGHT = `
const vec3 SUN = vec3(-.5128, -.5470, .6617);
float light(vec3 n) { return .60 + .56 * max(0., dot(normalize(n), SUN)); }`;

const CLOTH_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv; layout(location = 2) in vec3 aNormal;
uniform float uLag, uFlutter, uTime;
out vec2 vUv; out vec3 vNormal, vFlat; out float vDeep;
void main() {
  vec3 p = aPos;
  float down = max(0., p.y) / 100.;
  p.x += uLag * down * down;
  p.z += sin(p.y * .085 + p.x * .05 - uTime * 15.) * uFlutter * down;
  p.y -= ${RAIL_TOP.toFixed(2)};
  p = hang(p);
  vUv = aUv; vFlat = aNormal; vNormal = hang(aNormal); vDeep = p.z;
  gl_Position = lens(p + uAt);
}`;

const CLOTH_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uBlur; uniform float uDim, uDeep, uTop, uShadow;
in vec2 vUv; in vec3 vNormal, vFlat; in float vDeep; out vec4 color;
${LIGHT}
vec4 pic(vec2 uv) { vec2 i = step(vec2(0., uTop), uv) * step(uv, vec2(1.)); return texture(uTex, uv) * i.x * i.y; }
void main() {
  vec4 c = vec4(0.);
  if (uShadow > 0.) { color = vec4(0., 0., 0., pic(vUv).r * uShadow); return; }
  if (abs(uBlur.x) + abs(uBlur.y) > .0005) { for (int i = 0; i < 14; i++) c += pic(vUv + uBlur * ((float(i) + .5) / 14. - .5)); c /= 14.; }
  else c = pic(vUv);
  if (c.a < .004) discard;
  float lit = clamp(light(vNormal) / light(vFlat), .5, 1.25);
  lit *= mix(1., mix(.62, 1., smoothstep(-30., 4., vDeep)), uDeep) * uDim;
  color = vec4(c.rgb * lit, c.a);
}`;

const STEEL_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal;
out vec3 vNormal; out float vDeep;
void main() {
  vec3 p = hang(vec3(aPos.x, aPos.y - ${RAIL_TOP.toFixed(2)}, aPos.z));
  vNormal = hang(aNormal); vDeep = p.z;
  gl_Position = lens(p + uAt);
}`;

const STEEL_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uBehind, uDim;
in vec3 vNormal; in float vDeep; out vec4 color;
void main() {
  if (vNormal.z < -.05 || (uBehind > .5) != (vDeep < 0.)) discard;
  float across = clamp(vNormal.x * .55 + vNormal.y * .8, -1., 1.);
  color = vec4(texture(uTex, vec2(.31, .5 + across * .41)).rgb * uDim, 1.);
}`;

/** Straight on the screen: the rail, the yarn, soft edges. */
const FLAT_VERTEX = `${LENS}
layout(location = 0) in vec2 aPos; layout(location = 1) in vec2 aUv;
out vec2 vUv;
void main() { vUv = aUv; gl_Position = onScreen(aPos, 1.); }`;

const FLAT_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uShadow; uniform int uKind;
in vec2 vUv; out vec4 color;
void main() {
  if (uKind == 1) { float a = 1. - vUv.y; color = vec4(0., 0., 0., a * a * uShadow); return; }
  if (uKind == 2) { float a = 1. - abs(vUv.y * 2. - 1.); color = vec4(0., 0., 0., a * a * uShadow); return; }
  if (uKind == 3) { color = vec4(0., 0., 0., texture(uTex, vUv).r * uShadow); return; }
  color = texture(uTex, vUv);
}`;

/* ------------------------------------------- pieces ------------------------------------------ */

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program {
  program: WebGLProgram;
  at: Uniforms;
}

interface Thing {
  picture: WebGLTexture;
  shadow: WebGLTexture;
  vao: WebGLVertexArrayObject;
  count: number;
  rightwards: WebGLBuffer;
  leftwards: WebGLBuffer;
  shade: WebGLVertexArrayObject;
  corners: readonly WebGLBuffer[];
  /** Everything above this is the hook in the photo. Ours is drawn instead. */
  top: number;
  /** In centimetres. */
  wide: number;
  tall: number;
  /** A photo with the hanger in it needs no other. */
  hanger: boolean;
}

const SHADE = { cols: 48, rows: 72, pad: 10 } as const;

type Picture = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** Taken apart away from the page's own thread where that is possible, so that nothing on the screen has to wait. */
async function image(src: string): Promise<Picture> {
  try {
    const answer = await fetch(src);
    if (!answer.ok) throw new Error(String(answer.status));
    return await createImageBitmap(await answer.blob(), { premultiplyAlpha: "premultiply" });
  } catch {
    const one = new Image();
    one.src = src;
    await one.decode();
    return one;
  }
}

const nextFrame = () => new Promise<void>((resolve) => void requestAnimationFrame(() => resolve()));

/** Nobody photographed it well enough to cut it out. Then its colour hangs there, in the shape of a coat. */
function drawnCoat(color: string): { picture: HTMLCanvasElement; ppcm: number; hook: [number, number] } {
  const scale = 7;
  const canvas = document.createElement("canvas");
  canvas.width = COAT_SIZE.width * scale;
  canvas.height = COAT_SIZE.height * scale;
  const g = canvas.getContext("2d")!;
  g.setTransform(scale, 0, 0, scale, canvas.width / 2, 0);
  g.fillStyle = color;
  g.fill(new Path2D(COAT_PATH));
  const ppcm = canvas.width / 66;
  return { picture: canvas, ppcm, hook: [canvas.width / 2, -10 * ppcm] };
}

function maskOf(picture: CanvasImageSource, cols: number, rows: number, pad = 0): Float32Array {
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(picture, pad, pad, cols - 2 * pad, rows - 2 * pad);
  const { data } = g.getImageData(0, 0, cols, rows);
  return Float32Array.from({ length: cols * rows }, (_, i) => data[i * 4 + 3]! / 255);
}

function blurred(mask: Float32Array, cols: number, rows: number, passes: number): Uint8Array {
  let from = mask;
  for (let n = 0; n < passes; n += 1) {
    const to = new Float32Array(from.length);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        let sum = 0;
        for (let k = -2; k <= 2; k += 1) {
          const [ax, ay] = n % 2 === 0 ? [x + k, y] : [x, y + k];
          if (ax >= 0 && ay >= 0 && ax < cols && ay < rows) sum += from[ay * cols + ax]!;
        }
        to[y * cols + x] = sum / 5;
      }
    }
    from = to;
  }
  return Uint8Array.from(from, (value) => Math.round(value * 255));
}

/** The first row that is wider than a hook: there the coat, or the wood, begins. */
function whereItBegins(mask: Float32Array, cols: number, rows: number, cmPerCell: number): number {
  for (let y = 0; y < rows; y += 1) {
    let covered = 0;
    for (let x = 0; x < cols; x += 1) covered += mask[y * cols + x]!;
    if (covered * cmPerCell > 6.5) return y / rows;
  }
  return 0;
}

export class RackPainter {
  readonly #gl: WebGL2RenderingContext;
  readonly #canvas: HTMLCanvasElement;
  readonly #cloth: Program;
  readonly #steel: Program;
  readonly #flat: Program;
  #compiled: Promise<void> | null = null;
  readonly #things = new Map<string, Thing>();
  #wood: Thing | null = null;
  #railTexture: WebGLTexture | null = null;
  #yarnTexture: WebGLTexture | null = null;
  readonly #hook: { vao: WebGLVertexArrayObject; count: number };
  readonly #sheet: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  #ratio = 1;
  #size: [width: number, height: number] = [1, 1];

  static on(canvas: HTMLCanvasElement): RackPainter | null {
    try {
      const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, depth: false, stencil: false, premultipliedAlpha: true });
      return gl && !gl.isContextLost() ? new RackPainter(gl, canvas) : null;
    } catch {
      return null;
    }
  }

  private constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement) {
    this.#gl = gl;
    this.#canvas = canvas;
    this.#cloth = this.#program(CLOTH_VERTEX, CLOTH_FRAGMENT);
    this.#steel = this.#program(STEEL_VERTEX, STEEL_FRAGMENT);
    this.#flat = this.#program(FLAT_VERTEX, FLAT_FRAGMENT);

    const tube = hookTube();
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, tube.vertices, gl.STATIC_DRAW);
    this.#attribute(0, 3, 6, 0);
    this.#attribute(1, 3, 6, 3);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tube.indices, gl.STATIC_DRAW);
    this.#hook = { vao, count: tube.indices.length };

    const sheet = gl.createVertexArray()!;
    const buffer = gl.createBuffer()!;
    gl.bindVertexArray(sheet);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    this.#attribute(0, 2, 4, 0);
    this.#attribute(1, 2, 4, 2);
    this.#sheet = { vao: sheet, buffer };
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Steel, wood and yarn. */
  async props(): Promise<void> {
    if (this.#wood) return;
    this.#compiled ??= this.#compile();
    const [rail, yarn, wood] = await Promise.all([image(RAIL.src), image(YARN.src), image(WOOD.src), this.#compiled]);
    if (this.#gl.isContextLost() || this.#wood) return;
    this.#railTexture = this.#texture(rail, true);
    this.#yarnTexture = this.#texture(yarn, true);
    this.#wood = this.#thing(wood, WOOD, WOOD_BODY, 60, 24, WOOD.top / WOOD.height, false);
  }

  #turn: Promise<void> = Promise.resolve();

  /** Each coat once. A coat whose picture does not load hangs there in its colour. */
  async coat(coat: RailCoat): Promise<void> {
    if (this.#things.has(coat.id)) return;
    const { hung, color, id } = coat;
    const photo = hung ? await image(hung.url).catch(() => null) : null;
    // One coat in a frame.
    this.#turn = this.#turn.then(nextFrame);
    await this.#turn;
    if (this.#gl.isContextLost() || this.#things.has(id)) return;
    if (photo && hung) {
      const top = hung.hanger ? whereItBegins(maskOf(photo, 60, 120), 60, 120, hung.width / hung.ppcm / 60) : 0;
      this.#things.set(id, this.#thing(photo, hung, COAT_BODY, 34, 46, top, hung.hanger));
    } else {
      const { picture, ppcm, hook } = drawnCoat(color);
      this.#things.set(id, this.#thing(picture, { width: picture.width, height: picture.height, ppcm, hook }, COAT_BODY, 34, 40, 0, false));
    }
  }

  has(id: string): boolean {
    return this.#things.has(id);
  }

  /** Coats that went home. */
  keepOnly(ids: ReadonlySet<string>): void {
    for (const [id, thing] of this.#things) {
      if (ids.has(id)) continue;
      this.#gl.deleteTexture(thing.picture);
      this.#gl.deleteTexture(thing.shadow);
      this.#gl.deleteVertexArray(thing.vao);
      this.#gl.deleteVertexArray(thing.shade);
      for (const buffer of [thing.rightwards, thing.leftwards, ...thing.corners]) this.#gl.deleteBuffer(buffer);
      this.#things.delete(id);
    }
  }

  /** For good. A browser has room for some sixteen of these, and a page can be left and come back to as often as anybody likes. */
  leave(): void {
    this.keepOnly(new Set());
    // One that is still on the page is about to be used again.
    if (!this.#canvas.isConnected) this.#gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  resize(W: number, H: number, ratio: number): void {
    this.#ratio = clamp(ratio, 1, 2);
    this.#size = [W, H];
    this.#canvas.width = Math.round(W * this.#ratio);
    this.#canvas.height = Math.round(H * this.#ratio);
  }

  /* ------------------------------------------ one frame ----------------------------------------- */

  draw(m: RackModel, tagOn: boolean): void {
    const gl = this.#gl;
    if (gl.isContextLost() || !this.#wood || !this.#railTexture || !this.#yarnTexture) return;
    const { L, k, fly } = m;
    const { near } = m.camera();
    gl.viewport(0, 0, this.#canvas.width, this.#canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const { program, at } of [this.#cloth, this.#steel, this.#flat]) {
      gl.useProgram(program);
      gl.uniform2f(at.uSize!, ...this.#size);
      gl.uniform3f(at.uCam!, near.x, near.y, near.s);
      gl.uniform1f(at.uS!, L.S);
      gl.uniform1f(at.uP!, L.P);
      gl.uniform1f(at.uCx!, L.cx);
      gl.uniform1f(at.uCy!, L.cy);
      gl.uniform1f(at.uRailY!, L.railY);
    }

    const next = k + m.direction;
    const front = (i: number) => i === k || (fly !== null && i === next);
    const seen = m.hang
      .map((h, i) => ({ h, i, r: i - k, thing: this.#thingAt(m, i) }))
      .filter(({ h, r }) => Math.abs(r) <= 7 && m.px(h.x, -28) > -0.1 * L.W && m.px(h.x, -28) < 1.1 * L.W);
    // Far from the opening first. In the opening last.
    seen.sort((a, b) => Number(front(a.i)) - Number(front(b.i)) || Math.abs(b.r) - Math.abs(a.r));

    /* what falls on the wall */
    this.#gradient(1, -L.W, L.railY + 1.4 * L.S, 3 * L.W, 3.4 * L.S, 0.2);
    let lee: { edge: number; thing: Thing } | null = null;
    for (const { h, r, thing } of seen) {
      if (!thing || !h.cloth || r >= 0 || front(r + k)) continue;
      const edge = Math.max(m.px(h.x, -28), m.px(h.x + 7));
      if (!lee || edge > lee.edge) lee = { edge, thing };
    }
    if (lee && L.wide) this.#mask(lee.thing, lee.edge - 30 * L.S, L.railY + 1 * L.S, 41 * L.S, lee.thing.tall * 1.12 * L.S, 0.32);
    for (const { h, thing } of seen) if (!h.cloth && (thing || h)) this.#shadow(this.#wood, h.x + 4.6, 6.4, -6, h.th, h.a, 0.3);
    if (tagOn) this.#yarnTo(m, true);

    /* the rail runs through the hooks */
    for (const { h } of seen) this.#wire(h, true, 1);
    this.#texturedStrip(this.#railTexture, -L.W, L.railY - (RAIL.tall / 2) * L.S, 3 * L.W, RAIL.tall * L.S, RAIL.repeat * L.S);

    for (const { h, i, r, thing } of seen) {
      const dim = front(i) ? 1 : clamp(1 - 0.13 * (Math.abs(r) - 1), 0.5, 1);
      const bare = !h.cloth || !thing;
      if (bare || !thing.hanger) this.#cloth3d(this.#wood, { x: h.x, z: 0, th: h.th, a: h.a, dim, deep: bare ? 0 : 1, lag: 0, flutter: 0, blur: [0, 0] });
      this.#wire(h, false, bare ? 1 : dim);
      if (h.cloth && thing) this.#cloth3d(thing, { x: h.x, z: 0, th: h.th, a: h.a, dim, deep: 1, lag: clamp(-h.va * 5, -7, 7), flutter: 0, blur: [0, 0] });
    }
    if (tagOn) this.#yarnTo(m, false);

    if (fly && fly.i >= 0) {
      const thing = this.#thingAt(m, fly.i);
      if (thing) {
        const f = L.P / (L.P - fly.z);
        const x = (fly.xs - L.cx) / (L.S * f);
        const shade = 0.42 * smooth(0.1, 0.9, fly.open) * (1 - 0.6 * fly.after);
        if (shade > 0.01) this.#shadow(thing, x + 7, 5, fly.z * 0.8, fly.th, fly.a, shade);
        // As long as a shutter would be open.
        const smear = clamp((fly.vx * 0.017) / (thing.wide * L.S * f * Math.max(0.25, Math.cos(fly.th))), -0.2, 0.2);
        this.#cloth3d(thing, {
          x, z: fly.z, th: fly.th + fly.bend * 0.9, a: fly.a, dim: 1, deep: 1 - smooth(0, 0.6, fly.open),
          lag: clamp(-fly.vx / L.S / 34, -15, 15), flutter: clamp(Math.abs(fly.vx) / L.W, 0, 2) * 2.2, blur: [smear, 0],
        });
      }
    }
    gl.bindVertexArray(null);
  }

  #thingAt(m: RackModel, i: number): Thing | null {
    const id = m.places[i]?.id;
    return id ? (this.#things.get(id) ?? null) : null;
  }

  /* ----------------------------------------- one thing ----------------------------------------- */

  #cloth3d(thing: Thing, pose: { x: number; z: number; th: number; a: number; dim: number; deep: number; lag: number; flutter: number; blur: [number, number] }): void {
    const gl = this.#gl;
    const { program, at } = this.#cloth;
    gl.useProgram(program);
    gl.uniform3f(at.uAt!, pose.x, 0, pose.z);
    gl.uniform1f(at.uTurn!, pose.th);
    gl.uniform1f(at.uSwing!, pose.a);
    gl.uniform1f(at.uDim!, pose.dim);
    gl.uniform1f(at.uDeep!, pose.deep);
    gl.uniform1f(at.uLag!, pose.lag);
    gl.uniform1f(at.uFlutter!, pose.flutter);
    gl.uniform1f(at.uTime!, performance.now() / 1000);
    gl.uniform2f(at.uBlur!, ...pose.blur);
    gl.uniform1f(at.uTop!, thing.top);
    gl.uniform1f(at.uShadow!, 0);
    gl.bindTexture(gl.TEXTURE_2D, thing.picture);
    gl.bindVertexArray(thing.vao);
    // Turned to the left, its right side is nearer: that one is drawn last.
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, Math.sin(pose.th) < 0 ? thing.rightwards : thing.leftwards);
    gl.drawElements(gl.TRIANGLES, thing.count, gl.UNSIGNED_SHORT, 0);
  }

  #shadow(thing: Thing, x: number, y: number, z: number, th: number, a: number, strength: number): void {
    const gl = this.#gl;
    const { program, at } = this.#cloth;
    gl.useProgram(program);
    gl.uniform3f(at.uAt!, x, y, z);
    gl.uniform1f(at.uTurn!, th);
    gl.uniform1f(at.uSwing!, a);
    gl.uniform1f(at.uLag!, 0);
    gl.uniform1f(at.uFlutter!, 0);
    gl.uniform1f(at.uTop!, 0);
    gl.uniform1f(at.uShadow!, strength);
    gl.bindTexture(gl.TEXTURE_2D, thing.shadow);
    gl.bindVertexArray(thing.shade);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  #wire(h: Hang, behind: boolean, dim: number): void {
    const gl = this.#gl;
    const { program, at } = this.#steel;
    gl.useProgram(program);
    gl.uniform3f(at.uAt!, h.x, 0, 0);
    gl.uniform1f(at.uTurn!, h.th);
    gl.uniform1f(at.uSwing!, h.a);
    gl.uniform1f(at.uBehind!, behind ? 1 : 0);
    gl.uniform1f(at.uDim!, dim);
    gl.bindTexture(gl.TEXTURE_2D, this.#railTexture);
    gl.bindVertexArray(this.#hook.vao);
    gl.drawElements(gl.TRIANGLES, this.#hook.count, gl.UNSIGNED_SHORT, 0);
  }

  /** From the hanger, twice round its arm, down to the ring of the tag. */
  #yarnTo(m: RackModel, shadow: boolean): void {
    const { L, tag, holder } = m;
    const { p0, p1, lean } = tag;
    const S = L.S * 1.1;
    const across = YARN.tall * S * (shadow ? 2.6 : 1) * m.tagSeen;
    const [ox, oy] = shadow ? [2.6 * L.S, 2.2 * L.S] : [0, 0];
    const strips: number[][] = [];
    const strand = (points: Array<readonly [number, number]>, from = 0) => {
      const out: number[] = [];
      let along = from;
      points.forEach(([x, y], i) => {
        const [ax, ay] = points[Math.max(0, i - 1)]!;
        const [bx, by] = points[Math.min(points.length - 1, i + 1)]!;
        const length = Math.hypot(bx - ax, by - ay) || 1;
        if (i > 0) along += Math.hypot(x - ax, y - ay);
        const [nx, ny] = [(-(by - ay) / length) * (across / 2), ((bx - ax) / length) * (across / 2)];
        const u = along / (YARN.repeat * S);
        out.push(x + ox + nx, y + oy + ny, u, 0, x + ox - nx, y + oy - ny, u, 1);
      });
      strips.push(out);
    };
    const [dx, dy] = [p1.x - p0.x, p1.y - p0.y];
    const length = Math.hypot(dx, dy) || 1;
    // Its shadow ends where the tag begins.
    const end = shadow ? clamp(1 - (16 * L.k + oy) / length) : 1;
    const [sx, sy] = [-dy / length, dx / length];
    for (const side of [1, -1]) {
      const points: Array<readonly [number, number]> = [];
      for (let i = 0; i <= 26; i += 1) {
        const t = (i / 26) * end;
        const out = side * S * (0.62 * (1 - t) ** 1.6 + 0.17 * Math.cos(t * 13));
        points.push([p0.x + lean * (1 - t) ** 1.3 + dx * t + sx * out, p0.y + dy * t + sy * out]);
      }
      strand(points, side * 40);
    }
    if (!shadow && holder && !holder.cloth) {
      // The turns round the wood. They swing with it.
      const [cos, sin] = [Math.cos(holder.a), Math.sin(holder.a)];
      const at = (x: number, y: number) => [p0.x + (x * cos - y * sin) * S, p0.y + (y * cos + x * sin) * S] as const;
      for (const x of [-0.5, 0, 0.5]) strand([at(x - 0.22, -2), at(x - 0.09, -1), at(x + 0.09, 0.6), at(x + 0.22, 1.75)], x * 22);
    }
    const gl = this.#gl;
    for (const strip of strips) this.#sheetOf(strip, shadow ? 2 : 0, shadow ? 0.16 : 0, this.#yarnTexture!, gl.TRIANGLE_STRIP);
  }

  /* ---------------------------------------- flat things ---------------------------------------- */

  #sheetOf(vertices: number[], kind: number, shadow: number, texture: WebGLTexture, mode: number): void {
    const gl = this.#gl;
    const { program, at } = this.#flat;
    gl.useProgram(program);
    gl.uniform1i(at.uKind!, kind);
    gl.uniform1f(at.uShadow!, shadow);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindVertexArray(this.#sheet.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#sheet.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
    gl.drawArrays(mode, 0, vertices.length / 4);
  }

  #quad(x: number, y: number, w: number, h: number, u = 1): number[] {
    return [x, y, 0, 0, x, y + h, 0, 1, x + w, y, u, 0, x + w, y + h, u, 1];
  }

  #gradient(kind: number, x: number, y: number, w: number, h: number, shadow: number): void {
    this.#sheetOf(this.#quad(x, y, w, h), kind, shadow, this.#railTexture!, this.#gl.TRIANGLE_STRIP);
  }

  #mask(thing: Thing, x: number, y: number, w: number, h: number, shadow: number): void {
    this.#sheetOf(this.#quad(x, y, w, h), 3, shadow, thing.shadow, this.#gl.TRIANGLE_STRIP);
  }

  #texturedStrip(texture: WebGLTexture, x: number, y: number, w: number, h: number, repeat: number): void {
    this.#sheetOf(this.#quad(x, y, w, h, w / repeat), 0, 0, texture, this.#gl.TRIANGLE_STRIP);
  }

  /* --------------------------------------- made only once --------------------------------------- */

  #thing(
    picture: Picture,
    size: { width: number; height: number; ppcm: number; hook: readonly [number, number] },
    body: Body,
    cols: number,
    rows: number,
    top: number,
    hanger: boolean,
  ): Thing {
    const gl = this.#gl;
    const mask = maskOf(picture, cols, rows);
    for (let i = 0; i < Math.floor(top * rows) * cols; i += 1) mask[i] = 0;
    const mesh = inflate(mask, cols, rows, size, body);
    const corners = [gl.createBuffer()!, gl.createBuffer()!] as const;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners[0]);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    this.#clothAttributes();
    const order = (data: Uint16Array) => {
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return buffer;
    };
    const [rightwards, leftwards] = [order(mesh.rightwards), order(mesh.leftwards)];

    // Its shadow: the same outline, soft.
    const { cols: sc, rows: sr, pad } = SHADE;
    const soft = blurred(maskOf(picture, sc, sr, pad), sc, sr, 8);
    const shadow = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, shadow);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, sc, sr, 0, gl.RED, gl.UNSIGNED_BYTE, soft);
    this.#filter(false, false);
    const [w, h] = [size.width / size.ppcm, size.height / size.ppcm];
    const [mx, my] = [(w * pad) / (sc - 2 * pad), (h * pad) / (sr - 2 * pad)];
    const [x0, y0] = [-size.hook[0] / size.ppcm - mx, -size.hook[1] / size.ppcm - my];
    const [x1, y1] = [x0 + w + 2 * mx, y0 + h + 2 * my];
    const corner = (x: number, y: number, u: number, v: number) => [x, y, 0, u, v, 0, 0, 1];
    const shade = gl.createVertexArray()!;
    gl.bindVertexArray(shade);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners[1]);
    const [a, b, c, d] = [corner(x0, y0, 0, 0), corner(x1, y0, 1, 0), corner(x0, y1, 0, 1), corner(x1, y1, 1, 1)];
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...a, ...b, ...c, ...b, ...d, ...c]), gl.STATIC_DRAW);
    this.#clothAttributes();
    gl.bindVertexArray(null);
    return { picture: this.#texture(picture, false), shadow, vao, count: mesh.rightwards.length, rightwards, leftwards, shade, corners, top, wide: w, tall: h, hanger };
  }

  #clothAttributes(): void {
    this.#attribute(0, 3, STRIDE, 0);
    this.#attribute(1, 2, STRIDE, 3);
    this.#attribute(2, 3, STRIDE, 5);
  }

  #attribute(at: number, size: number, stride: number, offset: number): void {
    const gl = this.#gl;
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
  }

  #texture(picture: Picture, repeat: boolean): WebGLTexture {
    const gl = this.#gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.#filter(true, repeat);
    return texture;
  }

  #filter(mipmaps: boolean, repeat: boolean): void {
    const gl = this.#gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (!mipmaps) return;
    gl.generateMipmap(gl.TEXTURE_2D);
    // Coats are seen almost from the side. Without this they would turn to mush.
    const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
  }

  #program(vertex: string, fragment: string): Program {
    const gl = this.#gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return { program, at: {} };
  }

  /** Asking a driver too early how it is getting on makes the whole page wait for it. */
  async #compile(): Promise<void> {
    const gl = this.#gl;
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const programs = [this.#cloth, this.#steel, this.#flat];
    while (parallel && !gl.isContextLost() && !programs.every(({ program }) => gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))) await nextFrame();
    if (gl.isContextLost()) return;
    for (const { program, at } of programs) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "program");
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < count; i += 1) {
        const { name } = gl.getActiveUniform(program, i)!;
        at[name] = gl.getUniformLocation(program, name);
      }
    }
  }
}

