/**
 * The next morning, from above: five snow angels, feet to feet, so that they make a star. The small one is at the top.
 * Nobody is in the picture, but snowballs are. How deep the snow is pressed is worked out once (and once more for where
 * a snowball lands), then lit by a low sun. Centimetres; x to the right, y up.
 */
import { RAD, WHOLE, chance, ease, lerp, onto, program, type Board, type GL } from "./gl";
import type { Film, Look, Scene } from "./main";

/** What the picture of depths covers, and how fine it is. */
const FIELD = { w: 660, h: 371.25, W: 4096, H: 2304 } as const;
/** How big next to hers, how much it is off its place in the star, how far the arms and the legs went, and its number. */
interface Angel { x: number; y: number; big: number; turn: number; arms: number; legs: number; n: number }
/** From the middle of the star to the heels. */
const HEELS = 30;
const ANGELS: readonly Angel[] = ([
  [0.78, 1.5, 0.44, 0.42, 3], [1.08, -3.5, 0.24, 0.50, 1], [1.0, 3, 0.42, 0.40, 2], [1.12, -2, 0.30, 0.46, 4], [1.02, 4, 0.38, 0.52, 5],
] as const).map(([big, off, arms, legs, n], i) => {
  const turn = -72 * i + off;
  const far = HEELS + 68 * big;
  return { x: -Math.sin(turn * RAD) * far, y: Math.cos(turn * RAD) * far, big, turn, arms, legs, n };
});
/** Where snowballs landed: x, y, which way they came, how big. The last one lands while we look. */
const LANDED: ReadonlyArray<readonly [number, number, number, number]> = [
  [-196, 84, -40, 1], [-232, -62, 15, 0.9], [188, -112, 200, 1.1], [232, 66, 160, 0.95], [-214, 10, 60, 0.85], [122, 142, 250, 0.9],
  [0, -2, 205, 1.35], // right in the middle of the star
];
/** As many steps as the picture of depths can take. */
const MOST = 168;

const TOOLS = `
// In whole numbers: with the usual fractions two neighbours don't quite agree, and low sun shows that as a line in the snow.
vec2 hash2(vec2 p) {
  uvec2 v = floatBitsToUint(p + vec2(.0)) * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  return vec2(v >> 8u) / 16777216.;
}
float hash(vec2 p) { return hash2(p).x; }
// Smooth bumps around 0, about -1 to 1, s centimetres wide.
float bump(vec2 p, float s, float k) {
  p = p / s + k * 17.31; vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  float g[4];
  for (int n = 0; n < 4; n++) { vec2 c = vec2(n & 1, n >> 1); float a = hash(i + c) * 6.2832; g[n] = dot(vec2(cos(a), sin(a)), f - c); }
  return mix(mix(g[0], g[1], u.x), mix(g[2], g[3], u.x), u.y) * 1.5;
}`;

