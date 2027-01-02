/**
 * What Clothsy is asked for, on the closet's own rail: one photo of a person
 * and a photo of each coat. The photos are tags. She comes by, and every coat
 * turns into a picture of her in it. The last one is, at the end, as large as
 * it is in the app, and in the same place, where somebody checks it next.
 *
 * `worn` is the same for one visitor, the other way round: first the picture,
 * as large as the film, and then the two photos it was made from.
 */
import { LENS, LIGHT, Rail, hanging, type Light } from "./rail";
import { clamp, ease, lerp, picture, program, texture } from "./gl";
import type { Film, Look, Scene } from "./main";

/** One tag, in centimetres, from the middle of the rail downwards. */
const W = 54;
const H = 87;
const DROP = 12.5;
const PHOTO = { x: 3, y: 11.5, w: 48, h: 64 };
const EYE = 5.2;
const PX = 24;
/** Where the app has its picture when it is checked, in a window of 1920 by 1080: its middle, and how high it is. */
const THERE = { x: 1515, y: 540, h: 1080 };
/** What comes out, in the order they hang. The last one is the first that is checked. */
const COATS = ["camel-overcoat", "navy-peacoat", "long-black-puffer"] as const;
/** Where they hang, in centimetres from the middle: she, and then the coats. */
const HER = -93;
const PLACES = [-23, 36, 95] as const;

const VERTEX = `${LENS}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv;
out vec2 vAt; out vec3 vNormal, vWorld;
void main() {
  vec3 p = hang(aPos);
  vAt = aUv; vNormal = hang(vec3(0., 0., 1.)); vWorld = p + uAt;
  gl_Position = seen(vWorld);
}`;

const SHAPE = `
float shape(vec2 p) { // a sheet with its upper corners cut off, 0 at the edge, less than 0 inside
  vec2 q = abs(p - vec2(${(W / 2).toFixed(1)}, ${(H / 2).toFixed(1)})) - vec2(${(W / 2 - 0.5).toFixed(1)}, ${(H / 2 - 0.5).toFixed(1)});
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .5;
  float cut = (abs(p.x - ${(W / 2).toFixed(1)}) - ${(W / 2 - 8).toFixed(1)} - p.y) * .7071;
  return max(d, cut);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uFront, uBack, uPaper; uniform vec3 uEye;
in vec2 vAt; in vec3 vNormal, vWorld; out vec4 color;
${LIGHT}
${SHAPE}
void main() {
  vec3 look = normalize(uEye - vWorld);
  bool front = dot(vNormal, look) > 0.;
  vec3 n = front ? vNormal : -vNormal;
  vec2 at = front ? vAt : vec2(${W.toFixed(1)} - vAt.x, vAt.y);
  float d = shape(at);
  float r = length(at - vec2(${(W / 2).toFixed(1)}, ${EYE.toFixed(1)}));
  float w = max(fwidth(d), .004), wr = max(fwidth(r), .004);
  float a = smoothstep(w * .7, -w * .7, d) * smoothstep(.85 - wr * .7, .85 + wr * .7, r);
  if (a < .004) discard;
  vec2 uv = at / vec2(${W.toFixed(1)}, ${H.toFixed(1)});
  vec3 face = front ? texture(uFront, uv).rgb : texture(uBack, uv).rgb;
  vec3 grain = texture(uPaper, at / 38.).rgb / vec3(.966, .962, .949);
  vec3 lit = room(vWorld, n);
  vec3 c = face * mix(vec3(1.), grain, .8) * lit;
  // Where it bends away at its edge it catches a little less.
  c *= 1. - .16 * smoothstep(-.45, .0, d);
  // The ring in its hole.
  float ring = smoothstep(2.15 + wr, 2.15 - wr, r);
  vec2 out_ = normalize(at - vec2(${(W / 2).toFixed(1)}, ${EYE.toFixed(1)}));
  float up = (r - 1.5) / .65;
  float shine = max(0., dot(normalize(vec3(out_ * up, .9)), normalize(vec3(-.45, -.62, .64))));
  c = mix(c, vec3(.74, .10, .085) * lit * (.55 + .55 * shine) + vec3(.35) * pow(shine, 18.), ring);
  c *= 1. - .22 * (1. - ring) * smoothstep(3.0, 2.1, r);
  // Smooth paper: it shines when it turns through the light.
  float gleam = pow(max(0., dot(reflect(-normalize(vec3(-.42, -.40, .81)), n), look)), 26.);
  c += vec3(.20, .195, .18) * gleam;
  color = vec4(c * a, a);
}`;

