/**
 * Goes from the rail to the children's page, through the hole in the tag.
 * Its canvas lies over both pages, so it can stay while one takes the place
 * of the other. If anything it needs is missing, the link is just a link.
 */

import { expect } from "@/lib/client/door";
import type { HungDTO } from "@/lib/shared/contract";

import { GATE, moment, remains, SECONDS, type Hole, type View, type Way } from "./flight";
import { CARD, CLOTH, HolePainter, MOST, type Look, type Rgb } from "./paint";

export interface Coat {
  id: string;
  color: string;
  hung: HungDTO | null;
}

export interface Leaving {
  hole: Hole;
  /** The coat in front first, then the others as they hang. */
  coats: readonly Coat[];
  /** The colour both pages stand in front of. */
  wall: string;
  /** Moves the page we leave. null: it is out of sight. */
  look(views: { near: View; far: View } | null): void;
  /** Called once, when nothing of it can be seen any more. */
  go(): void;
  /** Where to, if `go` does not get there. */
  href: string;
}

interface Trip {
  way: Way;
  looks: Look[];
  leaving: Leaving;
  wall: Rgb;
  ratio: number;
  /** 0 to 1, and how fast: 1 is as planned. */
  t: number;
  speed: number;
  hurry: boolean;
  /** When the old page was out of sight. 0: it is not yet. */
  gone: number;
  page: HTMLElement | null;
  /** The next page has its pictures. */
  ready: boolean;
  bare: number;
  then: number;
  /** Slow steps in a row. */
  slow: number;
  off: AbortController;
}

/** Three steps in a row slower than this, and the picture gets coarser instead. */
const SLOW_MS = 45;
/** Nobody waits longer than this for the coats on the other side. */
const PICTURES_MS = 900;
/** And if the page itself does not come by then, the browser fetches it the old way. */
const LOST_MS = 8000;

const rgb = (hex: string): Rgb => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
};
const css = ({ x, y, s }: View) => `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${s.toFixed(5)})`;

/** Where a piece is cut from a coat, in centimetres: this far below the hook there is no neck any more. */
const PIECE = { top: 35, most: 40, least: 14 } as const;

function canvas2d(width: number, height: number, willReadFrequently = false): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const g = canvas.getContext("2d", { willReadFrequently })!;
  g.imageSmoothingQuality = "high";
  return g;
}

