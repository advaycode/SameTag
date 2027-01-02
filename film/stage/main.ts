/**
 * The film's own stage. It is asked for one frame after the other, in any
 * order, and always answers with the same picture. Each frame is several
 * moments laid over each other, as long as a shutter is open.
 */
import { Sheet, WHOLE, board, onto, program, type Board, type GL } from "./gl";
import { hole, holeMoves } from "./hole";
import { hooks } from "./hooks";
import { photos, worn } from "./photos";
import { railScenes } from "./rail";
import { snow } from "./snow";

export interface Film {
  gl: GL;
  sheet: Sheet;
  W: number;
  H: number;
  fonts: Promise<void>;
}

export interface Look {
  bloom?: number;
  vignette?: number;
  grain?: number;
  /** Everything times this. 0 is black. */
  exposure?: number;
  /** How much colour is left. */
  colour?: number;
}

export interface Scene {
  seconds: number;
  draw(t: number, jitter: [number, number]): void;
  look?: (t: number) => Look;
  /** Times as many moments as usual. */
  moments?: (t: number) => number;
}

type Making = (film: Film, options: Record<string, number>) => Promise<Scene>;

const SCENES: Record<string, Making> = {
  "hole-first": (film, o) => hole(film, holeMoves.first(o.seconds ?? 4, { x: o.x ?? 90, y: o.y ?? 136, k: o.k ?? 3.5 })),
  "hole-both": (film, o) => hole(film, holeMoves.both(o.seconds ?? 13, o.meet ?? 5.4)),
  "hole-last": (film, o) => hole(film, holeMoves.last(o.seconds ?? 7, o.from ?? 1.9, o.long ?? 1.15)),
  hooks,
  photos,
  snow,
  worn,
  ...railScenes,
};

const ADD = `#version 300 es
precision highp float; in vec2 vUv; out vec4 color; uniform sampler2D uTex; uniform float uShare;
void main() { color = vec4(pow(max(texture(uTex, vUv).rgb, 0.), vec3(2.2)) * uShare, uShare); }`;