const DEPTHS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 color;
uniform vec2 uField;
uniform vec4 uAngel[5], uMore[5]; // x, y, size, turn; arms, legs, number, padded or not
uniform vec4 uBoot[${MOST}], uSole[${MOST}]; // x, y, where to, how long; how deep, left or right
uniform vec4 uHole[8]; // x, y, where to, how big
uniform int uBoots, uHoles;
${TOOLS}
float smax(float a, float b, float k) { float h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(b, a, h) + k * h * (1. - h); }
float smin(float a, float b, float k) { return -smax(-a, -b, k); }
// Two hollows that run into each other. Where there is only one of them, or none, it stays as it is.
float both(float a, float b, float k) { return smax(a, b, max(.001, k * clamp(min(a, b) / 1.5, 0., 1.))); }
float seg(vec2 p, vec2 b) { return length(p - b * clamp(dot(p, b) / dot(b, b), 0., 1.)); }
float box(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec2 way(float a) { return vec2(cos(a), sin(a)); }
// What an arm or a leg sweeps round its joint. Less than nothing inside.
float fan(vec2 q, float a0, float a1, float len, float wide) {
  vec2 d0 = way(a0), d1 = way(a1);
  float limb = min(seg(q, d0 * len), seg(q, d1 * len)) - wide;
  float wedge = max(length(q) - len - wide * .75, max(dot(q, vec2(d0.y, -d0.x)), dot(q, vec2(-d1.y, d1.x))));
  return smin(limb, wedge, 1.);
}
float pressed(float d, float deep, float wall) { float u = clamp(-d / wall, 0., 1.); return deep * (1. - (1. - u) * (1. - u) * (1. + .6 * u)); }
// Crumbs: what was thrown out. More of them where more was moved.
float crumbs(vec2 p, float cell, float much, float k) {
  vec2 i = floor(p / cell); float top = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(x, y), o = hash2(c + k * 7.7); float luck = hash(c + k * 3.1 + 50.);
    if (luck > much) continue;
    float r = cell * mix(.14, .40, pow(hash(c + k + 9.), 2.2));
    vec2 q = p - (c + .2 + .6 * o) * cell; float a = atan(q.y, q.x);
    float d = length(q) / (r * (1. + .18 * sin(a * 3. + luck * 90.) + .10 * sin(a * 5. + o.x * 40.)));
    top = max(top, r * 1.15 * sqrt(max(0., 1. - d * d)));
  }
  return top;
}
void main() {
  vec2 p = (vUv - .5) * uField;
  // Snow breaks, it is not cut.
  float rough = bump(p, 5.2, 1.) * .85 + bump(p, 1.9, 2.) * .42 + bump(p, .8, 3.) * .14;
  vec2 warp = vec2(bump(p, 10., 4.), bump(p, 10., 5.)) * 1.3;
  float deep = 0., near = 1e3, rim = 0., keep = 0.;
  for (int n = 0; n < 5; n++) {
    vec4 A = uAngel[n], M = uMore[n];
    vec2 c = p - A.xy; if (max(abs(c.x), abs(c.y)) > 92. * A.z) continue;
    float s = sin(A.w), k = cos(A.w);
    vec2 q = (mat2(k, -s, s, k) * c + warp) / A.z; // her own centimetres
    float e = rough * 1.;
    vec2 m = vec2(abs(q.x), q.y); float side = sign(q.x), own = M.z * 3.7 + side;
    // The coat, with the seams of its padding across.
    float coat = box(q + vec2(0., 2.), vec2(14.2 + .035 * (0. - q.y), 23.), 8.) + e;
    float seam = abs(fract((q.y + .22 * bump(q, 9., own)) / 6.4) - .5) * 2.;
    float d = pressed(coat, 6.3, 4.8) - .36 * M.w * smoothstep(.25, 1., seam) * smoothstep(-1., -6., coat);
    float all = coat;
    // The hood, and the neck between.
    vec2 head = vec2(2.6 * sin(M.z * 2.4), 32.5);
    float hood = length((q - head) * vec2(1.02, .95)) - 10.4 + e;
    d = both(d, pressed(hood, 5.0, 5.8), 1.2);
    // Some hats have a bobble.
    float bobble = mod(M.z, 2.) > .5 ? length(q - head * vec2(1.5, 1.) - vec2(0., 14.2)) - 4.3 + e * .5 : 1e3;
    d = both(d, pressed(bobble, 3.0, 2.6), .8); hood = min(hood, bobble);
    float neck = box(q - vec2(0., 23.), vec2(6.5, 6.), 3.) + e;
    d = both(d, pressed(neck, 5.6, 3.6), 1.);
    all = min(all, min(hood, neck));
    // Arms: from beside the body to above the shoulder, again and again.
    float up = mix(.78, 1.24, hash(vec2(own, 3.))) * M.x, down = -.92 + .30 * hash(vec2(own, 5.));
    vec2 a = m - vec2(9.6, 15.5); float r = length(a), at = atan(a.y, a.x);
    float arm = fan(a, down, up, 39.5, 4.9) + e;
    // The same padding, drawn out into bows.
    float bows = .5 + .5 * sin(r * 6.2832 / 6.1 + bump(q, 15., own + 8.) * 2.1);
    float laid = exp(-pow((at - up) * r / 6.5, 2.)) + .8 * exp(-pow((at - down) * r / 6.5, 2.));
    float arms = pressed(arm, 3.9 + 1.5 * laid, 3.4) - (.26 * bows * bows * (1. - .6 * laid) + .16 * bump(q, 2.4, own + 2.)) * smoothstep(0., -3.5, arm);
    d = both(d, arms, 1.3); all = min(all, arm);
    // Legs, and heels where they came to rest.
    vec2 l = m - vec2(5.6, -19.5); float lr = length(l), la = atan(l.y, l.x);
    float in_ = -1.63, out_ = -1.63 + .56 * M.y * mix(.8, 1.2, hash(vec2(own, 7.)));
    float leg = fan(l, in_, out_, 43., 5.3) + e;
    float rest = exp(-pow((la - out_) * lr / 6.5, 2.)) + .7 * exp(-pow((la - in_) * lr / 6.5, 2.));
    float legs = pressed(leg, 4.4 + 1.3 * rest + 1.3 * smoothstep(30., 44., lr), 3.5) - (.20 * (.5 + .5 * sin(lr * .95 + bump(q, 12., own + 4.) * 2.6)) + .15 * bump(q, 2.6, own + 6.)) * smoothstep(0., -3.5, leg);
    d = both(d, legs, 1.3); all = min(all, leg);
    deep = max(deep, max(0., d) * mix(1., A.z, .5)); near = min(near, all * A.z);
    // What the arms and the legs pushed in front of them lies where they turned back.
    float lump = clamp(.75 + .9 * bump(q, 6.5, own + 11.) + .5 * bump(q, 2.3, own + 12.), 0., 2.2);
    float over = (at - up) * r, under = (la - out_) * lr;
    float heap = 2.9 * exp(-pow((over - 7.6) / 2.9, 2.)) * smoothstep(8., 20., r) * smoothstep(49., 36., r) * step(0., at);
    heap += 1.5 * exp(-pow((r - 47.5) / 2.3, 2.)) * smoothstep(down - .05, down + .2, at) * smoothstep(up + .12, up - .1, at);
    heap += 1.5 * exp(-pow((under - 7.6) / 2.5, 2.)) * smoothstep(12., 24., lr) * smoothstep(54., 42., lr) * step(l.y, 0.);
    rim = max(rim, heap * lump * step(0., all));
  }
  // Boots, big ones and small ones.
  float far = 1e3, print = 0., drag = 0., tread = 0.;
  for (int n = 0; n < uBoots; n++) {
    vec4 B = uBoot[n]; vec2 c = p - B.xy; if (dot(c, c) > 620.) continue;
    vec2 f = way(B.z); float k = B.w / 19.5;
    vec2 q = vec2(dot(c, f), dot(c, vec2(-f.y, f.x))) / k; q.y *= uSole[n].y;
    float ball = length(vec2(max(abs(q.x - 4.1) - 3.0, 0.), q.y - .5 * exp(-pow((q.x - 5.) / 4., 2.)))) - 3.95;
    float heel = length(vec2(max(abs(q.x + 5.7) - 1.3, 0.), q.y)) - 3.15;
    float d = smin(ball, heel, 1.8) * k + bump(p, 2.4, float(n) + 20.) * .30 + bump(p, .9, 21.) * .10;
    far = min(far, d);
    float u = clamp(-d / 1.25, 0., 1.), w = u * u * (3. - 2. * u), roll = 1. - .10 * q.x / 9.;
    float bars = smoothstep(-.1, .5, sin(q.x * 3.5)) * step(abs(q.y), 2.9) * smoothstep(1., 1.5, abs(q.x + 1.6)) * .34 + .38 * exp(-pow((q.x + 1.6) / .7, 2.));
    print = max(print, uSole[n].x * w * roll - bars * w * .9);
    drag = max(drag, (1.5 * exp(-pow((q.x + 12.4) / 2.8, 2.) - pow(q.y / 3., 2.)) + .9 * exp(-pow((q.x - 12.2) / 1.9, 2.) - pow(q.y / 3.6, 2.))) * step(.1, d));
  }
  // Where a snowball landed: a dent, and what flew on from there.
  float dent = 0., clods = 0.;
  for (int n = 0; n < uHoles; n++) {
    vec4 B = uHole[n]; vec2 c = (p - B.xy) / B.w; if (dot(c, c) > 3600.) continue;
    vec2 f = way(B.z), q = vec2(dot(c, f), dot(c, vec2(-f.y, f.x)));
    float d = length(q * vec2(.72, 1.)) - 6.4 + rough * 1.3;
    dent = max(dent, pressed(d, 3.4, 4.2)); far = min(far, d);
    rim = max(rim, 2.1 * exp(-pow((d - 1.9) / 1.7, 2.)) * smoothstep(-9., 7., q.x) * clamp(.7 + .9 * bump(p, 3.1, 34.), 0., 2.));
    float fly = exp(-max(d, 0.) / 9.) * smoothstep(-16., 6., q.x) * smoothstep(1.15, .35, abs(atan(q.y, q.x + 9.)) * .9) * step(.3, d);
    clods = max(clods, max(crumbs(p + 3.3, 2.1, fly * .8, 4.), crumbs(p + 5.1, 4.2, fly * .5, 5.)));
  }
  print = max(print, dent);
  float moved = min(near, far);
  float edge = max(deep, print) + .18 * min(deep, print);
  rim = max(rim, .95 * exp(-max(moved, 0.) / 1.9) * step(0., moved) * clamp(.55 + .7 * bump(p, 6., 31.) + .4 * bump(p, 2.1, 32.), 0., 2.));
  rim = max(rim * step(0., far), drag * clamp(.7 + .7 * bump(p, 2.9, 33.), 0., 2.) * step(0., near));
  float thrown = step(.2, moved) * (.50 * exp(-max(moved, 0.) / 4.5) + .10 * exp(-max(moved, 0.) / 17.) + .012);
  float bits = max(crumbs(p, 1.5, thrown, 1.), max(crumbs(p + .7, 3.1, thrown * .62, 2.), crumbs(p + 1.9, 5.2, thrown * .22, 3.)));
  bits = max(bits, clods);
  float in2 = clamp(edge / 2.5, 0., 1.);
  float land = 1.9 * bump(p, 96., 41.) + .8 * bump(p, 34., 42.) + .22 * bump(p, 11., 43.);
  float skin = .055 * bump(p, 2.6, 44.) + .034 * bump(p, .95, 45.) + .020 * bump(p, .45, 46.);
  float lumps = (.20 * bump(p, 2.8, 47.) + .12 * bump(p, 1.2, 48.)) * in2;
  color = vec4(land * (1. - .4 * in2) + rim + bits * (1. - .8 * in2) - edge + skin + lumps, 0., 0., 1.);
}`;

const LIGHT = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 color;
uniform sampler2D uDeep; uniform vec2 uField, uLook, uRes, uNudge; uniform vec3 uSun; uniform float uK, uTurn, uTree;
uniform vec4 uBall[3]; // snowballs in the air: where, how high, how big
uniform vec4 uBurst;   // where one just landed, how long ago, and which way it flew
${TOOLS}
float high(vec2 p) { return texture(uDeep, p / uField + .5).r; }
float mean(vec2 p, float lod) { return textureLod(uDeep, p / uField + .5, lod).r; }
// A branch and what grows out of it, from a to b. How far away it is.
float twig(vec2 p, vec2 a, vec2 b, float r0, float r1) { vec2 v = b - a; float h = clamp(dot(p - a, v) / dot(v, v), 0., 1.); return length(p - a - v * h) - mix(r0, r1, h); }
float tree(vec2 p) {
  p += vec2(150., -46.); // it keeps to its corner
  p += vec2(bump(p, 46., 70.), bump(p, 46., 71.)) * 7. + vec2(bump(p, 15., 72.), bump(p, 15., 73.)) * 1.8;
  float d = 1e3;
  for (int n = 0; n < 3; n++) {
    float k = float(n); vec2 a = vec2(-330. + 130. * k, 215. - 20. * k), v = vec2(250. - 20. * k, -118. + 34. * k);
    d = min(d, twig(p, a, a + v, 5.2, .5));
    for (int j = 0; j < 7; j++) {
      float u = .12 + .125 * float(j), side = (j & 1) == 0 ? 1. : -1., turn = side * (.55 + .5 * hash(vec2(k, float(j)))), len = (1. - u) * 128. + 22.;
      vec2 b = a + v * u, f = normalize(v), w = vec2(f.x * cos(turn) - f.y * sin(turn), f.x * sin(turn) + f.y * cos(turn));
      d = min(d, twig(p, b, b + w * len, 2.3 * (1. - u) + .5, .25));
      for (int i = 0; i < 3; i++) {
        float g = .3 + .24 * float(i), t2 = ((i & 1) == 0 ? -1. : 1.) * (.5 + .4 * hash(vec2(float(i), float(j) + k * 9.)));
        vec2 w2 = vec2(w.x * cos(t2) - w.y * sin(t2), w.x * sin(t2) + w.y * cos(t2)), b2 = b + w * len * g;
        d = min(d, twig(p, b2, b2 + w2 * len * .42, .8, .15));
      }
    }
  }
  return d;
}
// What bursts when one lands: where each bit is, how high, how big. Nothing once it is down.
vec4 bit(int i) {
  float t = uBurst.z; vec2 k = vec2(float(i), 91.), o = hash2(k), m = hash2(k + 4.);
  float way = uBurst.w + (o.x - .5) * 5.2, up = t * (110. + 170. * m.x) - 490. * t * t;
  if (t <= 0. || up < 0.) return vec4(0.);
  return vec4(uBurst.xy + vec2(cos(way), sin(way)) * (4. + (40. + 190. * o.y * o.y) * t), up, mix(.9, 3.4, m.y * m.y));
}
// Snow in the air, and what it throws on the snow below. x: how much of it is here, yzw: what it looks like.
vec4 lump(vec2 p, vec2 at, float r, vec3 sun, vec3 blue) {
  vec2 q = (p - at) / r; float a = atan(q.y, q.x), far = length(q) * (1. + .05 * sin(a * 3. + r) + .03 * sin(a * 7.));
  vec3 n = vec3(q, sqrt(max(0., 1. - far * far))) + .22 * vec3(bump(q * r, 1.7, 80.), bump(q * r, 1.7, 81.), 0.);
  float lit = max(0., dot(normalize(n), uSun));
  return vec4(smoothstep(1.04, .94, far), (sun * lit * 1.22 + blue * 1.05) * .98);
}
void main() {
  vec2 s = (vUv - .5) * uRes + uNudge, c = vec2(cos(uTurn), sin(uTurn));
  vec2 p = uLook + vec2(s.x * c.x - s.y * c.y, s.x * c.y + s.y * c.x) / uK;
  float e = uField.x / ${FIELD.W}., z = high(p);
  vec2 g = vec2(high(p + vec2(e, 0.)) - high(p - vec2(e, 0.)), high(p + vec2(0., e)) - high(p - vec2(0., e))) / (2. * e);
  // Finer than the picture of depths: single grains.
  g += vec2(bump(p, .17, 60.), bump(p, .17, 61.)) * .11 + vec2(bump(p, .37, 62.), bump(p, .37, 63.)) * .07;
  vec3 n = normalize(vec3(-g, 1.));
  // Who stands in the sun? Snow lets a little through, blue furthest.
  float rise = uSun.z / length(uSun.xy); vec2 to = normalize(uSun.xy);
  float start = hash(gl_FragCoord.xy + uNudge * 977.); vec3 open = vec3(1.);
  for (int i = 0; i < 44; i++) {
    float t = .25 + 30. * pow((float(i) + start) / 44., 1.7);
    float over = z + .06 + rise * t - high(p + to * t);
    open = min(open, clamp(over / (vec3(.055, .075, .11) * t + vec3(.10, .15, .24)) + .5, 0., 1.));
  }
  open = open * open * (3. - 2. * open);
  if (uTree > 0.) { float d = tree(p); open *= 1. - uTree * (.80 * smoothstep(1.7, -1.7, d) + .20 * smoothstep(9., -3., d)); }
  for (int i = 0; i < 3; i++) {
    vec4 B = uBall[i]; if (B.w <= 0.) continue;
    float soft = .6 + B.z * .016; vec2 q = p - (B.xy - to * B.z / rise); q = vec2(dot(q, to) * sin(atan(rise)), dot(q, vec2(-to.y, to.x)));
    open *= 1. - .95 * smoothstep(B.w + soft, B.w - soft, length(q));
  }
  if (uBurst.z > 0. && uBurst.z < .6) for (int i = 0; i < 34; i++) { vec4 b = bit(i); if (b.w > 0.) open *= 1. - .8 * smoothstep(b.w + .5, b.w - .5, length(p - b.xy + to * b.z / rise)); }
  float lit = dot(n, uSun), wrap = max(0., (lit + .12) / 1.12);
  // How much sky there is: less in a hole.
  float sky = 1.;
  for (int k = 2; k < 7; k++) sky -= clamp((mean(p, float(k)) - z) / (e * exp2(float(k)) * 2.6), -.25, 1.) * .20;
  sky = clamp(sky, .25, 1.12);
  vec3 sun = vec3(1.22, .90, .580) * .84, blue = vec3(.200, .285, .450);
  vec3 snow = vec3(.945, .955, .965);
  vec3 back = vec3(.30, .255, .215) * (1. - min(sky, 1.)) * .55; // from the lit walls around it
  vec3 light = sun * open * wrap + blue * sky * (.82 + .18 * n.z) + back;
  // A few grains are mirrors.
  vec2 cell = floor(p / .22); float luck = hash(cell + 7.); vec2 o = hash2(cell + 3.);
  vec3 m = normalize(vec3((hash2(cell + 19.) - .5) * 1.5, 1.));
  float spark = step(.90, luck) * pow(max(0., dot(reflect(-uSun, m), vec3(0., 0., 1.))), 260.) * smoothstep(.085, .02, length(p - (cell + .25 + .5 * o) * .22));
  vec3 rgb = snow * light + spark * 5. * open;
  if (uBurst.z > 0. && uBurst.z < .6) {
    vec2 q = p - uBurst.xy - vec2(cos(uBurst.w), sin(uBurst.w)) * 60. * uBurst.z;
    rgb = mix(rgb, sun * .80 + blue, .8 * exp(-uBurst.z * 7.) * exp(-dot(q, q) / (70. + 1500. * uBurst.z)) * (.75 + .35 * bump(p, 5., 88.)));
    for (int i = 0; i < 34; i++) { vec4 b = bit(i); if (b.w > 0. && dot(p - b.xy, p - b.xy) < 16.) { vec4 l = lump(p, b.xy, b.w, sun, blue); rgb = mix(rgb, l.yzw, l.x); } }
  }
  for (int i = 0; i < 3; i++) { vec4 B = uBall[i]; if (B.w > 0.) { vec4 l = lump(p, B.xy, B.w * (1. + B.z / 900.), sun, blue); rgb = mix(rgb, l.yzw, l.x); } }
  color = vec4(pow(max(rgb, 0.), vec3(1. / 2.2)), 1.);
}`;

