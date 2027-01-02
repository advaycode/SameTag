import "server-only";

import { createHash, randomBytes, randomInt } from "node:crypto";

import { DIMENSIONS, ROOM_TO_GROW, type Lengths, type Need } from "@/lib/closet/match";
import { passDown, type Pass, type Plan, type PoolCoat, type PoolKid } from "@/lib/closet/pool";
import { UM_PER_CM, isValidLengthUm } from "@/lib/measure/units";
import type { AskDTO, Audience, Card, CountsDTO, ProviderCall, TakesDTO, WrongPart } from "@/lib/shared/contract";

/**
 * Everything one clothing closet knows.
 *
 *   pieces    coats, with a picture and what the tape says
 *   hangers   children who are waiting. A child here is two numbers: no
 *             name, no age, no photo, no contact. The family keeps a private
 *             link, and nothing else exists that could find them. One with a
 *             hook is in the coat pool: it stays when they have a coat, and
 *             waits again when that gets too small (docs/POOL.md)
 *   tags      one number, two halves. One half goes home on a grown-up's
 *             coat, the other goes on the small coat that comes in
 *   model     the one adult volunteer who is shown wearing the coats
 *   run       the last time the rail was dressed
 *
 * The closet is never told whether somebody meant to bring a small coat. The
 * two buttons on the page make the same tag, and that is all that arrives.
 */

export interface Photo {
  /** SHA-256 of the exact bytes. Names the picture wherever it is used. */
  sha: string;
  /** Set for the built-in pictures of the practice closet: their public path. */
  file: string | null;
  type: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  /** Colours of the left and right edge. */
  wall: [string, string];
}

/** A coat lifted off its background, with the points the page hangs it by. */
export interface Cut extends Photo {
  ppcm: number;
  hook: [number, number];
  cuffL: [number, number];
  cuffR: [number, number];
  /** The hanger is already in the picture. */
  hanger: boolean;
}

export interface Worn {
  /** The bytes exactly as they arrived. */
  picture: Photo;
  /** Who made it. A simulated picture is never shown by a live server. */
  by: "live" | "simulation";
  /** SHA of the volunteer's photo it was made from. */
  model: string;
  madeAt: number;
  ms: number | null;
  calls: ProviderCall[];
  /** Held next to the real coat: true, not true, or nobody has looked yet. */
  verdict: boolean | null;
  wrong: WrongPart | null;
}

export interface Piece {
  id: string;
  /**
   * The number on its paper tag, on both halves. A grown-up's coat has it
   * from the day it is hung. A small coat gets the number of the half it
   * carries, if there was one waiting.
   */
  no: string | null;
  title: string;
  audience: Audience;
  /** Main colour, #rrggbb. */
  color: string;
  lengths: Lengths;
  /** The photo of the real coat, as it is sent for a try-on. */
  photo: Photo | null;
  cut: Cut | null;
  worn: Worn | null;
  /**
   * Which picture of this coat comes next. Part of the idempotency key: it
   * only goes up once Clothsy has given its final answer, so nothing that is
   * still open can ever be paid for twice.
   */
  attempt: number;
  /** Only coats the closet can spare ask for a small one. */
  asks: boolean;
  /** The waiting child whose size is on its tag. */
  askFor: string | null;
  /** "basket": an old coat from the pool that is back, and nobody has looked it over yet. */
  status: "rail" | "aside" | "basket" | "gone";
  createdAt: number;
  leftAt: number | null;
  /** A small coat that somebody brought: were they giving it away anyway? null: not said. */
  already?: boolean | null;
  /** How many kids have gone home in it. Not counted before there was a pool: then it is one, or none. */
  kids?: number;
  /** The coat that set this one free, followed back to the first of its line. Not set: this is the first. */
  first?: string;
  /** How many kids have gone home in a coat because of this one: in it, or in one that it set free. */
  moved?: number;
}

/** A kid in the coat pool. */
export interface Hook {
  /** The picture over it. Whoever put it up knows which kid that is, and nobody else does. */
  card: Card;
  /** The coat they went home in. null: none from here. */
  wears: string | null;
  /** They have one that did not come from here. What the tape says of it, nobody here knows. */
  own: boolean;
  /** The one before. They have a better one now, and this one has not come back yet. One that is not from here has no title and no lengths. */
  old: string | null;
  /** When somebody last opened its link, to the day. */
  seen: number;
  /** How often a coat was kept for them and nobody came, since somebody last opened the link. */
  away?: number;
  /** The coat that is kept for them is at home already, and they try it on there. It is from the closet, or a bigger kid at home has outgrown it. */
  tries?: true;
  /** Tried on at home, and no good. Not one of these has come back yet. */
  back?: string[];
  /** They keep the old one. The counter looks out for it no more, but a smaller kid at home may still get it. */
  keeps?: true;
  /** The coat that is kept for them a second time, because nobody came for it the first time. */
  again?: string;
}

export interface Hanger {
  id: string;
  /** Long and random. The family's private link. */
  key: string;
  /** Short, only to be read out at the counter. */
  code: string;
  /** What people call the size. Volunteers only. */
  size: string;
  /** Both are 0 once a coat fits. Nobody needs them any more, so they are deleted. */
  sleeveReach: number;
  flatWidth: number;
  /** "asked" is not on any tag yet: a volunteer hangs it up first. */
  status: "asked" | "waiting" | "ready" | "filled";
  /** A volunteer has read it. Nothing goes on a public tag before that. */
  read: boolean;
  /** The family chose whether the size may be put on a tag. */
  show: boolean;
  /** The place in line. A coat that did not fit never costs a child theirs. */
  since: number;
  pieceId: string | null;
  readyUntil: number | null;
  doneAt: number | null;
  /** By a small coat that came in here, or by the closet some other way. */
  filledBy: "swap" | "closet" | null;
  /** Coats that did not fit, or that they did not want. Never offered again. */
  tried: string[];
  /** Coats that were kept for them, and nobody came. Theirs once more, if nobody else needs them and somebody has opened the link. */
  missed?: string[];
  /** In the coat pool. Every kid of one home has the same key, and a code of their own. */
  hook?: Hook;
  /** Made up, for a practice closet. It gets what nobody has asked for. */
  example?: true;
}

export interface Tag {
  no: string;
  /** Long and random. Only the person with the link has it. */
  key: string;
  pieceId: string;
  /** A hash of the session that took it. Never the id itself. */
  holder: string;
  /** The waiting child whose size was on the tag when it was taken. */
  askFor: string | null;
  /**
   * What was written on it that day. Paper keeps its words after it is torn,
   * so this stays, also when that child has a coat. Only a family that takes
   * its size back takes it from here too.
   */
  asked: AskDTO | null;
  status: "aside" | "taken";
  createdAt: number;
  expiresAt: number;
  /** The small coat that carries the other half. */
  small: { pieceId: string; at: number; already: boolean | null; fit: boolean | null } | null;
}

export interface Model {
  photo: Photo;
  addedAt: number;
  /** The date of the Clothsy terms the volunteer's release was signed on. */
  terms: string;
  /** When the release ends. Every picture of them goes at that moment. */
  until: number;
}

export interface RunItem {
  pieceId: string;
  /** Idempotency key: the same intended picture always has the same one. */
  key: string;
  /** Known once Clothsy has taken the order. Survives a restart. */
  providerId: string | null;
  startedAt: number | null;
  state: "open" | "done" | "failed" | "stopped";
  ms: number | null;
  message: string | null;
}

