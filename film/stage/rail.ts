/**
 * Coats on a steel rail, in rooms with other light than the app's. The coats
 * get their bodies from the app's own code. Centimetres everywhere: x to the
 * right, y down from the top of the rail, z towards us.
 */
import { COAT_BODY, HOOK_LINE, STRIDE, hookTube, inflate, type Body } from "@/components/home/rack/mesh";
import GARMENTS from "@/lib/practice/garments.json";
import POOL from "@/lib/practice/pool.json";
import { TAG } from "@/lib/tag/shape";

import { RAD, chance, clamp, ease, lerp, out, picture, program, smooth, texture, type GL, type Program } from "./gl";
import { TAG_ROOM, soft, tagPicture, tagSize, wordLines } from "./half";
import type { Film, Look, Scene } from "./main";

export const PROPS = "/closet/props/";
const WOOD = { src: `${PROPS}hanger.webp`, width: 900, height: 353, ppcm: 20.27, hook: [450.1, 11.8] as const };
const WOOD_SMALL = { src: `${PROPS}hanger-small.webp`, width: 600, height: 285, ppcm: 20.27, hook: [300, 11.8] as const };
const WOOD_BODY: Body = { depth: 0.75, round: 0.9, wrap: 0 };
const RAIL_TOP = 1.4;
/** The hook of a hanger swivels. Whichever way the coat looks, it goes over the steel, with the neck of the wire in front. */
const OVER = -72 * RAD;
const WALL = -34;

export const LENS = `#version 300 es
precision highp float;
uniform vec2 uRes, uJitter; uniform vec3 uEye; uniform float uK;
vec4 seen(vec3 p) {
  float w = max(.02, (uEye.z - p.z) / uEye.z);
  vec2 s = (p.xy - uEye.xy) * uK / w + uJitter;
  return vec4(s.x / uRes.x * 2. * w, -s.y / uRes.y * 2. * w, 0., w);
}
uniform vec3 uAt; uniform float uTurn, uSwing;
vec3 hang(vec3 p) {
  float c = cos(uTurn), s = sin(uTurn);
  p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  c = cos(uSwing); s = sin(uSwing);
  return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}`;

/** The light in the room. A is everywhere, B comes from the front left, S is a door that is not quite closed. */
export const LIGHT = `
uniform vec3 uAmbient, uKey, uSlit; uniform vec4 uGap; // left, right, softness, slant
const vec3 SUN = vec3(-.5128, -.5470, .6617);
float gap(vec3 p) {
  float x = p.x + p.z * uGap.w + p.y * .015;
  float soft = uGap.z * (1. + max(0., -p.z) * .03);
  return smoothstep(uGap.x - soft, uGap.x + soft, x) * (1. - smoothstep(uGap.y - soft, uGap.y + soft, x)) * step(.01, uGap.y - uGap.x);
}
vec3 room(vec3 p, vec3 n) {
  n = normalize(n);
  float front = max(0., dot(n, normalize(vec3(uGap.w * -.6, -.25, 1.))));
  float low = 1. - .35 * smoothstep(20., 150., p.y);
  return uAmbient * (.78 + .22 * -n.y) + uKey * (.30 + .86 * max(0., dot(n, SUN))) * low + uSlit * gap(p) * (.16 + .92 * front) * low;
}
float baked(vec3 n) { return .60 + .56 * max(0., dot(normalize(n), SUN)); }
// How much of B gets to a place.
float lamp(vec3 p) { return 1.; }`;

const CLOTH_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv; layout(location = 2) in vec3 aNormal;
uniform float uLag, uFlutter, uTime, uSize;
out vec2 vUv; out vec3 vNormal, vFlat, vWorld; out float vDeep;
void main() {
  vec3 p = aPos;
  float down = max(0., p.y) / 100.;
  p.x += uLag * down * down;
  p.z += sin(p.y * .085 + p.x * .05 - uTime * 15.) * uFlutter * down;
  p.y -= ${RAIL_TOP.toFixed(2)};
  p = hang(p);
  vUv = aUv; vFlat = aNormal; vNormal = hang(aNormal); vDeep = p.z; vWorld = p + uAt;
  gl_Position = seen(vWorld);
}`;

const clothFragment = (light: string) => `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uDim, uDeep, uTop, uCrowd; uniform vec3 uOwn; uniform vec4 uDye;
in vec2 vUv; in vec3 vNormal, vFlat, vWorld; in float vDeep; out vec4 color;
${light}
void main() {
  if (vUv.x < 0. || vUv.x > 1. || vUv.y < uTop || vUv.y > 1.) discard;
  vec4 c = texture(uTex, vUv);
  if (c.a < .004) discard;
  if (uDye.a > 0.) { // the same coat in another colour: only the cloth, not its zip and its buttons
    float l = dot(c.rgb, vec3(.299, .587, .114)); vec3 tone = c.rgb - l;
    c.rgb = mix(c.rgb, l * uDye.rgb, uDye.a * smoothstep(.1, .6, dot(normalize(tone + 1e-5), uOwn)) * smoothstep(.02, .10, length(tone) / max(l, .02)));
  }
  vec3 lit = room(vWorld, vNormal) / baked(vFlat);
  lit *= mix(1., mix(uCrowd, 1., smoothstep(-26., 5., vDeep)), uDeep) * uDim;
  color = vec4(c.rgb * lit, c.a);
}`;

const STEEL_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal;
out vec3 vNormal, vWorld; out float vDeep;
void main() {
  vec3 p = hang(vec3(aPos.x, aPos.y - ${RAIL_TOP.toFixed(2)}, aPos.z));
  vNormal = hang(aNormal); vDeep = p.z; vWorld = p + uAt;
  gl_Position = seen(vWorld);
}`;

const steelFragment = (light: string) => `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uBehind, uDim;
in vec3 vNormal, vWorld; in float vDeep; out vec4 color;
${light}
void main() {
  if (vNormal.z < -.05 || (uBehind > .5) != (vDeep < 0.)) discard;
  float across = clamp(vNormal.x * .55 + vNormal.y * .8, -1., 1.);
  vec3 c = texture(uTex, vec2(.31, .5 + across * .41)).rgb;
  color = vec4(c * (uAmbient * 1.1 + uKey * .95 * lamp(vWorld) + uSlit * gap(vWorld) * .95) * uDim, 1.);
}`;