/** Whether somebody lay down here later: then the step is gone. */
const under = (x: number, y: number): boolean => ANGELS.some((a) => {
  const [s, c] = [Math.sin(a.turn * RAD), Math.cos(a.turn * RAD)];
  const [dx, dy] = [((x - a.x) * c + (y - a.y) * s) / a.big, (-(x - a.x) * s + (y - a.y) * c) / a.big];
  return (Math.abs(dx) < 24 && dy > -60 && dy < 62) || (Math.hypot(dx, dy - 20) < 70 && dy > -26);
});

/** Where everybody walked. Each step: where, which way, how long the boot is, how deep, left or right. */
function steps(): { boots: number[]; soles: number[]; count: number } {
  const boots: number[] = [];
  const soles: number[] = [];
  const step = (x: number, y: number, deg: number, long: number, deep: number, left: boolean) => {
    if (boots.length >= MOST * 4) return;
    if (long > 0 && under(x, y)) return;
    boots.push(x, y, deg * RAD, long);
    soles.push(deep, left ? -1 : 1, 0, 0);
  };
  /** `go`: how long a stride is, in boots. Walking is 1.4, running 2.6. */
  const walk = (x: number, y: number, deg: number, count: number, o: { long: number; deep: number; bend?: number; seed: number; go?: number }) => {
    const { long, deep, bend = 0, seed, go = 1.42 } = o;
    for (let i = 0; i < count; i += 1) {
      const left = i % 2 === 0;
      const side = (left ? 1 : -1) * long * (go > 2 ? 0.2 : 0.31);
      const a = deg * RAD;
      step(x - Math.sin(a) * side, y + Math.cos(a) * side, deg + (left ? 7 : -7) + (chance(seed + i) - 0.5) * 9, long, deep + (chance(seed + i + 50) - 0.5) * 0.8, left);
      x += Math.cos(a) * long * go;
      y += Math.sin(a) * long * go;
      deg += bend + (chance(seed + i + 90) - 0.5) * 6;
    }
  };
  ANGELS.forEach(({ x, y, big, turn, n }, i) => {
    const long = 17.5 * big;
    const [s, c] = [Math.sin(turn * RAD), Math.cos(turn * RAD)];
    const at = (dx: number, dy: number) => [x + (dx * c - dy * s) * big, y + (dx * s + dy * c) * big] as const;
    // Up again, both feet together, in the middle of the star. Then out between two others.
    step(...at(-5.4, -69), turn - 94, long, 4.2, true);
    step(...at(5.8, -70), turn - 84, long, 4.4, false);
    if (i === 1 || i === 4) return; // they went in somebody else's steps
    const way = turn + 90 - 36 + (chance(n + 5) - 0.5) * 6;
    walk(Math.cos(way * RAD) * 36, Math.sin(way * RAD) * 36, way, 7 + i, { long, deep: 3.6, bend: (chance(n + 9) - 0.5) * 9, seed: n * 13, go: 1.5 });
  });
  // All around it: after each other, and away from each other.
  walk(-330, 128, -12, 13, { long: 19.5, deep: 3.9, bend: 2.2, seed: 301, go: 2.5 });
  walk(-316, 44, -62, 9, { long: 16, deep: 3.5, bend: 7.5, seed: 331, go: 2.4 });
  walk(330, -20, 128, 9, { long: 18.5, deep: 3.8, bend: 6, seed: 401, go: 2.5 });
  walk(324, -128, 184, 12, { long: 17, deep: 3.6, bend: -3.5, seed: 431, go: 2.5 });
  walk(176, 178, 236, 5, { long: 20, deep: 3.9, bend: 11, seed: 461, go: 2.3 });
  walk(-250, -176, 62, 8, { long: 18, deep: 3.7, bend: 4, seed: 491, go: 2.4 });
  return { boots, soles, count: boots.length / 4 };
}