export interface Run {
  id: string;
  /** The engine that was asked. The other one does not know its pictures. */
  engine?: "live" | "simulation";
  model: string;
  startedAt: number;
  finishedAt: number | null;
  /** Nothing more is started, not even after a restart. What Clothsy is already making is still collected. */
  stopped?: true;
  /** Pictures from earlier runs that Clothsy began and nobody has collected yet: its id for each, by our key. */
  begun?: Record<string, string>;
  items: RunItem[];
  creditsBefore: number | null;
  creditsAfter: number | null;
}

export interface ClosetState {
  version: 3;
  pieces: Piece[];
  hangers: Hanger[];
  tags: Tag[];
  model: Model | null;
  run: Run | null;
  /** Milliseconds from tap to picture of every live try-on, and nothing else. */
  takes: number[];
  missed: number;
}

/** Where a closet is kept between restarts. */
export interface ClosetDisk {
  load: () => ClosetState | null;
  save: (state: ClosetState) => void;
  /**
   * What somebody else has written since the last look. A server is alone with
   * its disk. The copy that runs in a browser has as many hands as tabs.
   */
  news?: () => ClosetState | null;
}

export interface ClosetOptions {
  now: () => number;
  disk?: ClosetDisk | null;
  /** Starting contents, used when nothing was saved before. */
  start?: ClosetState | null;
  asideMs?: number;
  readyMs?: number;
  maxPieces?: number;
  maxHangers?: number;
  /** How many of those may be sizes left from home that nobody has read. The rest is the counter's. */
  maxUnread?: number;
  /** Hooks on one link. */
  maxHooks?: number;
  maxTagsPerVisitor?: number;
  /** How much of each rail can be kept from home at one time. The rest hangs there for whoever comes. */
  share?: number;
  /** Called with pictures nothing refers to any more. */
  onDropped?: (shas: string[]) => void;
}

export type TakeResult = { ok: true; tag: Tag } | { ok: false; reason: "gone" | "taken" | "too-many" | "enough" };

export interface NewPiece {
  title: string;
  color: string;
  lengths: Lengths;
  photo: Photo | null;
  cut: Cut | null;
}

/** A kid joins the pool. */
export interface NewHook extends Need {
  /** The link it goes on. null: a new one. */
  key: string | null;
  card: Card;
  /** They have a coat that is too small. Otherwise they have none. */
  has: boolean;
  show: boolean;
  up: boolean;
}

export type JoinResult = { ok: true; hanger: Hanger } | { ok: false; reason: "full" | "link" | "card" | "enough" };

export interface HandIn {
  piece: Piece;
  /** The child it is now kept for, or null when it went on the rail. */
  hanger: Hanger | null;
  /** The tag whose other half it carries, or null when none was waiting. */
  tag: Tag | null;
}

const DAY = 24 * 60 * 60 * 1000;
/** How long a child's size stays after it is filled. */
const KEEP_FILLED = 30 * DAY;
/** How long one stays that was left from home, when no volunteer reads it. */
const KEEP_UNREAD = 30 * DAY;
/** How long a hook stays when nobody opens its link any more: a winter, and the next one. */
const KEEP_HOOK = 400 * DAY;
/** So often a coat waits a week for somebody who does not come. Then their hook rests until somebody opens its link. */
const MAX_AWAY = 2;
/** So long somebody can try a coat on at home. Then it fits. And so long nobody loses their place in line if it was no good after all, or waits for what a bigger one there has outgrown. */
const TRY_AT_HOME = 14 * DAY;
/** So many times as many hooks as kids can wait: theirs stay while a coat fits. */
const MOST_HOOKS = 5;
/** No B, I, O, S or Z: they are misread as digits on a paper slip. */
const LETTERS = "ACDEFGHJKLMNPQRTUVWXY";
const MAX_TAKES = 1000;
const NOT_TAPED: Lengths = { sleeveReach: null, flatWidth: null, backLength: null };

export function holderOf(sessionId: string): string {
  return createHash("sha256").update(`holder:${sessionId}`).digest("hex").slice(0, 24);
}

export function emptyCloset(): ClosetState {
  return { version: 3, pieces: [], hangers: [], tags: [], model: null, run: null, takes: [], missed: 0 };
}

const newId = () => randomBytes(8).toString("hex");
const newKey = () => randomBytes(18).toString("base64url");

function cleanLengths(input: Lengths): Lengths {
  const lengths = {} as Lengths;
  for (const dimension of DIMENSIONS) lengths[dimension] = isValidLengthUm(input[dimension]) ? input[dimension] : null;
  return lengths;
}

/** What goes on a tag for one waiting child: whole centimetres, never shorter. */
export function askOf(hanger: Pick<Hanger, "sleeveReach">): AskDTO {
  const from = Math.ceil(hanger.sleeveReach / UM_PER_CM);
  return { from, to: Math.max(from, Math.floor((hanger.sleeveReach + ROOM_TO_GROW.sleeveReach) / UM_PER_CM)) };
}

/** A coat was kept for them twice, and nobody came or looked. Others would wait for each of these weeks. */
export const rests = ({ hook }: Pick<Hanger, "hook">): boolean => (hook?.away ?? 0) >= MAX_AWAY;

/** An old coat that is not from here, before anybody at the counter has taped it. */
const isUnknown = ({ title }: Piece): boolean => title === "";

