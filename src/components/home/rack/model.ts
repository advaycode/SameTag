/**
 * The rail as numbers: where every hanger is, how things swing, which coat is
 * passing the lens, and where the camera stands. Nothing in here draws or
 * touches the page, so the same pushes always give the same movement.
 *
 * Hangers are in real centimetres, x from the vanishing point, y down from
 * the middle of the rail, z towards the viewer. The tag and whatever flies
 * past the lens are in screen pixels. Seconds and radians everywhere.
 *
 * Changing coats works like this: the next coat comes off the rail, opens
 * towards the lens and sweeps past it. While it covers the person, the
 * picture behind it changes. Then it is gone, and they are wearing it.
 */

const RAD = Math.PI / 180;
export const clamp = (value: number, from = 0, to = 1) => Math.min(to, Math.max(from, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, value: number) => {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Nobody hangs coats evenly: how far each is off its place (cm), and how much it is turned (degrees). */
const OFF = [0, 0.7, -0.9, 1.3, -0.6, 1.1, -1.4, 0.5, -0.8];
const LEAN = [0, -3, 2.5, -5, 3, -2, 4, -4, 2];

const GRAVITY = 981;
/** Between two hangers on the rail, in centimetres. */
const GAP = 8.6;
const EDGE_ON = 86 * RAD;
/** An empty hanger in the opening, turned so that one arm comes towards us, beside the face and not across it. */
const OPEN = 64 * RAD;
/** As far as its yarn lets it turn. */
const STOP = 73 * RAD;
/** A coat that is in front but not worn: pulled halfway out. */
const WAITING = -74 * RAD;
export const HANGER = { arm: 14.4, drop: 11.5 } as const;
/** Where the yarn goes round a coat: from the hook to its collar, in centimetres. */
const COLLAR = { wide: -9, upright: -13, y: 9, z: 5 } as const;
/** On a phone the tag hangs this much further to the side than its yarn begins. Otherwise some of it would be off the screen. */
const LEANS = 6.5;
/** Millimetres of the paper tag, from the ring to where its weight is. */
const TAG_LEVER = 170;
/** Seconds without the tag: after a coat was put on, and after somebody asked to see it. */
const FIRST_LOOK = 3;
export const LOOK_SECONDS = 4;
/** How long the camera takes from a tag on a coat to the same tag on the empty hanger. */
const FOLLOW_SECONDS = 0.45;
/** How far to the side the tag comes from, and goes to. */
const SIDE = 62 * RAD;
/** Centimetres. Further than a hanger moves in a moment: then the tag hangs on another one. */
const ELSEWHERE = 4;
/** What the words need, in rem: beside the picture, and on a phone below it, down to the buttons. What is said about a picture of Clothsy's takes two lines there. */
const WORDS = { beside: 13.75, below: 21.25 } as const;
const TAG_WIDE = 180;
const RING = 14;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  W: number;
  H: number;
  wide: boolean;
  /** Pixels per centimetre at the rail. */
  S: number;
  /** Middle of the rail, from the top. */
  railY: number;
  /** From the rail to the eye, in centimetres. */
  P: number;
  /** The vanishing point. */
  cx: number;
  cy: number;
  /** Where the picture of the person goes. */
  picture: Box;
  personX: number;
  /** Where the words beside the picture begin, and the middle of them. */
  bankL: number;
  wordsX: number;
  /** Pixels per millimetre of tag: hanging there, and held close. */
  k: number;
  mm: number;
  tagX: number;
  tagTop: number;
  tagAt: { x: number; y: number };
  /** Pixels per millimetre at the very start, inside the hole. */
  tight: number;
  slotR: number;
  slotL: number;
  /** The empty hanger, and the coat that waits, in the opening. */
  front: number;
  aside: number;
  yarn: number;
  /** How close to the lens a coat passes, in centimetres. */
  near: number;
  outL: number;
  outR: number;
}

/**
 * `aspect`: width by height of the person's picture. `upright`: the words
 * stand below it. `bar`: how high the menu above the rail is, in pixels. The
 * stylesheet decides both, and has the same sums.
 */
export function layout(W: number, H: number, aspect: number, { upright = W <= H * 1.02, rem = 16, bar = 0 }: { upright?: boolean; rem?: number; bar?: number } = {}): Layout {
  const wide = !upright;
  /** What the menu leaves. */
  const free = H - bar;
  const S = wide ? Math.min(free / 104.5, W / 150) : Math.min(free / 104, W / 52);
  const railY = bar + (wide ? 5.5 : 5.3) * S;
  const P = wide ? 122 : 136;
  const cx = wide ? W * 0.475 : W / 2;
  const cy = bar + free / 2;

  const shape = clamp(aspect, 0.5, 0.8);
  const top = railY + 1.4 * S;
  // On a phone both buttons are on the first screen.
  const h = wide ? (H - top) * 1.03 : Math.min(free * 0.61, (W * 1.16) / shape, Math.max(free * 0.36, (H - WORDS.below * rem - top) / 0.89));
  const personX = wide ? W * 0.552 : W * 0.48;
  // The words come first. In a small window the coats to their left step aside.
  const bankL = wide ? clamp(personX - 0.21 * h - WORDS.beside * rem, W * 0.06, W * 0.183) : W * 0.07;
  const room = wide ? W * 0.183 - bankL : 0;
  const picture = { x: personX - (h * shape) / 2, y: top, w: h * shape, h };

  // Seen from the opening, the inner edge of a coat that hangs edge on is its far sleeve.
  const far = P / (P + 28);
  const slot = (edge: number) => (edge - cx) / S / far;
  const slotR = slot(wide ? W * 0.775 : W * 1.01) + 2;
  // On a phone the words begin where that sleeve would end.
  const slotL = slot(wide ? W * 0.146 - room : 0) - (wide ? 2 : 3.2);

  const armZ = HANGER.arm * Math.sin(OPEN);
  const f = P / (P - armZ);
  // A tag that covers more of a smaller picture would be in its way.
  const k = (S / 10) * f * (wide ? 1.04 : 0.86 * clamp(h / (free * 0.61), 0.76));
  const tagX = personX + (wide ? free * 0.074 : Math.min(W * 0.15, h * 0.1136));
  const front = (tagX - cx) / S / f + HANGER.arm * Math.cos(OPEN);
  const tagTop = picture.y + picture.h * (wide ? 0.355 : 0.36);
  const knot = cy + (railY + HANGER.drop * S - cy) * f;

  // On a low phone the tag is smaller, so that the buttons below it are on the screen.
  const mm = wide ? Math.min(free * 0.0031, W * 0.002) : Math.min((W * 0.86) / 180, Math.max(free * 0.00135, Math.min(free * 0.002, (free - 20.5 * rem) / 260)));
  // The coat behind the tag may be as dark as the menu. On a phone on its side it stands a little further right, so that the menu ends before it.
  const clear = Math.min(35.25 * rem, W - 6 - (TAG_WIDE / 2) * mm);
  // The tag hangs on the coat that waits. All of it should be on the screen.
  const inside = (W - 6 - (TAG_WIDE / 2) * k - cx) / S / (P / (P - COLLAR.z)) - COLLAR.upright;
  const near = 0.235 * P;
  const reach = (71 / 2) * S * (P / (P - near * 1.3)) + 14 * S;
  return {
    W,
    H,
    wide,
    S,
    railY,
    P,
    cx,
    cy,
    picture,
    personX,
    bankL,
    wordsX: wide ? W * 0.3 - room / 2 : personX,
    k,
    mm,
    tagX,
    tagTop,
    tagAt: wide ? { x: Math.max(W * 0.665, clear), y: bar + free * 0.525 } : { x: W / 2, y: Math.max(railY + 0.6 * S, bar + free * 0.066) + 130 * mm },
    tight: wide ? Math.max(H / 72, W / 126) : Math.max(W / 47, H / 112),
    slotR,
    slotL,
    front,
    aside: wide ? slotR - 15 : Math.min(slotR - 3.5, inside),
    yarn: Math.max(30, tagTop + RING * k - knot),
    near,
    outL: -reach,
    outR: W + reach,
  };
}

/** One hanger. The first one on the rail is empty: the volunteer with nothing on. */
export interface Place {
  id: string | null;
  /** The picture shows it being worn, so its hanger is empty while it is in front. */
  worn: boolean;
  picture: string | null;
}

export interface Hang {
  x: number;
  vx: number;
  ax: number;
  /** Swinging from the hook, in the plane of the screen. */
  a: number;
  va: number;
  /** Turned on its hook. */
  th: number;
  vth: number;
  /** Its coat is on it. */
  cloth: boolean;
}

type End = { rail: true; x: number; th: number } | { rail: false; side: 1 | -1 };

/** A coat between the rail and the edge of the screen. */
export interface Flight {
  /** Whose coat. -1: nobody's, only the hangers move. */
  i: number;
  /** 1: it moves to the left, as the finger does when the next coat is wanted. */
  dir: 1 | -1;
  from: End;
  to: End;
  start: number;
  length: number;
  s: number;
  v: number;
  /** Middle of the coat, in pixels. */
  xs: number;
  vx: number;
  ax: number;
  th: number;
  z: number;
  /** 0 edge on, 1 facing us. */
  open: number;
  after: number;
  a: number;
  va: number;
  bend: number;
  vb: number;
  /** It has covered the person, so nothing about them changes any more until the next one does. */
  past: boolean;
}

interface Weight {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Swinging {
  /** Where the yarn is tied, the ring of the tag, and its middle. */
  p0: { x: number; y: number };
  /** How much further to the right the yarn begins, in pixels. */
  lean: number;
  p1: Weight;
  p2: Weight;
  /** Turned on its yarn. */
  tw: number;
  vtw: number;
  mittens: Array<{ a: number; v: number }>;
}

export interface Events {
  /** The coat covers the person: the picture and the tag of this place, now. */
  show(at: number): void;
  /** It covers the words. */
  word(at: number): void;
}

export interface Camera {
  near: { x: number; y: number; s: number };
  far: { x: number; y: number; s: number };
}

const TWIST = -4 * RAD;
const still = (): Hang => ({ x: 0, vx: 0, ax: 0, a: 0, va: 0, th: 0, vth: 0, cloth: false });

export class RackModel {
  L: Layout;
  places: Place[];
  /** The place in front. */
  k: number;
  /** What the person is really wearing on the screen now. */
  worn = false;
  picture: string | null = null;

  hang: Hang[] = [];
  fly: Flight | null = null;
  tag: Swinging;
  /** Seconds until the tag comes in again. Nothing gets between somebody and their first look. */
  tagIn = 0;
  /** How much of it is there: less than 1 while it comes and goes. */
  tagSeen = 1;
  /** Somebody has pushed it aside. */
  #lifted = false;
  mode: "rest" | "fly" | "drag" | "back" = "rest";
  /** 0 the room, 1 the tag held close, 2 inside the hole. */
  zoom = 0;
  /** 1: the left half of the wall is cleared for words. */
  clear = 0;
  /** 1: the tag in front hangs on the coat itself, further to the side, because nobody wears it. The camera looks for it there. */
  #aside = 0;
  pan = 0;
  time = 0;
  /** Somebody else holds the camera. */
  held: Camera | null = null;

  #events: Events;
  /** -1, 0 or 1: which way the rail is going. 0 while a flight stays with the same coat. */
  #d = 0;
  #want: number;
  #hold = 0;
  /** What the coat that is coming was when it left the rail. It may change on the way. */
  #coming: Place | null = null;
  #shown: number;
  #worded: number;
  #wind = { x: 0, v: 0 };
  #vpan = 0;
  #tweens: { zoom: Tween | null; clear: Tween | null } = { zoom: null, clear: null };
  #opening: number | null = null;
  /** Where the way in ends: 1 at the tag, 0 with the whole room. */
  #stop: 0 | 1 = 0;

  constructor(L: Layout, places: Place[], at: number, events: Events) {
    this.L = L;
    this.places = places;
    this.k = at;
    this.#want = this.#shown = this.#worded = at;
    this.#events = events;
    this.tag = this.#newTag();
    this.rest(at);
  }

  /* --------------------------------- where things belong -------------------------------- */

  slot(r: number, i: number): number {
    const { slotR, slotL, S, W, P } = this.L;
    const n = Math.abs(r) - 1;
    const off = n > 0 ? (OFF[i % OFF.length] ?? 0) : 0;
    if (r > 0) return slotR + n * GAP + off;
    return slotL - n * GAP + off - this.clear * ((W * 0.2) / S) * ((P + 28) / P);
  }

  #bankTurn(i: number, r: number): number {
    const side = Math.sign(r);
    if (this.places[i]?.id === null) return -side * OPEN;
    return -side * (EDGE_ON + (Math.abs(r) > 1 ? (LEAN[i % LEAN.length] ?? 0) * RAD : 0));
  }

  /** The hanger in the opening: empty, or with a coat nobody is wearing yet. */
  #front(i: number, worn: boolean): { x: number; th: number } {
    return worn || this.places[i]?.id === null ? { x: this.L.front, th: OPEN } : { x: this.L.aside, th: WAITING };
  }

  px(x: number, z = 0): number {
    return this.L.cx + x * this.L.S * (this.L.P / (this.L.P - z));
  }

  /** Where the yarn is tied: the near arm of an empty hanger, or the collar of a coat. */
  notch(h: Hang): { x: number; y: number } {
    const { L } = this;
    let dx: number;
    let dy: number;
    let dz: number;
    if (h.cloth) [dx, dy, dz] = [L.wide ? COLLAR.wide : COLLAR.upright, COLLAR.y, COLLAR.z];
    else {
      const side = h.th >= 0 ? -1 : 1;
      [dx, dy, dz] = [side * HANGER.arm * Math.cos(h.th), HANGER.drop, -side * HANGER.arm * Math.sin(h.th)];
    }
    const x = h.x + dx * Math.cos(h.a) - dy * Math.sin(h.a);
    const y = dy * Math.cos(h.a) + dx * Math.sin(h.a);
    const f = L.P / (L.P - dz);
    return { x: L.cx + x * L.S * f, y: L.cy + (L.railY + y * L.S - L.cy) * f };
  }

  /** What the tag hangs from. Two hangers may be near the opening: then it is on the one that is nearer. */
  get holder(): Hang | undefined {
    const [now, next] = [this.hang[this.k], this.hang[this.k + this.#d]];
    return this.#d && now && next && Math.abs(next.x - this.L.front) < Math.abs(now.x - this.L.front) ? next : now;
  }

  /** The coat in front is still on its hanger, with its tag. */
  get #waits(): boolean {
    return !this.worn && this.places[this.k]?.id != null;
  }

  /** Where the tag begins on a coat that nobody wears yet. */
  get waitingTag(): Point {
    return this.#tagTop(true);
  }

  /** The top of the tag in front, when nothing moves. */
  #tagTop(waits: boolean): Point {
    const { L } = this;
    if (!waits) return { x: L.tagX, y: L.tagTop };
    const { x, y } = this.notch({ ...still(), x: L.aside, cloth: true });
    return { x, y: y + L.yarn - RING * L.k };
  }

  /* ------------------------------------- from outside ------------------------------------ */

  /** Everything still, with this place in front. */
  rest(at: number): void {
    const { places } = this;
    this.k = this.#want = this.#shown = this.#worded = clamp(at, 0, Math.max(0, places.length - 1));
    const place = places[this.k];
    this.worn = place?.worn ?? false;
    this.picture = place?.picture ?? null;
    this.fly = null;
    this.#d = 0;
    this.mode = "rest";
    this.#wind = { x: 0, v: 0 };
    this.pan = this.#vpan = 0;
    this.hang = places.map((one, i) => {
      const r = i - this.k;
      const h = still();
      if (r === 0) Object.assign(h, this.#front(i, this.worn));
      else {
        h.x = this.slot(r, i);
        h.th = this.#bankTurn(i, r);
      }
      h.cloth = one.id !== null && !(r === 0 && this.worn);
      return h;
    });
    const front = this.hang[this.k];
    this.#tagAt(front);
    this.#aside = Number(this.#waits);
  }

  resize(L: Layout): void {
    this.L = L;
    this.arrive();
  }

  /**
   * Whatever is on its way is there now: a slide where it was going, a coat
   * that was being put on or taken off as it will be. What a finger only holds
   * goes back. The page hears of it even if it shows that place already: the
   * picture there may be another one by now.
   */
  arrive(): void {
    const at = this.mode === "fly" ? this.#want : this.k;
    if (this.fly) this.#shown = this.#worded = -1;
    this.#tell(at);
    this.rest(at);
  }

  /** The page shows this place. It hears of it only when it showed another one. */
  #tell(at: number): void {
    if (this.#shown !== at) this.#events.show((this.#shown = at));
    if (this.#worded !== at) this.#events.word((this.#worded = at));
  }

  get last(): number {
    return this.places.length - 1;
  }

  /** Other coats, or other pictures. True: the person's picture may change right away. */
  update(places: Place[], at: number): boolean {
    const same = places.length === this.places.length && places.every((place, i) => place.id === this.places[i]?.id);
    this.places = places;
    if (!same) {
      this.rest(at);
      return true;
    }
    if (this.mode === "rest") return this.#settle();
    return false;
  }

  /** The coat in front was put on, taken off, or is on somebody else now. */
  #settle(): boolean {
    const place = this.places[this.k];
    if (!place) return true;
    if (place.worn === this.worn && place.picture === this.picture) return true;
    const h = this.hang[this.k]!;
    if (place.id === null || (!place.worn && !this.worn)) {
      this.picture = place.picture;
      return true;
    }
    const onRail: End = { rail: true, x: h.x, th: h.th };
    if (place.worn && !this.worn) {
      this.#launch(this.k, 1, onRail, { rail: false, side: -1 });
      h.cloth = false;
    } else if (!place.worn) {
      const back = this.#front(this.k, false);
      this.#launch(this.k, -1, { rail: false, side: -1 }, { rail: true, ...back });
    } else {
      this.#launch(this.k, 1, { rail: false, side: 1 }, { rail: false, side: -1 });
    }
    this.mode = "fly";
    return false;
  }

  /** One push along the rail. `speed`: pixels per second it already has. */
  push(d: 1 | -1, speed = 0): void {
    if (!this.fly) {
      if (!this.#begin(d)) return;
      this.#want = this.k + d;
    } else if (this.#d === 0) {
      this.#want = clamp(this.k + d, 0, this.last);
      return;
    } else if ((this.#want - this.k) * this.#d <= 0) this.#want = this.k + this.#d;
    this.mode = "fly";
    this.fly!.v = Math.max(this.fly!.v, speed);
  }

  /** To the next one, however many are already on their way. `least`: no further to the left than this. */
  go(d: 1 | -1, least = 0): void {
    if (this.mode === "fly") this.#want = clamp(this.#want + d, least, this.last);
    else this.push(d);
  }

  goTo(at: number): void {
    const to = clamp(at, 0, this.last);
    if (to === this.k && !this.fly) return;
    this.#want = to;
    if (!this.fly) {
      const d = to > this.k ? 1 : -1;
      this.push(d);
      this.#want = to;
    }
  }

  /** The finger has the coat, and has pulled it this far. */
  pull(d: 1 | -1, px: number): void {
    if (this.fly && this.#d === 0) return;
    if (this.#d !== d) {
      this.#putBack();
      if (px <= 0 || !this.#begin(d)) return;
    }
    this.mode = "drag";
    this.#hold = px;
  }

  /** Let go, at this speed along the way it was going. */
  release(speed: number): void {
    const { fly, L } = this;
    if (!fly || this.#d === 0 || this.mode !== "drag") return;
    const half = Math.abs(L.personX - fly.start);
    if ((speed > 260 && this.#hold > 8) || (fly.s > half * 0.42 && speed > -320)) {
      this.#want = this.k + this.#d;
      this.mode = "fly";
      fly.v = Math.max(speed, L.wide ? 900 : 560);
    } else {
      this.#want = this.k;
      this.mode = "back";
    }
  }

  get travelled(): number {
    return this.fly && this.#d !== 0 ? this.fly.s / this.fly.length : 0;
  }
  get pulled(): number {
    return this.fly && this.#d !== 0 ? this.fly.s : 0;
  }
  get direction(): 1 | -1 | 0 {
    return this.#d as 1 | -1 | 0;
  }

  /** A nudge for whatever hangs there: the hand that is thinking about it. */
  touch(i: number, speed: number): void {
    const h = this.hang[i];
    if (h) h.va += speed;
  }

  /** To see what is behind the tag. It comes back by itself, or at once when they ask again. */
  lift(): void {
    if (this.fly || this.#opening !== null) return;
    if (this.tagIn > 0) {
      // The next step lets it swing in.
      this.tagIn = Number.MIN_VALUE;
      return;
    }
    if (this.#lifted) return;
    this.#lifted = true;
    const { p1, p2 } = this.tag;
    const [short, long] = [this.L.yarn, this.L.yarn + TAG_LEVER * this.L.k];
    // As fast as something has to be that wants to swing up that far.
    const speed = Math.sqrt(2 * GRAVITY * this.L.S * long * (1 - Math.cos(SIDE)));
    p2.vx += speed;
    p1.vx += (speed * short) / long;
  }

  /** The tag is needed now. False: it hangs there already. */
  bring(): boolean {
    if (this.tagIn === 0 && !this.#lifted) return false;
    this.#tagAt(this.hang[this.k]);
    return true;
  }

  look(zoom: number, seconds: number): void {
    this.#opening = null;
    this.#tweens.zoom = seconds > 0 ? { from: this.zoom, to: zoom, t: 0, dur: seconds } : null;
    if (seconds <= 0) this.zoom = zoom;
  }
  makeRoom(clear: number, seconds: number): void {
    this.#tweens.clear = seconds > 0 ? { from: this.clear, to: clear, t: 0, dur: seconds } : null;
    if (seconds <= 0) this.clear = clear;
  }

  /** From inside the hole back to the tag, and past its words to the whole room. `stop` 1: only as far as the tag. */
  open(stop: 0 | 1 = 0): void {
    this.#opening = 0;
    this.#stop = stop;
    this.zoom = 2;
  }
  get opening(): boolean {
    return this.#opening !== null;
  }
  skip(): boolean {
    if (this.#opening === null) return false;
    this.look(this.#stop, 0.3);
    return true;
  }

  /** Anything left to move? If not, nobody has to draw. */
  get asleep(): boolean {
    if (this.fly || this.#opening !== null || this.#tweens.zoom || this.#tweens.clear || this.tagIn > 0 || this.tagSeen < 1 || this.#lifted) return false;
    if (Math.abs(this.#vpan) > 0.05 || Math.abs(this.pan) > 0.02 || this.#aside !== Number(this.#waits)) return false;
    const { p0, p1, p2, vtw, mittens } = this.tag;
    if (Math.abs(p2.vx) > 0.3 || Math.abs(p1.vx) > 0.3 || Math.abs(vtw) > 0.002 || mittens.some((m) => Math.abs(m.v) > 0.004)) return false;
    // At the end of a swing everything stands still as well, but not where it belongs.
    if (Math.abs(p1.x - p0.x) > 0.1 || Math.abs(p2.x - p0.x) > 0.1) return false;
    return this.hang.every((h) => Math.abs(h.vx) < 0.05 && Math.abs(h.va) < 0.0008 && Math.abs(h.a) < 0.0006 && Math.abs(h.vth) < 0.002);
  }

  camera(): Camera {
    if (this.held) return this.held;
    const { L, zoom } = this;
    const s1 = L.mm / L.k;
    const s2 = L.tight / L.k;
    const s = zoom <= 1 ? Math.exp(Math.log(s1) * zoom) : Math.exp(lerp(Math.log(s1), Math.log(s2), zoom - 1));
    const at = (from: Point, to: Point, scale: number) => ({ x: to.x - from.x * scale, y: to.y - from.y * scale });
    const along = (a: Point, b: Point, t: number) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
    const middle = { x: L.W / 2, y: L.H / 2 };
    const none = { x: 0, y: 0 };

    const top = along(this.#tagTop(false), this.#tagTop(true), smooth(0, 1, this.#aside));
    const tag = { x: top.x, y: top.y + 130 * L.k };
    const hole = { x: top.x, y: top.y + (L.wide ? 74 : 77) * L.k };
    const n1 = at(tag, L.tagAt, s1);
    const n2 = at(hole, middle, s2);
    const near = zoom <= 1 ? along(none, n1, (s - 1) / (s1 - 1)) : along(n1, n2, (s - s1) / (s2 - s1));

    // Further off, so it grows less. The cloth stays behind the hole, and the face is above the picture, not cut in half by its edge.
    const far = (scale: number) => scale ** (L.wide ? 0.56 : 0.6);
    const [f, f1, f2] = [far(s), far(s1), far(s2)];
    const cloth = { x: L.personX, y: L.picture.y + L.picture.h * (L.wide ? 0.475 : 0.43) };
    const w1 = at(cloth, { x: L.tagAt.x, y: L.tagAt.y - 52 * L.mm }, f1);
    const w2 = at(cloth, middle, f2);
    const wide = zoom <= 1 ? along(none, w1, (f - 1) / (f1 - 1)) : along(w1, w2, (f - f1) / (f2 - f1));
    return { near: { x: near.x + this.pan, y: near.y, s }, far: { x: wide.x + this.pan * 0.55, y: wide.y, s: f } };
  }

  /* --------------------------------------- moving --------------------------------------- */

  #launch(i: number, dir: 1 | -1, from: End, to: End): void {
    const end = (one: End) => (one.rail ? this.px(one.x) : one.side < 0 ? this.L.outL : this.L.outR);
    const start = end(from);
    this.fly = {
      i, dir, from, to, start,
      length: Math.max(1, Math.abs(end(to) - start)),
      s: 0, v: 0, xs: start, vx: 0, ax: 0, th: 0, z: 0, open: 0, after: 0, a: from.rail ? (this.hang[i]?.a ?? 0) : 0, va: 0, bend: 0, vb: 0, past: false,
    };
    this.#pose(this.fly);
  }

  /** Nothing came of it: every coat is where it was. */
  #putBack(): void {
    const { fly, k } = this;
    const next = this.hang[k + this.#d];
    if (fly && this.#d && next && fly.i === k + this.#d) Object.assign(next, { cloth: true, th: fly.th, vth: 0, a: fly.a, va: fly.va });
    const h = this.hang[k];
    if (h) h.cloth = this.places[k]?.id != null && !this.worn;
    this.#tell(k);
    this.#want = k;
    this.fly = null;
    this.#d = 0;
    this.mode = "rest";
  }

  #begin(d: 1 | -1): boolean {
    const next = this.k + d;
    const place = this.places[next];
    if (!place) return false;
    this.#d = d;
    this.#coming = place;
    if (place.worn) {
      const h = this.hang[next]!;
      this.#launch(next, d, { rail: true, x: this.slot(d, next), th: h.th }, { rail: false, side: d > 0 ? -1 : 1 });
      h.cloth = false;
      // Bare wood looks the same from behind, so it never has to turn its whole width past their eyes.
      if (h.th < 0) h.th += Math.PI;
    } else if (this.worn) {
      // Nothing to put on, so the coat that is worn goes home.
      this.#launch(this.k, d, { rail: false, side: d }, { rail: true, x: this.slot(-d, this.k), th: this.#bankTurn(this.k, -d) });
    } else {
      const { W, personX } = this.L;
      this.#launch(-1, d, { rail: false, side: d }, { rail: false, side: d > 0 ? -1 : 1 });
      Object.assign(this.fly!, { start: personX + d * W * 0.3, xs: personX + d * W * 0.3, length: W * 0.6 });
    }
    return true;
  }

  #pose(fly: Flight): void {
    const { L } = this;
    const middle = L.personX;
    fly.xs = fly.start - fly.dir * fly.s;
    const before = (fly.xs - middle) * fly.dir > 0;
    const end = before ? fly.from : fly.to;
    const edge = before ? fly.start : fly.start - fly.dir * fly.length;
    const away = clamp(Math.abs(fly.xs - middle) / Math.max(1, Math.abs(edge - middle)));
    if (end.rail) {
      const e = 1 - away;
      fly.open = 1 - (1 - e) ** 1.9;
      fly.after = 0;
      fly.th = end.th * (1 - fly.open);
      fly.z = L.near * smooth(0, 1, e);
    } else {
      fly.open = 1;
      fly.after = away;
      fly.th = -end.side * 40 * RAD * away;
      fly.z = L.near * (1 + 0.3 * away);
    }
  }

  step(dt: number): void {
    this.time += dt;
    this.#tween(dt);

    if (this.fly) this.#flyOn(this.fly, dt);
    else this.#wind.v *= Math.exp(-9 * dt);

    // Whoever pushes leans a little with it.
    this.#vpan += ((clamp((this.fly?.vx ?? 0) * 0.0032, -11, 11) - this.pan) * 70 - 11 * this.#vpan) * dt;
    this.pan += this.#vpan * dt;
    // Put on while its tag is held close, a coat leaves the tag on its hanger, and the camera goes there. From afar nobody sees where it looks.
    const aside = Number(this.#waits);
    this.#aside = this.zoom > 0 ? clamp(this.#aside + Math.sign(aside - this.#aside) * (dt / FOLLOW_SECONDS)) : aside;

    const d = this.#d;
    const { fly, k } = this;
    const next = k + d;
    const u = fly ? fly.s / fly.length : 0;
    // The bank that gives a coat closes up at once. The other makes room when its new neighbour comes.
    const early = d ? smooth(0, 0.42, u) : 0;
    const arrives = d && fly ? Math.abs(this.px(this.slot(-d, k)) - fly.start) / fly.length : 1;
    const late = d ? smooth(arrives - 0.07, arrives + 0.03, u) : 0;

    this.hang.forEach((h, i) => {
      const r = i - k;
      if (d && (i === k || i === next)) {
        const away = i === k;
        const front = this.#front(i, away ? this.worn : (this.#coming?.worn ?? false));
        const near = Math.abs(h.x - front.x) < 0.3;
        if (near && !h.cloth) this.#swivel(h, dt);
        else if (near) this.#turn(h, front.th, 14, 0.8, dt);
        else if (away) this.#turn(h, this.#bankTurn(i, -d), 14, 0.8, dt);
        else this.#turn(h, h.cloth ? front.th : STOP, 34, 0.9, dt);
      } else {
        const front = r === 0 ? this.#front(i, this.worn) : null;
        const target = front ? front.x : d ? lerp(this.slot(r, i), this.slot(r - d || r, i), Math.sign(r) === d ? early : late) : this.slot(r, i);
        const w = 21 / (1 + 0.16 * Math.max(0, Math.abs(r) - 1));
        const was = h.vx;
        h.vx += (-w * w * (h.x - target) - 2 * 0.72 * w * h.vx) * dt;
        h.x += h.vx * dt;
        h.ax = (h.vx - was) / dt;
        if (front?.th === OPEN && !h.cloth) this.#swivel(h, dt);
        else this.#turn(h, front ? front.th : this.#bankTurn(i, r), 12, 0.8, dt);
      }
      // Bare wood is no sail.
      const length = h.cloth ? 78 : 26;
      const gust = this.#wind.v * Math.exp(-(((h.x - this.#wind.x) / 34) ** 2));
      h.va += (-(GRAVITY / length) * Math.sin(h.a) * (h.cloth ? 1 : 0.8) - (h.cloth ? 3.1 : 2.4) * h.va + (clamp(h.ax, -4600, 4600) / length) * (h.cloth ? 0.42 : 0.06) - (gust / length) * (h.cloth ? 0.75 : 0.2)) * dt;
      h.a = clamp(h.a + h.va * dt, -0.3, 0.3);
    });

    this.#swingTag(dt);
  }

  #flyOn(fly: Flight, dt: number): void {
    const { L } = this;
    const top = (L.wide ? 2.15 : 4.1) * L.W;
    const [wasX, wasV] = [fly.xs, fly.vx];
    if (this.mode === "fly") {
      fly.v = Math.min(top, fly.v + top * (L.wide ? 3.1 : 3.4) * dt);
      if (fly.to.rail) fly.v = Math.min(fly.v, Math.sqrt(2 * top * 5.2 * Math.max(0, fly.length - fly.s)) + 60);
      fly.s += fly.v * dt;
    } else if (this.mode === "drag") {
      fly.v = (clamp(this.#hold, 0, fly.length) - fly.s) * 38;
      fly.s += fly.v * dt;
    } else {
      fly.v += (-fly.s * 190 - fly.v * 25) * dt;
      fly.s += fly.v * dt;
      if (fly.s < 1.2 && Math.abs(fly.v) < 60) fly.s = 0;
    }
    fly.s = clamp(fly.s, 0, fly.length);
    this.#pose(fly);
    fly.vx = (fly.xs - wasX) / dt;
    fly.ax = lerp(fly.ax, clamp((fly.vx - wasV) / dt, -9e4, 9e4), 0.25);
    const drag = fly.vx * (L.wide ? 5.4e-5 : 9e-5) * (900 / L.H);
    fly.va += (-(GRAVITY / 74) * 1.5 * (fly.a - drag) - 4.6 * fly.va + (fly.ax / (74 * L.S)) * 0.34) * dt;
    fly.a = clamp(fly.a + fly.va * dt, -0.34, 0.34);
    fly.vb += ((-fly.vx / (L.W * 3.2) - fly.bend) * 130 - 13 * fly.vb) * dt;
    fly.bend += fly.vb * dt;
    this.#wind = { x: (fly.xs - L.cx) / L.S, v: fly.i < 0 ? 0 : fly.vx / L.S };

    // Behind the cloth, everything changes the moment the middle of the coat has passed it.
    const middle = fly.xs - (fly.i < 0 ? 0 : Math.sin(fly.a) * L.H * 0.42);
    const past = (x: number) => (fly.dir > 0 ? middle < x : middle > x);
    const d = this.#d;
    const { k } = this;
    if (d === 0) this.#flyAtHome(fly, past(L.personX));
    else this.#flyAlong(fly, d, past, dt);
    // Whatever was wanted meanwhile.
    if (!this.fly && this.k === k && d === 0 && this.#want !== this.k) this.goTo(this.#want);
  }

  /** The coat in front is put on or taken off. The rail stays where it is. */
  #flyAtHome(fly: Flight, passed: boolean): void {
    const h = this.hang[this.k]!;
    const place = this.places[this.k]!;
    // Taken off the rail right behind the tag. The tag is gone once the coat is in front of it.
    if (fly.from.rail && this.tagIn === 0 && fly.open > 0.62) this.tagIn = 99;
    // Once. Whatever changes after that would change before everybody's eyes, so it waits for the next flight.
    if (passed && !fly.past) {
      fly.past = true;
      if (this.picture !== place.picture || this.worn !== place.worn) {
        this.picture = place.picture;
        const first = !this.worn && place.worn;
        this.worn = place.worn;
        if (first) {
          // Its hanger is left behind, empty, and still turning.
          Object.assign(h, { x: this.L.front, vx: 0, ax: 0, th: STOP, vth: 0, a: this.L.wide ? -0.06 : -0.025, va: 0 });
        }
        if (this.worn) this.tagIn = 99;
        this.#events.show(this.k);
        this.#events.word(this.k);
      }
      // It was on its way home, and they are wearing it again. So it goes by, and off the screen.
      if (fly.to.rail && this.worn) {
        fly.to = { rail: false, side: fly.dir > 0 ? -1 : 1 };
        fly.length = Math.abs((fly.dir > 0 ? this.L.outL : this.L.outR) - fly.start);
      }
    }
    if (fly.s < fly.length) return;
    if (fly.to.rail) Object.assign(h, { cloth: true, x: fly.to.x, vx: 0, th: fly.to.th, vth: 0, a: fly.a, va: fly.va });
    else h.cloth = !this.worn;
    this.fly = null;
    this.mode = "rest";
    // Whoever has their tag open is reading it. Everybody else looks at the coat first.
    if (this.tagIn > 10) this.tagIn = this.zoom > 0 ? Number.MIN_VALUE : FIRST_LOOK;
    // It may have changed again meanwhile.
    this.#landed();
  }

  #flyAlong(fly: Flight, d: number, past: (x: number) => boolean, dt: number): void {
    const { L, k } = this;
    const next = k + d;
    const [a, b] = [this.hang[next]!, this.hang[k]!];
    const to = this.#coming!;
    const show = past(L.personX) ? next : k;
    const word = past(L.wordsX) ? next : k;
    if (show !== this.#shown) {
      // The next coat brings its own tag, whatever happened to the last one.
      if (this.tagIn > 0 || this.#lifted) this.#tagAt(show === next ? a : b);
      this.#events.show((this.#shown = show));
    }
    if (word !== this.#worded) this.#events.word((this.#worded = word));

    // The passing coat takes the hangers along: the new one as far as the opening, the old one from there.
    const x = (fly.xs - L.cx) / L.S;
    const [S1, S2] = [this.slot(d, next), this.slot(-d, k)];
    const [A, B] = [this.#front(next, to.worn).x, this.#front(k, this.worn).x];
    this.#put(a, d > 0 ? Math.max(A, Math.min(S1, x)) : Math.min(A, Math.max(S1, x)), dt);
    this.#put(b, d > 0 ? Math.max(S2, Math.min(B, x)) : Math.min(S2, Math.max(B, x)), dt);

    const goesHome = fly.i === k;
    if (this.worn && !goesHome) {
      // Its coat is back on its hanger while nobody can see: edge on, straight behind the one going by.
      const back = show === next;
      if (back && !b.cloth) Object.assign(b, { th: this.#bankTurn(k, -d), vth: 0, a: fly.a * 0.4, va: 0 });
      b.cloth = back;
    }

    if (fly.s >= fly.length) {
      const { v } = fly;
      if (goesHome) Object.assign(b, { cloth: true, a: fly.a, va: fly.va });
      this.k = this.#shown = this.#worded = next;
      if (show !== next) this.#events.show(next);
      if (word !== next) this.#events.word(next);
      this.worn = to.worn;
      this.picture = to.picture;
      this.fly = null;
      this.#d = 0;
      this.mode = "rest";
      if (this.#want !== next) {
        const on = this.#want > next ? 1 : -1;
        if (this.#begin(on)) {
          this.mode = "fly";
          this.fly!.v = v * 0.55;
        }
      } else this.#landed();
    } else if (fly.s <= 0 && this.mode === "back") {
      this.#putBack();
      this.#landed();
    }
  }

  /** Its picture may have changed on the way, without anything that has to pass by for it. */
  #landed(): void {
    const had = this.picture;
    if (this.#settle() && this.picture !== had) this.#events.show(this.k);
  }

  /** Moved by the hand, a hanger still feels its own acceleration. */
  #put(h: Hang, x: number, dt: number): void {
    const v = (x - h.x) / dt;
    h.ax = lerp(h.ax, clamp((v - h.vx) / dt, -10000, 10000), 0.3);
    h.vx = v;
    h.x = x;
  }

  #turn(h: Hang, target: number, w: number, z: number, dt: number): void {
    h.vth += (-w * w * (h.th - target) - 2 * z * w * h.vth) * dt;
    h.th += h.vth * dt;
  }

  /**
   * An empty hanger wobbles to rest, but the yarn never lets it get edge on. On a phone their face is right beside it,
   * so there it comes to rest without a wobble.
   */
  #swivel(h: Hang, dt: number): void {
    h.vth = clamp(h.vth, -9, 7);
    this.#turn(h, OPEN, 8.2, this.L.wide ? 0.34 : 0.92, dt);
    if (h.th > STOP) {
      h.th = STOP;
      h.vth *= -0.35;
    }
  }

  #leans(h: Hang): number {
    return h.cloth && !this.L.wide ? LEANS * this.L.S : 0;
  }

  #newTag(h?: Hang): Swinging {
    const { yarn, k } = this.L;
    const p0 = h ? this.notch(h) : { x: 0, y: 0 };
    const weight = (y: number): Weight => ({ x: p0.x, y: p0.y + y, vx: 0, vy: 0 });
    return { p0, lean: h ? this.#leans(h) : 0, p1: weight(yarn), p2: weight(yarn + TAG_LEVER * k), tw: TWIST, vtw: 0, mittens: [{ a: 0, v: 0 }, { a: 0, v: 0 }] };
  }

  /** It hangs from this one, and nothing moves it. */
  #tagAt(h?: Hang): void {
    this.tag = this.#newTag(h);
    this.tagIn = 0;
    this.tagSeen = 1;
    this.#lifted = false;
  }

  #lastTilt = 0;
  #lastTurn = 0;

  #swingTag(dt: number): void {
    const { L, tag } = this;
    if (this.tagIn > 0) {
      this.tagIn = this.tagIn > 10 ? this.tagIn : Math.max(0, this.tagIn - dt);
      if (this.tagIn > 0) return;
      // It swings in from the side, on its yarn.
      const one = this.#newTag(this.hang[this.k]);
      const at = (length: number): Weight => ({ x: one.p0.x + Math.sin(SIDE) * length, y: one.p0.y + Math.cos(SIDE) * length, vx: 0, vy: 0 });
      this.tag = { ...one, p1: at(L.yarn), p2: at(L.yarn + TAG_LEVER * L.k) };
      this.tagSeen = 0;
      return;
    }
    this.tagSeen = clamp(this.tagSeen + (this.#lifted ? -dt / 0.26 : dt / 0.12));
    if (this.#lifted && this.tagSeen === 0) {
      this.#lifted = false;
      this.tagIn = LOOK_SECONDS;
      return;
    }
    const { holder } = this;
    if (!holder) return;
    const p0 = this.notch(holder);
    const [awayX, awayY] = [p0.x - tag.p0.x, p0.y - tag.p0.y];
    if (Math.hypot(awayX, awayY) > ELSEWHERE * L.S) {
      // Tied to something else now. Nobody pulls it there by its yarn.
      for (const p of [tag.p0, tag.p1, tag.p2]) {
        p.x += awayX;
        p.y += awayY;
      }
      this.tagSeen = 0;
    }
    const pace = 1 - Math.exp(-40 * dt);
    tag.p0 = { x: lerp(tag.p0.x, p0.x, pace), y: lerp(tag.p0.y, p0.y, pace) };
    tag.lean = lerp(tag.lean, this.#leans(holder), pace);

    const wind = this.#wind;
    const windX = L.cx + wind.x * L.S;
    const gustAt = (x: number) => wind.v * L.S * Math.exp(-(((x - windX) / (36 * L.S)) ** 2));
    const g = GRAVITY * L.S;
    const { p1, p2 } = tag;
    const [length1, length2] = [L.yarn, TAG_LEVER * L.k];
    const steps = 4;
    const sdt = dt / steps;
    for (let n = 0; n < steps; n += 1) {
      const was = [p1.x, p1.y, p2.x, p2.y] as const;
      for (const [p, drag, sail] of [[p1, 1.7, 0.95], [p2, 2.2, 1.25]] as const) {
        const gust = gustAt(p.x);
        p.vx += ((gust - p.vx) * (Math.abs(gust) > 40 ? sail : 0) - drag * p.vx) * sdt;
        p.vy += (g - drag * p.vy) * sdt;
        p.x += p.vx * sdt;
        p.y += p.vy * sdt;
      }
      for (let i = 0; i < 4; i += 1) {
        const [ax, ay] = [p1.x - tag.p0.x, p1.y - tag.p0.y];
        const al = Math.hypot(ax, ay) || 1;
        const ae = (al - length1) / al;
        p1.x -= ax * ae;
        p1.y -= ay * ae;
        const [bx, by] = [p2.x - p1.x, p2.y - p1.y];
        const bl = Math.hypot(bx, by) || 1;
        const be = (bl - length2) / bl;
        p1.x += bx * be * 0.42;
        p1.y += by * be * 0.42;
        p2.x -= bx * be * 0.58;
        p2.y -= by * be * 0.58;
      }
      p1.vx = (p1.x - was[0]) / sdt;
      p1.vy = (p1.y - was[1]) / sdt;
      p2.vx = (p2.x - was[2]) / sdt;
      p2.vy = (p2.y - was[3]) / sdt;
      // A card is mostly air drag.
      const [rx, ry] = [(p2.vx - p1.vx) * 2.6 * sdt, (p2.vy - p1.vy) * 2.6 * sdt];
      p2.vx -= rx;
      p2.vy -= ry;
      p1.vx += rx * 0.6;
      p1.vy += ry * 0.6;
    }

    tag.vtw += (-15 * (tag.tw - TWIST) - 1.5 * tag.vtw + (gustAt(p2.x) / L.W) * 11) * dt;
    tag.tw = clamp(tag.tw + tag.vtw * dt, -1.1, 1.1);

    const tilt = Math.atan2(-(p2.x - p1.x), p2.y - p1.y);
    const turn = (tilt - this.#lastTilt) / dt;
    const jerk = clamp((turn - this.#lastTurn) / dt, -300, 300);
    this.#lastTilt = tilt;
    this.#lastTurn = turn;
    tag.mittens.forEach((m, i) => {
      m.v += (-(GRAVITY / 21) * 3 * Math.sin(m.a) - (3.1 + i * 0.7) * m.v - jerk * 0.05) * dt;
      m.a = clamp(m.a + m.v * dt, -1.1, 1.1);
    });
  }

  #tween(dt: number): void {
    if (this.#opening !== null) {
      this.#opening += dt;
      const t = clamp(this.#opening / OPENING_SECONDS);
      // Long enough in the middle to read five short lines.
      this.zoom = Math.max(this.#stop, 2 - swell(t / TO_THE_TAG) - swell((t - 0.62) / 0.38));
      if (t >= (this.#stop ? TO_THE_TAG : 1)) this.#opening = null;
    }
    for (const name of ["zoom", "clear"] as const) {
      const tween = this.#tweens[name];
      if (!tween) continue;
      tween.t += dt;
      const t = clamp(tween.t / tween.dur);
      this[name] = lerp(tween.from, tween.to, t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);
      if (t >= 1) this.#tweens[name] = null;
    }
  }
}

interface Point {
  x: number;
  y: number;
}
interface Tween {
  from: number;
  to: number;
  t: number;
  dur: number;
}

export const OPENING_SECONDS = 3.5;
/** How much of that it takes to get out of the hole. */
const TO_THE_TAG = 0.36;
const swell = (t: number) => {
  const v = clamp(t);
  return v * v * v * (v * (v * 6 - 15) + 10);
};
