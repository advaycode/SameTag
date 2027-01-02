/**
 * The price tag in a cold window, very close. It is a real card: a millimetre
 * and a half thick, with paper on it that catches the light, and a hole one
 * can look through at an angle. Millimetres of the printed tag everywhere.
 */
import { COAT_CUFF, TAG, coatEdge, tagLines } from "@/lib/tag/shape";

import type { Film, Scene } from "./main";
import { RAD, WHOLE, clamp, ease, field, lerp, picture, program, smooth, texture, type Program } from "./gl";

const FOCUS = 900;
const COAT_HOOK = [368.8, 8.3] as const;
/** Room around the blurred coat, as a part of its picture. */
const SOFT_ROOM = 0.25;

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes, uJitter; uniform vec3 uEye; uniform float uK;
uniform vec3 uPivot; uniform mat3 uTurn;`;

/** Things that hang on the card, and the card itself, in one space. */
const IN_SPACE = `${COMMON}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv;
uniform bool uFree;
out vec2 vUv; out vec3 vCard;
void main() {
  vUv = aUv; vCard = aPos;
  vec3 p = uFree ? aPos : uPivot + uTurn * (aPos - uPivot);
  float w = (uEye.z - p.z) / uEye.z;
  vec2 s = (p.xy - uEye.xy) * uK / w + uJitter;
  gl_Position = vec4(s.x / uRes.x * 2. * w, -s.y / uRes.y * 2. * w, 0., w);
}`;

const NOISE = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;

/** Snow, layer by layer. Near and far flakes are out of focus, so they are discs. */
const SNOW = `
float flakes(vec2 p, float t, float cell, float r, float fall, float seed, float many) {
  float sum = 0.;
  p += vec2(-t * fall * .16 + sin(t * .23 + seed) * cell * .3, -t * fall) + seed * vec2(371., 911.);
  vec2 id = floor(p / cell);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = id + vec2(i, j);
    vec2 h = hash2(c + seed * 7.13);
    if (hash(c + seed * 3.7 + 19.) > many) continue;
    vec2 at = (c + .5 + (h - .5) * .9) * cell;
    at.x += sin(t * (.5 + h.x) + h.y * 6.28) * cell * .12;
    float size = r * (.62 + .7 * h.y);
    float d = length(p - at);
    float disc = smoothstep(size + max(1., size * .16), size - max(1., size * .16), d);
    sum += disc * (.72 + .28 * smoothstep(size * .4, size, d)) * (.45 + .55 * h.x);
  }
  return sum;
}`;

const BACK = `${COMMON}
in vec2 vUv; out vec4 color; uniform float uTime, uWarm; ${NOISE} ${SNOW}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uRes * .5 - uJitter;
  float u = 1080. / uRes.y; px *= u;
  float y = px.y / 1080. + .5;
  vec3 c = mix(vec3(.075, .115, .19), vec3(.20, .29, .41), smoothstep(-.05, .62, y));
  c = mix(c, vec3(.40, .485, .575), smoothstep(.5, 1.12, y));
  // Something stands out there, far too blurred to say what.
  float trees = noise(vec2(px.x / 310. + 4., 1.7)) * .32 + noise(vec2(px.x / 120. + 9., 3.1)) * .1;
  c = mix(c, vec3(.115, .165, .235), smoothstep(-.09, .16, y - .98 + trees) * .62);
  c += vec3(.03, .035, .04) * noise(px / 420. + uTime * .03);
  px += (uEye.xy - uPivot.xy) * 2.2;
  float s = 0.;
  s += flakes(px, uTime, 34., 1.5, 46., 1., .62) * .30;
  s += flakes(px, uTime, 58., 2.6, 74., 2., .60) * .42;
  s += flakes(px, uTime, 96., 4.6, 118., 3., .56) * .50;
  s += flakes(px, uTime, 170., 9.5, 176., 4., .52) * .40;
  s += flakes(px, uTime, 300., 21., 262., 5., .46) * .20;
  c += s * mix(vec3(.74, .84, .96), vec3(1., .93, .82), uWarm * .6);
  color = vec4(c, 1.);
}`;

/** The few flakes on our side of the glass. */
const FRONT = `${COMMON}
in vec2 vUv; out vec4 color; uniform float uTime; ${NOISE} ${SNOW}
void main() {
  vec2 px = (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uRes * .5 - uJitter) * 1080. / uRes.y;
  float s = flakes(px, uTime, 780., 46., 430., 8., .5) * .085 + flakes(px, uTime, 1250., 92., 640., 9., .42) * .045;
  color = vec4(vec3(.78, .87, 1.) * s, s * .5);
}`;

const CARD = `${COMMON}
in vec2 vUv; out vec4 color;
uniform sampler2D uPaper, uPrint, uDist, uCoat; uniform vec4 uBox, uHung; uniform float uTorn, uWarm, uKey, uShade, uBehind; // uTorn 1: the half with the hole, 2: the half with the words
float jag(float x) { return (abs(fract(x / 3.) - .5) * 1.7 - .4) + sin(x * 1.7) * .28 + sin(x * .37 + 1.) * .5; }
float dist(vec2 p) {
  float d = texture(uDist, (p - uBox.xy) / uBox.zw).r;
  float line = p.y - ${TAG.tear}. - jag(p.x) * .75;
  return uTorn > 1.5 ? max(d, -line) : uTorn > .5 ? max(d, line) : d;
}
float paper(vec2 p) { return texture(uPaper, p / vec2(100., 150.)).g; }
void main() {
  vec2 px = (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uRes * .5 - uJitter) / uK;
  mat3 back = transpose(uTurn);
  vec3 o = back * (uEye - uPivot);
  vec3 d = back * (vec3(px + uEye.xy, 0.) - uEye);
  float side = sign(o.z);
  const float h = .85;
  float t0 = (side * h - o.z) / d.z, t1 = (-side * h - o.z) / d.z;
  vec2 a = (o + d * t0).xy + uPivot.xy, b = (o + d * t1).xy + uPivot.xy;
  vec3 sky = mix(vec3(.66, .755, .87), vec3(1., .90, .74), uWarm);
  vec3 key = normalize(vec3(-.86, -.30, .42));
  float da = dist(a);
  if (da < 0.) {
    const float e = .11;
    vec2 g = vec2(paper(a + vec2(e, 0)) - paper(a - vec2(e, 0)), paper(a + vec2(0, e)) - paper(a - vec2(0, e)));
    vec3 n = uTurn * normalize(vec3(-g * 5.5, side));
    float lit = max(0., dot(n, key));
    // Bent a little by its own weight, as card is.
    float fall = 1. - .34 * smoothstep(10., 180., a.x) - .16 * smoothstep(0., 170., a.y);
    vec3 light = mix(vec3(.20, .255, .345), vec3(.46, .42, .37), uWarm) + sky * lit * uKey * fall;
    // Card lets a little of the evening through, where no coat hangs behind it.
    vec2 q = a - uHung.xy;
    q = vec2(q.x * cos(uHung.z) + q.y * sin(uHung.z), -q.x * sin(uHung.z) + q.y * cos(uHung.z)) / uHung.w + vec2(${COAT_HOOK.join(", ")});
    float shut = uBehind * texture(uCoat, (q / vec2(764., 800.) + ${SOFT_ROOM.toFixed(2)}) / ${(1 + 2 * SOFT_ROOM).toFixed(2)}).a;
    light += sky * .115 * (.6 + .4 * paper(a * 1.7 + 13.)) * (1. - shut);
    light *= 1. - .2 * shut * (1. - .6 * uWarm);
    vec3 c = mix(vec3(.93), texture(uPaper, a / vec2(100., 150.)).rgb, .9) * light * 1.12;
    c *= 1. - .16 * smoothstep(3.2, .0, -da);
    if (side > 0.) { vec4 ink = texture(uPrint, a / vec2(${TAG.width}., ${TAG.height}.)); c = c * (1. - ink.a) + ink.rgb * light * 1.05; }
    color = vec4(c * uShade, 1.);
    return;
  }
  for (int i = 1; i <= 14; i++) {
    vec2 q = mix(a, b, float(i) / 14.);
    float dq = dist(q);
    if (dq < 0.) {
      const float e = .35;
      vec2 g = normalize(vec2(dist(q + vec2(e, 0)) - dist(q - vec2(e, 0)), dist(q + vec2(0, e)) - dist(q - vec2(0, e))) + 1e-5);
      vec3 n = uTurn * vec3(g, 0.);
      float open = .5 + .5 * dot(n, normalize(vec3(-.35, -.8, -.45)));
      vec3 c = vec3(.90, .89, .86) * (mix(vec3(.20, .26, .35), vec3(.5, .45, .38), uWarm) + sky * (.18 + .86 * open * open));
      color = vec4(c * mix(1., .8, float(i) / 14.) * uShade, 1.);
      return;
    }
  }
  discard;
}`;

const THING = `${COMMON}
in vec2 vUv; in vec3 vCard; out vec4 color;
uniform sampler2D uTex, uDist; uniform vec4 uBox; uniform vec3 uLight; uniform float uAlpha, uShadow, uBias, uTorn; uniform int uKind;
void main() {
  if (uKind == 1) { // what a mitten throws on the card, and only there
    float d = texture(uDist, (vCard.xy - uBox.xy) / uBox.zw).r;
    float a = textureLod(uTex, vUv, 4.2).a * uShadow * smoothstep(.0, -.6, d);
    color = vec4(0., 0., 0., a); return;
  }
  vec4 c = texture(uTex, vUv, uBias);
  if (c.a < .003) discard;
  color = vec4(c.rgb * uLight, c.a) * uAlpha;
}`;

/** The small coat, right behind the card. Near the edge of the hole the card keeps the light off it. */
const COAT = `${COMMON}
in vec2 vUv; in vec3 vCard; out vec4 color;
uniform sampler2D uTex, uDist; uniform vec4 uBox; uniform vec3 uLight; uniform float uBias;
void main() {
  vec4 c = texture(uTex, vUv, uBias);
  if (c.a < .003) discard;
  vec2 px = (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uRes * .5 - uJitter) / uK;
  mat3 back = transpose(uTurn);
  vec3 o = back * (uEye - uPivot), d = back * (vec3(px + uEye.xy, 0.) - uEye);
  vec2 q = (o - d * (o.z / d.z)).xy + uPivot.xy;
  float in_ = texture(uDist, (q + vec2(-1.6, -2.4) - uBox.xy) / uBox.zw).r;
  float shade = mix(.46, 1., smoothstep(-1.5, 8.5, in_));
  color = vec4(c.rgb * uLight * shade, c.a);
}`;

const BOX = [-30, -30, 240, 320] as const;

/** In the coat's picture: the hook of its hanger. On the tag: where that hangs when the coat fills the hole, and how big a pixel is then. */
const COAT_AT = { x: 90, y: 23.3, mm: 0.16, back: 70 };

/** How far every point is from the edge of the card, in millimetres. Inside the paper: less than nothing. */
function distances(cols: number, rows: number): Float32Array {
  const right = coatEdge(12);
  const coat = [...right, ...right.slice(1, -1).reverse().map(([x, y]) => [-x, y] as [number, number])].map(([x, y]) => [x + TAG.coat.x, y + TAG.coat.y] as const);
  const { width: w, height: h, corner: c } = TAG;
  const r = 4.2;
  const rim: Array<readonly [number, number]> = [];
  const corners: Array<readonly [number, number, number, number, number]> = [];
  void corners;
  const poly: Array<readonly [number, number]> = [[c, 0], [w - c, 0], [w, c], [w, h], [0, h], [0, c]];
  // Rounded corners: from one side to the next along a small curve.
  for (let i = 0; i < poly.length; i += 1) {
    const [px, py] = poly[(i + poly.length - 1) % poly.length]!;
    const [x, y] = poly[i]!;
    const [nx, ny] = poly[(i + 1) % poly.length]!;
    const la = Math.hypot(px - x, py - y);
    const lb = Math.hypot(nx - x, ny - y);
    const a = [x + ((px - x) / la) * r, y + ((py - y) / la) * r];
    const b = [x + ((nx - x) / lb) * r, y + ((ny - y) / lb) * r];
    for (let k = 0; k <= 8; k += 1) {
      const t = k / 8;
      const u = 1 - t;
      rim.push([u * u * a[0]! + 2 * u * t * x + t * t * b[0]!, u * u * a[1]! + 2 * u * t * y + t * t * b[1]!]);
    }
  }
  const outline = (points: ReadonlyArray<readonly [number, number]>, x: number, y: number): number => {
    let best = Infinity;
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[j]!;
      const [dx, dy] = [bx - ax, by - ay];
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
      best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside ? -Math.sqrt(best) : Math.sqrt(best);
  };
  const values = new Float32Array(cols * rows);
  const [x0, y0, W, H] = BOX;
  const holes = [TAG.eyelet, TAG.lowerEyelet];
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const x = x0 + ((i + 0.5) / cols) * W;
      const y = y0 + ((j + 0.5) / rows) * H;
      let d = Math.max(outline(rim, x, y), -outline(coat, x, y));
      for (const e of holes) d = Math.max(d, e.r - Math.hypot(x - e.x, y - e.y));
      values[j * cols + i] = d;
    }
  }
  return values;
}

/** The words, the dotted line and the rings, on nothing. */
export async function printed({ torn: half, bare }: Pick<HoleMove, "torn" | "bare">): Promise<HTMLCanvasElement> {
  const k = 11;
  const canvas = document.createElement("canvas");
  canvas.width = TAG.width * k;
  canvas.height = TAG.height * k;
  const g = canvas.getContext("2d")!;
  g.scale(k, k);
  g.fillStyle = "#15171c";
  // As in src/components/things/tag.module.css.
  const font = (size: number, weight: number, wide: 108 | 116, apart: number) => {
    g.font = `${weight} ${size}px "Archivo ${wide}"`;
    g.letterSpacing = `${apart}px`;
  };
  // A small "No.", then the number.
  const number = (y: number) => {
    font(11, 720, 108, -0.2);
    g.fillText("No.", 14, y);
    const x = 14 + g.measureText("No.").width + 3;
    font(17, 780, 116, -0.2);
    g.fillText("27", x, y);
  };
  if (!bare) number(TAG.tear - 5);
  if (!half && !bare) {
    number(TAG.tear + 18);
    font(14.6, 720, 108, -0.25);
    tagLines({ from: 62, to: 68 }).forEach((line, i) => g.fillText(line, 14, TAG.tear + 38 + i * 16));
    g.fillStyle = "#6d6a62";
    for (let x = 1; x < TAG.width; x += 2.2) {
      g.beginPath();
      g.arc(x, TAG.tear, 0.36, 0, 7);
      g.fill();
    }
  }
  for (const { x, y, r } of half ? [TAG.eyelet] : [TAG.eyelet, TAG.lowerEyelet]) {
    for (const [color, wide] of [["#7d120d", 3.4], ["#c5221c", 2.6]] as const) {
      g.beginPath();
      g.strokeStyle = color;
      g.lineWidth = wide;
      g.arc(x, y, r + 1.5, 0, 7);
      g.stroke();
    }
    g.beginPath();
    g.strokeStyle = "#f08a82";
    g.lineWidth = 0.7;
    g.lineCap = "round";
    g.arc(x, y, r + 1.7, Math.PI * 1.02, Math.PI * 1.52);
    g.stroke();
  }
  return canvas;
}

const MITTENS = [
  { side: -1, w: 279, h: 431, x: 119.8, y: 9.1 },
  { side: 1, w: 295, h: 429, x: 206.5, y: 9.2 },
] as const;
const MITTEN_TALL = 23;
/** How far below the sleeves they hang. Everywhere in the film that is how far somebody's arms reach. So with the coat that fits in the hole they are at the end of its sleeves. */
const DROP = 8;

/** The coat's shape as it shows through paper. */
function blurred(image: ImageBitmap): OffscreenCanvas {
  const [w, h] = [382, 400];
  const canvas = new OffscreenCanvas(Math.round(w * (1 + 2 * SOFT_ROOM)), Math.round(h * (1 + 2 * SOFT_ROOM)));
  const pen = canvas.getContext("2d")!;
  pen.filter = `blur(${w * 0.034}px)`;
  pen.drawImage(image, w * SOFT_ROOM, h * SOFT_ROOM, w, h);
  return canvas;
}

export interface HoleMove {
  seconds: number;
  /** The tag from the story's end: torn, waiting. */
  torn: boolean;
  /** Nothing is printed on it. */
  bare?: boolean;
  /** The other half, the one with the words: how far it is from where it belongs (mm), and how it is turned (degrees). null: not there. */
  other?: (t: number) => { x: number; y: number; lean: number; turn: number } | null;
  /** Turned on its yarn, in degrees. */
  turn(t: number): number;
  /** Where the camera looks (mm of the tag) and how close it is (pixels per mm at 1080). */
  eye(t: number): { x: number; y: number; k: number };
  /** The small coat comes along the rail behind the tag. How far its hanger still has to go, in millimetres. null: it is nowhere near. */
  coat?: (t: number) => number | null;
  /** How far below the sleeves the mittens hang, in millimetres, if not as far as on the tag without a coat. */
  drop?: (t: number) => number;
  warm?: (t: number) => number;
  key?: (t: number) => number;
  shade?: (t: number) => number;
}

export async function hole(film: Film, move: HoleMove): Promise<Scene> {
  const { gl, sheet } = film;
  const at = "/closet/props/";
  const [paper, left, right, yarn, coat] = await Promise.all([picture(`${at}card.webp`), picture(`${at}mitten-l.webp`), picture(`${at}mitten-r.webp`), picture(`${at}yarn.webp`), picture("/closet/small/sunny-puffer.webp")]);
  await film.fonts;
  const tex = { paper: texture(gl, paper, { repeat: true }), mittens: [texture(gl, left), texture(gl, right)], yarn: texture(gl, yarn, { repeat: true }), coat: texture(gl, coat), soft: texture(gl, blurred(coat)), print: texture(gl, await printed({ torn: move.torn && !move.other, bare: move.bare })), dist: field(gl, distances(480, 640), 480, 640) };
  const make = (v: string, f: string): Program => program(gl, v, f);
  const [back, card, thing, small, front] = [make(WHOLE, BACK), make(WHOLE, CARD), make(IN_SPACE, THING), make(IN_SPACE, COAT), make(WHOLE, FRONT)];

  // The mittens follow the card with a delay of their own. Worked out once, so that any frame can be asked for.
  const RATE = 240;
  const swing = MITTENS.map(({ side }) => {
    const all: number[] = [];
    let [a, v] = [0, 0];
    const speed = (t: number) => (move.turn(t + 0.01) - move.turn(t - 0.01)) * RAD * 50;
    for (let i = 0; i <= move.seconds * RATE + RATE; i += 1) {
      const t = i / RATE;
      const w = speed(t);
      const push = (speed(t + 0.02) - speed(t - 0.02)) * 25;
      const breeze = Math.sin(t * 1.1 + side) * 0.5 + Math.sin(t * 2.3 + side * 2) * 0.25;
      v += (-52 * a - 2.1 * v + side * w * w * 1.3 - push * 0.5 + breeze * 1.1) / RATE;
      a += v / RATE;
      all.push(clamp(a, -0.9, 0.9));
    }
    return all;
  });
  // So does the coat, behind its hanger: when that stops, the coat goes on, and comes back.
  const lag: number[] = [];
  if (move.coat) {
    let [a, v] = [0, 0];
    const place = (t: number) => move.coat!(t) ?? move.coat!(t + 0.05) ?? 0;
    for (let i = 0; i <= move.seconds * RATE + RATE; i += 1) {
      const t = i / RATE;
      const push = move.coat(t - 0.03) === null ? 0 : (place(t + 0.02) - 2 * place(t) + place(t - 0.02)) / 0.0004;
      v += (-30 * a - 1.9 * v - push / 92) / RATE;
      a += v / RATE;
      lag.push(clamp(a, -0.5, 0.5));
    }
  }
  const at240 = (all: readonly number[], t: number) => {
    const f = clamp(t * RATE, 0, all.length - 2);
    const i = Math.floor(f);
    return lerp(all[i]!, all[i + 1]!, f - i);
  };
  const swung = (n: number, t: number) => at240(swing[n]!, t);

  return {
    seconds: move.seconds,
    look: (t) => ({ bloom: lerp(0.15, 0.07, move.warm?.(t) ?? 0), vignette: 0.6, grain: 0.02, exposure: move.torn ? 1 : smooth(0, 0.9, t + 0.42) }),
    draw(t, jitter) {
      const { W, H } = film;
      const scale = H / 1080;
      const { x, y, k } = move.eye(t);
      const [c, s] = [Math.cos(move.turn(t) * RAD), Math.sin(move.turn(t) * RAD)];
      const lean = (Math.sin(t * 0.7) * 0.5 + Math.sin(t * 1.63 + 1) * 0.2) * 0.35 * RAD;
      const [cl, sl] = [Math.cos(lean), Math.sin(lean)];
      // Round the yarn first, then a little to the side. By columns.
      const turn = [cl * c, sl * c, -s, -sl, cl, 0, cl * s, sl * s, c];
      const warm = move.warm?.(t) ?? 0;
      const shade = move.shade?.(t) ?? 1;
      const all = { uRes: [W, H], uJitter: jitter, uEye: [x, y, FOCUS], uK: k * scale, uPivot: [TAG.eyelet.x, TAG.eyelet.y, 0], uTurn: turn, uTime: t + 40, uWarm: warm, uBox: BOX, uDist: tex.dist, uTorn: Number(move.torn), uShade: shade };
      gl.disable(gl.BLEND);
      back.set(all);
      sheet.all();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // How far its hanger has to go, and how far the coat is behind. Everything about it is fixed: it is as big as the hole from the start.
      const away = move.coat?.(t) ?? null;
      const hung = [COAT_AT.x - (away ?? 999), COAT_AT.y, away === null ? 0 : at240(lag, t), COAT_AT.mm];
      if (away !== null) {
        const far = (FOCUS + COAT_AT.back) / FOCUS;
        const [hx, hy, a] = [x + (hung[0]! - x) * far, y + (hung[1]! - y) * far, hung[2]!];
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        const corner = (u: number, v: number) => {
          const [px, py] = [(u * 764 - COAT_HOOK[0]) * COAT_AT.mm * far, (v * 800 - COAT_HOOK[1]) * COAT_AT.mm * far];
          return [hx + px * ca - py * sa, hy + px * sa + py * ca, -COAT_AT.back, u, v];
        };
        const light = [lerp(0.6, 1.04, warm), lerp(0.655, 0.98, warm), lerp(0.75, 0.89, warm)];
        small.set({ ...all, uFree: 1, uTex: tex.coat, uLight: light, uBias: 0.35 });
        sheet.draw([...corner(0, 0), ...corner(0, 1), ...corner(1, 0), ...corner(1, 1)]);
      }

      card.set({ ...all, uPaper: tex.paper, uPrint: tex.print, uCoat: tex.soft, uHung: hung, uBehind: Number(away !== null), uKey: move.key?.(t) ?? 1.05 });
      sheet.all();

      // The other half is the same card, seen from an eye that is as far off as it is.
      const other = move.other?.(t) ?? null;
      if (other) {
        const [co, so] = [Math.cos(other.turn * RAD), Math.sin(other.turn * RAD)];
        const [ct, st] = [Math.cos(other.lean * RAD), Math.sin(other.lean * RAD)];
        card.set({ ...all, uEye: [x - other.x, y - other.y, FOCUS], uPivot: [TAG.width / 2, TAG.tear + 50, 0], uTurn: [ct * co, st * co, -so, -st, ct, 0, ct * so, st * so, co], uTorn: 2, uPaper: tex.paper, uPrint: tex.print, uCoat: tex.soft, uHung: hung, uBehind: 0, uKey: move.key?.(t) ?? 1.05 });
        sheet.all();
      }

      const cloth = [lerp(0.6, 1.02, warm) * shade, lerp(0.62, 0.95, warm) * shade, lerp(0.72, 0.9, warm) * shade];
      // The yarn: two strands that wind round each other as the tag turns.
      const wind = move.turn(t) * RAD;
      for (const side of [0, 1]) {
        const strip: number[] = [];
        for (let i = 0; i <= 40; i += 1) {
          const yy = TAG.eyelet.y - 2 - i * 3.2;
          const phase = side * Math.PI + (i / 40) * (wind * 1.6 + 5.2) + 0.5;
          const r = Math.min(3.0, 0.5 + i * 0.25);
          const xx = TAG.eyelet.x + Math.cos(phase) * r;
          const zz = Math.sin(phase) * r + 1.5;
          const wide = 2.7;
          strip.push(xx - wide, yy, zz, (i * 3.2) / 269.5 + side * 0.4, 0, xx + wide, yy, zz, (i * 3.2) / 269.5 + side * 0.4, 1);
        }
        const near = Math.sin(side * Math.PI + 0.5 * (wind * 1.6 + 5.2)) > 0 ? 1 : 0.82;
        // It does not turn with the card: it is tied up there.
        const free = strip.map((v, i) => v + (i % 5 === 0 ? 0 : 0));
        thing.set({ ...all, uFree: 1, uKind: 0, uTex: tex.yarn, uLight: cloth.map((v) => v * near * 1.05), uAlpha: 1, uBias: 0 });
        sheet.draw(free);
      }

      const drop = move.drop?.(t) ?? DROP;
      MITTENS.forEach(({ side, w, h, x: ox, y: oy }, n) => {
        const cuff = { x: TAG.coat.x + side * COAT_CUFF.x, y: TAG.coat.y + COAT_CUFF.y };
        const a = swung(n, t);
        const mm = MITTEN_TALL / h;
        const place = (px: number, py: number, z: number) => [cuff.x + px * Math.cos(a) - py * Math.sin(a), cuff.y + px * Math.sin(a) + py * Math.cos(a), z];
        const [l, r, tp, b] = [-ox * mm, (w - ox) * mm, drop - oy * mm, drop + (h - oy) * mm];
        const quad = (dx: number, dy: number, z: number) => [[l, tp, 0, 0], [l, b, 0, 1], [r, tp, 1, 0], [r, b, 1, 1]].flatMap(([px, py, u, v]) => {
          const [X, Y, Z] = place(px!, py!, z);
          return [X! + dx, Y! + dy, Z!, u!, v!];
        });
        thing.set({ ...all, uFree: 0, uKind: 1, uTex: tex.mittens[n]!, uShadow: lerp(0.34, 0.42, warm), uAlpha: 1, uLight: [0, 0, 0], uBias: 0 });
        sheet.draw(quad(1.5, 2.4, 0.9));
        const string = [[-0.95, -1, 0.1, 0], [-0.95, drop + 1, 0.14, 0], [0.95, -1, 0.1, 1], [0.95, drop + 1, 0.14, 1]].flatMap(([px, py, u, v]) => [...place(px!, py!, 1.4), u!, v!]);
        thing.set({ uKind: 0, uTex: tex.yarn, uLight: cloth });
        sheet.draw(string);
        thing.set({ uKind: 0, uTex: tex.mittens[n]!, uLight: cloth });
        sheet.draw(quad(0, 0, 2.2));
      });

      front.set(all);
      sheet.all();
    },
  };
}

export const holeMoves = {
  /**
   * It turns, and settles, while we go back until all of it is there and its words can be read. In its last picture it
   * is as large, and in the same place, as in the first one of `drive`: `x`, `y` and `k` say where.
   */
  first: (seconds: number, to: { x: number; y: number; k: number }): HoleMove => ({
    seconds,
    torn: false,
    turn: (t) => (62 * Math.exp(-0.85 * t) * Math.cos(1.75 * t + 0.3)) * (1 - smooth(seconds - 1.3, seconds - 0.1, t)),
    eye: (t) => {
      const u = ease((t + 0.35) / (seconds + 0.3));
      return { x: lerp(90, to.x, u), y: lerp(72, to.y, u), k: lerp(6.7, to.k, u) };
    },
    key: () => 0.9,
  }),
  /** Later still. The half that went home comes to the half that stayed: they are the same tag. `meet`: when. */
  both: (seconds: number, meet: number): HoleMove => {
    const LONG = 1.25;
    /** From one end to the other, and a very little too far. */
    const come = (t: number) => {
      const u = clamp((t - meet + LONG) / LONG);
      return (1 - u) ** 2.4;
    };
    const knock = (t: number) => (t < meet ? 0 : Math.exp(-3.4 * (t - meet)) * Math.sin(8.5 * (t - meet)));
    return {
      seconds,
      torn: true,
      turn: (t) => 1.5 * Math.sin(t * 0.62 + 0.4) + 2.6 * knock(t),
      eye: (t) => {
        const u = ease((t - meet + LONG + 1.15) / 2.5);
        const on = clamp((t - meet) / (seconds - meet + 0.5));
        return { x: lerp(90, 224, u), y: lerp(77, 131, u), k: lerp(5.3 + 0.22 * clamp(t / meet), 3.62 + 0.07 * on, u) };
      },
      coat: () => 0,
      drop: () => 0,
      other: (t) => (t < meet - LONG ? null : { x: 34 * come(t), y: 0.55 + 190 * come(t) + 0.9 * knock(t), lean: 13 * come(t) + 0.35 * knock(t), turn: 30 * come(t) + 1.5 * Math.sin(t * 0.62 + 0.4) + 1.6 * knock(t) }),
      warm: () => 1,
      key: () => 0.98,
      shade: () => 1,
    };
  },
  /** The same place, much later. The coat that was missing is hung up behind the tag. */
  last: (seconds: number, from: number, long: number): HoleMove => {
    const there = from + long;
    return {
      seconds,
      torn: true,
      // The air that comes with it turns the tag a little.
      turn: (t) => 6 * Math.exp(-0.5 * t) * Math.cos(1.3 * t + 1) + 1.4 * Math.sin(t * 0.6) + (t > from + long * 0.45 ? 5 * Math.exp(-0.9 * (t - from - long * 0.45)) * Math.sin(2.6 * (t - from - long * 0.45)) : 0),
      eye: (t) => {
        const u = ease(t / (seconds + 0.6));
        return { x: 90, y: lerp(74, 76, u), k: lerp(5.95, 6.75, u) };
      },
      coat: (t) => (t < from ? null : 252 * (1 - clamp((t - from) / long)) ** 2.1),
      // The coat is there, and it pulls them up to its sleeves: a very little too far, and back.
      drop: (t) => { const u = t - there + 0.06; return u < 0 ? DROP : DROP * Math.exp(-9 * u) * Math.cos(8 * u); },
      warm: (t) => smooth(there - long * 0.35, there + 1.5, t),
      key: (t) => lerp(0.95, 0.98, smooth(from, there, t)),
      shade: () => 1,
    };
  },
};