/** "kdt 417", "KDT417" and "KDT-417" are the same code. */
export function normalCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export class ClosetStore {
  readonly #now: () => number;
  #disk: ClosetDisk | null;
  readonly #asideMs: number;
  readonly #readyMs: number;
  readonly #maxPieces: number;
  readonly #maxHangers: number;
  readonly #maxUnread: number;
  readonly #maxHooks: number;
  readonly #maxTags: number;
  readonly #share: number;
  readonly #onDropped: (shas: string[]) => void;
  readonly #pieces = new Map<string, Piece>();
  readonly #hangers = new Map<string, Hanger>();
  readonly #tags = new Map<string, Tag>();
  #model: Model | null = null;
  #run: Run | null = null;
  /** The run that is being worked on from here. Whoever does that holds on to this very object. */
  #ours: Run | null = null;
  #takes: number[] = [];
  #missed = 0;
  /** Who gets what, as of the last change. */
  #plan: Plan = { lines: [], left: [], spare: [], wanted: [] };

  constructor(options: ClosetOptions) {
    this.#now = options.now;
    this.#disk = options.disk ?? null;
    this.#asideMs = options.asideMs ?? 2 * DAY;
    this.#readyMs = options.readyMs ?? 7 * DAY;
    this.#maxPieces = options.maxPieces ?? 400;
    this.#maxHangers = options.maxHangers ?? 400;
    this.#maxUnread = options.maxUnread ?? 100;
    this.#maxHooks = options.maxHooks ?? 12;
    this.#maxTags = options.maxTagsPerVisitor ?? 2;
    this.#share = options.share ?? 1;
    this.#onDropped = options.onDropped ?? (() => undefined);
    const start = this.#disk?.load() ?? options.start ?? null;
    if (start) this.#fill(start);
  }

  #fill(state: ClosetState): void {
    // Copied, so a visitor's practice closet never changes the one it came from.
    const copy = structuredClone(state);
    for (const all of [this.#pieces, this.#hangers, this.#tags]) all.clear();
    for (const piece of copy.pieces) {
      // From before there was a pool: then nobody counted, and it was one kid.
      if (piece.audience === "child" && piece.status === "gone") Object.assign(piece, { kids: piece.kids ?? 1, moved: piece.moved ?? 1 });
      this.#pieces.set(piece.id, piece);
    }
    for (const hanger of copy.hangers) {
      // Once a coat fits, nobody needs their two numbers. That was not so from the start.
      if (hanger.status === "filled") hanger.sleeveReach = hanger.flatWidth = 0;
      this.#hangers.set(hanger.id, hanger);
    }
    for (const tag of copy.tags) this.#tags.set(tag.key, { ...tag, asked: tag.asked ?? null });
    this.#model = copy.model;
    this.#run = copy.run && copy.run.id === this.#ours?.id ? this.#ours : copy.run;
    this.#takes = copy.takes;
    this.#missed = copy.missed;
    this.#settle();
  }

  /** Nobody comes back to this one. What is still being made for it is written down nowhere. */
  leave(): void {
    this.#disk = null;
  }

  /** Before anything is read or changed: is this still what the closet has? */
  #catchUp(): void {
    const news = this.#disk?.news?.();
    if (news) this.#fill(news);
  }

  /* ------------------------------- reading ------------------------------- */

  snapshot(): ClosetState {
    this.sweep();
    return structuredClone(this.#state());
  }

  /** Newest first, so a coat that came in today is seen today. */
  pieces(audience?: Audience): Piece[] {
    this.sweep();
    return [...this.#pieces.values()]
      .filter((piece) => piece.status !== "gone" && (!audience || piece.audience === audience))
      .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  }

  piece(id: string): Piece | null {
    this.sweep();
    const piece = this.#pieces.get(id);
    return piece && piece.status !== "gone" ? piece : null;
  }

  /** Also coats that have gone home, for the tag of whoever has them now. */
  everything(): Iterable<Piece> {
    this.#catchUp();
    return this.#pieces.values();
  }

  pieceOf(tag: Tag): Piece | null {
    return this.#pieces.get(tag.pieceId) ?? null;
  }

  /** A coat that somebody has on, or had on. */
  worn(id: string | null): Piece | null {
    return this.#pieces.get(id ?? "") ?? null;
  }

  /** Every child still waiting, longest wait first. Not who is trying one on at home: there is nothing to do for them. */
  hangers(): Hanger[] {
    this.sweep();
    return [...this.#hangers.values()].filter((hanger) => hanger.status !== "filled" && !hanger.hook?.tries).sort((a, b) => a.since - b.since || a.id.localeCompare(b.id));
  }

  hanger(id: string | null): Hanger | null {
    return id ? (this.#hangers.get(id) ?? null) : null;
  }

  hangerByKey(key: string): Hanger | null {
    this.sweep();
    for (const hanger of this.#hangers.values()) if (hanger.key === key) return hanger;
    return null;
  }

  hangerByCode(code: string): Hanger | null {
    this.sweep();
    const wanted = normalCode(code);
    for (const hanger of this.#hangers.values()) if (normalCode(hanger.code) === wanted) return hanger;
    return null;
  }

  /** Every kid behind one link, in the order their hooks went up. */
  hooksOf(key: string): Hanger[] {
    this.sweep();
    return this.#hooks(key);
  }

  #hooks(key: string): Hanger[] {
    return [...this.#hangers.values()].filter((hanger) => hanger.key === key && hanger.hook !== undefined);
  }

  /** Coats that may still come back, with the code of whoever has them: an old one, one that was no good at home, or one they are trying on there. */
  out(): Array<{ hanger: Hanger; piece: Piece }> {
    this.sweep();
    return [...this.#hangers.values()].flatMap((hanger) => {
      const { hook, pieceId } = hanger;
      if (!hook) return [];
      const theirs = [hook.keeps ? null : hook.old, ...(hook.back ?? []), hook.tries && !this.#giver(hanger) ? pieceId : null];
      return theirs.flatMap((id) => {
        const piece = this.#pieces.get(id ?? "");
        return piece ? [{ hanger, piece }] : [];
      });
    });
  }

  /** How many kids can move up, one after the other, because of this coat. */
  lineOf(pieceId: string): number {
    return this.#plan.lines.find(([first]) => first?.coat === pieceId)?.length ?? 0;
  }

  /** The one coat that would help the most, if it came in: what somebody in line needs, and how many kids could move up. */
  best(): { need: Need; helps: number } | null {
    // Kids without a coat come first in that list, also where such a coat would help nobody else.
    const most = this.#plan.wanted.find(({ helps }) => helps > 1);
    const hanger = most && this.#hangers.get(most.kid);
    return hanger ? { need: { sleeveReach: hanger.sleeveReach, flatWidth: hanger.flatWidth }, helps: most.helps } : null;
  }

  hangerFor(pieceId: string): Hanger | null {
    for (const hanger of this.#hangers.values()) if (hanger.pieceId === pieceId && hanger.status === "ready") return hanger;
    return null;
  }

  tag(key: string): Tag | null {
    this.sweep();
    return this.#tags.get(key) ?? null;
  }

  /** The tag with this number. A number is used again only long after its pair is finished. */
  tagByNo(no: string): Tag | null {
    this.sweep();
    let found: Tag | null = null;
    for (const tag of this.#tags.values()) if (tag.no === no.trim() && (!found || tag.createdAt > found.createdAt)) found = tag;
    return found;
  }

  tagOf(pieceId: string): Tag | null {
    for (const tag of this.#tags.values()) if (tag.pieceId === pieceId) return tag;
    return null;
  }

  /** The other half of a tag has gone home with a child. */
  wentHome(tag: Tag): boolean {
    return tag.small !== null && tag.small.fit === true;
  }

  /** Tags whose other half is still at the closet, oldest first. One that asked for nothing has no other half. */
  openHalves(): Tag[] {
    this.sweep();
    return [...this.#tags.values()].filter((tag) => tag.small === null && tag.askFor !== null).sort((a, b) => a.createdAt - b.createdAt);
  }

  /** What a coat's tag asks for. null: nothing, it is simply free. */
  ask(piece: Piece): AskDTO | null {
    const hanger = this.hanger(piece.askFor);
    return hanger ? askOf(hanger) : null;
  }

  /**
   * What would still help, for somebody with a taken tag: the size that was
   * written on it, or if that child has a coat by now, whoever has waited
   * longest.
   */
  askOfTag(tag: Tag): AskDTO | null {
    if (tag.small || tag.askFor === null) return null;
    const piece = this.#pieces.get(tag.pieceId);
    if (piece && !piece.asks) return null;
    const open = this.#openHangers();
    const hanger = open.find((each) => each.id === tag.askFor) ?? open[0];
    return hanger ? askOf(hanger) : null;
  }

  /** Children whose size may be put on a tag: first who has no coat at all, then the longest wait. */
  #openHangers(): Hanger[] {
    const has = ({ hook }: Hanger) => Number(hook !== undefined && (hook.own || hook.wears !== null));
    return [...this.#hangers.values()]
      .filter((hanger) => hanger.status === "waiting" && hanger.show && !rests(hanger))
      .sort((a, b) => has(a) - has(b) || a.since - b.since || a.id.localeCompare(b.id));
  }

  get model(): Model | null {
    this.sweep();
    return this.#model;
  }

  get run(): Run | null {
    this.#catchUp();
    return this.#run;
  }

  counts(): CountsDTO {
    this.sweep();
    const counts: CountsDTO = { smallIn: 0, smallOut: 0, waiting: 0, coatsOut: 0, extra: 0, checked: 0, true: 0 };
    for (const tag of this.#tags.values()) if (tag.status === "taken") counts.coatsOut += 1;
    for (const hanger of this.#hangers.values()) if (hanger.status === "waiting") counts.waiting += 1;
    for (const piece of this.#pieces.values()) {
      if (piece.already !== undefined) counts.smallIn += 1;
      if (piece.already === false) counts.extra += 1;
      if (piece.audience === "child") counts.smallOut += piece.kids ?? 0;
      if (piece.worn && piece.worn.verdict !== null) {
        counts.checked += 1;
        if (piece.worn.verdict) counts.true += 1;
      }
    }
    return counts;
  }

  takes(): TakesDTO | null {
    if (this.#takes.length === 0) return null;
    const sorted = [...this.#takes].sort((a, b) => a - b);
    const half = sorted.length / 2;
    const middleMs = sorted.length % 2 === 1 ? sorted[Math.floor(half)]! : Math.round((sorted[half - 1]! + sorted[half]!) / 2);
    return { count: sorted.length, middleMs, slowestMs: sorted[sorted.length - 1]!, missed: this.#missed };
  }

  /** How many kids have gone home in a coat because this one came in. */
  movedBy(pieceId: string): number {
    return this.#pieces.get(pieceId)?.moved ?? 0;
  }

  /** Every picture this closet still needs, by its SHA. */
  usedPictures(): Set<string> {
    const used = new Set<string>();
    if (this.#model) used.add(this.#model.photo.sha);
    for (const piece of this.#pieces.values()) {
      if (piece.photo) used.add(piece.photo.sha);
      if (piece.cut) used.add(piece.cut.sha);
      if (piece.worn) used.add(piece.worn.picture.sha);
    }
    return used;
  }

  /* ------------------------------- the rail ------------------------------ */

  /** Is this number free for a new paper tag? */
  isFreeNo(no: string): boolean {
    this.#catchUp();
    return !this.#usedNumbers().has(no);
  }

  /** The next paper tag: one more than the highest in use, from 1 to 9999. */
  nextNo(): string {
    const used = this.#usedNumbers();
    let next = Math.max(0, ...[...used].map(Number)) + 1;
    if (next > 9999) for (next = 1; used.has(String(next)); next += 1);
    return String(next);
  }

  /** Hang a grown-up's coat. null when the closet is full or the number is taken. */
  hang(input: NewPiece & { no: string | null; asks: boolean }): Piece | null {
    this.#catchUp();
    const no = input.no ?? this.nextNo();
    if (!this.isFreeNo(no)) return null;
    const piece = this.#add({ ...input, no, audience: "adult" });
    if (!piece) return null;
    piece.asks = input.asks;
    this.#settle();
    this.#save();
    return piece;
  }

  #add(input: NewPiece & { no: string | null; audience: Audience }): Piece | null {
    if ([...this.#pieces.values()].filter((piece) => piece.status !== "gone").length >= this.#maxPieces) return null;
    return this.#write(input);
  }

  #write(input: NewPiece & { no: string | null; audience: Audience }): Piece {
    const piece: Piece = {
      id: newId(),
      no: input.no,
      title: input.title,
      audience: input.audience,
      color: input.color,
      lengths: cleanLengths(input.lengths),
      photo: input.photo,
      cut: input.cut,
      worn: null,
      attempt: 1,
      asks: false,
      askFor: null,
      status: "rail",
      createdAt: this.#now(),
      leftAt: null,
    };
    this.#pieces.set(piece.id, piece);
    return piece;
  }

  /** Take a coat out of the closet altogether. */
  remove(id: string): boolean {
    const piece = this.piece(id);
    if (!piece) return false;
    const again = [...this.#hangers.values()].filter((hanger) => hanger.pieceId === id && hanger.status === "ready");
    for (const hanger of again) this.#waitAgain(hanger);
    for (const [key, tag] of this.#tags) {
      if (tag.pieceId === id && tag.status === "aside") this.#tags.delete(key);
      else if (tag.small?.pieceId === id && tag.small.fit !== true) tag.small = null;
    }
    const pictures = [piece.photo?.sha, piece.cut?.sha, piece.worn?.picture.sha];
    // Worn out. What it has done for the kids who had it still counts, and whoever brought it still reads so on their half.
    if (piece.kids || piece.moved) Object.assign(piece, { status: "gone", leftAt: this.#now(), photo: null, cut: null, worn: null } satisfies Partial<Piece>);
    else this.#pieces.delete(id);
    this.#settle();
    this.#save();
    this.#drop(pictures);
    return true;
  }

  /* -------------------------- the volunteer's pictures ------------------- */

  setModel(model: Omit<Model, "addedAt">): void {
    this.#catchUp();
    const old = this.#model;
    const pictures = this.#undress();
    this.#model = { ...model, addedAt: this.#now() };
    this.#run = null;
    this.#save();
    this.#drop([old?.photo.sha, ...pictures]);
  }

  /** One button: the photo and every picture made from it. */
  removeModel(): boolean {
    this.#catchUp();
    if (!this.#model) return false;
    const sha = this.#model.photo.sha;
    const pictures = this.#undress();
    this.#model = null;
    this.#run = null;
    this.#save();
    this.#drop([sha, ...pictures]);
    return true;
  }

  #undress(): string[] {
    const pictures: string[] = [];
    for (const piece of this.#pieces.values()) {
      if (!piece.worn) continue;
      pictures.push(piece.worn.picture.sha);
      piece.worn = null;
    }
    return pictures;
  }

  setWorn(id: string, worn: Worn): boolean {
    const piece = this.piece(id);
    // The volunteer may have withdrawn while the picture was being made.
    if (!piece || !this.#model || this.#model.photo.sha !== worn.model) return false;
    const old = piece.worn?.picture.sha;
    piece.worn = worn;
    this.#save();
    if (old && old !== worn.picture.sha) this.#drop([old]);
    return true;
  }

  /** Somebody held the real coat next to the picture. */
  judge(id: string, verdict: boolean, wrong: WrongPart | null): boolean {
    const piece = this.piece(id);
    if (!piece?.worn) return false;
    piece.worn.verdict = verdict;
    piece.worn.wrong = verdict ? null : wrong;
    this.#save();
    return true;
  }

  /** Clothsy has answered for good. The next picture of this coat is a new one. */
  answered(id: string): void {
    this.#catchUp();
    const piece = this.#pieces.get(id);
    if (!piece) return;
    piece.attempt += 1;
    this.#save();
  }

  setRun(run: Run | null): void {
    this.#catchUp();
    this.#run = this.#ours = run;
    this.#save();
  }

  /** The run was changed in place. */
  touchRun(): void {
    this.#catchUp();
    this.#save();
  }

  addTake(ms: number): void {
    this.#catchUp();
    this.#takes.push(ms);
    if (this.#takes.length > MAX_TAKES) this.#takes.shift();
    this.#save();
  }

  /** -1 takes one back: somebody goes on waiting for it after all. */
  addMiss(by: 1 | -1 = 1): void {
    this.#catchUp();
    this.#missed = Math.max(0, this.#missed + by);
    this.#save();
  }

  /* --------------------------------- tags -------------------------------- */

  /** What is being kept for a visitor. */
  tagsOf(sessionId: string): Tag[] {
    this.sweep();
    const holder = holderOf(sessionId);
    return [...this.#tags.values()].filter((tag) => tag.holder === holder && tag.status === "aside");
  }

  /** Keep a grown-up's coat for somebody. Asking twice returns the same tag. */
  take(pieceId: string, sessionId: string): TakeResult {
    const mine = this.tagsOf(sessionId);
    const holder = holderOf(sessionId);
    const piece = this.piece(pieceId);
    if (!piece || piece.audience !== "adult" || piece.no === null) return { ok: false, reason: "gone" };
    const already = mine.find((tag) => tag.pieceId === pieceId);
    if (already) return { ok: true, tag: already };
    if (piece.status === "aside") return { ok: false, reason: "taken" };
    if (mine.length >= this.#maxTags) return { ok: false, reason: "too-many" };
    if (this.#keptEnough("adult")) return { ok: false, reason: "enough" };

    const now = this.#now();
    const tag: Tag = { no: piece.no, key: newKey(), pieceId, holder, askFor: piece.askFor, asked: this.ask(piece), status: "aside", createdAt: now, expiresAt: now + this.#asideMs, small: null };
    piece.status = "aside";
    this.#tags.set(tag.key, tag);
    this.#save();
    return { ok: true, tag };
  }

  /**
   * Is as much of this rail being kept from home as may be? Nobody has to say
   * who they are to keep a coat, so this is what stops one person, or one
   * program, from emptying the closet from a distance. Two always work.
   */
  #keptEnough(audience: Audience): boolean {
    const here = [...this.#pieces.values()].filter((piece) => piece.audience === audience && (piece.status === "rail" || piece.status === "aside"));
    const kept = here.filter((piece) => piece.status === "aside" && (audience === "adult" || this.hangerFor(piece.id)?.read === false)).length;
    return kept >= Math.max(2, Math.ceil(here.length * this.#share));
  }

  /** Change your mind. The coat goes back on the rail for somebody else. */
  letGo(key: string): boolean {
    const tag = this.tag(key);
    if (!tag || tag.status !== "aside") return false;
    this.#backOnRail(tag.pieceId);
    this.#tags.delete(key);
    this.#askAgain();
    this.#save();
    return true;
  }

  /**
   * The grown-up is wearing it home. Works for a coat that was kept for them
   * and for one they simply took off the rail at the closet.
   */
  handOver(no: string): Tag | null {
    this.sweep();
    let tag = this.tagByNo(no);
    if (!tag || tag.status !== "aside") {
      const piece = [...this.#pieces.values()].find((each) => each.no === no && each.audience === "adult" && each.status === "rail");
      if (!piece) return null;
      const now = this.#now();
      tag = { no, key: newKey(), pieceId: piece.id, holder: "", askFor: piece.askFor, asked: this.ask(piece), status: "aside", createdAt: now, expiresAt: now, small: null };
      this.#tags.set(tag.key, tag);
    }
    const piece = this.#pieces.get(tag.pieceId);
    if (!piece) return null;
    tag.status = "taken";
    piece.status = "gone";
    piece.askFor = null;
    piece.leftAt = this.#now();
    this.#askAgain();
    this.#save();
    return tag;
  }

  /**
   * That was the wrong number. The coat hangs there again, or is kept again
   * for whoever kept it at home, with the size its paper tag asks for. Not
   * once a small coat carries the other half: then the pair is real.
   */
  takeBack(no: string): boolean {
    const tag = this.tagByNo(no);
    const piece = tag ? this.#pieces.get(tag.pieceId) : undefined;
    if (!tag || !piece || tag.status !== "taken" || (tag.holder === "" && tag.small !== null)) return false;
    piece.status = tag.holder === "" ? "rail" : "aside";
    piece.askFor = tag.askFor;
    piece.leftAt = null;
    if (tag.holder === "") this.#tags.delete(tag.key);
    else tag.status = "aside";
    this.#askAgain();
    this.#save();
    return true;
  }

  /* ------------------------------- hangers ------------------------------- */

  /** A size that is not here. Straight on a tag only when a volunteer wrote it down. */
  askForSize(input: { size: string; sleeveReach: number; flatWidth: number; show: boolean; up: boolean }): Hanger | null {
    this.sweep();
    const hanger = this.#newHanger({ ...input, key: newKey() });
    if (!hanger) return null;
    this.#settle();
    this.#save();
    return hanger;
  }

  #newHanger(input: Need & { key: string; size: string; show: boolean; up: boolean }): Hanger | null {
    if (!isValidLengthUm(input.sleeveReach) || !isValidLengthUm(input.flatWidth)) return null;
    // A hook stays when its kid has a coat, and takes no place in line then. Only there have to be fewer than somebody could make up.
    const open = [...this.#hangers.values()].filter((hanger) => hanger.status !== "filled");
    if (open.length >= this.#maxHangers || this.#hangers.size >= MOST_HOOKS * this.#maxHangers) return null;
    if (!input.up && open.filter((hanger) => !hanger.read).length >= this.#maxUnread) return null;
    const hanger: Hanger = {
      id: newId(),
      key: input.key,
      code: this.#newCode(),
      size: input.size,
      sleeveReach: input.sleeveReach,
      flatWidth: input.flatWidth,
      status: input.up ? "waiting" : "asked",
      read: input.up,
      show: input.show,
      since: this.#now(),
      pieceId: null,
      readyUntil: null,
      doneAt: null,
      filledBy: null,
      tried: [],
    };
    this.#hangers.set(hanger.id, hanger);
    return hanger;
  }

  /** A volunteer has read it and it belongs on the list. */
  hangUp(id: string): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.status !== "asked") return false;
    hanger.read = true;
    hanger.status = "waiting";
    this.#settle();
    this.#save();
    return true;
  }

  setShow(id: string, show: boolean): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.status === "filled") return false;
    hanger.show = show;
    if (!show) this.#unwrite(id);
    this.#settle();
    this.#save();
    return true;
  }

  /** The family no longer needs it, or a volunteer clears a mistake. */
  takeDown(id: string): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger) return false;
    this.#forget(hanger);
    this.#settle();
    this.#save();
    return true;
  }

  /** And nothing about them stays behind. */
  #forget(hanger: Hanger): void {
    // It went home with them, and they need no hook any more. So it fits.
    if (hanger.hook?.tries && !this.#giver(hanger)) this.#sure(hanger);
    this.#waitAgain(hanger);
    if (hanger.hook) this.#noOld(hanger.hook);
    this.#hangers.delete(hanger.id);
    this.#unwrite(hanger.id);
  }

  /** The closet bought or found one itself: no child should wait for a stranger. */
  filledElsewhere(id: string): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.status === "filled" || hanger.hook?.tries) return false;
    this.#waitAgain(hanger);
    this.#fits(hanger, null);
    this.#settle();
    this.#save();
    return true;
  }

  /** A family found a coat on the rail themselves: keep it under their code. */
  keep(hangerId: string, pieceId: string): "kept" | "taken" | "enough" {
    const piece = this.piece(pieceId);
    const hanger = this.#hangers.get(hangerId);
    if (!hanger || !piece || piece.audience !== "child" || piece.status !== "rail") return "taken";
    if (hanger.status !== "asked" && hanger.status !== "waiting") return "taken";
    if (!hanger.read && this.#keptEnough("child")) return "enough";
    this.#ready(hanger, piece);
    this.#settle();
    this.#save();
    return "kept";
  }

  /**
   * A small coat comes over the counter. It gets the other half of a tag,
   * and is kept for the child who is first in line for it.
   *
   * With a number, it carries that number. Without one, or when that number
   * has no half left here, it completes the oldest coat that has gone home
   * without one: a grown-up who had nothing to bring still gets their pair.
   */
  handIn(input: NewPiece & { no: string | null; already: boolean | null }): HandIn | null {
    const named = input.no ? this.tagByNo(input.no) : null;
    const tag = named && named.small === null && named.askFor !== null ? named : (this.openHalves().find((each) => each.status === "taken") ?? null);
    const piece = this.#add({ ...input, no: tag?.no ?? null, audience: "child" });
    if (!piece) return null;
    piece.already = input.already;
    if (tag) tag.small = { pieceId: piece.id, at: this.#now(), already: input.already, fit: null };
    this.#settle();
    this.#save();
    return { piece, hanger: this.hangerFor(piece.id), tag };
  }

  /** A child simply put on a coat from the rail for kids. With a code: one who is in line, and then their wait is over. */
  smallHome(id: string, code: string | null = null): boolean {
    const piece = this.piece(id);
    if (!piece || piece.audience !== "child" || piece.status !== "rail") return false;
    if (code !== null) {
      const hanger = this.hangerByCode(code);
      if (!hanger || hanger.status === "filled" || hanger.hook?.tries) return false;
      // Another one was kept for them, and they like this one better.
      this.#waitAgain(hanger);
      this.#ready(hanger, piece);
      return this.collected(code, id, "fits") !== null;
    }
    this.#goesHome(piece);
    this.#settle();
    this.#save();
    return true;
  }

  #goesHome(piece: Piece): void {
    for (const tag of this.#tags.values()) if (tag.small?.pieceId === piece.id) tag.small.fit = true;
    piece.kids = (piece.kids ?? 0) + 1;
    const first = this.#pieces.get(piece.first ?? "") ?? piece;
    for (const each of new Set([piece, first])) each.moved = (each.moved ?? 0) + 1;
    piece.status = "gone";
    piece.leftAt = this.#now();
  }

  /** They have one that fits. Nobody needs their two numbers any more, so they are gone. null: it did not come from here. */
  #fits(hanger: Hanger, piece: Piece | null): void {
    const { hook } = hanger;
    hanger.status = "filled";
    hanger.filledBy = piece ? "swap" : "closet";
    hanger.doneAt = this.#now();
    hanger.pieceId = piece?.id ?? null;
    hanger.readyUntil = null;
    hanger.sleeveReach = hanger.flatWidth = 0;
    hanger.tried = [];
    delete hanger.missed;
    if (!hook) return;
    delete hook.tries;
    const last = hook.wears ?? (hook.own ? this.#unknown().id : null);
    if (last !== null) {
      this.#noOld(hook);
      hook.old = last;
    }
    hook.wears = piece?.id ?? null;
    hook.own = piece === null;
  }

  /** The coat they came in, if it is not from here. Nobody has taped it, so nobody can plan with it before it is back. */
  #unknown(): Piece {
    const piece = this.#write({ title: "", color: "#8d9296", lengths: NOT_TAPED, photo: null, cut: null, no: null, audience: "child" });
    return Object.assign(piece, { status: "gone", leftAt: this.#now(), kids: 0, moved: 0 } satisfies Partial<Piece>);
  }

  /** Nobody asks for their last one any more. */
  #noOld(hook: Hook): void {
    const piece = this.#pieces.get(hook.old ?? "");
    if (piece && isUnknown(piece) && piece.status === "gone") this.#pieces.delete(piece.id);
    hook.old = null;
    delete hook.keeps;
  }

  /**
   * At the counter, with the very coat that the volunteer has in hand. By now
   * another one may be kept under that code. "no": it keeps their place, and
   * is never offered to them again. "tries": only from the pool, where they
   * can say on their page how it went.
   */
  collected(code: string, pieceId: string, how: "fits" | "no" | "tries"): Hanger | null {
    const hanger = this.hangerByCode(code);
    const piece = this.#pieces.get(pieceId);
    if (!hanger || hanger.status !== "ready" || hanger.pieceId !== pieceId || !piece || hanger.hook?.tries || (how === "tries" && !hanger.hook)) return null;
    // A volunteer has met them now.
    hanger.read = true;
    if (how === "fits") {
      this.#goesHome(piece);
      this.#fits(hanger, piece);
    } else if (how === "tries") {
      hanger.hook!.tries = true;
      hanger.readyUntil = this.#now() + TRY_AT_HOME;
      Object.assign(piece, { status: "gone", leftAt: this.#now(), kids: piece.kids ?? 0, moved: piece.moved ?? 0 } satisfies Partial<Piece>);
    } else {
      hanger.tried.push(piece.id);
      this.#waitAgain(hanger);
    }
    this.#settle();
    this.#save();
    return hanger;
  }

  /** They had it at home, and it fits. */
  #sure(hanger: Hanger): void {
    const piece = this.#pieces.get(hanger.pieceId!)!;
    const hook = this.#giver(hanger)?.hook;
    if (hook) {
      piece.first = this.#firstOf(hook.wears, piece);
      this.#noOld(hook);
    }
    this.#goesHome(piece);
    this.#fits(hanger, piece);
  }

  /** At home, and no good. If it is not what somebody there has outgrown, it has to come back. */
  #noGood(hanger: Hanger): void {
    const hook = hanger.hook!;
    if (!this.#giver(hanger)) hook.back = [...(hook.back ?? []), hanger.pieceId!];
    hanger.tried.push(hanger.pieceId!);
    this.#waitAgain(hanger);
  }

  /** Whose old one they are trying on. */
  #giver({ key, pieceId }: Hanger): Hanger | undefined {
    return this.#hooks(key).find(({ hook }) => pieceId !== null && hook!.old === pieceId);
  }

  /** The picture over the hook of whoever has outgrown what this one is trying on. */
  handedDownBy(hanger: Hanger): Card | null {
    return hanger.hook?.tries ? (this.#giver(hanger)?.hook!.card ?? null) : null;
  }

  /* ------------------------------- the pool ------------------------------ */

  /** One more kid in the pool, on a new link or next to the others of the same home. */
  join(input: NewHook): JoinResult {
    this.sweep();
    const others = input.key === null ? [] : this.#hooks(input.key);
    if (input.key !== null && others.length === 0) return { ok: false, reason: "link" };
    if (others.length >= this.#maxHooks) return { ok: false, reason: "enough" };
    // Two with the same picture on one link, and nobody knows any more which kid is which.
    if (others.some(({ hook }) => hook!.card === input.card)) return { ok: false, reason: "card" };
    const hanger = this.#newHanger({ ...input, key: input.key ?? newKey(), size: "" });
    if (!hanger) return { ok: false, reason: "full" };
    hanger.hook = { card: input.card, wears: null, own: input.has, old: null, seen: this.#now() };
    this.#settle();
    this.#save();
    return { ok: true, hanger };
  }

  /** They have a coat from here and no hook yet. With one they can say so when it gets too small. */
  keepHook(id: string, card: Card): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.hook || hanger.status !== "filled") return false;
    hanger.hook = { card, wears: hanger.pieceId, own: hanger.pieceId === null, old: null, seen: this.#now() };
    // They were at the counter for it.
    hanger.read = true;
    this.#save();
    return true;
  }

  /** Somebody opened the link. Written down once a day, so that a hook nobody looks at can go one day. */
  look(key: string): Hanger[] {
    const hooks = this.hooksOf(key);
    let changed = false;
    for (const hanger of hooks) {
      const hook = hanger.hook!;
      // They did not come for it, and nobody else needs it. Here they are.
      const again = hanger.status === "ready" ? undefined : hanger.missed?.find((id) => this.#plan.spare.includes(id));
      if (again !== undefined) {
        hanger.missed = hanger.missed!.filter((id) => id !== again);
        hook.again = again;
      }
      if (again === undefined && !hook.away && hook.seen > this.#now() - DAY) continue;
      Object.assign(hook, { seen: this.#now(), away: 0 });
      changed = true;
    }
    // What one kid has outgrown is for a smaller one at home to try on. Only now, and not when the better one left
    // the closet: a list there that loses two kids at once says who lives together.
    for (const { coat, from, to } of this.#heirs(key)) {
      if (from !== null) continue;
      Object.assign(this.#hangers.get(to)!, { status: "ready", pieceId: coat, readyUntil: this.#now() + TRY_AT_HOME } satisfies Partial<Hanger>).hook!.tries = true;
      changed = true;
    }
    if (changed) {
      this.#settle();
      this.#save();
    }
    return hooks;
  }

  /**
   * They need another one: it got too small, or it is gone. `has`: until then
   * they go on wearing what they have. Whoever was in line already keeps
   * their place, and only the size is another one. So does whoever got one
   * only days ago that turned out to be no good.
   */
  measure(id: string, need: Need, has: boolean): boolean {
    this.sweep();
    const hanger = this.#hangers.get(id);
    if (!hanger?.hook || !isValidLengthUm(need.sleeveReach) || !isValidLengthUm(need.flatWidth)) return false;
    const { hook } = hanger;
    if (hook.tries) this.#noGood(hanger);
    if (hanger.status === "filled") {
      if ((hanger.doneAt ?? 0) <= this.#now() - TRY_AT_HOME) hanger.since = this.#now();
      hanger.doneAt = null;
      hanger.filledBy = null;
    }
    // A coat that is being kept was for the size before.
    this.#waitAgain(hanger);
    this.#unwrite(id);
    hanger.sleeveReach = need.sleeveReach;
    hanger.flatWidth = need.flatWidth;
    if (!has) hook.wears = null;
    hook.own = has && hook.wears === null;
    this.#settle();
    this.#save();
    return true;
  }

  /**
   * From home, about the coat that their page shows. Not this one: their place
   * in line stays, and somebody else gets it. If they have it at home, it has
   * to come back first. `fit`: they have tried it on there, and it fits.
   */
  answer(id: string, pieceId: string, fit: boolean): boolean {
    this.sweep();
    const hanger = this.#hangers.get(id);
    const tries = hanger?.hook?.tries === true;
    if (!hanger || hanger.status !== "ready" || hanger.pieceId !== pieceId || (fit && !tries)) return false;
    if (fit) this.#sure(hanger);
    else if (tries) this.#noGood(hanger);
    else {
      hanger.tried.push(pieceId);
      this.#waitAgain(hanger);
    }
    this.#settle();
    this.#save();
    return true;
  }

  /** The old link is in the wrong hands. Every hook on it gets a new one, and the old one opens nothing. */
  newLink(key: string): string | null {
    const hooks = this.hooksOf(key);
    if (hooks.length === 0) return null;
    const next = newKey();
    for (const hanger of hooks) hanger.key = next;
    this.#save();
    return next;
  }

  /**
   * What one kid has outgrown stays at home if a smaller one there can wear
   * it. It never has to come to the closet for that, and nobody has to ask.
   * Who would get it there, and who theirs, and so on. `since`: outgrown
   * after that.
   */
  #heirs(key: string, since = 0): Pass[] {
    const home = this.#hooks(key);
    const tried = new Set(home.map(({ hook, pieceId }) => (hook!.tries ? pieceId : null)));
    const old = home.flatMap(({ hook, doneAt }) => (hook!.old !== null && !tried.has(hook!.old) && (doneAt ?? 0) >= since ? (this.#pieces.get(hook!.old) ?? []) : []));
    if (old.length === 0) return [];
    const kids = home.filter(({ status }) => status === "waiting" || status === "asked").map((each) => this.#kid(each));
    return passDown(kids, [...old, ...this.#worn(kids)], this.#now()).lines.flat();
  }

  /** They keep their old one, and nobody at the counter asks for it again. */
  keepsOld(code: string): boolean {
    const hook = this.hangerByCode(code)?.hook;
    const old = this.#pieces.get(hook?.old ?? "");
    if (!hook || !old || hook.keeps) return false;
    // Nobody can plan with one that was never taped, not even for a smaller one there.
    if (isUnknown(old)) this.#noOld(hook);
    else hook.keeps = true;
    this.#save();
    return true;
  }

  /** One of `out` is back. It goes in the basket until somebody has looked it over: nobody does that in front of whoever wore it. */
  cameBack(code: string, pieceId: string): Piece | null {
    const hanger = this.hangerByCode(code);
    const piece = this.#pieces.get(pieceId);
    const hook = hanger?.hook;
    if (!hook || !piece) return null;
    if (hook.old === pieceId) {
      // A smaller one at home was to try it on.
      const heir = this.#hooks(hanger.key).find((each) => each.hook!.tries && each.pieceId === pieceId);
      if (heir) this.#waitAgain(heir);
      hook.old = null;
      delete hook.keeps;
      piece.first = this.#firstOf(hook.wears, piece);
      // The half it came with has done its work.
      piece.no = null;
    } else {
      // They had it at home, and it was no good. Maybe this is how they say so.
      if (hook.tries && hanger.pieceId === pieceId && !this.#giver(hanger)) this.#noGood(hanger);
      if (!hook.back?.includes(pieceId)) return null;
      hook.back = hook.back.filter((id) => id !== pieceId);
    }
    piece.status = "basket";
    piece.leftAt = null;
    this.#settle();
    this.#save();
    return piece;
  }

  /** What is in the basket, as it came in. */
  basket(): Piece[] {
    this.sweep();
    return [...this.#pieces.values()].filter((piece) => piece.status === "basket");
  }

  /** Clean, whole and without a name in it. Now it may go to the next kid. `taped`: what it is, if it is not from here. */
  wearable(id: string, taped: NewPiece | null = null): Piece | null {
    const piece = this.piece(id);
    if (!piece || piece.status !== "basket" || isUnknown(piece) !== (taped !== null)) return null;
    if (taped) Object.assign(piece, { ...taped, lengths: cleanLengths(taped.lengths) });
    piece.status = "rail";
    piece.createdAt = this.#now();
    this.#settle();
    this.#save();
    return piece;
  }

  /** Whose coming in made this one free: the coat they wear now, or what made that one free. */
  #firstOf(wears: string | null, piece: Piece): string | undefined {
    const better = this.#pieces.get(wears ?? "");
    const first = better?.first ?? better?.id;
    return first === piece.id ? undefined : first;
  }

  /** As the engine sees them: two lengths, a wait, what they wear, and who they live with. */
  #kid(hanger: Hanger): PoolKid {
    const { id, hook, since, tried, missed = [], key, status, pieceId } = hanger;
    return {
      id,
      need: { sleeveReach: hanger.sleeveReach, flatWidth: hanger.flatWidth },
      wears: hook?.wears ?? (hook?.own ? `own:${id}` : null),
      waits: true,
      since,
      next: status === "ready" ? pieceId : null,
      not: [...tried, ...missed, ...(hook?.old ? [hook.old] : [])],
      home: hook ? key : undefined,
    };
  }

  /** What these kids have on. Nobody has taped a coat that is not from here. */
  #worn(kids: readonly PoolKid[]): PoolCoat[] {
    return kids.flatMap(({ wears }) => (wears === null ? [] : [{ id: wears, lengths: this.#pieces.get(wears)?.lengths ?? NOT_TAPED }]));
  }

  /**
   * After every change all kids and all coats are planned anew, at once. Only
   * the first coat of a line is here, so that one is kept for its kid. What
   * comes after it is a plan and no promise, and nobody is told of it.
   */
  #settle(): void {
    // What a smaller kid at home is going to get is as good as theirs, so nothing else is kept for them. They hear of it when somebody opens the link.
    const homes = new Set([...this.#hangers.values()].flatMap(({ key, hook }) => (hook?.old ? [key] : [])));
    const heirs = new Map([...homes].flatMap((key) => this.#heirs(key, this.#now() - TRY_AT_HOME)).map(({ coat, to }) => [to, coat]));
    const kids = [...this.#hangers.values()]
      .filter((hanger) => (hanger.status === "waiting" && !rests(hanger)) || hanger.status === "ready")
      .map((hanger) => this.#kid(hanger))
      .map((kid) => ({ ...kid, next: kid.next ?? heirs.get(kid.id) ?? null }));
    const coats = new Map<string, PoolCoat>(this.#worn(kids).map((coat) => [coat.id, coat]));
    for (const piece of this.#pieces.values()) if (piece.audience === "child" && (piece.status === "rail" || piece.status === "aside")) coats.set(piece.id, piece);
    for (const { next } of kids) if (next !== null) coats.set(next, this.#pieces.get(next)!);
    this.#plan = this.#passDown(kids, [...coats.values()]);
    for (const [first] of this.#plan.lines) {
      const [hanger, piece] = [this.#hangers.get(first!.to), this.#pieces.get(first!.coat)];
      if (hanger?.status === "waiting" && piece?.status === "rail") this.#ready(hanger, piece);
    }
    this.#askAgain();
  }

  /** Who gets which coat. Made-up sizes come after everybody who is there. */
  #passDown(kids: readonly PoolKid[], coats: readonly PoolCoat[]): Plan {
    const examples = kids.filter(({ id }) => this.#hangers.get(id)!.example);
    const theirs = new Set(examples.map(({ next }) => next));
    const plan = passDown(
      kids.filter((kid) => !examples.includes(kid)),
      coats.filter(({ id }) => !theirs.has(id)),
      this.#now(),
    );
    if (examples.length === 0) return plan;
    const rest = passDown(
      examples,
      coats.filter(({ id }) => theirs.has(id) || plan.spare.includes(id)),
      this.#now(),
    );
    return { lines: [...plan.lines, ...rest.lines], left: [...plan.left, ...rest.left], spare: rest.spare, wanted: [...plan.wanted, ...rest.wanted] };
  }

  /* -------------------------------- upkeep ------------------------------- */

  /** What was kept and never collected goes to the next person. */
  sweep(): void {
    this.#catchUp();
    const now = this.#now();
    let changed = false;
    for (const [key, tag] of this.#tags) {
      if (tag.status === "aside" && tag.expiresAt <= now) {
        this.#backOnRail(tag.pieceId);
        this.#tags.delete(key);
        changed = true;
      }
    }
    for (const hanger of this.#hangers.values()) {
      if (hanger.status === "ready" && hanger.readyUntil !== null && hanger.readyUntil <= now) {
        changed = true;
        if (hanger.hook?.tries) {
          // What they took home fits. But if it was only there already, and nobody has said a word, they are in line again.
          if (this.#giver(hanger)) this.#waitAgain(hanger);
          else this.#sure(hanger);
          continue;
        }
        // Once is enough: otherwise it goes back and forth between the first two in line, and the third never hears of it.
        // If nobody else needs it, it hangs on the rail, and a family with a hook gets a second chance. A third would
        // let somebody who only ever looks keep it from everybody.
        if (hanger.pieceId && hanger.read) {
          if (hanger.hook?.again === hanger.pieceId) hanger.tried.push(hanger.pieceId);
          else hanger.missed = [...(hanger.missed ?? []), hanger.pieceId];
        }
        if (hanger.hook) hanger.hook.away = (hanger.hook.away ?? 0) + 1;
        this.#waitAgain(hanger);
      }
    }
    // A filled size has done its work. Until then the family's page still says so. One that nobody ever read has nobody looking for it.
    // A hook stays for the next winter, for as long as somebody still opens its link.
    for (const hanger of [...this.#hangers.values()]) {
      const { status, doneAt, hook, since } = hanger;
      const over = hook ? hook.seen <= now - KEEP_HOOK : status === "filled" && doneAt !== null && doneAt <= now - KEEP_FILLED;
      if (over || (status === "asked" && (hook?.seen ?? since) <= now - KEEP_UNREAD)) {
        this.#forget(hanger);
        changed = true;
      }
    }
    if (changed) {
      this.#settle();
      this.#save();
    }
    // The volunteer's release has an end date, and this is what it means.
    if (this.#model && this.#model.until <= now) this.removeModel();
  }

  #ready(hanger: Hanger, piece: Piece): void {
    hanger.status = "ready";
    hanger.pieceId = piece.id;
    // Kept from home, by somebody nobody has met yet: as long as for a grown-up.
    hanger.readyUntil = this.#now() + (hanger.read ? this.#readyMs : this.#asideMs);
    piece.status = "aside";
  }

  /** A family took its size back. Paper that is out there we cannot reach, the halves on screens we can. */
  #unwrite(hangerId: string): void {
    for (const tag of this.#tags.values()) if (tag.askFor === hangerId) tag.asked = null;
  }

  /** Back in line, in the same place as before. What was kept for them hangs there again. */
  #waitAgain(hanger: Hanger): void {
    if (hanger.status === "ready" && hanger.pieceId) this.#backOnRail(hanger.pieceId);
    delete hanger.hook?.tries;
    hanger.status = hanger.read ? "waiting" : "asked";
    hanger.pieceId = null;
    hanger.readyUntil = null;
  }

  #backOnRail(pieceId: string): void {
    const piece = this.#pieces.get(pieceId);
    if (piece && piece.status === "aside") piece.status = "rail";
  }

  /**
   * Which size goes on which tag. A tag keeps its size for as long as that
   * child is waiting, because it is written on paper. A new or freed tag
   * takes the size the fewest tags ask for, longest wait first.
   */
  #askAgain(): void {
    const open = this.#openHangers();
    const asked = new Map(open.map((hanger) => [hanger.id, 0]));
    const coats = [...this.#pieces.values()]
      .filter((piece) => piece.audience === "adult" && piece.status !== "gone")
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    for (const piece of coats) {
      if (!piece.asks || piece.askFor === null || !asked.has(piece.askFor)) piece.askFor = null;
      else asked.set(piece.askFor, asked.get(piece.askFor)! + 1);
    }
    if (open.length === 0) return;
    for (const piece of coats) {
      // What hangs on a coat that is being kept is written already.
      if (!piece.asks || piece.askFor !== null || piece.status === "aside") continue;
      let least = open[0]!;
      for (const hanger of open) if (asked.get(hanger.id)! < asked.get(least.id)!) least = hanger;
      piece.askFor = least.id;
      asked.set(least.id, asked.get(least.id)! + 1);
    }
  }

  #usedNumbers(): Set<string> {
    // Finished pairs give their number back after a season.
    const since = this.#now() - 90 * DAY;
    const used = new Set<string>();
    for (const piece of this.#pieces.values()) if (piece.status !== "gone" && piece.no) used.add(piece.no);
    for (const tag of this.#tags.values()) if (tag.status === "aside" || tag.small === null || tag.createdAt > since) used.add(tag.no);
    return used;
  }

  #newCode(): string {
    const used = new Set([...this.#hangers.values()].map((hanger) => hanger.code));
    for (;;) {
      const letters = Array.from({ length: 3 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
      const code = `${letters}-${randomInt(100, 1000)}`;
      if (!used.has(code)) return code;
    }
  }

  /** Pictures nothing needs any more are deleted, not just hidden. */
  #drop(shas: Array<string | undefined>): void {
    const used = this.usedPictures();
    const gone = shas.filter((sha): sha is string => sha !== undefined && !used.has(sha));
    if (gone.length > 0) this.#onDropped(gone);
  }

  #state(): ClosetState {
    return {
      version: 3,
      pieces: [...this.#pieces.values()],
      hangers: [...this.#hangers.values()],
      tags: [...this.#tags.values()],
      model: this.#model,
      run: this.#run,
      takes: this.#takes,
      missed: this.#missed,
    };
  }

  #save(): void {
    this.#disk?.save(this.#state());
  }
}
