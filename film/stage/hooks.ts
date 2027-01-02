/**
 * The hallway of a children's home. A board with five wooden pegs, and over every peg a card with a picture instead of
 * a name. There is a coat on each of them but one: the star's. Centimetres, as in rail.ts; the pegs are where the steel
 * is there.
 */
import { SHAPES } from "@/lib/closet/cards";
import { reach } from "@/lib/closet/match";
import { reachLine } from "@/lib/closet/words";
import { begin, coatOf } from "@/lib/practice/pool";

import { RAD, chance, clamp, ease, lerp, picture, program, texture, type GL, type Program } from "./gl";
import { soft } from "./half";
import type { Film, Look, Scene } from "./main";
import { LENS, PROPS, Rail, cuffsOf, hanging, type Dye, type Light, type Pose } from "./rail";

const BACK = -11;
/** From peg to peg. */
const STEP = 47;
/** How far the light of the window goes to the right and down while it comes one centimetre nearer to the wall. */
const DRIFT = [0.62, 0.52] as const;

const HALL = `
uniform vec3 uAmbient, uKey, uSlit;
uniform vec4 uGap;  // what the window throws on the wall: left, top, right, bottom
uniform vec4 uPane; // how aslant, half a bar, how soft, how many panes one above the other
uniform vec4 uGlow; // the lamp in the next room: where, how wide, what is left of it far away, and the snow in the window
uniform float uNow, uEvery; // and how far it is to the next window, if there is one
uniform vec3 uHit; // a snowball against the window: when, and where on the wall one sees it
const vec3 SUN = vec3(-.5128, -.5470, .6617);
const vec2 DRIFT = vec2(${DRIFT.join(", ")});
float dice(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// It snows outside, and every flake has a shadow.
float snow(vec2 w) {
  float sum = 0.;
  for (int k = 0; k < 2; k++) {
    float cell = k == 0 ? 6.5 : 11.;
    vec2 p = w + vec2(sin(uNow * .5 + float(k)) * 1.6, -uNow * (k == 0 ? 15. : 23.)) + float(k) * 31.7;
    vec2 id = floor(p / cell);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = id + vec2(i, j);
      float a = dice(c + float(k) * 7.3), b = dice(c + 41.), d = dice(c + 83.);
      if (a > .5) continue;
      float r = mix(.7, 1.5, b) * (k == 0 ? 1. : 1.5);
      sum += smoothstep(r * 1.5, 0., length(p - (c + .2 + .6 * vec2(b, d)) * cell)) * .5;
    }
  }
  return sum;
}
// It comes, big and blurred, and gets small and sharp. Then it sits on the glass and slides.
float splat(vec2 p, float s) {
  if (s < -.2) return 0.;
  if (s < 0.) {
    float u = -s / .2, r = mix(5.6, 8.5, u), soft = mix(1.4, 8., u);
    return (1. - smoothstep(r - soft, r + soft, length(p - vec2(40., -30.) * u))) * mix(.82, .25, u);
  }
  float down = 11. * (1. - exp(-max(0., s - .3) * .6));
  vec2 q = p - vec2(.25 * sin(down), down); float a = atan(q.y, q.x), b = atan(p.y, p.x), far = length(p);
  float lump = 1. - smoothstep(-1.3, .9, length(q * vec2(1., 1.06)) - (9.2 + .9 * sin(a * 3. + 1.) + .7 * sin(a * 7. + 2.6) + .45 * sin(a * 13.)));
  float thin = (1. - smoothstep(-2.6, .9, far - (11.4 + 1.5 * sin(b * 5. + .7) + 1.5 * sin(b * 9. + 2.) + 1. * sin(b * 16.)))) * .5;
  float trail = (1. - smoothstep(2.4, 4.4, abs(p.x))) * step(0., p.y) * step(p.y, down) * .4, bits = 0.;
  for (int n = 0; n < 20; n++) {
    float k = float(n), way = dice(vec2(k, 3.)) * 6.2832, size = .5 + 1.2 * dice(vec2(k, 17.));
    bits = max(bits, 1. - smoothstep(-.5, .5, length(p - vec2(cos(way), sin(way)) * (14. + 9. * dice(vec2(k, 9.)))) - size));
  }
  return max(max(lump * .88, bits * .7), max(thin, trail));
}
float gap(vec3 p) {
  if (uGap.z <= uGap.x) return 0.;
  vec2 w = p.xy + DRIFT * (p.z - ${BACK.toFixed(1)});
  vec2 q = vec2(w.x - (w.y - uGap.y) * uPane.x, w.y);
  float since = uNow - uHit.x, hit = uHit.x > 0. ? splat(q - uHit.yz, since) : 0.;
  if (uHit.x > 0. && since > 0.) q += vec2(.7, .4) * exp(-since * 6.) * sin(since * 58.); // the glass rattles
  if (uEvery > 0.) q.x = uGap.x - 40. + mod(q.x - uGap.x + 40., uEvery);
  float s = uPane.z;
  float lit = smoothstep(uGap.x - s, uGap.x + s, q.x) * (1. - smoothstep(uGap.z - s, uGap.z + s, q.x)) * smoothstep(uGap.y - s, uGap.y + s, q.y) * (1. - smoothstep(uGap.w - s, uGap.w + s, q.y));
  vec2 size = uGap.zw - uGap.xy, u = (q - uGap.xy) / size;
  float up = abs(u.x - .5) * size.x, across = abs(fract(u.y * uPane.w + .5) - .5) / uPane.w * size.y;
  lit *= smoothstep(uPane.y - s, uPane.y + s, up) * mix(1., smoothstep(uPane.y - s, uPane.y + s, across), step(.06, u.y) * step(u.y, .94));
  return lit * (1. - hit) * (1. - uGlow.w * min(1., snow(w)));
}
float lamp(vec3 p) { return mix(exp(-pow((p.x - uGlow.x) / uGlow.y, 2.)), 1., uGlow.z); }
vec3 room(vec3 p, vec3 n) {
  n = normalize(n);
  float front = max(0., dot(n, normalize(vec3(-DRIFT, 1.))));
  float warm = lamp(p);
  float low = 1. - .35 * smoothstep(20., 150., p.y);
  return uAmbient * (.78 + .22 * -n.y) + uKey * warm * (.30 + .86 * max(0., dot(n, SUN))) * low + uSlit * gap(p) * (.10 + 1.02 * front);
}
float baked(vec3 n) { return .60 + .56 * max(0., dot(normalize(n), SUN)); }`;

