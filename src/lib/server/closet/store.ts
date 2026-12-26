import "server-only";

import { createHash, randomBytes, randomInt } from "node:crypto";

import { DIMENSIONS, ROOM_TO_GROW, whatReaches, whoItReaches, type Lengths } from "@/lib/closet/match";
import { UM_PER_CM, isValidLengthUm } from "@/lib/measure/units";
import type { AskDTO, Audience, CountsDTO, ProviderCall, TakesDTO, WrongPart } from "@/lib/shared/contract";

/**
 * Everything one clothing closet knows.
 *
 *   pieces    coats, with a picture and what the tape says
 *   hangers   children who are waiting. A child here is two numbers: no
 *             name, no age, no photo, no contact. The family keeps a private
 *             link, and nothing else exists that could find them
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
  status: "rail" | "aside" | "gone";
  createdAt: number;
  leftAt: number | null;
  /** A small coat that somebody brought: were they giving it away anyway? null: not said. */
  already?: boolean | null;
}

export interface Hanger {
  id: string;
  /** Long and random. The family's private link. */
  key: string;
  /** Short, only to be read out at the counter. */
  code: string;
  /** What people call the size. Volunteers only. */
  size: string;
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
  /** Coats that did not fit, or that nobody came for. Never offered again. */
  tried: string[];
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
/** No B, I, O, S or Z: they are misread as digits on a paper slip. */
const LETTERS = "ACDEFGHJKLMNPQRTUVWXY";
const MAX_TAKES = 1000;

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