const SMALL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 color; uniform sampler2D uTex; uniform vec2 uStep; uniform float uFirst;
void main() {
  vec3 c = vec3(0.); float w = 0.;
  for (int i = -6; i <= 6; i++) { float k = exp(-float(i * i) / 14.); c += texture(uTex, vUv + uStep * float(i)).rgb * k; w += k; }
  c /= w;
  if (uFirst > .5) { float l = dot(c, vec3(.2126, .7152, .0722)); c *= smoothstep(.22, 1.1, l); }
  color = vec4(c, 1.);
}`;

const LAST = `#version 300 es
precision highp float; in vec2 vUv; out vec4 color;
uniform sampler2D uTex, uNear, uFar; uniform vec2 uRes; uniform float uBloom, uVignette, uGrain, uExposure, uColour, uSeed;
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  c += (texture(uNear, vUv).rgb * .55 + texture(uFar, vUv).rgb * .75) * uBloom;
  vec2 q = (vUv - .5) * vec2(uRes.x / uRes.y, 1.);
  c *= mix(1., smoothstep(1.25, .32, length(q)), uVignette);
  c *= uExposure;
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, uColour);
  // A soft shoulder: nothing burns out hard.
  c = mix(c, 1. - exp(-(c - .7) / .3) * .3, step(.7, c));
  c = pow(max(c, 0.), vec3(1. / 2.2));
  vec2 g = floor(gl_FragCoord.xy * 1080. / uRes.y);
  float n = hash(vec3(g, uSeed)) + hash(vec3(g + 71., uSeed + 3.)) - 1.;
  c += n * uGrain * (1. - .55 * smoothstep(.1, .95, dot(c, vec3(.3333))));
  color = vec4(c, 1.);
}`;

/** Where in its own pixel each moment looks: evenly spread, so that edges are smooth. */
const spread = (i: number): [number, number] => {
  const f = (v: number) => v - Math.floor(v);
  return [f(0.5 + i * 0.7548776662466927) - 0.5, f(0.5 + i * 0.5698402909980532) - 0.5];
};

class Stage {
  readonly gl: GL;
  readonly film: Film;
  readonly #one: Board;
  readonly #sum: Board;
  readonly #near: [Board, Board];
  readonly #far: [Board, Board];
  readonly #multi: { frame: WebGLFramebuffer };
  readonly #add;
  readonly #small;
  readonly #last;
  scene: Scene | null = null;

  constructor(canvas: HTMLCanvasElement, W: number, H: number) {
    canvas.width = W;
    canvas.height = H;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("no WebGL2");
    if (!gl.getExtension("EXT_color_buffer_float") || !gl.getExtension("OES_texture_float_linear")) throw new Error("no float boards");
    this.gl = gl;
    this.film = { gl, sheet: new Sheet(gl), W, H, fonts: fonts() };
    this.#one = board(gl, W, H);
    this.#sum = board(gl, W, H);
    this.#near = [board(gl, W >> 2, H >> 2), board(gl, W >> 2, H >> 2)];
    this.#far = [board(gl, W >> 4, H >> 4), board(gl, W >> 4, H >> 4)];
    const frame = gl.createFramebuffer()!;
    const paint = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, paint);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA16F, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, paint);
    this.#multi = { frame };
    this.#add = program(gl, WHOLE, ADD);
    this.#small = program(gl, WHOLE, SMALL);
    this.#last = program(gl, WHOLE, LAST);
  }

  async open(name: string, options: Record<string, number> = {}): Promise<number> {
    const make = SCENES[name];
    if (!make) throw new Error(`no scene ${name}`);
    this.scene = await make(this.film, options);
    return this.scene.seconds;
  }

  /** `open`: how much of the time between two frames the shutter is open. */
  frame(t: number, { fps = 30, moments: usual = 8, open = 0.5 }: { fps?: number; moments?: number; open?: number } = {}): void {
    const { gl, film } = this;
    const { W, H, sheet } = film;
    const scene = this.scene!;
    const moments = Math.round(usual * (scene.moments?.(t) ?? 1));
    onto(gl, this.#sum, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (let i = 0; i < moments; i += 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.#multi.frame);
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const at = t + ((i + 0.5) / moments - 0.5) * (open / fps);
      scene.draw(Math.max(0, at), spread(i));
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.#multi.frame);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.#one.frame);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      onto(gl, this.#sum, W, H);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.#add.set({ uTex: this.#one.texture, uShare: 1 / moments });
      sheet.all();
    }
    gl.disable(gl.BLEND);
    const blur = (from: Board, [a, b]: [Board, Board], first: number, wide: number) => {
      onto(gl, a, a.W, a.H);
      this.#small.set({ uTex: from.texture, uStep: [wide / a.W, 0], uFirst: first });
      sheet.all();
      onto(gl, b, b.W, b.H);
      this.#small.set({ uTex: a.texture, uStep: [0, wide / b.H], uFirst: 0 });
      sheet.all();
    };
    blur(this.#sum, this.#near, 1, 1);
    blur(this.#near[1], this.#far, 0, 1.1);
    const look = { bloom: 0.35, vignette: 0.55, grain: 0.022, exposure: 1, colour: 1, ...scene.look?.(t) };
    onto(gl, null, W, H);
    this.#last.set({ uTex: this.#sum.texture, uNear: this.#near[1].texture, uFar: this.#far[1].texture, uRes: [W, H], uBloom: look.bloom, uVignette: look.vignette, uGrain: look.grain, uExposure: look.exposure, uColour: look.colour, uSeed: Math.round(t * 60) % 997 });
    sheet.all();
  }

  /** The picture as bytes, upside down, straight to the one who asked for it. */
  async send(to: string): Promise<void> {
    const { gl, film } = this;
    const bytes = new Uint8Array(film.W * film.H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, film.W, film.H, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    if (gl.isContextLost()) throw new Error("the graphics card forgot everything");
    // A computer that dozes off has no network for a moment.
    for (let tries = 0; ; tries += 1) {
      const answer = await fetch(to, { method: "POST", body: bytes }).catch(() => null);
      if (answer?.ok) return;
      if (tries > 60) throw new Error(`nobody takes the picture: ${answer?.status}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  gpu(): string {
    const info = this.gl.getExtension("WEBGL_debug_renderer_info");
    return info ? String(this.gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "?";
  }
}

async function fonts(): Promise<void> {
  // A canvas knows only a few names for the width of letters. The tag in the app has 108 and 116%, so each is a face of its own.
  const faces = [["Archivo", "62% 125%"], ["Archivo 108", "108%"], ["Archivo 116", "116%"]].map(([name, stretch]) => new FontFace(name!, "url(/font.woff2)", { weight: "100 900", stretch: stretch! }));
  for (const face of await Promise.all(faces.map((one) => one.load()))) document.fonts.add(face);
}

declare global {
  interface Window {
    Stage: typeof Stage;
    stage: Stage;
  }
}
window.Stage = Stage;