const NOISE = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
vec3 wood(vec2 p) {
  float bend = noise(p * vec2(.021, .16)) * 3.4;
  float ring = .6 * noise(vec2(p.x * .024 + 3., (p.y + bend) * 1.15)) + .4 * noise(vec2(p.x * .05 + 31., (p.y + bend) * 3.1));
  float fine = noise(vec2(p.x * .42, p.y * 17.));
  float pore = smoothstep(.70, .96, noise(vec2(p.x * .85 + 7., p.y * 31.)));
  vec3 c = mix(vec3(.845, .675, .475), vec3(.655, .455, .275), smoothstep(.28, .74, ring));
  return c * (.94 + .1 * fine) * (1. - .15 * pore);
}`;

const WALL_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv; out vec3 vWorld;
void main() { vWorld = aPos; gl_Position = seen(aPos); }`;

const WALL_FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 uPaint, uUpper; uniform vec3 uPegs; // the first one, from one to the next, how many
uniform vec2 uBoard; // from where to where the wood goes
in vec3 vWorld; out vec4 color;
${HALL}${NOISE}
const float T = 5.4;
void main() {
  vec2 p = vWorld.xy;
  vec3 n = vec3(0., 0., 1.), c;
  float shade = 1.;
  vec2 mid = vec2((uBoard.x + uBoard.y) * .5, 0.), b2 = abs(p - mid) - vec2((uBoard.y - uBoard.x) * .5, T) + 1.;
  float edge = length(max(b2, 0.)) + min(max(b2.x, b2.y), 0.) - 1.;
  float over = smoothstep(uBoard.x + 1., uBoard.x + 5., p.x) * smoothstep(uBoard.y + 6., uBoard.y + 2., p.x), door = uBoard.x - 27.;
  if (edge < 0.) {
    c = wood(p);
    float bevel = smoothstep(-.62, -.02, edge);
    vec2 to = (b2.x > 0. && b2.y > 0. ? normalize(b2) : b2.x > b2.y ? vec2(1., 0.) : vec2(0., 1.)) * sign(p - mid) * bevel * bevel * 1.3;
    n = normalize(vec3(to + (vec2(noise(p * vec2(.3, 6.)), noise(p * vec2(.2, 9.))) - .5) * vec2(.05, .07), 1.));
    c *= 1. - .16 * smoothstep(-.1, 0., edge);
  } else if (p.x < door) {
    // The frame of the door to the next room, where the lamp is.
    float d = door - p.x, way_ = d < 11.5 ? (smoothstep(1., 0., d) - smoothstep(1.2, .2, abs(d - 8.6)) * sign(d - 8.6) * .7 - smoothstep(10.6, 11.5, d)) : 0.;
    c = d < 11.5 ? vec3(.92, .905, .87) : vec3(.95, .80, .58) * (.9 - .02 * (d - 11.5));
    n = normalize(vec3(way_, 0., 1.));
  } else if (p.y > -2.4 && p.y < 1.6) {
    // The strip on top of the boards.
    c = uPaint * 1.01; n = normalize(vec3(0., smoothstep(.6, 1.6, p.y) - smoothstep(-1.5, -2.4, p.y), 1.));
  } else if (p.y > 0.) {
    // Boards with a round bead along one side, painted once and bumped into for years.
    const float w = 8.6;
    float u = mod(p.x + 2.4, w), near = min(u, w - u);
    float groove = smoothstep(.34, .04, near), b = (u - .92) / .52;
    float round_ = abs(b) < 1. ? b * .95 : 0.;
    float side = (u < w * .5 ? 1. : -1.) * smoothstep(.42, .1, near) * .7;
    n = normalize(vec3(round_ + side + (noise(p * vec2(1.3, .5)) - .5) * .05, (noise(p * vec2(1.5, .7) + 9.) - .5) * .04, 1.));
    c = uPaint * (.965 + .06 * noise(p * vec2(8., .35))) * (1. - .62 * groove) * (1. - .16 * smoothstep(1.15, 1., abs(b)) * step(1., abs(b)));
    shade *= 1. - (.5 * exp(-max(0., p.y - T) / 2.1) + .12 * exp(-max(0., p.y - T) / 9.)) * over - .35 * exp(-(p.y - 1.6) / .9) * (1. - over);
  } else {
    n = normalize(vec3((noise(p * .9 + 3.) - .5) * .06, (noise(p * .9 + 17.) - .5) * .06, 1.));
    c = uUpper * (.975 + .03 * noise(p * .5) + .02 * noise(p * 6.));
    shade *= 1. - .10 * exp(max(0., edge) * -.5);
  }
  // What a peg throws on it: a stick with a knob at its end.
  float i = clamp(floor((p.x - 2.8 - uPegs.x) / uPegs.y + .5), 0., uPegs.z - 1.);
  vec2 a = p - vec2(uPegs.x + i * uPegs.y, .2), to = DRIFT * 7.6;
  float d = min(length(a - to * clamp(dot(a, to) / dot(to, to), 0., 1.)) - .72, length(a - to) - 1.5);
  shade *= 1. - .55 * smoothstep(.9, -.5, d);
  color = vec4(c * room(vec3(p, ${BACK.toFixed(1)}), n) * shade, 1.);
}`;

const TURNED_VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal;
uniform float uTilt; out vec3 vNormal, vWorld, vOwn;
vec3 tilt(vec3 p) { float c = cos(uTilt), s = sin(uTilt); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
void main() { vOwn = aPos; vNormal = tilt(aNormal); vWorld = tilt(aPos) + uAt; gl_Position = seen(vWorld); }`;