function depths(gl: GL, sheet: Film["sheet"], landed: number): Board {
  const { W, H, w, h } = FIELD;
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, t);
  const levels = Math.floor(Math.log2(Math.max(W, H))) + 1;
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.R32F, W, H);
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
  const frame = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("no picture of depths");
  const to: Board = { texture: t, frame, W, H };
  const { boots, soles, count } = steps();
  const fill = (v: number[], most = MOST) => [...v, ...Array.from({ length: most * 4 - v.length }, () => 0)];
  onto(gl, to, W, H);
  gl.disable(gl.BLEND);
  // In pieces: a graphics card that is busy for two seconds is taken for broken.
  gl.enable(gl.SCISSOR_TEST);
  const press = program(gl, WHOLE, DEPTHS).set({ uField: [w, h], uAngel: ANGELS.flatMap(({ x, y, big, turn }) => [x, y, big, turn * RAD]), uMore: ANGELS.flatMap(({ arms, legs, n }) => [arms, legs, n, n === 3 ? 1 : 0.25]), uBoot: fill(boots), uSole: fill(soles), uBoots: count, uHole: fill(LANDED.slice(0, landed).flatMap(([x, y, way, big]) => [x, y, way * RAD, big]), 8), uHoles: landed });
  for (let j = 0; j < 6; j += 1) for (let i = 0; i < 8; i += 1) {
    gl.scissor((i * W) / 8, (j * H) / 6, W / 8, H / 6);
    press.set({});
    sheet.all();
    gl.finish();
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.generateMipmap(gl.TEXTURE_2D);
  return to;
}

