/**
 * Runs the rail: measures the screen, listens to fingers, mouse and wheel,
 * moves what has to move, and sleeps as soon as nothing does. It knows
 * nothing about coats beyond their pictures. What a coat asks for, whose it is
 * and what may be sent where is decided elsewhere.
 */

import { MIDDLE } from "@/lib/tag/distance";
import { TAG } from "@/lib/tag/shape";

import type { Hole, View } from "../../passage/flight";
import { RackPainter, type RailCoat } from "./draw";
import { clamp, layout, LOOK_SECONDS, RackModel, type Layout, type Place } from "./model";

export type RoomView = "rail" | "how" | "tag" | "photo";
/** With these the tag is held close, and there are words beside it. */
const CLOSE: ReadonlySet<RoomView> = new Set(["how", "tag"]);

export interface RoomParts {
  /** Gets the sizes everything else is laid out with, and the fingers. */
  root: HTMLElement;
  /** The first screen of the page. */
  set: HTMLElement;
  /** The wall and the person. */
  far: HTMLElement;
  tag: HTMLElement;
  mittens: readonly HTMLElement[];
  rack: HTMLCanvasElement;
}

export interface RoomEvents {
  /** Now, while a coat covers it: the person and the tag of this place. */
  show(at: number): void;
  /** Now: the words of this place. */
  word(at: number): void;
  /** This device cannot draw the rail. */
  flat(): void;
  /** The way back from the hole to the room is over, or there was none. */
  opened(): void;
}

interface Hand {
  id: number;
  x: number;
  y: number;
  moving: boolean;
  trail: Array<{ x: number; t: number }>;
  /** The way of a swipe that nothing followed. */
  late?: 1 | -1 | 0;
}

const STEP = 1 / 240;
/** Pixels a finger may wander before it is a push. */
const SLACK = 7;
const ZOOM_SECONDS = 0.72;
/** Longer than this and nobody waits for the way in. */
const PATIENCE_MS = 1600;
/** A page this much taller than the window is not there to be read on: its longest name has one more line. */
const HARDLY = 24;

export class Room {
  readonly #parts: RoomParts;
  readonly #events: RoomEvents;
  readonly #aspect: number;
  readonly #off = new AbortController();
  readonly #model: RackModel;
  #painter: RackPainter | null;
  #coats: readonly RailCoat[] = [];
  #view: RoomView = "rail";
  #tagged = false;
  #calm: boolean;
  #frame = 0;
  #last = 0;
  #left = 0;
  #unit = 0;
  #hand: Hand | null = null;
  #dragged = false;
  #under = -1;
  #wheel = { sum: 0, at: 0, pushed: -Infinity };
  #ratio = 1;
  /** How far down there are coats to be seen. */
  #depth = 0;
  #slow = 0;
  #opening = false;
  /** Without motion nothing counts the seconds without the tag. */
  #untilTag: ReturnType<typeof setTimeout> | undefined;