const TURNED_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vNormal, vWorld, vOwn; out vec4 color; uniform vec3 uEye2;
${HALL}${NOISE}
void main() {
  vec3 n = normalize(vNormal), see = normalize(uEye2 - vWorld);
  if (dot(n, see) < 0.) discard;
  // The end of the wood shows its rings, off the middle.
  float ring = noise(vec2(length(vOwn.xy - vec2(.5, .3)) * 5., 2.)) * .6 + noise(vOwn.xy * vec2(3., 9.)) * .4;
  vec3 c = mix(vec3(.86, .69, .49), vec3(.67, .47, .29), smoothstep(.3, .75, ring) * .8);
  vec3 half_ = normalize(see + normalize(vec3(-DRIFT, 1.)));
  float shine = pow(max(0., dot(n, half_)), 38.);
  float under = .72 + .28 * smoothstep(-.6, .5, dot(n, vec3(0., -1., .35)));
  color = vec4(c * room(vWorld, n) * under + (uSlit * gap(vWorld) * .5 + uKey * .12 + uAmbient * .08) * shine, 1.);
}`;

/** How thick a peg is, from the board to its end. */
const SHAFT = [[0, 1.02], [0.35, 0.98], [1.1, 0.8], [2.6, 0.64], [4.4, 0.66], [5.6, 0.84], [6.3, 1.12]] as const;
const KNOB = [[6.15, 1.05], [6.45, 1.36], [6.85, 1.6], [7.35, 1.7], [7.85, 1.62], [8.3, 1.36], [8.62, 0.94], [8.78, 0.46], [8.82, 0.001]] as const;

function turned(gl: GL, profile: ReadonlyArray<readonly [number, number]>, sides = 40): { vao: WebGLVertexArrayObject; count: number } {
  const vertices: number[] = [];
  const indices: number[] = [];
  profile.forEach(([z, r], i) => {
    const [za, ra] = profile[Math.max(0, i - 1)]!;
    const [zb, rb] = profile[Math.min(profile.length - 1, i + 1)]!;
    const [dz, dr] = [zb - za, rb - ra];
    const long = Math.hypot(dz, dr) || 1;
    for (let s = 0; s <= sides; s += 1) {
      const a = (s / sides) * Math.PI * 2;
      vertices.push(r * Math.cos(a), r * Math.sin(a), z, (Math.cos(a) * dz) / long, (Math.sin(a) * dz) / long, -dr / long);
      if (i && s) indices.push((i - 1) * (sides + 1) + s - 1, (i - 1) * (sides + 1) + s, i * (sides + 1) + s - 1, (i - 1) * (sides + 1) + s, i * (sides + 1) + s, i * (sides + 1) + s - 1);
    }
  });
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: indices.length };
}

const CARD = { size: 9.4, room: 1.2 };

/** A square of white card with a picture on it, in ink: it has to be read in the evening and in the sun. */
function pictureCard(paper: ImageBitmap, shape: keyof typeof SHAPES): HTMLCanvasElement {
  const K = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.round((CARD.size + 2 * CARD.room) * K);
  const g = canvas.getContext("2d")!;
  g.scale(K, K);
  g.translate(CARD.room, CARD.room);
  const whole = new Path2D();
  whole.roundRect(0, 0, CARD.size, CARD.size, 0.5);
  const { fill, line } = SHAPES[shape];
  const m = 0.066;
  const place = new DOMMatrix([m, 0, 0, m, (CARD.size - 100 * m) / 2, (CARD.size - 100 * m) / 2 + 0.25]);
  const inked = new Path2D();
  inked.addPath(new Path2D(fill), place);
  const pin = new Path2D();
  pin.arc(CARD.size / 2, 0.85, 0.16, 0, 7);
  g.save();
  g.clip(whole);
  g.drawImage(paper, -1, -1, 12, 18);
  const light = g.createLinearGradient(0, 0, CARD.size, CARD.size);
  light.addColorStop(0, "#fff0");
  light.addColorStop(1, "#4a43381f");
  g.fillStyle = light;
  g.fillRect(0, 0, CARD.size, CARD.size);
  g.globalCompositeOperation = "multiply";
  g.fillStyle = g.strokeStyle = "#2b4766";
  g.fill(inked);
  if (line) {
    const drawn = new Path2D();
    drawn.addPath(new Path2D(line), place);
    Object.assign(g, { lineWidth: 6 * m, lineCap: "round", lineJoin: "round" });
    g.stroke(drawn);
  }
  g.restore();
  g.lineWidth = 0.07;
  g.strokeStyle = "#57504455";
  g.stroke(whole);
  // A round-headed pin.
  g.fillStyle = "#3a3f46";
  g.fill(pin);
  g.fillStyle = "#c9d0d8";
  g.beginPath();
  g.arc(CARD.size / 2 - 0.05, 0.8, 0.06, 0, 7);
  g.fill();
  return canvas;
}

/** What the website says under a coat, in its own words and letters. Measured in centimetres, like everything here. */
const WORDS = { size: 4.3, line: 4.9, wide: 32 };
function words(text: string): HTMLCanvasElement {
  const K = 32;
  const canvas = document.createElement("canvas");
  canvas.width = WORDS.wide * K;
  canvas.height = Math.round(WORDS.line * 2.3 * K);
  const g = canvas.getContext("2d")!;
  g.font = `760 ${WORDS.size * K}px "Archivo 108"`;
  g.textAlign = "center";
  g.fillStyle = "#0b0c10";
  // In two lines, as it is there.
  text.split(/ (?=to )/).forEach((one, i) => g.fillText(one, canvas.width / 2, (WORDS.size + i * WORDS.line) * K));
  return canvas;
}

/** The cloth of each coat, of 255, and the same coats in other colours: no two in this row are alike, and one only is yellow. */
const CLOTH: Record<string, readonly [number, number, number]> = { "navy-duffle": [37, 45, 69], "teal-fleece": [20, 78, 83], "yellow-raincoat": [243, 198, 47] };
const grey = ([r, g, b]: readonly number[]) => 0.299 * r! + 0.587 * g! + 0.114 * b!;
function dyed(coat: string, to: readonly [number, number, number]): Dye {
  const from = CLOTH[coat]!;
  const l = grey(from);
  const off = from.map((v) => v - l);
  const long = Math.hypot(...off);
  return { own: off.map((v) => v / long), to: to.map((v) => v / l) };
}

interface Peg {
  /** From left to right. The star is number 0. */
  n: number;
  shape: keyof typeof SHAPES;
  coat: string | null;
  turn: number;
  dye?: Dye;
  /** When its coat was hung there, if that is seen, and how far below the cuffs the mittens hang. */
  hung?: number;
  below?: number;
}
/** None of the pictures that hang over the hooks on the website, apart from the star. */
const ROW: readonly Peg[] = [
  { n: -2, shape: "house", coat: "navy-duffle", turn: -7, dye: dyed("navy-duffle", [141, 101, 66]) },
  { n: -1, shape: "apple", coat: "lilac-puffer", turn: 12 },
  { n: 0, shape: "star", coat: null, turn: 6 },
  { n: 1, shape: "cloud", coat: "yellow-raincoat", turn: -11, dye: dyed("yellow-raincoat", [66, 84, 118]) },
  { n: 2, shape: "tree", coat: "teal-fleece", turn: 9, dye: dyed("teal-fleece", [158, 80, 48]) },
];

/** How a hanger is left behind by somebody in a hurry, from the left to the right: how far round it is turned, and how far it leans. In degrees. */
const ASKEW = [[-36, 4], [19, -7], [-13, 3], [40, -4], [-20, 7]] as const;
/** Another winter. Next to the star there is somebody smaller by now. The pegs are further from each other: two coats with mittens hang side by side. */
const LATER: readonly Peg[] = [...ROW.filter(({ n }) => n !== 1), { n: 1, shape: "fish" as const, coat: null, turn: -9 }].sort((a, b) => a.n - b.n);
const WIDER = 58;

/** A lamp is on in the next room, and it snows outside the window. */
const EVENING: Light = {
  ambient: [0.190, 0.182, 0.190], key: [0.95, 0.695, 0.455], slit: [0.52, 0.60, 0.72], gap: [-23, -27, 27, 76],
  wall: [1, 1, 1], crowd: 0.7, more: { uPane: [0.16, 1.1, 1.1, 3], uGlow: [-140, 150, 0.22, 0.30], uEvery: 0 },
};
const MORNING: Light = {
  ambient: [0.43, 0.45, 0.47], key: [0.43, 0.38, 0.30], slit: [0.72, 0.63, 0.46], gap: [-64, -30, 44, 96],
  wall: [1, 1, 1], crowd: 0.8, more: { uPane: [0.34, 1.4, 1.5, 2], uGlow: [0, 400, 1, 0], uEvery: 196 },
};

/**
 * `lands`: that is a cut. From then on the smallest coat of the pool hangs on the star's peg, and we are nearer to it: first at `x2`,
 * `y2` and `k2`, and then, slowly, at `x3`, `y3` and `k3`. There is no tag on it: nobody in this hallway has to know that it was given. From `says` on there is under it what the website says under the other three. `out` 1: the next morning, and everybody's coat is out. `hit`: when a
 * snowball hits the window, and `hx`, `hy` where. `grow`: another winter. From then on the mittens under the star's coat go down, as far as
 * that kid's arms reach by now. At `bigger` the next coat of the pool is on that peg, and at `smaller` the star's old one on the next, for somebody smaller.
 * That peg comes into the picture only then: `go` and `stop` are when the camera sets off, and when it is there.
 */
const GIVEN = "pool:mint";
const NEXT = "pool:blue";
/** Below the cuffs, in centimetres: of a coat that fits, and of one that is too small by now. As on the website: with room to grow, a mitten is still partly in the sleeve. */
const [FITS, SHORT] = [-2, 6];
export async function hooks(film: Film, o: Record<string, number>): Promise<Scene> {
  const seconds = o.seconds ?? 8;
  const gone = o.out === 1;
  // Between two pictures, so that in none of them it is there and not there.
  const cut = (at: number | undefined) => (at === undefined ? Infinity : (Math.round(at * 30) - 0.5) / 30);
  const lands = cut(o.lands);
  const later = o.grow !== undefined;
  const row = later ? LATER : ROW;
  const step = later ? WIDER : STEP;
  const [grow, bigger, smaller] = [o.grow ?? Infinity, cut(o.bigger), cut(o.smaller)];
  const rail = new Rail(film, HALL, BACK, true);
  const { gl, sheet } = film;
  await film.fonts;
  await rail.load([GIVEN, ...(later ? [NEXT] : []), ...row.flatMap(({ coat }) => (coat ? [coat] : []))]);
  const cuffs = new Map([GIVEN, NEXT].map((id) => [id, cuffsOf(id)]));
  const paper = await picture(`${PROPS}card.webp`);
  const cards = new Map(row.map(({ shape }) => { const c = pictureCard(paper, shape); return [shape, { tex: texture(gl, c), soft: texture(gl, soft(c, 5)) }] as const; }));
  const wall: Program = program(gl, WALL_VERTEX, WALL_FRAGMENT);
  const wooden: Program = program(gl, TURNED_VERTEX, TURNED_FRAGMENT);
  const [shaft, knob] = [turned(gl, SHAFT), turned(gl, KNOB)];
  // The same kid and the same coat as in the example on the website.
  const fits = o.says === undefined ? null : texture(gl, words(reachLine(reach(coatOf("mint").lengths, begin().kids.find(({ card }) => card === "star")!.need), "cm")));
  const sway = hanging(seconds, (t) => Math.sin(t * 0.9) * 0.07, { stiff: 24, drag: 0.9, most: 0.3 });
  // Somebody has just let go of it.
  const lets = hanging(seconds, (t) => 3.4 * Math.exp(-(((t + 0.05) / 0.12) ** 2)), { stiff: 24, drag: 0.9, most: 0.3 });
  const swings = [0, 1].map((m) => hanging(seconds, (t) => 6 * Math.exp(-((t / 0.12) ** 2)) + Math.sin(t * 1.2 + m) * 0.3, { stiff: 34 + m * 5, drag: 0.7, most: 0.6 }));
  // Whoever took a coat off its hanger was in a hurry. Every hanger has a mind of its own.
  const left = row.map(({ n }) => hanging(seconds + 2, (t) => (11 + 5 * chance(n + 31)) * (chance(n + 33) > 0.4 ? 1 : -1) * Math.exp(-(((t - 0.1 - chance(n + 35) * 0.5) / 0.1) ** 2)), { stiff: 30 + 14 * chance(n + 37), drag: 0.42, most: 0.55 }));
  // Two kids, and each of them in the light.
  const light: Light = gone ? MORNING : later ? { ...EVENING, gap: [-27, -27, 90, 76] } : EVENING;
  return {
    seconds,
    draw(t, jitter) {
      const since = t - lands;
      const full = since >= 0;
      const u = ease((t - (o.go ?? 0)) / ((o.stop ?? seconds) - (o.go ?? 0)));
      // It sets off at once, and has all the time there is to come to rest.
      const near = full ? 1 - (1 - clamp(since / (seconds - lands))) ** 2 : 0;
      const eye = full
        ? { x: lerp(o.x2 ?? -6, o.x3 ?? o.x2 ?? -6, near), y: lerp(o.y2 ?? 26, o.y3 ?? o.y2 ?? 26, near), z: 300, k: lerp(o.k2 ?? 11.6, o.k3 ?? (o.k2 ?? 11.6) * 1.035, near) }
        : { x: lerp(o.x0 ?? -24, o.x1 ?? o.x0 ?? -24, u), y: lerp(o.y0 ?? 24, o.y1 ?? o.y0 ?? 24, u), z: 300, k: lerp(o.k0 ?? 9.6, o.k1 ?? o.k0 ?? 9.6, u) };
      rail.begin(eye, { ...light, more: { ...light.more, uNow: t, uHit: [o.hit ?? -1, o.hx ?? -34, o.hy ?? 50] } }, jitter, t);
      const far = 320;
      wall.set({ ...rail.all, uPaint: [0.88, 0.865, 0.825], uUpper: [0.52, 0.645, 0.665], uPegs: [row[0]!.n * step, step, row.length], uBoard: [row[0]!.n * step - 23, row.at(-1)!.n * step + 23] });
      sheet.draw([eye.x - far, -200, BACK, 0, 0, eye.x - far, 300, BACK, 0, 1, eye.x + far, -200, BACK, 1, 0, eye.x + far, 300, BACK, 1, 1]);
      const now = (one: Peg): Peg => {
        if (gone) return { ...one, coat: null };
        if (one.n === 0 && full) return { ...one, coat: GIVEN, hung: lands, below: FITS };
        if (one.n === 0 && later) return t < bigger ? { ...one, coat: GIVEN, hung: -2.5, below: lerp(FITS, SHORT, ease((t - grow) / 1.1)) } : { ...one, coat: NEXT, hung: bigger, below: FITS };
        return one.n === 1 && t >= smaller ? { ...one, coat: GIVEN, hung: smaller, below: FITS } : one;
      };
      const pegs = row.map((one) => ({ ...now(one), x: one.n * step })).filter(({ x }) => Math.abs(x - eye.x) < 1050 / eye.k + 50);
      const pose = (one: (typeof pegs)[number]): Pose => ({ x: one.x, y: 0.62, z: -5.2, turn: one.turn * RAD, hook: one.turn * 0.4 * RAD, swing: (one.hung === undefined ? sway(Math.max(0, t - chance(one.n + 20) * 0.6)) * 0.35 : lets(t - one.hung) * 0.8) + (chance(one.n + 40) - 0.5) * 0.02, deep: 0.35 });
      for (const one of pegs) {
        const { tex, soft: under } = cards.get(one.shape)!;
        const lean = (chance(one.n + 60) - 0.5) * 0.07;
        const [cx, cy, s] = [one.x + (chance(one.n + 70) - 0.5) * 0.8, -15.4, CARD.size / 2 + CARD.room];
        const at = (dx: number, dy: number) => [[-s, -s, 0, 0], [-s, s, 0, 1], [s, -s, 1, 0], [s, s, 1, 1]].flatMap(([x, y, a, b]) => [cx + dx + x! * Math.cos(lean) - y! * Math.sin(lean), cy + dy + x! * Math.sin(lean) + y! * Math.cos(lean), BACK + 0.3, a!, b!]);
        rail.flat({ uKind: 4, uTex: under, uStrength: 0.5 }, at(0.42, 0.4));
        rail.flat({ uKind: 0, uTex: tex }, at(0, 0));
      }
      const bare = (one: (typeof pegs)[number]): Pose => { const a = left[row.findIndex(({ n }) => n === one.n)]!(t + 0.75); const [round, lean] = ASKEW[one.n + 2] ?? [0, 0]; return { ...pose(one), turn: round * RAD + a * 0.9, hook: round * 0.5 * RAD + a * 0.4, swing: a + lean * RAD }; };
      for (const one of pegs) if (one.coat) rail.shadow(one.coat, { ...pose(one), y: 0 }, 0.5, 5.5, 4.5);
      if (gone) for (const one of pegs) rail.shadow("wood-small", { ...bare(one), y: 0 }, 0.5, 5 - 11 * (bare(one).swing ?? 0), 4.5);
      const turn = (part: typeof shaft, one: { x: number }) => {
        wooden.set({ ...rail.all, uEye2: [eye.x, eye.y, eye.z], uAt: [one.x, 0, BACK + 1.9], uTilt: 5 * RAD });
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, 0);
      };
      for (const one of [...pegs].sort((a, b) => Math.abs(b.n) - Math.abs(a.n))) {
        turn(shaft, one);
        if (one.coat) {
          const p = pose(one);
          rail.wire(one.coat, p, true);
          const { hung, below } = one;
          if (hung !== undefined && below !== undefined) cuffs.get(one.coat)!.forEach((cuff, side) => rail.mitten(side, p, swings[side]!(t - hung) * 0.6, cuff, below, 10));
          rail.cloth(one.coat, p, t, one.dye);
          rail.wire(one.coat, p, false);
        } else if (gone) {
          const p = bare(one);
          rail.wire("wood-small", p, true);
          rail.cloth("wood-small", { ...p, deep: 0 }, t);
          rail.wire("wood-small", p, false);
        }
        turn(knob, one);
      }
      if (fits) {
        const [w, top, h, z] = [WORDS.wide / 2, 45.5, WORDS.line * 2.3, -5.2];
        rail.flat({ uKind: 6, uTex: fits, uStrength: ease((t - o.says!) / 0.35) }, [-w, top, z, 0, 0, -w, top + h, z, 0, 1, w, top, z, 1, 0, w, top + h, z, 1, 1]);
      }
      rail.dust(20, gone ? 0.16 : 0.34, t);
    },
    look: (): Look => ({ vignette: gone ? 0.35 : 0.6, bloom: gone ? 0.14 : 0.2, grain: gone ? 0.016 : 0.026 }),
  };
}