  constructor(options: ClosetOptions) {
    this.#now = options.now;
    this.#disk = options.disk ?? null;
    this.#asideMs = options.asideMs ?? 2 * DAY;
    this.#readyMs = options.readyMs ?? 7 * DAY;
    this.#maxPieces = options.maxPieces ?? 400;
    this.#maxHangers = options.maxHangers ?? 400;
    this.#maxUnread = options.maxUnread ?? 100;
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
    for (const piece of copy.pieces) this.#pieces.set(piece.id, piece);
    for (const hanger of copy.hangers) this.#hangers.set(hanger.id, hanger);
    for (const tag of copy.tags) this.#tags.set(tag.key, { ...tag, asked: tag.asked ?? null });
    this.#model = copy.model;
    this.#run = copy.run && copy.run.id === this.#ours?.id ? this.#ours : copy.run;
    this.#takes = copy.takes;
    this.#missed = copy.missed;
    this.#askAgain();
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

  /** Every child still waiting, longest wait first. */
  hangers(): Hanger[] {
    this.sweep();
    return [...this.#hangers.values()].filter((hanger) => hanger.status !== "filled").sort((a, b) => a.since - b.since || a.id.localeCompare(b.id));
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

  /** Children whose size may be put on a tag, longest wait first. */
  #openHangers(): Hanger[] {
    return [...this.#hangers.values()].filter((hanger) => hanger.status === "waiting" && hanger.show).sort((a, b) => a.since - b.since || a.id.localeCompare(b.id));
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
      if (piece.audience === "child" && piece.status === "gone") counts.smallOut += 1;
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
    this.#askAgain();
    this.#save();
    return piece;
  }

  #add(input: NewPiece & { no: string | null; audience: Audience }): Piece | null {
    if ([...this.#pieces.values()].filter((piece) => piece.status !== "gone").length >= this.#maxPieces) return null;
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
    this.#pieces.delete(id);
    for (const hanger of again) this.#match(hanger);
    this.#askAgain();
    this.#save();
    this.#drop([piece.photo?.sha, piece.cut?.sha, piece.worn?.picture.sha]);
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
    const here = [...this.#pieces.values()].filter((piece) => piece.audience === audience && piece.status !== "gone");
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
    if (!isValidLengthUm(input.sleeveReach) || !isValidLengthUm(input.flatWidth)) return null;
    this.sweep();
    const open = [...this.#hangers.values()].filter((hanger) => hanger.status !== "filled");
    if (open.length >= this.#maxHangers) return null;
    if (!input.up && open.filter((hanger) => !hanger.read).length >= this.#maxUnread) return null;
    const hanger: Hanger = {
      id: newId(),
      key: newKey(),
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
    this.#match(hanger);
    this.#askAgain();
    this.#save();
    return hanger;
  }

  /** A volunteer has read it and it belongs on the list. */
  hangUp(id: string): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.status !== "asked") return false;
    hanger.read = true;
    hanger.status = "waiting";
    this.#match(hanger);
    this.#askAgain();
    this.#save();
    return true;
  }

  setShow(id: string, show: boolean): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.status === "filled") return false;
    hanger.show = show;
    if (!show) this.#unwrite(id);
    this.#askAgain();
    this.#save();
    return true;
  }

  /** The family no longer needs it, or a volunteer clears a mistake. */
  takeDown(id: string): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger) return false;
    const pieceId = hanger.status === "ready" ? hanger.pieceId : null;
    this.#hangers.delete(id);
    this.#unwrite(id);
    if (pieceId) this.#offer(pieceId);
    this.#askAgain();
    this.#save();
    return true;
  }

  /** The closet bought or found one itself: no child should wait for a stranger. */
  filledElsewhere(id: string): boolean {
    this.#catchUp();
    const hanger = this.#hangers.get(id);
    if (!hanger || hanger.status === "filled") return false;
    const pieceId = hanger.status === "ready" ? hanger.pieceId : null;
    hanger.status = "filled";
    hanger.filledBy = "closet";
    hanger.doneAt = this.#now();
    hanger.pieceId = null;
    hanger.readyUntil = null;
    if (pieceId) this.#offer(pieceId);
    this.#askAgain();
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
    this.#askAgain();
    this.#save();
    return "kept";
  }

  /**
   * A small coat comes over the counter. It gets the other half of a tag,
   * and is kept for the child who has waited longest of those it reaches.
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
    const hanger = this.#offer(piece.id);
    this.#askAgain();
    this.#save();
    return { piece, hanger, tag };
  }

  /** A child simply put on a coat from the rail for kids. */
  smallHome(id: string): boolean {
    const piece = this.piece(id);
    if (!piece || piece.audience !== "child" || piece.status !== "rail") return false;
    this.#goesHome(piece);
    this.#save();
    return true;
  }

  #goesHome(piece: Piece): void {
    for (const tag of this.#tags.values()) if (tag.small?.pieceId === piece.id) tag.small.fit = true;
    piece.status = "gone";
    piece.leftAt = this.#now();
  }

  /** The child has it on. "Not this one" keeps their place and never offers it again. */
  collected(code: string, fit: boolean): Hanger | null {
    const hanger = this.hangerByCode(code);
    const piece = hanger?.pieceId ? this.#pieces.get(hanger.pieceId) : undefined;
    if (!hanger || hanger.status !== "ready" || !piece) return null;
    if (fit) {
      this.#goesHome(piece);
      hanger.status = "filled";
      hanger.filledBy = "swap";
      hanger.doneAt = this.#now();
      hanger.readyUntil = null;
    } else {
      hanger.tried.push(piece.id);
      hanger.read = true;
      this.#waitAgain(hanger);
      this.#offer(piece.id);
      this.#match(hanger);
    }
    this.#askAgain();
    this.#save();
    return hanger;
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
    const again: Hanger[] = [];
    for (const hanger of this.#hangers.values()) {
      if (hanger.status === "ready" && hanger.readyUntil !== null && hanger.readyUntil <= now) {
        again.push(hanger);
        const pieceId = hanger.pieceId;
        // Once is enough: otherwise it goes back and forth between the first two in line, and the third never hears of it.
        if (pieceId && hanger.read) hanger.tried.push(pieceId);
        this.#waitAgain(hanger);
        // Offered to the others first. If nobody else needs it, it hangs on
        // the rail, where this family can still find it.
        if (pieceId) this.#offer(pieceId, hanger.id);
        changed = true;
      }
    }
    // Another one in their size may have come to the rail for kids while theirs was kept.
    for (const hanger of again) this.#match(hanger);
    // A filled size has done its work. Until then the family's page still says so. One that nobody ever read has nobody looking for it.
    for (const [id, hanger] of this.#hangers) {
      const filled = hanger.status === "filled" && hanger.doneAt !== null && hanger.doneAt <= now - KEEP_FILLED;
      if (filled || (hanger.status === "asked" && hanger.since <= now - KEEP_UNREAD)) {
        this.#hangers.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.#askAgain();
      this.#save();
    }
    // The volunteer's release has an end date, and this is what it means.
    if (this.#model && this.#model.until <= now) this.removeModel();
  }

  /** Give a small coat to whoever has waited longest of those it reaches. */
  #offer(pieceId: string, except: string | null = null): Hanger | null {
    const piece = this.#pieces.get(pieceId);
    if (!piece || piece.status === "gone") return null;
    piece.status = "rail";
    const line = [...this.#hangers.values()]
      .filter((hanger) => hanger.status === "waiting" && hanger.id !== except && !hanger.tried.includes(pieceId))
      .map((hanger) => ({ id: hanger.id, since: hanger.since, lengths: { sleeveReach: hanger.sleeveReach, flatWidth: hanger.flatWidth }, hanger }));
    const first = whoItReaches(piece.lengths, line)[0]?.hanger ?? null;
    if (first) this.#ready(first, piece);
    return first;
  }

  /** The other way round: something on the rail for kids may reach this child already. */
  #match(hanger: Hanger): void {
    if (hanger.status !== "waiting") return;
    const rail = [...this.#pieces.values()].filter((piece) => piece.audience === "child" && piece.status === "rail" && !hanger.tried.includes(piece.id));
    const [piece] = whatReaches(hanger, rail);
    if (piece) this.#ready(hanger, piece);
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

  /** Back in line, in the same place as before. */
  #waitAgain(hanger: Hanger): void {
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