  constructor(parts: RoomParts, events: RoomEvents, { places, coats, at, aspect, view, opening }: { places: Place[]; coats: readonly RailCoat[]; at: number; aspect: number; view: RoomView; opening: boolean }) {
    this.#parts = parts;
    this.#events = events;
    this.#aspect = aspect;
    this.#view = view;
    this.#coats = coats;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.#calm = calm.matches;
    this.#model = new RackModel(this.#layout(), places, at, events);
    // Whoever comes for what is open finds it open.
    this.#model.look(CLOSE.has(view) ? 1 : 0, 0);
    this.#model.makeRoom(view === "rail" ? 0 : 1, 0);
    this.#model.rest(at);
    this.#painter = RackPainter.on(parts.rack);
    if (!this.#painter) events.flat();
    this.#measure();

    const { signal } = this.#off;
    const { root, rack, tag } = parts;
    calm.addEventListener("change", () => ((this.#calm = calm.matches), this.#stopIfCalm()), { signal });
    root.addEventListener("pointerdown", this.#down, { signal });
    root.addEventListener("pointermove", this.#move, { signal });
    root.addEventListener("pointerup", this.#up, { signal });
    root.addEventListener("pointercancel", this.#up, { signal });
    root.addEventListener("pointerleave", () => this.#hover(-1), { signal });
    root.addEventListener("click", this.#click, { signal, capture: true });
    root.addEventListener("wheel", this.#roll, { signal, passive: false });
    tag.addEventListener("pointerenter", () => this.#brush(), { signal });
    window.addEventListener("keydown", ({ key }) => {
      if (this.#model.skip()) this.#wake();
      // Whoever goes on with the keyboard finds the tag where it belongs, and now.
      if (key === "Tab" && this.#view === "rail") this.#bring();
    }, { signal });
    window.addEventListener("scroll", () => this.#reach() && this.#paint(), { signal, passive: true });
    rack.addEventListener("webglcontextlost", (event) => event.preventDefault(), { signal });
    rack.addEventListener("webglcontextrestored", () => ((this.#painter = RackPainter.on(rack)), this.#measure(), void this.#load()), { signal });
    const watch = new ResizeObserver(() => this.#measure());
    watch.observe(parts.set);
    signal.addEventListener("abort", () => watch.disconnect());

    void this.#start(opening && !this.#calm);
  }

  /* --------------------------------------- from the page --------------------------------------- */

  /** Other coats, or other pictures. true: nothing will pass by, so the picture may change right away. */
  set(places: Place[], coats: readonly RailCoat[], at: number): boolean {
    this.#coats = coats;
    void this.#load();
    let now = this.#model.update(places, at);
    if (this.#calm && !now) {
      this.#model.rest(at);
      now = true;
    }
    this.#wake();
    return now;
  }

  tagged(on: boolean): void {
    this.#tagged = on;
    this.#wake();
  }

  view(name: RoomView): void {
    if (name === this.#view) return;
    this.#view = name;
    if (name !== "rail") this.#bring();
    const seconds = this.#calm ? 0 : ZOOM_SECONDS;
    this.#model.look(CLOSE.has(name) ? 1 : 0, seconds);
    this.#model.makeRoom(name === "rail" ? 0 : 1, seconds);
    if (this.#calm) this.#model.arrive();
    this.#wake();
  }

  /** `least`: 1 ends at the first coat, 0 at the empty hanger before it. */
  slide(by: 1 | -1, least = 0): void {
    const { k, last } = this.#model;
    if (this.#calm) return this.slideTo(Math.max(least, k + by));
    if ((by > 0 && k === last) || (by < 0 && k === 0)) this.#model.touch(k, by * 0.9);
    this.#model.go(by, least);
    this.#wake();
  }

  /** Somebody pressed something about this coat, so it stays, also when the rail was still rolling on to another one. */
  stay(at: number): void {
    if (this.#calm) return;
    this.#model.goTo(at);
    this.#wake();
  }

  slideTo(at: number): void {
    const model = this.#model;
    if (this.#calm) {
      const to = clamp(at, 0, model.last);
      model.rest(to);
      this.#events.show(to);
      this.#events.word(to);
    } else model.goTo(at);
    this.#wake();
  }

  /** Where the place for the hole in the tag is on the screen. null: no tag hangs there. */
  hole(open: boolean): Hole | null {
    const { L, tag, tagIn } = this.#model;
    if (!this.#tagged || tagIn > 0) return null;
    const { left, top } = this.#parts.set.getBoundingClientRect();
    const { p1, p2 } = tag;
    const turn = Math.atan2(-(p2.x - p1.x), p2.y - p1.y);
    const down = (TAG.coat.y + MIDDLE - TAG.eyelet.y) * L.k;
    return { x: left + p1.x - Math.sin(turn) * down, y: top + p1.y + Math.cos(turn) * down, k: L.k, turn, open };
  }

  /** On the way out everything stands still, and the camera goes where it is told. null: nothing of the room can be seen. */
  leave(views: { near: View; far: View } | null): void {
    const { root, set } = this.#parts;
    if (!views) {
      root.style.visibility = "hidden";
      return;
    }
    root.dataset.leaving = "";
    const { left, top } = set.getBoundingClientRect();
    const from = ({ x, y, s }: View) => ({ x: x + (s - 1) * left, y: y + (s - 1) * top, s });
    this.#model.held = { near: from(views.near), far: from(views.far) };
    cancelAnimationFrame(this.#frame);
    this.#frame = -1;
    this.#paint();
  }

  /** The tag aside, to see the whole coat. Again, and it is back before its time. */
  #lift(): void {
    const model = this.#model;
    clearTimeout(this.#untilTag);
    if (!this.#calm) model.lift();
    else if (!model.bring()) {
      model.tagIn = LOOK_SECONDS;
      this.#untilTag = setTimeout(() => this.#bring(), LOOK_SECONDS * 1000);
    }
    this.#wake();
  }

  #bring(): void {
    clearTimeout(this.#untilTag);
    if (this.#model.bring()) this.#paint();
  }

  close(): void {
    this.#off.abort();
    clearTimeout(this.#untilTag);
    cancelAnimationFrame(this.#frame);
    this.#frame = -1;
    const painter = this.#painter;
    setTimeout(() => painter?.leave(), 0);
  }

  /* ----------------------------------------- beginning ----------------------------------------- */

  async #start(opening: boolean): Promise<void> {
    const { root, set, far } = this.#parts;
    const person = far.querySelector<HTMLImageElement>("img[data-on]");
    void this.#load();
    // The way in shows a person and a tag. The coats have until its end.
    const late = Symbol("late");
    const first = await Promise.race([person?.decode().catch(() => late), new Promise((resolve) => setTimeout(() => resolve(late), PATIENCE_MS))]);
    if (this.#off.signal.aborted) return;
    set.dataset.ready = "";
    if (opening && first !== late) {
      this.#model.open(CLOSE.has(this.#view) ? 1 : 0);
      this.#opening = true;
      root.dataset.opening = "";
    } else this.#events.opened();
    this.#wake();
  }

  #loading: Promise<void> | null = null;
  #again = false;

  /** Steel, wood and yarn, then the coats, nearest first. */
  #load(): Promise<void> {
    this.#again = true;
    this.#loading ??= (async () => {
      let ready: RackPainter | null = null;
      while (this.#again && this.#painter && !this.#off.signal.aborted) {
        // A device that took its drawing board away gives a new one back, and that one is empty.
        const painter = this.#painter;
        try {
          if (painter !== ready) await painter.props();
          ready = painter;
        } catch {
          if (this.#painter !== painter) continue;
          // A driver that cannot take our shaders. The page works without the rail.
          this.#painter = null;
          this.#events.flat();
          break;
        }
        if (this.#painter !== painter) continue;
        this.#again = false;
        const { k, places } = this.#model;
        const place = new Map(places.map((one, i) => [one.id, i]));
        const near = this.#coats
          .map((coat) => ({ coat, r: Math.abs((place.get(coat.id) ?? 99) - k) }))
          .filter(({ r }) => r <= 9)
          .sort((a, b) => a.r - b.r);
        painter.keepOnly(new Set(near.map(({ coat }) => coat.id)));
        await Promise.all(near.map(({ coat }) => painter.coat(coat).then(() => this.#wake())));
      }
      this.#loading = null;
    })();
    return this.#loading;
  }

  #layout(): Layout {
    const { root, set } = this.#parts;
    const said = getComputedStyle(root);
    const upright = said.getPropertyValue("--upright").trim() === "1";
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    // "3.75rem" or "0px".
    const bar = said.getPropertyValue("--bar").trim();
    return layout(Math.max(1, set.clientWidth), Math.max(1, set.clientHeight), this.#aspect, { upright, rem, bar: (parseFloat(bar) || 0) * (bar.endsWith("rem") ? rem : 1) });
  }

  #measure(): void {
    const now = this.#layout();
    const was = this.#model.L;
    if (now.W !== was.W || now.H !== was.H || now.wide !== was.wide) this.#model.resize(now);
    this.#ratio = Math.min(2, window.devicePixelRatio || 1);
    const { S, railY, picture, personX, bankL, mm, k, tagAt, tagTop } = this.#model.L;
    const { style } = this.#parts.root;
    const px = (name: string, value: number) => style.setProperty(name, `${value.toFixed(2)}px`);
    px("--s", S);
    px("--rail", railY);
    px("--person", personX);
    px("--bank-l", bankL);
    px("--pic-y", picture.y);
    px("--pic-h", picture.h);
    px("--mm", mm);
    px("--k", k);
    px("--tag-y", tagAt.y);
    px("--tag-end", this.#model.waitingTag.y + TAG.height * k);
    style.setProperty("--yarn", `${((tagTop - railY) / k + TAG.eyelet.y).toFixed(1)}`);
    this.#depth = 0;
    this.#reach();
    this.#paint();
  }

  /** Where the words go on below the first screen, the coats do too. Nobody cuts a coat off in a straight line. */
  #reach(): boolean {
    const { root } = this.#parts;
    const { W, H, wide } = this.#model.L;
    // Down to the menu of a phone. No coat hangs lower than twice the screen, however long the words are.
    const depth = clamp(root.clientHeight - parseFloat(getComputedStyle(root).paddingBottom), H, 2 * H);
    if (depth === this.#depth) return false;
    this.#depth = depth;
    root.style.setProperty("--down", `${depth.toFixed(2)}px`);
    // On a phone the picture always ends above the words, and so it does here.
    root.toggleAttribute("data-long", wide && depth > H + HARDLY);
    this.#painter?.resize(W, depth, this.#ratio);
    return true;
  }

  /* ------------------------------------------ a frame ------------------------------------------ */

  #wake(): void {
    if (this.#frame !== 0) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#tick);
  }

  readonly #tick = (now: number) => {
    this.#frame = 0;
    const model = this.#model;
    const passed = (now - this.#last) / 1000;
    this.#last = now;
    if (!this.#calm) {
      this.#left += clamp(passed, 0, 0.05);
      while (this.#left >= STEP) {
        this.#left -= STEP;
        model.step(STEP);
      }
      this.#keepUp(passed);
    }
    this.#paint();
    if (this.#opening && !model.opening) {
      this.#opening = false;
      delete this.#parts.root.dataset.opening;
      this.#events.opened();
    }
    if (!this.#calm && !model.asleep) {
      this.#frame = requestAnimationFrame(this.#tick);
    }
  };

  /** A device that cannot keep up gets fewer pixels, not fewer frames. */
  #keepUp(passed: number): void {
    if (!this.#model.fly || passed > 0.2) return;
    this.#slow = passed > 0.024 ? this.#slow + 1 : Math.max(0, this.#slow - 0.5);
    if (this.#slow < 8 || this.#ratio <= 1) return;
    this.#slow = 0;
    this.#ratio = Math.max(1, this.#ratio * 0.72);
    this.#painter?.resize(this.#model.L.W, this.#depth, this.#ratio);
  }

  #stopIfCalm(): void {
    if (this.#calm) this.#model.arrive();
    this.#wake();
  }

  #paint(): void {
    const model = this.#model;
    const { root, far, tag, mittens } = this.#parts;
    const { L, zoom } = model;
    // A coat that comes by is nearer than the name on the rail.
    if ((model.fly !== null) !== (root.dataset.flying !== undefined)) {
      if (model.fly) root.dataset.flying = "";
      else delete root.dataset.flying;
    }
    const camera = model.camera();
    const move = ({ x, y, s }: { x: number; y: number; s: number }) => `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${s.toFixed(4)})`;
    far.style.transform = move(camera.far);

    const on = this.#tagged && model.tagIn === 0;
    // While it is open the keyboard is on it. For the moment that it is gone it only cannot be seen.
    const kept = on || (this.#tagged && CLOSE.has(this.#view));
    tag.style.visibility = kept ? "visible" : "hidden";
    tag.style.opacity = !on ? "0" : model.tagSeen < 1 ? model.tagSeen.toFixed(3) : "";
    // Tied to a coat that is still on its hanger, it hangs in front of that coat.
    const over = on && !model.fly && Boolean(model.hang[model.k]?.cloth);
    if (over !== (tag.dataset.over !== undefined)) {
      if (over) tag.dataset.over = "";
      else delete tag.dataset.over;
    }
    if (on) {
      // Drawn at the size it will be read at, as soon as it moves towards us.
      const unit = zoom > 0.002 ? L.mm : L.k;
      if (unit !== this.#unit) {
        this.#unit = unit;
        root.style.setProperty("--u", `${unit.toFixed(3)}px`);
      }
      const { p1, p2, tw } = model.tag;
      const { near } = camera;
      const calm = 1 - 0.8 * clamp(zoom);
      const tilt = Math.atan2(-(p2.x - p1.x), p2.y - p1.y) * calm;
      tag.style.transform = `${move({ x: near.x + near.s * p1.x, y: near.y + near.s * p1.y, s: (near.s * L.k) / unit })} perspective(${(unit * 700).toFixed(0)}px) rotate(${tilt.toFixed(4)}rad) rotateY(${(tw * calm).toFixed(4)}rad)`;
      mittens.forEach((mitten, i) => {
        mitten.style.transform = `rotate(${(model.tag.mittens[i]?.a ?? 0).toFixed(4)}rad)`;
      });
    }
    this.#painter?.draw(model, on);
  }

  /* ------------------------------------- fingers, mouse, wheel ------------------------------------ */

  readonly #down = (event: PointerEvent) => {
    if (this.#model.skip()) this.#wake();
    this.#dragged = false;
    if (event.button !== 0 || !event.isPrimary || this.#view !== "rail") return;
    const target = event.target as Element;
    // With a mouse, words are for selecting.
    if (target.closest("input, a") || (event.pointerType === "mouse" && target.closest("[data-words]"))) return;
    this.#hand = { id: event.pointerId, x: event.clientX, y: event.clientY, moving: false, trail: [{ x: event.clientX, t: event.timeStamp }] };
  };

  readonly #move = (event: PointerEvent) => {
    const hand = this.#hand;
    if (!hand || hand.id !== event.pointerId) {
      if (event.pointerType === "mouse") this.#hover(this.#hangerAt(event));
      return;
    }
    const { clientX: x, clientY: y } = event;
    if (!hand.moving) {
      if (Math.hypot(x - hand.x, y - hand.y) < SLACK) return;
      if (Math.abs(y - hand.y) > Math.abs(x - hand.x)) {
        this.#hand = null;
        return;
      }
      hand.moving = true;
      // Only the slack is not part of the pull. A page that was busy gets a whole flick as one step.
      hand.x += clamp(x - hand.x, -SLACK, SLACK);
      this.#dragged = true;
      this.#hover(-1);
      this.#parts.root.setPointerCapture(event.pointerId);
      this.#parts.root.dataset.held = "";
    }
    const steps = event.getCoalescedEvents?.() ?? [];
    for (const one of steps.length > 0 ? steps : [event]) hand.trail.push({ x: one.clientX, t: one.timeStamp });
    hand.trail.splice(0, hand.trail.length - 24);
    const pull = x - hand.x;
    const d = pull < 0 ? 1 : -1;
    const { k, last, mode } = this.#model;
    // Nothing follows the finger while a coat is still on its way, or without motion. The swipe counts when it is let go.
    hand.late = this.#calm || mode === "fly" ? d : 0;
    if (hand.late) return;
    // Nothing more on that side: whatever hangs in front only swings.
    if ((d > 0 && k === last) || (d < 0 && k === 0)) this.#model.touch(k, (pull / this.#model.L.W) * 0.06);
    this.#model.pull(d, Math.abs(pull));
    this.#wake();
  };

  readonly #up = (event: PointerEvent) => {
    const hand = this.#hand;
    if (!hand || hand.id !== event.pointerId) return;
    this.#hand = null;
    delete this.#parts.root.dataset.held;
    if (!hand.moving) return;
    const newest = hand.trail.at(-1)!;
    const recent = hand.trail.find(({ t }) => event.timeStamp - t < 90) ?? newest;
    const since = recent === newest ? (hand.trail.at(-2) ?? newest) : recent;
    const speed = newest.t > since.t && event.timeStamp - newest.t < 70 ? ((newest.x - since.x) / (newest.t - since.t)) * 1000 : 0;
    if (hand.late) {
      if (event.type !== "pointercancel" && (-speed * hand.late > 260 || (hand.x - newest.x) * hand.late > this.#model.L.W * 0.15)) this.slide(hand.late);
      return;
    }
    this.#model.release(event.type === "pointercancel" ? 0 : -speed * this.#model.direction);
    this.#wake();
  };

  readonly #click = (event: MouseEvent) => {
    // A click of the keyboard has no finger in it, whatever was slid before.
    const slid = this.#dragged && event.detail !== 0;
    this.#dragged = false;
    if (slid) {
      // It was a slide that happened to end on something.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Closed by the first half of a double press: the second was not meant for the coat behind it.
    if (this.#view !== "rail" || this.#parts.root.hasAttribute("data-fresh") || (event.target as Element).closest("button, a, input, [data-words]")) return;
    const at = this.#hangerAt(event);
    if (at >= 0) this.slideTo(at);
    // The second click of a double one would bring it back at once.
    else if (event.detail < 2 && this.#onCoat(event)) this.#lift();
  };

  readonly #roll = (event: WheelEvent) => {
    // With the control key it makes the page bigger.
    if (this.#view !== "rail" || event.ctrlKey) return;
    const across = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    // Up and down is for reading on. Where there is nothing to read on, it pushes the coats too.
    const { scrollHeight, clientHeight } = document.documentElement;
    if (!across && scrollHeight > clientHeight + HARDLY) return;
    event.preventDefault();
    const by = across ? event.deltaX : event.deltaY;
    const wheel = this.#wheel;
    if (event.timeStamp - wheel.at > 160) Object.assign(wheel, { sum: 0, pushed: -Infinity });
    wheel.at = event.timeStamp;
    wheel.sum += by;
    // A swipe that runs out is one push. A wheel with notches pushes for as long as it is turned.
    const wait = Math.abs(by) >= 80 ? 260 : Infinity;
    if (Math.abs(wheel.sum) < 44 || event.timeStamp - wheel.pushed < wait) return;
    Object.assign(wheel, { sum: 0, pushed: event.timeStamp });
    this.slide(by > 0 ? 1 : -1);
  };

  /** Which coat of the two banks is here. The one nearer to the opening hangs in front of the others. */
  #hangerAt({ clientX, clientY }: { clientX: number; clientY: number }): number {
    const model = this.#model;
    if (this.#view !== "rail" || model.fly) return -1;
    const { left, top } = this.#parts.set.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top];
    if (y < model.L.railY || y > model.L.railY + 100 * model.L.S) return -1;
    const { S, cx } = model.L;
    let found = -1;
    for (const side of [-1, 1]) {
      if (Math.sign(x - cx) !== side) continue;
      for (let i = model.k + side; i >= 0 && i <= model.last; i += side) {
        const h = model.hang[i]!;
        const inner = model.px(h.x, -28) - side * 4 * S;
        if ((x - inner) * side < 0) break;
        found = i;
        const next = model.hang[i + side];
        if (next && (x - (model.px(next.x, -28) - side * 4 * S)) * side < 0) break;
      }
    }
    return found;
  }

  /** On the coat that is being worn, behind the tag. */
  #onCoat({ clientX, clientY }: { clientX: number; clientY: number }): boolean {
    const { fly, worn, L: { picture, personX } } = this.#model;
    if (!this.#tagged || !worn || fly) return false;
    const { left, top } = this.#parts.set.getBoundingClientRect();
    const down = (clientY - top - picture.y) / picture.h;
    return Math.abs(clientX - left - personX) < picture.h * 0.24 && down > 0.12 && down < 1;
  }

  /** A tag that somebody goes over with the mouse moves a little: it can be taken hold of. */
  #brush(): void {
    if (this.#calm || this.#view !== "rail" || this.#model.fly) return;
    this.#model.tag.p2.vx += 120;
    this.#wake();
  }

  #hover(at: number): void {
    if (at === this.#under) return;
    this.#under = at;
    this.#parts.root.style.cursor = at >= 0 ? "pointer" : "";
    if (at < 0 || this.#calm) return;
    // It leans towards the opening, as if a finger was on it.
    this.#model.touch(at, at > this.#model.k ? 0.42 : -0.42);
    this.#wake();
  }
}