const FLAT_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv; out vec2 vUv; out vec3 vWorld;
void main() { vUv = aUv; vWorld = aPos; gl_Position = seen(aPos); }`;

const flatFragment = (light: string) => `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform int uKind; uniform float uStrength, uTime, uRough, uUnder; uniform vec3 uWall;
in vec2 vUv; in vec3 vWorld; out vec4 color;
${light}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  if (uKind == 0) { // steel, wool: something with a picture
    vec4 c = texture(uTex, vUv);
    float across = vUv.y;
    color = vec4(c.rgb * (uAmbient * 1.1 + uKey * .95 * lamp(vWorld) + uSlit * gap(vWorld)), c.a);
  } else if (uKind == 1) { // the wall behind
    float g = noise(vWorld.xy * .6) * .5 + noise(vWorld.xy * 2.3) * .3 + noise(vWorld.xy * 7.) * .2;
    vec3 n = normalize(vec3((noise(vWorld.xy * 1.4 + 9.) - .5) * .16 * uRough, (noise(vWorld.xy * 1.4 + 31.) - .5) * .16 * uRough, 1.));
    float under = 1. - uUnder * exp(-max(0., vWorld.y - 1.) / 26.) * smoothstep(-6., 3., vWorld.y);
    color = vec4(uWall * (.975 + .09 * (g - .5) * uRough) * room(vWorld, n) * under, 1.);
  } else if (uKind == 2) { // what a coat throws on the wall
    color = vec4(0., 0., 0., texture(uTex, (vUv + vec2(.2, .16)) / vec2(1.4, 1.32)).a * uStrength);
  } else if (uKind == 4) { // what a paper throws on what is right behind it
    color = vec4(0., 0., 0., texture(uTex, vUv).a * uStrength);
  } else if (uKind == 6) { // words of ours: they are not in the room, so its light is not on them
    color = texture(uTex, vUv) * uStrength;
  } else if (uKind == 5) { // a line drawn with a red pen, with round ends
    vec2 px = vec2(length(dFdx(vWorld)), 0.);
    float high = .19, long_ = max(high, uRough);
    vec2 q = vec2(vUv.x * long_, (vUv.y - .5) * high);
    float d = length(vec2(max(0., max(high * .5 - q.x, q.x - long_ + high * .5)), q.y)) - high * .5;
    color = vec4(vec3(.80, .155, .125) * (uAmbient * 1.1 + uKey * .95), 1.) * smoothstep(px.x, -px.x, d) * uStrength;
  } else { // dust in the light
    vec3 sum = vec3(0.);
    for (int k = 0; k < 3; k++) {
      float cell = 9. + float(k) * 7.;
      vec2 p = vWorld.xy + vec2(sin(uTime * .21 + float(k)) * 3., -uTime * (.9 + float(k) * .5)) + float(k) * 57.;
      vec2 id = floor(p / cell);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = id + vec2(i, j), h = hash2(c + float(k) * 11.);
        vec2 at = (c + h) * cell + vec2(sin(uTime * (.3 + h.x) + h.y * 6.) * 1.4, cos(uTime * (.25 + h.y) + h.x * 6.) * 1.1);
        float r = mix(.07, .24, h.x * h.y) * (1. + float(k) * .5);
        float d = length(p - at);
        sum += smoothstep(r, r * .3, d) * (.3 + .7 * h.y) / (1. + float(k) * .9);
      }
    }
    vec3 at = vWorld;
    color = vec4(uSlit * gap(at) * sum * uStrength, 0.);
  }
}`;

interface Thing {
  tex: WebGLTexture;
  /** Its shape, blurred, with room around it. Done once, not for every point of every picture. */
  soft: WebGLTexture;
  vao: WebGLVertexArrayObject;
  count: number;
  rightwards: WebGLBuffer;
  leftwards: WebGLBuffer;
  top: number;
  hanger: boolean;
  /** How far in front of its middle the wood is where the wire goes into it, in centimetres. */
  neck: number;
  /** In centimetres, from the hook. */
  box: [number, number, number, number];
}

/** Another colour for a coat: which way its own cloth is off grey, and what the cloth becomes where it was as light as 1. */
export interface Dye {
  own: readonly number[];
  to: readonly number[];
}

export interface Pose {
  x: number;
  y?: number;
  z?: number;
  /** Turned round its hook, in radians. 0: we see its front. */
  turn: number;
  swing?: number;
  lag?: number;
  flutter?: number;
  dim?: number;
  deep?: number;
  /** Off the rail: the hook goes with it. */
  off?: boolean;
  /** How the hook itself is turned, where it doesn't go over the steel. */
  hook?: number;
}

export interface Light {
  ambient: number[];
  key: number[];
  slit?: number[];
  gap?: [number, number, number, number];
  wall: number[];
  /** How uneven the plaster is. */
  rough?: number;
  /** How dark it is right under the rail. */
  under?: number;
  crowd?: number;
  /** Whatever else the light of a room wants to know. */
  more?: Record<string, number | number[]>;
}

export interface Eye {
  x: number;
  y: number;
  z: number;
  /** Pixels per centimetre at the rail, for a picture 1080 high. */
  k: number;
}

function maskOf(image: CanvasImageSource, cols: number, rows: number): Float32Array {
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(image, 0, 0, cols, rows);
  const { data } = g.getImageData(0, 0, cols, rows);
  return Float32Array.from({ length: cols * rows }, (_, i) => data[i * 4 + 3]! / 255);
}

interface Hung {
  file: string;
  width: number;
  height: number;
  ppcm: number;
  hook: readonly [number, number];
  /** The hanger in the picture: where the top of its hook is, and how many pixels are a centimetre of it. */
  drawn: { hook: readonly [number, number]; ppcm: number };
}

/** The smaller coats of the pool are pictures of other coats, at another size: art/pool/dye.py. */
const SAME_AS: Record<string, string> = { gray: "navy-parka", blue: "teal-fleece", mint: "lilac-puffer" };
/** `pool:mint` is a coat of the coat pool's page. */
function hungOf(id: string): Hung {
  const garment = (which: string) => (GARMENTS.garments as unknown as Array<{ id: string; hung: Omit<Hung, "drawn"> }>).find((one) => one.id === which)?.hung;
  const own = garment(id);
  if (own) return { ...own, drawn: own };
  const pooled = (POOL as unknown as Array<{ id: string; hung: Omit<Hung, "drawn" | "file"> & { url: string } }>).find((one) => `pool:${one.id}` === id);
  const first = pooled && garment(SAME_AS[pooled.id]!);
  if (!pooled || !first) throw new Error(id);
  const ppcm = (first.ppcm * pooled.hung.height) / first.height;
  const [x, y] = pooled.hung.hook;
  // With a smaller coat the hanger in its picture is smaller, too. Here it hangs on one like all the others: its collar begins where that wire ends.
  return { ...pooled.hung, file: pooled.hung.url, hook: [x, y - HOOK_LINE.at(-1)![1] * (pooled.hung.ppcm - ppcm)], drawn: { hook: [x, y], ppcm } };
}

/** The picture of a coat has a hook of its own in it, flat as the picture is. Here the real one goes in its place. */
function unhooked(image: ImageBitmap, { drawn: { hook, ppcm } }: Hung): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const line = HOOK_LINE.map(([x, y]) => [hook[0] + x * ppcm, hook[1] + y * ppcm] as const);
  const [x0, y0, w, h] = [Math.floor(hook[0] - 3 * ppcm), 0, Math.ceil(6 * ppcm), Math.ceil(hook[1] + 7.1 * ppcm)];
  const part = g.getImageData(x0, y0, w, h);
  const wire = (px: number, py: number) => line.some(([bx, by], i) => {
    if (i === 0) return false;
    const [ax, ay] = line[i - 1]!;
    const [dx, dy] = [bx - ax, by - ay];
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t) < 0.42 * ppcm;
  });
  for (let y = 0; y < h; y += 1) {
    const on = Array.from({ length: w }, (_, x) => wire(x + x0, y + y0));
    for (let x = 0; x < w; x += 1) {
      if (!on[x]) continue;
      let end = x;
      while (end < w && on[end]) end += 1;
      const [a, b] = [Math.max(0, x - 2), Math.min(w - 1, end + 1)];
      for (let i = x; i < end; i += 1) {
        const u = (i - a) / (b - a);
        for (let c = 0; c < 4; c += 1) part.data[(y * w + i) * 4 + c] = lerp(part.data[(y * w + a) * 4 + c]!, part.data[(y * w + b) * 4 + c]!, u);
      }
      x = end;
    }
  }
  g.putImageData(part, x0, y0);
  return canvas;
}

export class Rail {
  readonly #gl: GL;
  readonly #cloth: Program;
  readonly #steel: Program;
  readonly #flat: Program;
  readonly #hook: { vao: WebGLVertexArrayObject; count: number };
  readonly things = new Map<string, Thing>();
  #rail!: WebGLTexture;
  #yarn!: WebGLTexture;
  mittens: Array<{ tex: WebGLTexture; w: number; h: number; x: number; y: number }> = [];
  light: Light = { ambient: [0.3, 0.3, 0.3], key: [0.7, 0.7, 0.7], wall: [0.8, 0.8, 0.8] };
  eye: Eye = { x: 0, y: 50, z: 320, k: 8 };
  #all: Record<string, number | number[]> = {};
  /** What every program here wants to know. */
  get all(): Record<string, number | number[]> {
    return this.#all;
  }
  get yarn(): WebGLTexture {
    return this.#yarn;
  }

  /** `wall`: how far behind the hooks it is. A room with a wall of its own draws that itself. */
  constructor(readonly film: Film, light = LIGHT, readonly wall = WALL, readonly own = false) {
    const gl = (this.#gl = film.gl);
    this.#cloth = program(gl, CLOTH_VERTEX, clothFragment(light));
    this.#steel = program(gl, STEEL_VERTEX, steelFragment(light));
    this.#flat = program(gl, FLAT_VERTEX, flatFragment(light));
    const tube = hookTube();
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, tube.vertices, gl.STATIC_DRAW);
    this.#attribute(0, 3, 6, 0);
    this.#attribute(1, 3, 6, 3);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tube.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.#hook = { vao, count: tube.indices.length };
  }

  async load(coats: readonly string[]): Promise<void> {
    const gl = this.#gl;
    const [rail, yarn, wood, small, left, right] = await Promise.all([picture(`${PROPS}rail.webp`), picture(`${PROPS}yarn.webp`), picture(WOOD.src), picture(WOOD_SMALL.src), picture(`${PROPS}mitten-l.webp`), picture(`${PROPS}mitten-r.webp`)]);
    this.#rail = texture(gl, rail, { repeat: true });
    this.#yarn = texture(gl, yarn, { repeat: true });
    this.mittens = [{ tex: texture(gl, left), w: 279, h: 431, x: 119.8, y: 9.1 }, { tex: texture(gl, right), w: 295, h: 429, x: 206.5, y: 9.2 }];
    this.things.set("wood", this.#thing(wood, WOOD, WOOD_BODY, 60, 24, 151 / 353, false));
    this.things.set("wood-small", this.#thing(small, WOOD_SMALL, WOOD_BODY, 48, 24, 151 / 285, false));
    await Promise.all([...new Set(coats)].map(async (id) => {
      const size = hungOf(id);
      const image = await createImageBitmap(unhooked(await picture(size.file), size));
      const mask = maskOf(image, 60, 120);
      let top = 0;
      for (let y = 0; y < 120 && !top; y += 1) {
        let covered = 0;
        for (let x = 0; x < 60; x += 1) covered += mask[y * 60 + x]!;
        if ((covered * size.width) / size.drawn.ppcm / 60 > 6.5) top = y / 120;
      }
      this.things.set(id, this.#thing(image, size, COAT_BODY, 34, 46, top, true));
    }));
  }

  begin(eye: Eye, light: Light, jitter: readonly number[], t: number): void {
    const { film } = this;
    this.eye = eye;
    this.light = light;
    this.#all = { uRes: [film.W, film.H], uJitter: [...jitter], uEye: [eye.x, eye.y, eye.z], uK: (eye.k * film.H) / 1080, uAmbient: light.ambient, uKey: light.key, uSlit: light.slit ?? [0, 0, 0], uGap: light.gap ?? [0, 0, 1, 0], uTime: t, uWall: light.wall, uRough: light.rough ?? 1, uUnder: light.under ?? 0.38, ...light.more };
    const gl = this.#gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (this.own) return;
    this.#flat.set({ ...this.#all, uKind: 1, uTex: this.#rail });
    const far = 420;
    film.sheet.draw([-far + eye.x, -160, WALL, 0, 0, -far + eye.x, 420, WALL, 0, 1, far + eye.x, -160, WALL, 1, 0, far + eye.x, 420, WALL, 1, 1]);
  }

  shadow(id: string, p: Pose, strength: number, dx = 9, dy = 8): void {
    const thing = this.things.get(id)!;
    const [x0, y0, x1, y1] = thing.box;
    const c = Math.max(0.3, Math.abs(Math.cos(p.turn)));
    const [cx, m] = [p.x + dx, 1.12];
    const [px, py] = [(x1 - x0) * 0.2, (y1 - y0) * 0.16];
    const q = (x: number, y: number, u: number, v: number) => [cx + x * c * m, y * 1.03 + dy + (p.y ?? 0), this.wall + 0.2, u, v];
    this.#flat.set({ ...this.#all, uKind: 2, uTex: thing.soft, uStrength: strength });
    this.film.sheet.draw([...q(x0 - px, y0 - py, -0.2, -0.16), ...q(x0 - px, y1 + py, -0.2, 1.16), ...q(x1 + px, y0 - py, 1.2, -0.16), ...q(x1 + px, y1 + py, 1.2, 1.16)]);
  }

  /** Something flat with a picture, anywhere. */
  flat(set: Record<string, number | WebGLTexture>, corners: number[]): void {
    this.#flat.set({ ...this.#all, ...set });
    this.film.sheet.draw(corners);
  }

  /** The steel itself runs through the hooks: first the backs of the hooks, then this, then their fronts. */
  steel(): void {
    const tall = 3.15;
    const far = 420;
    const { x } = this.eye;
    this.#flat.set({ ...this.#all, uKind: 0, uTex: this.#rail });
    const [a, b] = [(x - far) / 105, (x + far) / 105];
    this.film.sheet.draw([x - far, -tall / 2, 0, a, 0, x - far, tall / 2, 0, a, 1, x + far, -tall / 2, 0, b, 0, x + far, tall / 2, 0, b, 1]);
  }

  wire(id: string, p: Pose, behind: boolean): void {
    const gl = this.#gl;
    // It ends in the wood, and that is on the front of the coat's body.
    const { neck } = this.things.get(id)!;
    const [x, z] = [p.x + neck * Math.sin(p.turn), (p.z ?? 0) + neck * Math.cos(p.turn)];
    this.#steel.set({ ...this.#all, uTex: this.#rail, uAt: [x, p.y ?? 0, z], uTurn: p.hook ?? (p.off ? p.turn + OVER + 24 * RAD : OVER), uSwing: p.swing ?? 0, uBehind: Number(behind), uDim: p.dim ?? 1 });
    gl.bindVertexArray(this.#hook.vao);
    gl.drawElements(gl.TRIANGLES, this.#hook.count, gl.UNSIGNED_SHORT, 0);
  }

  cloth(id: string, p: Pose, t: number, dye?: Dye): void {
    const gl = this.#gl;
    const thing = this.things.get(id)!;
    this.#cloth.set({ ...this.#all, uTex: thing.tex, uAt: [p.x, p.y ?? 0, p.z ?? 0], uTurn: p.turn, uSwing: p.swing ?? 0, uLag: p.lag ?? 0, uFlutter: p.flutter ?? 0, uTime: t, uDim: p.dim ?? 1, uDeep: p.deep ?? 1, uTop: thing.top, uCrowd: this.light.crowd ?? 0.62, uOwn: dye?.own ?? [0, 0, 1], uDye: dye ? [...dye.to, 1] : [0, 0, 0, 0] });
    gl.bindVertexArray(thing.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, Math.sin(p.turn) < 0 ? thing.rightwards : thing.leftwards);
    gl.drawElements(gl.TRIANGLES, thing.count, gl.UNSIGNED_SHORT, 0);
  }

  /** A mitten on a string, at either end of a bare small hanger or out of a sleeve. `a`: how far it swings. */
  mitten(n: number, p: Pose, a: number, from: readonly [number, number] | null = null, drop = 10, tall = 13.5): void {
    const m = this.mittens[n]!;
    const side = n === 0 ? -1 : 1;
    // The end of the wood, turned and swung with it. There the string goes round it: from its upper edge to its lower one.
    const [ex, ey] = from ?? [side * 13.6, 11.35 - RAIL_TOP];
    const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)];
    const [hx, hz] = [ex * c, -ex * s];
    const w = p.swing ?? 0;
    const [x, y] = [p.x + hx * Math.cos(w) - ey * Math.sin(w), hx * Math.sin(w) + ey * Math.cos(w)];
    const mm = tall / m.h;
    const place = (px: number, py: number, u: number, v: number) => [x + px * Math.cos(a) - py * Math.sin(a), y + px * Math.sin(a) + py * Math.cos(a), hz + 0.6, u, v];
    this.#flat.set({ ...this.#all, uKind: 0, uTex: this.#yarn });
    if (!from) {
      // Wound round it twice, a little aslant.
      for (const [dx, lean] of [[-0.3, 0.1], [0.3, 0.16]] as const) {
        const round = (px: number, py: number, u: number, v: number) => [x + px, y + py, hz + 0.62, u, v];
        this.film.sheet.draw([...round(dx - 0.26 - lean, -0.12, 0, 0), ...round(dx - 0.26 + lean, 1.92, 0.08, 0), ...round(dx + 0.26 - lean, -0.12, 0, 1), ...round(dx + 0.26 + lean, 1.92, 0.08, 1)]);
      }
    }
    const top = from ? -2.5 : 1.7;
    this.film.sheet.draw([...place(-0.24, top, 0, 0), ...place(-0.24, drop + 0.4, 0.4, 0), ...place(0.24, top, 0, 1), ...place(0.24, drop + 0.4, 0.4, 1)]);
    const [l, r, tp, b] = [-m.x * mm, (m.w - m.x) * mm, drop - m.y * mm, drop + (m.h - m.y) * mm];
    this.#flat.set({ ...this.#all, uKind: 0, uTex: m.tex });
    this.film.sheet.draw([...place(l, tp, 0, 0), ...place(l, b, 0, 1), ...place(r, tp, 1, 0), ...place(r, b, 1, 1)]);
  }

  dust(z: number, strength: number, t: number): void {
    const gl = this.#gl;
    gl.blendFunc(gl.ONE, gl.ONE);
    const { x, y } = this.eye;
    this.#flat.set({ ...this.#all, uKind: 3, uTex: this.#rail, uStrength: strength, uTime: t });
    this.film.sheet.draw([x - 160, y - 100, z, 0, 0, x - 160, y + 100, z, 0, 1, x + 160, y - 100, z, 1, 0, x + 160, y + 100, z, 1, 1]);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  #thing(image: ImageBitmap, size: { width: number; height: number; ppcm: number; hook: readonly [number, number] }, body: Body, cols: number, rows: number, top: number, hanger: boolean): Thing {
    const gl = this.#gl;
    const mask = maskOf(image, cols, rows);
    for (let i = 0; i < Math.floor(top * rows) * cols; i += 1) mask[i] = 0;
    const mesh = inflate(mask, cols, rows, size, body);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    this.#attribute(0, 3, STRIDE, 0);
    this.#attribute(1, 2, STRIDE, 3);
    this.#attribute(2, 3, STRIDE, 5);
    const order = (data: Uint16Array) => {
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return buffer;
    };
    const [rightwards, leftwards] = [order(mesh.rightwards), order(mesh.leftwards)];
    gl.bindVertexArray(null);
    const at = (x: number, y: number): [number, number] => [(x - size.hook[0]) / size.ppcm, (y - size.hook[1]) / size.ppcm];
    let neck = 0;
    let nearest = Infinity;
    for (let i = 0; i < mesh.vertices.length; i += STRIDE) {
      const d = Math.hypot(mesh.vertices[i]!, mesh.vertices[i + 1]! - 8);
      if (d < nearest) [nearest, neck] = [d, mesh.vertices[i + 2]!];
    }
    const [w, h] = [200, Math.round((200 * size.height) / size.width)];
    const soft = new OffscreenCanvas(Math.round(w * 1.4), Math.round(h * 1.32));
    const pen = soft.getContext("2d")!;
    pen.filter = `blur(${w * 0.042}px)`;
    pen.drawImage(image, soft.width * (0.2 / 1.4), soft.height * (0.16 / 1.32), soft.width / 1.4, soft.height / 1.32);
    return { tex: texture(gl, image), soft: texture(gl, soft), vao, count: mesh.rightwards.length, rightwards, leftwards, top, hanger, neck, box: [...at(0, 0), ...at(size.width, size.height)] as [number, number, number, number] };
  }

  #attribute(at: number, size: number, stride: number, offset: number): void {
    const gl = this.#gl;
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
  }
}

/** Follows something with a delay, like everything that hangs. Worked out once, asked for at any time. */
export function hanging(seconds: number, push: (t: number) => number, { stiff = 42, drag = 1.7, most = 0.5 } = {}): (t: number) => number {
  const RATE = 240;
  const all: number[] = [];
  let [a, v] = [0, 0];
  for (let i = 0; i <= (seconds + 1) * RATE; i += 1) {
    v += (-stiff * a - drag * v + push(i / RATE)) / RATE;
    a += v / RATE;
    // It never stops dead at the furthest it goes: a hard stop looks like a picture that froze.
    all.push(most * Math.tanh(a / most));
  }
  return (t) => {
    const f = clamp(t * RATE, 0, all.length - 2);
    const i = Math.floor(f);
    return lerp(all[i]!, all[i + 1]!, f - i);
  };
}

const BIG = ["olive-parka", "camel-overcoat", "charcoal-herringbone", "rust-puffer", "navy-peacoat", "green-plaid", "long-black-puffer", "denim-sherpa"] as const;

/** Plenty of big coats go by, faster and faster. Then three small hangers, and nothing on them. */
async function sizes(film: Film, o: Record<string, number>): Promise<Scene> {
  const seconds = o.seconds ?? 11;
  const stop = o.stop ?? 5.2;
  const rail = new Rail(film);
  await rail.load(BIG);
  const STEP = 13.5;
  const COUNT = 30;
  // As they came in: never the same one again before four others have gone by.
  const order: string[] = [];
  for (let i = 0; i < COUNT; i += 1) {
    const left = BIG.filter((id) => !order.slice(-4).includes(id));
    order.push(left[Math.floor(chance(i * 1.7 + 23) * left.length)]!);
  }
  const HANGERS = COUNT * STEP + 62;
  // How far everything has moved: slowly at first, then a rush, then it runs into its own weight.
  const go = (t: number) => {
    const u = clamp(t / stop);
    const s = u < 0.72 ? 0.62 * (u / 0.72) ** 2.6 : 0.62 + 0.38 * (1 - (1 - (u - 0.72) / 0.28) ** 2.4);
    return s * HANGERS;
  };
  const speed = (t: number) => (go(t + 0.012) - go(t - 0.012)) / 0.024;
  const push = (t: number) => (speed(t + 0.02) - speed(t - 0.02)) / 0.04;
  const sway = hanging(seconds, (t) => push(t) * 0.028, { stiff: 38, drag: 2.3, most: 0.42 });
  const swings = [0, 1, 2].map((n) => [0, 1].map((m) => hanging(seconds, (t) => push(t) * 0.05 + Math.sin(t * 1.3 + n * 2 + m) * 0.35, { stiff: 34 + n * 3 + m * 5, drag: 0.75 + n * 0.1, most: 0.95 })));
  return {
    seconds,
    draw(t, jitter) {
      const s = go(t);
      const near = ease((t - stop + 0.6) / (seconds - stop + 1.5));
      const eye = { x: 0, y: lerp(52, 27, near), z: 330, k: lerp(8.6, 13.2, near) };
      const late = smooth(stop - 0.8, stop + 1.2, t);
      const light: Light = { ambient: [lerp(0.13, 0.1, late), lerp(0.155, 0.12, late), lerp(0.2, 0.165, late)], key: [lerp(0.62, 0.52, late), lerp(0.62, 0.54, late), lerp(0.63, 0.58, late)], wall: [0.4, 0.43, 0.49], rough: 0.6, crowd: 0.5 };
      rail.begin(eye, light, jitter, t);
      const wide = 1050 / eye.k;
      const coats = Array.from({ length: COUNT }, (_, i) => {
        const x = -40 + i * STEP + (chance(i) - 0.5) * 3 - s;
        return { i, id: order[i]!, x, turn: -(66 + chance(i + 50) * 13) * RAD, swing: sway(Math.max(0, t - chance(i + 9) * 0.05)) * (0.85 + chance(i + 3) * 0.3), lag: 0 };
      }).filter(({ x }) => Math.abs(x - eye.x) < wide + 50);
      const hangers = [0, 1, 2].map((n) => ({ n, x: HANGERS + (n - 1) * 39 - s, turn: (-8 + n * 7) * RAD, swing: sway(t) * 0.5 })).filter(({ x }) => Math.abs(x) < wide + 60);
      coats.sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
      for (const c of coats) rail.shadow(c.id, c, 0.3, 14, 9);
      for (const h of hangers) rail.shadow("wood-small", { ...h, y: 0 }, 0.42, 8, 7);
      for (const c of coats) rail.wire(c.id, c, true);
      for (const h of hangers) rail.wire("wood-small", h, true);
      rail.steel();
      for (const c of coats) {
        rail.wire(c.id, c, false);
        rail.cloth(c.id, c, t);
      }
      for (const h of hangers) {
        rail.cloth("wood-small", { ...h, deep: 0 }, t);
        rail.wire("wood-small", h, false);
        rail.mitten(0, h, swings[h.n]![0]!(t));
        rail.mitten(1, h, swings[h.n]![1]!(t));
      }
    },
    look: (): Look => ({ vignette: 0.75, bloom: 0.25 }),
    // While it rushes by, eight moments would be eight coats.
    moments: (t) => (Math.abs(t - stop + 1.4) < 1.5 ? 3 : 1),
  };
}

/** All that is left in it is one small coat. Everything else is bare hangers, pushed about as somebody left them. */
const HALL = [
  { id: "wood", x: -83, turn: -62 },
  { id: "wood", x: -57, turn: -44 },
  { id: "wood", x: -39, turn: -61 },
  { id: "sunny-puffer", x: 0, turn: -24 },
  { id: "wood", x: 30, turn: 57 },
  { id: "wood", x: 52, turn: 38 },
  { id: "wood", x: 79, turn: 63 },
] as const;

/** The coat of the girl across town, and how far below its cuffs her mittens hang by now: "6 cm too short" is what the website says about it. */
const HERS = { id: "pool:gray", below: 6 };

/**
 * Somebody's hall closet, behind a door. They look for a winter coat: the door opens on bare hangers, `wide` on the
 * only coat there is, and that is a kid's. It is shut again, and nothing has happened. Then, across town, in the same
 * place and in another light: `own`, the coat that is too small by now. `all`: the closet is open all the way, and the
 * small coat goes.
 */
async function hall(film: Film, o: Record<string, number>, all: boolean): Promise<Scene> {
  const seconds = o.seconds ?? (all ? 5 : 8);
  const from = o.from ?? 0.7;
  const wide = o.wide ?? 3.9;
  const leave = o.leave ?? 2.3;
  const shut = o.shut ?? 1e3;
  const own = o.own ?? 1e3;
  const rail = new Rail(film);
  await rail.load(["sunny-puffer", ...(all ? [] : [HERS.id])]);
  const cuffs = all ? [] : cuffsOf(HERS.id);
  // It was moved a moment ago. What hangs out of its sleeves follows.
  const moved = hanging(seconds, (t) => 1.7 * Math.exp(-(((t - own - 0.1) / 0.3) ** 2)) + Math.sin(t * 1.1) * 0.1, { stiff: 24, drag: 0.7, most: 0.25 });
  const swings = [0, 1].map((m) => hanging(seconds, (t) => 4.2 * Math.exp(-(((t - own - 0.15 - m * 0.05) / 0.25) ** 2)) + Math.sin(t * 1.2 + m) * 0.3, { stiff: 30 + m * 5, drag: 0.7, most: 0.6 }));
  const across = (t: number, jitter: [number, number], eye: Eye) => {
    const u = ease((t - own) / 0.8);
    // A window somewhere on the left. The rest of the room stays dark, and the words are there.
    const light: Light = { ambient: [0.062 * u, 0.062 * u, 0.066 * u], key: [0.006, 0.007, 0.012], slit: [0.84 * u, 0.82 * u, 0.79 * u], gap: [-37, 39, 13, -0.12], wall: [0.3, 0.36, 0.43], crowd: 0.55 };
    rail.begin(eye, light, jitter, t);
    const p: Pose = { x: 0, turn: 13 * RAD, swing: moved(t) * 0.6, deep: 0.2 };
    rail.shadow(HERS.id, p, 0.6 * u, 5, 5);
    rail.wire(HERS.id, p, true);
    rail.steel();
    cuffs.forEach((cuff, side) => rail.mitten(side, p, swings[side]!(t) * 0.5, cuff, HERS.below, 12));
    rail.cloth(HERS.id, p, t);
    rail.wire(HERS.id, p, false);
    rail.dust(24, 0.45 * u, t);
  };
  const open = (t: number) => (all ? out((t - 0.1) / 1.6, 3) : (0.37 * out((t - from) / 1.7, 2.6) + 0.63 * ease((t - wide) / 1.25)) * (1 - clamp((t - shut) / 1.15) ** 1.7));
  const gone = (t: number) => (all ? clamp((t - leave) / 1.05) : 0);
  // Its neighbours feel that it left.
  const felt = hanging(seconds, (t) => (all ? 7 * Math.exp(-(((t - leave - 0.12) / 0.1) ** 2)) : 0) + Math.sin(t * 0.9) * 0.12, { stiff: 26, drag: 1.1, most: 0.3 });
  const breath = hanging(seconds, (t) => (all ? 1.6 * Math.exp(-(((t - 0.7) / 0.3) ** 2)) : 1.5 * Math.exp(-(((t - from - 0.5) / 0.4) ** 2)) + 1.1 * Math.exp(-(((t - wide - 0.5) / 0.3) ** 2))) + Math.sin(t * 1.1) * 0.1, { stiff: 24, drag: 0.7, most: 0.25 });
  return {
    seconds,
    draw(t, jitter) {
      const u = open(t);
      const move = ease(t / (seconds + 1));
      const eye = all ? { x: lerp(1.5, 0, move), y: lerp(44, 45, move), z: 260, k: lerp(10.4, 9.8, move) } : { x: lerp(-1, 1.5, move), y: lerp(46, 44, move), z: 260, k: lerp(9.2, 10.4, move) };
      if (t >= own) return across(t, jitter, { ...eye, y: eye.y + 1.5 });
      // The hinge is on the right. What comes in the light first is bare, and behind that hangs the small coat.
      const strip = all ? { left: lerp(-72, -120, u), right: lerp(-71.7, 130, u) } : { left: -72, right: lerp(-71.7, 45, u) };
      const warm = lerp(1.25, all ? 1.02 : 1.25, u) * smooth(0, all ? 0.05 : 0.12, u);
      const light: Light = { ambient: [lerp(0.04, 0.2, all ? u : 0), lerp(0.047, 0.17, all ? u : 0), lerp(0.07, 0.15, all ? u : 0)], key: [0.006, 0.007, 0.012], slit: [0.8 * warm, 0.67 * warm, 0.49 * warm], gap: [strip.left, strip.right, lerp(0.5, all ? 14 : 2.6, u), -0.12], wall: [0.62, 0.55, 0.47], crowd: 0.42 };
      rail.begin(eye, light, jitter, t);
      const g = gone(t);
      const poses = HALL.map((h, i) => {
        const side = Math.sign(h.x) || 1;
        const near = Math.exp(-Math.abs(h.x) / 30);
        const small = h.id === "sunny-puffer";
        const swing = small ? breath(t) * 0.6 : breath(Math.max(0, t - i * 0.07)) * 0.5 + felt(t) * side * near * -1.2;
        return { ...h, i, small, turn: h.turn * RAD + felt(t) * near * 0.8, swing, x: h.x - side * out((t - leave - 0.3) / 1.4, 2) * (all && !small ? 5 * near : 0) };
      });
      const order = [...poses].sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
      for (const p of order) if (!(p.small && g > 0)) rail.shadow(p.id, p, 0.62, 5, 5);
      const hangs = order.filter((p) => !(p.small && g > 0));
      for (const p of hangs) rail.wire(p.id, p, true);
      rail.steel();
      for (const p of hangs) {
        rail.cloth(p.id, { ...p, deep: p.small ? 0.4 : 0 }, t);
        // Its hood is open towards us, and the wire stands in it.
        rail.wire(p.id, p, false);
      }
      const small = poses.find((p) => p.small)!;
      if (g > 0) {
        // Up off the steel, towards us, and past the lens.
        const lift = out(g / 0.3, 2);
        const fly = g < 0.16 ? 0 : ((g - 0.16) / 0.84) ** 2.1;
        const p: Pose = { x: small.x + fly * 74, y: -6.5 * lift - 4 * fly, z: 10 * lift + fly * 215, turn: small.turn * (1 - fly) + fly * 0.5, swing: -0.16 * Math.sin(Math.min(1, g * 1.5) * Math.PI) - fly * 0.35, lag: -fly * 12, flutter: fly * 2, deep: 0, off: true };
        rail.wire(small.id, p, true);
        rail.cloth(small.id, p, t);
        rail.wire(small.id, p, false);
      }
      rail.dust(24, all ? 0.28 * (1 - 0.6 * u) : 0.5, t);
    },
    look: (t): Look => ({ exposure: 1, vignette: all ? 0.6 : 0.5, bloom: 0.16, grain: all ? 0.022 : 0.03, colour: 1.02 + 0 * t }),
  };
}

/** Where the yellow coat's sleeves end, in centimetres from its hook. */
export const CUFFS = [[-23.8, 58.7 - RAIL_TOP], [25.4, 58.2 - RAIL_TOP]] as const;
/** And those of a coat of the pool. */
export function cuffsOf(id: string): Array<readonly [number, number]> {
  const { hook, ppcm } = hungOf(id);
  const { cuffL, cuffR } = (POOL as unknown as Array<{ id: string; hung: { cuffL: [number, number]; cuffR: [number, number] } }>).find((one) => `pool:${one.id}` === id)!.hung;
  return [cuffL, cuffR].map(([x, y]) => [(x - hook[0]) / ppcm, (y - hook[1]) / ppcm - RAIL_TOP] as const);
}

/** The coat drive of the story: a warm room, and the same one both times. */
const DRIVE_LIGHT: Light = { ambient: [0.345, 0.337, 0.325], key: [0.69, 0.665, 0.625], wall: [0.84, 0.825, 0.795], rough: 0.4, crowd: 0.7 };

/** A tag of paper on red yarn round the hook of a coat. All of it, or the half that stays. */
export class PaperTag {
  readonly #size: { width: number; height: number };
  readonly #tex: WebGLTexture;
  readonly #soft: WebGLTexture;
  readonly #blank: WebGLTexture;
  readonly lines = wordLines();
  /** `long`: from the hook to the ring, in centimetres. */
  constructor(readonly rail: Rail, canvas: HTMLCanvasElement, half: boolean, readonly long = 13.2) {
    const { gl } = rail.film;
    this.#size = tagSize(half);
    this.#tex = texture(gl, canvas);
    this.#soft = texture(gl, soft(canvas, 9));
    this.#blank = rail.yarn;
  }
  /** In centimetres of the room: where a point of the tag is that hangs straight, given in its own millimetres. */
  at(p: { x: number }, x: number, y: number): [number, number] {
    return [p.x + 0.4 + (x - TAG.eyelet.x) * 0.1, 5.6 + this.long + (y - TAG.eyelet.y) * 0.1];
  }
  /** `under`: how much of the red line under each of its lines is drawn, and `there`: how much of them is still there. */
  draw(p: Pose, turn: number, { scale = 0.1, under = [], there = 1 }: { scale?: number; under?: readonly number[]; there?: number } = {}): void {
    const { rail, long } = this;
    const hook = { x: p.x + 0.4, y: 5.6 + (p.y ?? 0) };
    const a = (p.swing ?? 0) * 0.4 + turn;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const at = (px: number, py: number, z: number, u: number, v: number) => [hook.x + px * c - py * s, hook.y + px * s + py * c, z, u, v];
    const [left, top] = [-TAG.eyelet.x * scale, long - TAG.eyelet.y * scale];
    const flat = (x: number, y: number, w: number, h: number, z: number) => [[0, 0], [0, 1], [1, 0], [1, 1]].flatMap(([u, v]) => at(left + (x + u! * w) * scale, top + (y + v! * h) * scale, z, u!, v!));
    const { width, height } = this.#size;
    rail.flat({ uKind: 4, uTex: this.#soft, uStrength: 0.42 }, flat(11 - TAG_ROOM, 15 - TAG_ROOM, width, height, 9));
    for (const side of [-1, 1]) rail.flat({ uKind: 0, uTex: rail.yarn }, [...at(side * 0.75 - 0.24, 0, 10, 0, 0), ...at(side * 0.12 - 0.24, long + 0.1, 10, 0.5, 0), ...at(side * 0.75 + 0.24, 0, 10, 0, 1), ...at(side * 0.12 + 0.24, long + 0.1, 10, 0.5, 1)]);
    rail.flat({ uKind: 0, uTex: this.#tex }, flat(-TAG_ROOM, -TAG_ROOM, width, height, 10));
    under.forEach((much, i) => {
      const line = this.lines[i];
      if (line && much > 0 && there > 0) rail.flat({ uKind: 5, uTex: this.#blank, uStrength: there, uRough: line.w * much * scale }, flat(line.x, line.y, line.w * much, 1.9, 10));
    });
  }
}

/** On either side of the big coat, further and further away. */
const BESIDE = [
  { id: "navy-peacoat", x: -48, turn: -64 },
  { id: "green-plaid", x: -62, turn: -69 },
  { id: "charcoal-herringbone", x: -76, turn: -72 },
  { id: "olive-parka", x: -90, turn: -70 },
  { id: "rust-puffer", x: -105, turn: -74 },
  { id: "olive-parka", x: 48, turn: 65 },
  { id: "rust-puffer", x: 63, turn: 70 },
  { id: "long-black-puffer", x: 77, turn: 68 },
  { id: "denim-sherpa", x: 91, turn: 73 },
  { id: "navy-peacoat", x: 105, turn: 71 },
] as const;

/**
 * The tag from the snow, as large and in the same place, but on a big coat. The camera goes back: it hangs at a coat
 * drive. Then what the tag says is read, line by line. The last picture is the first one of the app: see WORDS in film/shots.mjs.
 */
async function drive(film: Film, o: Record<string, number>): Promise<Scene> {
  const seconds = o.seconds ?? 11.27;
  const [big, free, bring, if_, size] = [o.big ?? 2.56, o.free ?? 5.28, o.bring ?? 7.19, o.if ?? 8.25, o.size ?? 9.39];
  const rail = new Rail(film);
  await film.fonts;
  await rail.load(["camel-overcoat", ...BESIDE.map(({ id }) => id)]);
  const [paper, ...mittens] = await Promise.all(["card", "mitten-l", "mitten-r"].map((name) => picture(`${PROPS}${name}.webp`)));
  // So high that there is no cloth behind the hole, only the dark inside of the coat.
  const tag = new PaperTag(rail, await tagPicture(paper!, mittens, false), false, 9.4);
  const sway = hanging(seconds, (t) => Math.sin(t * 0.9) * 0.08, { stiff: 24, drag: 0.8, most: 0.3 });
  // The app's page is 1280 wide and 720 tall, and a millimetre of the tag is 2.0556 of it. The tag is 10 cm nearer than the steel.
  const near = (330 - 10) / 330;
  const view = (x: number, y: number, zoom: number) => { const [ex, ey] = tag.at({ x: 0 }, x, y); return { x: ex, y: ey, k: zoom * 2.0556 * 1.5 * 10 * near }; };
  const [first, words] = [view(90, 135.9, 1.1388), view(87.1, 215.28, 2.62)];
  const wide = { x: 0, y: 50.5, k: 9.2 };
  /** As if one walked: a point that both views have in common stays where it is. */
  const walk = (a: { x: number; y: number; k: number }, b: { x: number; y: number; k: number }, u: number) => {
    const k = Math.exp(lerp(Math.log(a.k), Math.log(b.k), u));
    const s = Math.abs(a.k - b.k) < 1e-6 ? u : (1 / k - 1 / a.k) / (1 / b.k - 1 / a.k);
    return { x: lerp(a.x, b.x, s), y: lerp(a.y, b.y, s), k };
  };
  const [away, back, off, there] = [big - 1.3, big + 0.1, free - 0.95, free + 0.3];
  return {
    seconds,
    draw(t, jitter) {
      const held = { ...wide, k: wide.k * (1 + 0.05 * clamp((t - away) / (there - away))) };
      const eye = { z: 330, ...(t < off ? walk(first, held, ease((t - away) / (back - away))) : walk(held, words, ease((t - off) / (there - off)))) };
      rail.begin(eye, DRIVE_LIGHT, jitter, t);
      const coat = { x: 0, turn: 5 * RAD, swing: sway(t) };
      const beside = BESIDE.map((one, i) => ({ ...one, turn: one.turn * RAD, swing: sway(Math.max(0, t - 0.2 - i * 0.03)) * 1.2 })).sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
      const all = [...beside, { id: "camel-overcoat", ...coat }];
      const seen = all.filter(({ x }) => Math.abs(x - eye.x) < 1050 / eye.k + 50);
      for (const p of seen) rail.shadow(p.id, p, 0.3, 9, 8);
      for (const p of seen) rail.wire(p.id, p, true);
      rail.steel();
      for (const p of seen) {
        const front = p.id === "camel-overcoat" && p.x === 0;
        if (!front) rail.wire(p.id, p, false);
        rail.cloth(p.id, { ...p, deep: front ? 0 : 1 }, t);
        if (front) rail.wire(p.id, p, false);
      }
      const drawn = (from: number, long: number) => ease((t - from) / long);
      tag.draw(coat, 0, { under: [drawn(free + 0.1, 0.55), drawn(bring, 0.75), drawn(if_, 0.7), drawn(size, 0.9)], there: 1 - ease((t - seconds + 0.62) / 0.3) });
    },
    // Paper all over the picture would shine on its own letters.
    look: (t): Look => ({ vignette: 0.3, bloom: 0.02 + 0.14 * ease((t - away) / 1.2) * (1 - ease((t - off) / 1.1)), grain: 0.016 }),
    moments: (t) => ((t > away && t < back) || (t > off && t < there) ? 2 : 1),
  };
}

export const railScenes: Record<string, (film: Film, options: Record<string, number>) => Promise<Scene>> = {
  sizes,
  hall: (film, o) => hall(film, o, false),
  door: (film, o) => hall(film, o, true),
  drive,
};