const SHADE = `#version 300 es
precision highp float;
uniform float uSoft, uStrength; in vec2 vAt; in vec3 vNormal, vWorld; out vec4 color;
${SHAPE}
void main() { color = vec4(0., 0., 0., smoothstep(uSoft, -uSoft, shape(vAt)) * uStrength); }`;

const YARN = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uAlpha; in vec2 vAt; in vec3 vNormal, vWorld; out vec4 color;
${LIGHT}
void main() {
  vec4 c = texture(uTex, vAt);
  color = vec4(c.rgb * room(vWorld, vec3(0., -.2, .98)) * 1.02, c.a) * uAlpha;
}`;

/** A sheet of paper with a photo and a few words on it. */
function sheet(photo: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void, words: readonly string[]): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W * PX;
  canvas.height = H * PX;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#f7f6f2";
  g.fillRect(0, 0, canvas.width, canvas.height);
  const { x, y, w, h } = PHOTO;
  g.save();
  g.beginPath();
  g.rect(x * PX, y * PX, w * PX, h * PX);
  g.clip();
  photo(g, x * PX, y * PX, w * PX, h * PX);
  g.restore();
  g.fillStyle = "#15171c";
  g.textBaseline = "alphabetic";
  words.forEach((line, i) => {
    const big = words.length === 1 ? 4.3 : i ? 2.85 : 3.3;
    g.font = `${i || words.length > 1 ? (i ? 600 : 780) : 780} ${big * PX}px Archivo`;
    g.letterSpacing = `${-0.012 * big * PX}px`;
    if (g.measureText(line).width > w * PX) throw new Error(`Wider than its photo: ${line}`);
    g.fillText(line, x * PX, (words.length === 1 ? 81.6 : 79.9 + i * 3.7) * PX);
  });
  return canvas;
}

type Paint = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;
const whole = (image: ImageBitmap): Paint => (g, x, y, w, h) => g.drawImage(image, x, y, w, h);
/** As a volunteer takes it at the counter: on its hanger, on a hook, on a plain wall. */
const taken = (coat: ImageBitmap): Paint => (g, x, y, w, h) => {
  const wall = g.createLinearGradient(x, y, x + w, y + h);
  wall.addColorStop(0, "#dcdad4");
  wall.addColorStop(1, "#bdbab3");
  g.fillStyle = wall;
  g.fillRect(x, y, w, h);
  const k = Math.min((h * 0.86) / coat.height, (w * 0.9) / coat.width);
  const [cw, ch] = [coat.width * k, coat.height * k];
  const [cx, cy] = [x + w / 2 - cw / 2, y + h * 0.075];
  g.fillStyle = "#8d8f93";
  g.beginPath();
  g.roundRect(x + w / 2 - 0.55 * PX, cy - 1.5 * PX, 1.1 * PX, 3.4 * PX, 0.5 * PX);
  g.fill();
  g.save();
  g.shadowColor = "#2b241c88";
  g.shadowBlur = 1.9 * PX;
  g.shadowOffsetX = 1.7 * PX;
  g.shadowOffsetY = 1.5 * PX;
  g.drawImage(coat, cx, cy, cw, ch);
  g.restore();
};

interface Sheet {
  x: number;
  turn: number;
  swing: number;
  z: number;
  front: WebGLTexture;
  back: WebGLTexture;
}

/** Sheets of paper on a rail: their shadows, the steel, and then each of them on its string. */
function hanger(film: Film, rail: Rail, paper: ImageBitmap): (tags: readonly Sheet[]) => void {
  const { gl } = film;
  const uPaper = texture(gl, paper, { repeat: true });
  const [card, shade, yarn] = [program(gl, VERTEX, FRAGMENT), program(gl, VERTEX, SHADE), program(gl, VERTEX, YARN)];
  const corners = (z: number, grow = 0) => [-W / 2 - grow, DROP - grow, z, -grow, -grow, -W / 2 - grow, DROP + H + grow, z, -grow, H + grow, W / 2 + grow, DROP - grow, z, W + grow, -grow, W / 2 + grow, DROP + H + grow, z, W + grow, H + grow];
  return (tags) => {
    for (const p of tags) {
      for (const [soft, strength, dx, dy] of [[7, 0.2, 8, 8], [2.6, 0.12, 4, 3.6]] as const) {
        shade.set({ ...rail.all, uAt: [p.x + dx, dy, p.z - 33.4], uTurn: 0, uSwing: p.swing, uSoft: soft, uStrength: strength });
        const thin = Math.max(0.04, Math.abs(Math.cos(p.turn)));
        const c = corners(0, soft + 1);
        for (let i = 0; i < c.length; i += 5) c[i] = c[i]! * thin;
        film.sheet.draw(c);
      }
    }
    rail.steel();
    for (const p of tags) {
      card.set({ ...rail.all, uAt: [p.x, 0, p.z], uTurn: p.turn, uSwing: p.swing, uFront: p.front, uBack: p.back, uPaper });
      film.sheet.draw(corners(0));
      // The string goes twice round the steel and through the ring.
      yarn.set({ ...rail.all, uTex: rail.yarn, uAt: [p.x, 0, p.z + 0.4], uTurn: 0, uSwing: 0, uAlpha: 1 });
      const eyeAt = [-(DROP + EYE) * Math.sin(p.swing), (DROP + EYE) * Math.cos(p.swing)] as const;
      const strand = (ax: number, ay: number, bx: number, by: number, wide: number) => {
        const long = Math.hypot(bx - ax, by - ay);
        const [nx, ny] = [(-(by - ay) / long) * wide, ((bx - ax) / long) * wide];
        film.sheet.draw([ax - nx, ay - ny, 0, 0, 0, ax + nx, ay + ny, 0, 0, 1, bx - nx, by - ny, 0, long / 27, 0, bx + nx, by + ny, 0, long / 27, 1]);
      };
      for (const side of [-1, 1]) {
        strand(side * 1.05, -1.5, side * 1.0, 1.7, 0.38);
        strand(side * 1.0, 1.5, eyeAt[0] + side * 0.24, eyeAt[1] - 0.1, 0.38);
      }
    }
  };
}

export async function photos(film: Film, o: Record<string, number>): Promise<Scene> {
  const seconds = o.seconds ?? 13.7;
  const one = o.one ?? 1.25;
  const aside = o.aside ?? 3.6;
  const coats = [o.coats0 ?? 7.19, o.coats1 ?? 7.66, o.coats2 ?? 8.13] as const;
  const turns = [o.turns0 ?? 10.31, o.turns1 ?? 10.63, o.turns2 ?? 10.94] as const;
  const { gl } = film;
  await film.fonts;
  const rail = new Rail(film);
  await rail.load([]);
  const [paper, person] = await Promise.all(["props/card.webp", "worn/bare.jpg"].map((file) => picture(`/closet/${file}`)));
  const pairs = await Promise.all(COATS.map((name) => Promise.all([picture(`/closet/coats/${name}.webp`), picture(`/closet/worn/${name}.jpg`)])));
  const hang = hanger(film, rail, paper!);
  const tex = {
    person: texture(gl, sheet(whole(person!), ["One photo of a volunteer", "AI-made for this demo"])),
    coats: pairs.map(([coat]) => texture(gl, sheet(taken(coat), ["Photo of a coat", "Our own 3D coat"]))),
    worn: pairs.map(([, worn]) => texture(gl, sheet(whole(worn), ["The volunteer in it", "Simulated: AI person, our 3D coat"]))),
  };
  /** From one end to the other, and to a stop: at `there` after `long`. */
  const run = (t: number, there: number, long: number) => 1 - (1 - clamp((t - there + long) / long)) ** 2.1;
  /** She comes from the left, goes aside, and then past all the coats and away. */
  const pace = (PLACES[1] - PLACES[0]) / (turns[1] - turns[0]);
  const RISE = 0.5;
  const her = (t: number) => {
    // She is on her way when the scene begins: there is never an empty wall.
    const in_ = lerp(-190, 0, run(t, one, one + 0.3));
    const off = lerp(0, HER, ease((t - aside) / 1.25));
    // Up to speed on the way to the first coat, and from there at one pace.
    const from = turns[0] - RISE;
    const way = PLACES[0] - HER;
    const u = clamp((t - from) / RISE);
    // A curve that begins at rest and has the pace of what follows when it is there.
    const m = (pace * RISE) / way;
    const curve = way * (u * u * (3 - m) + u * u * u * (m - 2));
    return in_ + off + curve + Math.max(0, t - turns[0]) * pace;
  };
  const coatAt = (n: number) => (t: number) => lerp(PLACES[n]! + 215, PLACES[n]!, run(t, coats[n]!, 0.95));
  const push = (x: (t: number) => number) => (t: number) => clamp((-(x(t + 0.02) - 2 * x(t) + x(t - 0.02)) / 0.0004) / 62, -70, 70);
  const air = (n: number) => (t: number) => Math.sin(t * 0.8 + n * 2) * 0.12;
  const ways = [her, ...COATS.map((_, n) => coatAt(n))];
  // She goes by in front of each coat. The air she takes along turns it.
  const swing = ways.map((x, n) => hanging(seconds, (t) => push(x)(t) + air(n)(t) + (n && t > turns[n - 1]! && t < turns[n - 1]! + 0.14 ? -13 : 0), { stiff: 17, drag: 1.5, most: 0.42 }));
  const turning = ways.map((x, n) => hanging(seconds, (t) => push(x)(t) * 0.16 * (n ? -1 : 1) + Math.sin(t * 0.55 + n) * 0.25, { stiff: 9, drag: 1.1, most: 0.5 }));
  const flip = (n: number, t: number) => {
    const u = t - turns[n]! + 0.03;
    return u < 0 ? 0 : Math.PI * (1 - Math.exp(-3.4 * u) * Math.cos(5.4 * u));
  };
  return {
    seconds,
    draw(t, jitter) {
      const back = ease((t - aside + 0.1) / 1.5);
      const drift = clamp((t - aside - 1.4) / (seconds - aside - 1.4));
      // Seen long enough, the last picture goes to its place in the app.
      const home = ease((t - seconds + 1.5) / 1.42);
      const scale = THERE.h / PHOTO.h;
      const size = scale * ((330 - 1.4) / 330);
      const eye = {
        // It goes along with her, and stays with what she leaves behind.
        x: lerp(-5 * back * (1 - ease((t - turns[0] + 0.6) / 1.2)) + 26 * ease((t - turns[0] + 0.15) / 1.5), PLACES[2] - (THERE.x - 960) / scale, home),
        y: lerp(lerp(57.4, 61.5, back), DROP + PHOTO.y + PHOTO.h / 2 - (THERE.y - 540) / scale, home),
        z: 330,
        k: lerp(lerp(9.5 + 0.35 * clamp(t / aside), 7.0, back) * (1 + 0.025 * drift), size, home),
      };
      // The app's own wall, so that this is the same room.
      const light: Light = { ambient: [0.84, 0.84, 0.84], key: [0.5, 0.49, 0.47], wall: [0.541, 0.737, 0.839], rough: 0.16, under: 0.2 };
      rail.begin(eye, light, jitter, t);
      const tags = [
        ...COATS.map((_, n) => {
          const last = n === 2 ? home : 0;
          return { x: ways[n + 1]!(t), turn: turning[n + 1]!(t) * (1 - last) + lerp(flip(n, t), t < turns[n]! ? 0 : Math.PI, last), swing: swing[n + 1]!(t) * (1 - last), front: tex.coats[n]!, back: tex.worn[n]!, z: 1.4 };
        }),
        { x: her(t), turn: turning[0]!(t), swing: swing[0]!(t), front: tex.person, back: tex.person, z: 6 },
      ].filter(({ x }) => Math.abs(x) < 210);
      hang(tags);
    },
    look: (): Look => ({ vignette: 0.14, bloom: 0.12, grain: 0.016 }),
  };
}

/** Between the sheets: this one, and that one, are the picture. */
function sign(what: "+" | "="): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 240;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#15171c";
  const bar = (x: number, y: number, w: number, h: number) => { g.beginPath(); g.roundRect(x, y, w, h, 7); g.fill(); };
  if (what === "+") {
    bar(20, 100, 200, 40);
    bar(100, 20, 40, 200);
  } else {
    bar(20, 60, 200, 40);
    bar(20, 140, 200, 40);
  }
  return canvas;
}

/** `back`: when the camera goes back, and the two photos are in the picture too. */
export async function worn(film: Film, o: Record<string, number>): Promise<Scene> {
  const seconds = o.seconds ?? 5;
  const back = o.back ?? 2.19;
  const GAP = W + 13;
  const { gl } = film;
  await film.fonts;
  const rail = new Rail(film);
  await rail.load([]);
  const [paper, you, coat, picture_] = await Promise.all(["props/card.webp", "you/bare.jpg", "coats/camel-overcoat.webp", "you/camel-overcoat.jpg"].map((file) => picture(`/closet/${file}`)));
  const hang = hanger(film, rail, paper!);
  const sheets = [
    sheet(whole(you!), ["A photo of you", "AI-made for this demo"]),
    sheet(taken(coat!), ["A photo of the coat", "Our own 3D coat"]),
    sheet(whole(picture_!), ["You in it", "Simulated: AI person, our 3D coat"]),
  ].map((one) => texture(gl, one));
  const signs = [texture(gl, sign("+")), texture(gl, sign("="))];
  const flat = program(gl, VERTEX, YARN);
  const swing = [0, 1, 2].map((n) => hanging(seconds, (t) => (n === 2 ? 9 * Math.exp(-((t / 0.1) ** 2)) : 2.3 * Math.exp(-(((t - back - 0.2 + n * 0.12) / 0.16) ** 2))) + Math.sin(t * 0.8 + n * 2) * 0.12, { stiff: 17, drag: 2.2, most: 0.3 }));
  const turning = [0, 1, 2].map((n) => hanging(seconds, (t) => (n === 2 ? -11 * Math.exp(-((t / 0.12) ** 2)) : 0) + Math.sin(t * 0.55 + n) * 0.25, { stiff: 9, drag: 1.1, most: 0.5 }));
  return {
    seconds,
    draw(t, jitter) {
      const u = ease((t - back) / 1.35);
      const slow = clamp(t / seconds);
      const eye = {
        x: lerp(GAP - 4, 0, u),
        y: lerp(DROP + PHOTO.y + PHOTO.h * 0.47, 57, u),
        z: 330,
        k: lerp(15.6 + 0.5 * slow, 9.3 + 0.1 * slow, u),
      };
      // The same room as on their phone: the wall is the green of home.
      const light: Light = { ambient: [0.84, 0.84, 0.84], key: [0.5, 0.49, 0.47], wall: [0.642, 0.783, 0.674], rough: 0.16, under: 0.2 };
      rail.begin(eye, light, jitter, t);
      hang([0, 1, 2].map((n) => ({ x: (n - 1) * GAP, turn: turning[n]!(t), swing: swing[n]!(t), z: 1.4, front: sheets[n]!, back: sheets[n]! })));
      // Both at once, and when the photos hang nearly still: before, one of them would swing against its sign.
      signs.forEach((uTex, n) => {
        const there = ease((t - back - 1.22) / 0.28);
        if (there <= 0) return;
        const r = 3.6 * (1.35 - 0.35 * there);
        const [x, y] = [(n - 0.5) * GAP, DROP + PHOTO.y + PHOTO.h * 0.5];
        flat.set({ ...rail.all, uTex, uAt: [x, y, 2], uTurn: 0, uSwing: 0, uAlpha: there });
        film.sheet.draw([-r, -r, 0, 0, 0, -r, r, 0, 0, 1, r, -r, 0, 1, 0, r, r, 0, 1, 1]);
      });
    },
    look: (): Look => ({ vignette: 0.14, bloom: 0.12, grain: 0.016 }),
  };
}