/** A piece from the middle of a coat, without neck, sleeves and hem, and its colour. */
async function clothOf({ hung, color }: Coat): Promise<{ picture: HTMLCanvasElement; tone: Rgb }> {
  const { pixels } = CLOTH;
  const piece = canvas2d(pixels, pixels);
  piece.fillStyle = color;
  piece.fillRect(0, 0, pixels, pixels);
  const answer = hung && (await fetch(hung.url));
  if (!answer?.ok) return { picture: piece.canvas, tone: rgb(color) };
  const photo = await createImageBitmap(await answer.blob());
  const { hook, ppcm } = hung!;
  const top = hook[1] + PIECE.top * ppcm;

  // A short jacket ends early. One pixel for every centimetre of its front, from the top down.
  const front = canvas2d(1, PIECE.most, true);
  front.drawImage(photo, hook[0] - 6 * ppcm, top, 12 * ppcm, PIECE.most * ppcm, 0, 0, 1, PIECE.most);
  const { data } = front.getImageData(0, 0, 1, PIECE.most);
  const end = Array.from({ length: PIECE.most }, (_, cm) => data[cm * 4 + 3]!).findIndex((there) => there < 250);
  const wide = Math.max(PIECE.least, end < 0 ? PIECE.most : end - 2) * ppcm;
  piece.drawImage(photo, hook[0] - wide / 2, top, wide, wide, 0, 0, pixels, pixels);
  photo.close();

  const all = canvas2d(1, 1, true);
  all.drawImage(piece.canvas, 0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = all.getImageData(0, 0, 1, 1).data;
  return { picture: piece.canvas, tone: [r / 255, g / 255, b / 255] };
}

const nap = () => new Promise<void>((resolve) => ("requestIdleCallback" in window ? requestIdleCallback(() => resolve(), { timeout: 400 }) : setTimeout(resolve, 60)));

/** The first picture is always slow. So it is made now, one pixel big, where nobody sees it. */
function warm(painter: HolePainter | null): HolePainter | null {
  const is = moment({ W: 1, H: 1, from: { x: 0, y: 0, k: 1, turn: 0, open: true }, cloths: 1 }, 0.05);
  painter?.draw(is, [CARD, { ...CARD, layer: 0 }, CARD], { ratio: 1, veil: 1, bare: 1, left: 1, wall: [0, 0, 0] });
  return painter;
}

class Passage {
  #making: Promise<HolePainter | null> | null = null;
  #painter: HolePainter | null = null;
  /** Coats whose cloth is on the graphics card, by what they look like. */
  readonly #cloths = new Map<string, Look>();
  #trip: Trip | null = null;

  /** While nobody is in a hurry: the shader, and a piece of cloth of every coat. */
  async prepare(coats: readonly Coat[]): Promise<void> {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (this.#painter && !this.#painter.ready) {
      // The graphics card forgot everything.
      this.#painter = this.#making = null;
      this.#cloths.clear();
    }
    this.#painter = await (this.#making ??= HolePainter.make().then(warm, () => null));
    for (const coat of coats.slice(0, CLOTH.layers)) {
      const key = keyOf(coat);
      if (!this.#painter || this.#cloths.has(key) || this.#cloths.size >= CLOTH.layers) continue;
      const layer = this.#cloths.size;
      this.#cloths.set(key, { layer, tone: rgb(coat.color) });
      const made = await clothOf(coat).catch(() => null);
      await nap();
      if (!made) this.#cloths.delete(key);
      else {
        this.#painter.cloth(layer, made.picture);
        this.#cloths.set(key, { layer, tone: made.tone });
      }
    }
  }

  /** false: go there the ordinary way. */
  through(leaving: Leaving): boolean {
    const painter = this.#painter;
    if (this.#trip) return true;
    if (!painter?.ready || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    const cloths = leaving.coats.map((coat) => this.#cloths.get(keyOf(coat))).filter((look) => look !== undefined).slice(0, MOST - 2);
    if (cloths.length === 0) return false;

    const { canvas } = painter;
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { position: "fixed", inset: "0", zIndex: "100", width: "100%", height: "100%", touchAction: "none" });
    document.body.append(canvas);
    const { clientWidth: W, clientHeight: H } = canvas;
    // Whatever shows next to a page that is still further away.
    document.documentElement.style.setProperty("--wall", leaving.wall);

    const off = new AbortController();
    const trip: Trip = {
      way: { W, H, from: leaving.hole, cloths: cloths.length },
      looks: [CARD, ...cloths, CARD],
      leaving, wall: rgb(leaving.wall), ratio: Math.min(1.5, window.devicePixelRatio || 1),
      t: 0, speed: 1, hurry: false, gone: 0, page: null, ready: false, bare: 1, then: performance.now(), slow: 0, off,
    };
    this.#trip = trip;
    resize(canvas, trip);
    expect((page) => this.#arrived(trip, page));
    for (const name of ["pointerdown", "keydown"] as const) window.addEventListener(name, () => (trip.hurry = true), { signal: off.signal });
    requestAnimationFrame(this.#tick);
    return true;
  }

  #arrived(trip: Trip, page: HTMLElement): void {
    if (this.#trip !== trip) return;
    trip.page = page;
    page.style.transformOrigin = "0 0";
    page.style.willChange = "transform";
    // What is fixed to the screen would move with it.
    page.dataset.landing = "";
    const pictures = [...page.querySelectorAll("img")].filter(({ loading }) => loading !== "lazy").map((one) => one.decode().catch(() => undefined));
    void Promise.race([Promise.all(pictures), new Promise((resolve) => setTimeout(resolve, PICTURES_MS))]).then(() => (trip.ready = true));
  }

  readonly #tick = (now: number) => {
    const trip = this.#trip;
    if (!trip) return;
    // A page that takes a moment to appear makes the way longer, not the steps bigger.
    const took = Math.max(0, now - trip.then);
    const dt = Math.min(1 / 24, took / 1000);
    trip.then = now;
    trip.slow = took > SLOW_MS ? trip.slow + 1 : 0;
    if (trip.slow === 3 && trip.ratio > 0.3 && this.#painter) {
      trip.slow = 0;
      trip.ratio *= 0.6;
      resize(this.#painter.canvas, trip);
    }
    const gate = trip.ready ? 1 : GATE;
    const wish = (trip.hurry ? 2.5 : 1) * (trip.ready ? 1 : Math.min(1, Math.max(0, (GATE - trip.t) / 0.14)));
    trip.speed += (wish - trip.speed) * Math.min(1, dt * 10);
    trip.t = Math.min(gate, trip.t + (dt * trip.speed) / SECONDS);
    if (trip.ready) trip.bare = Math.max(0, trip.bare - dt / 0.16);

    const is = moment(trip.way, trip.t);
    if (!trip.gone) {
      if (is.near) trip.leaving.look({ near: is.near, far: is.far });
      else {
        trip.gone = now;
        trip.leaving.look(null);
        trip.leaving.go();
      }
    }
    if (trip.page) trip.page.style.transform = css(is.next);
    else if (trip.gone && now - trip.gone > LOST_MS) {
      trip.gone = Infinity;
      window.location.assign(trip.leaving.href);
    }
    this.#painter?.draw(is, trip.looks, { ratio: trip.ratio, veil: Math.min(1, trip.t / 0.07), bare: trip.bare, left: remains(trip.t), wall: trip.wall });
    if (trip.t >= 1 && trip.bare === 0) this.#over(trip);
    else requestAnimationFrame(this.#tick);
  };

  #over(trip: Trip): void {
    this.#trip = null;
    expect(null);
    trip.off.abort();
    if (trip.page) {
      for (const name of ["transform", "transform-origin", "will-change"]) trip.page.style.removeProperty(name);
      delete trip.page.dataset.landing;
    }
    document.documentElement.style.removeProperty("--wall");
    const canvas = this.#painter?.canvas;
    canvas?.remove();
    if (canvas) canvas.width = canvas.height = 1;
  }
}

function resize(canvas: HTMLCanvasElement, { way: { W, H }, ratio }: Trip): void {
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
}

const keyOf = ({ id, hung }: Coat) => `${id} ${hung?.url ?? ""}`;

export const passage = new Passage();