/** A snowball: when it is thrown, how long it is in the air, from where to where, how high it flies at most. */
interface Throw { at: number; long: number; from: readonly [number, number]; to: readonly [number, number]; high: number; big: number; lands?: boolean }

/** `x`, `y`: what is in the middle. `k`: pixels per centimetre, of 1920. Each of them can go from 0 to 1. `land`: when. */
export async function snow(film: Film, o: Record<string, number>): Promise<Scene> {
  const seconds = o.seconds ?? 7;
  const { gl, sheet, W, H } = film;
  const land = o.land ?? 2.94;
  const [before, after] = [depths(gl, sheet, LANDED.length - 1), depths(gl, sheet, LANDED.length)];
  const light = program(gl, WHOLE, LIGHT);
  const [high, from] = [(o.high ?? 35) * RAD, (o.from ?? 148) * RAD];
  const sun = [Math.cos(high) * Math.cos(from), Math.cos(high) * Math.sin(from), Math.sin(high)];
  const last = LANDED.at(-1)!;
  const throws: readonly Throw[] = [
    { at: 0.05, long: 0.95, from: [-165, -70], to: [190, 96], high: 60, big: 7 },
    { at: land - 0.85, long: 0.85, from: [330, 152], to: [last[0], last[1]], high: 88, big: 7.6, lands: true },
    { at: land + 1.5, long: 1.05, from: [-340, 60], to: [330, -170], high: 120, big: 7 },
  ];
  return {
    seconds,
    draw(t, jitter) {
      const u = ease(t / (o.stop ?? seconds));
      const k = Math.exp(lerp(Math.log(o.k0 ?? 3.62), Math.log(o.k1 ?? o.k0 ?? 3.62), u)) * (W / 1920);
      const balls = throws.flatMap(({ at, long, from: a, to: b, high: top, big }) => {
        const w = (t - at) / long;
        return w < 0 || w > 1 ? [0, 0, 0, 0] : [lerp(a[0], b[0], w), lerp(a[1], b[1], w), 4 * top * w * (1 - w) + lerp(90, 0, w), big];
      });
      light.set({ uDeep: (t < land ? before : after).texture, uField: [FIELD.w, FIELD.h], uLook: [lerp(o.x0 ?? 0, o.x1 ?? o.x0 ?? 0, u), lerp(o.y0 ?? 0, o.y1 ?? o.y0 ?? 0, u)], uRes: [W, H], uNudge: jitter, uSun: sun, uK: k, uTurn: lerp(o.a0 ?? 0, o.a1 ?? o.a0 ?? 0, u) * RAD, uTree: o.tree ?? 0.6, uBall: balls, uBurst: [last[0], last[1], Math.max(0, t - land), last[2] * RAD] });
      sheet.all();
    },
    look: (): Look => ({ vignette: 0.28, bloom: 0.10, grain: 0.014 }),
  };
}
