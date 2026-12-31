import "server-only";

import path from "node:path";

import type { AppMode } from "@/lib/shared/contract";

import { Budget } from "../budget";
import type { ServerConfig } from "../config";
import { Desk } from "../desk";
import { SimulationProvider } from "../providers/simulation";
import type { TryOnProvider } from "../providers/types";
import { MAX_SESSIONS } from "../session-store";
import { Uploads } from "../uploads";
import { FolderCloset, FolderPictures, MemoryPictures, type PictureStore } from "./disk";
import { practiceLook, practiceStart } from "./practice";
import { RailRun } from "./run";
import { ClosetStore, type ClosetDisk, type Photo, type Piece, type Worn } from "./store";

/**
 * One closet with everything it needs to work: what it holds, its pictures,
 * and its own way to a try-on engine. The real closet and every practice
 * closet are the same thing with different parts, so whatever is tried out in
 * a practice closet is the code that runs the real one.
 */
export type Where = "closet" | "practice";

export interface Closet {
  readonly where: Where;
  readonly name: string;
  /** Where and when a coat can be picked up. null: the closet has not said, or it is a practice closet. */
  readonly pickup: string | null;
  readonly store: ClosetStore;
  readonly pictures: PictureStore;
  /** null when live mode has no key. Nothing falls back to a simulation. */
  readonly provider: TryOnProvider | null;
  readonly mode: AppMode;
  readonly budget: Budget;
  /** One upload per picture per day, shared by everybody. */
  readonly uploads: Uploads;
  /** Every try-on goes through here: turns, limits, retries and answers. */
  readonly desk: Desk;
  readonly run: RailRun;
}

type Log = (event: string, data?: Record<string, string | number | boolean | null>) => void;

interface Parts {
  where: Where;
  name: string;
  mode: AppMode;
  store: ClosetStore;
  pictures: PictureStore;
  provider: TryOnProvider | null;
  config: ServerConfig;
  now: () => number;
  log: Log;
  deskTimers?: boolean;
}

function assemble(parts: Parts): Closet {
  const { where, name, mode, store, pictures, provider, config, now, log } = parts;
  const live = where === "closet";
  const budget = new Budget({ provider, now, cap: live ? config.globalGenerationCap : 200, floor: live ? config.creditFloor : 0 });
  const uploads = new Uploads({ now });
  const desk = new Desk({ provider, uploads, budget, now, log, timers: parts.deskTimers });
  const run = new RailRun({ store, pictures, provider, desk, uploads, budget, now, log, requireLabel: config.requireLabel });
  return { where, name, pickup: live ? config.closetPickup : null, store, pictures, provider, mode, budget, uploads, desk, run };
}

const HOUR = 60 * 60 * 1000;

export interface ClosetEnvironment {
  config: ServerConfig;
  provider: TryOnProvider | null;
  now: () => number;
  log: Log;
  deskTimers?: boolean;
}

/** The closet people really come to. On disk, so a restart changes nothing. */
export function openCloset(env: ClosetEnvironment): Closet {
  const { config, now, log } = env;
  const dir = config.dataDir ? path.resolve(/* turbopackIgnore: true */ process.cwd(), config.dataDir) : null;
  const disk = dir ? new FolderCloset(dir, log) : null;
  const pictures = dir ? new FolderPictures(dir) : new MemoryPictures();
  const store = new ClosetStore({
    now,
    disk,
    asideMs: config.holdHours * HOUR,
    share: 0.5,
    onDropped: (shas) => pictures.remove(shas),
  });
  // A release may have ended while the server was off, or while nobody looked.
  store.sweep();
  if (env.deskTimers !== false) setInterval(() => store.sweep(), HOUR).unref();
  // Not while a file that could not be read is lying there: whoever repairs it needs its pictures.
  if (disk?.loaded && !disk.hasUnreadable && pictures instanceof FolderPictures) pictures.tidy(store.usedPictures());
  const closet = assemble({ ...env, where: "closet", name: config.closetName, mode: config.mode, store, pictures });
  closet.run.resume();
  return closet;
}

/** Where the only visitor of a copy without a server keeps their practice closet: in their own browser. */
export interface OwnShelf {
  disk: ClosetDisk;
  pictures: PictureStore;
}

/**
 * A practice closet for each visitor, so one person can be the grown-up, the
 * family and the volunteer in turn without touching anything real. In memory,
 * gone after a while, and never connected to an AI.
 */
export class PracticeClosets {
  readonly #env: Omit<ClosetEnvironment, "provider">;
  readonly #closets = new Map<string, Closet>();
  readonly #pictures: PictureStore;
  readonly #disk: ClosetDisk | null;
  readonly #max: number;
  #untouched: Closet | null = null;

  /** As many as there can be visits, so a closet only ever ends with its own. */
  constructor(env: Omit<ClosetEnvironment, "provider">, max = MAX_SESSIONS, shelf: OwnShelf | null = null) {
    this.#env = env;
    this.#max = max;
    this.#pictures = shelf?.pictures ?? new MemoryPictures(80_000_000);
    this.#disk = shelf?.disk ?? null;
  }

  for(sessionId: string): Closet {
    const known = this.#closets.get(sessionId);
    if (known) {
      // Most recently used last, so the quietest one goes first.
      this.#closets.delete(sessionId);
      this.#closets.set(sessionId, known);
      return known;
    }
    const closet = this.#open(this.#disk);
    this.#closets.set(sessionId, closet);
    while (this.#closets.size > this.#max) {
      const oldest = this.#closets.keys().next();
      if (oldest.done) break;
      this.forget(oldest.value);
    }
    return closet;
  }

  /** What every practice closet looks like at the start, to show to somebody who has none yet. */
  get untouched(): Closet {
    this.#untouched ??= this.#open();
    return this.#untouched;
  }

  #open(disk: ClosetDisk | null = null): Closet {
    const { config, now, log, deskTimers } = this.#env;
    const store = new ClosetStore({ now, disk, start: practiceStart(now()), asideMs: config.holdHours * HOUR, onDropped: (shas) => this.#drop(shas) });
    const caught = (title: string) => store.pieces("adult").some((piece) => piece.title === title && piece.worn?.verdict === false);
    const look = (title: string, person: string) => practiceLook(title, person === store.model?.photo.sha, { mayBeWrong: !caught(title) });
    const provider = new SimulationProvider({ now, delayMs: config.simulationDelayMs, spread: 0.45, look });
    return assemble({
      where: "practice",
      name: "Practice closet",
      mode: "simulation",
      store,
      pictures: this.#pictures,
      provider,
      config,
      now,
      log,
      deskTimers,
    });
  }

  /** The one this visitor has already, if any. */
  known(sessionId: string): Closet | null {
    return this.#closets.get(sessionId) ?? null;
  }

  /** The visit is over. Photos taken for its practice closet go too. */
  forget(sessionId: string): void {
    const closet = this.#closets.get(sessionId);
    if (!closet) return;
    closet.run.stop();
    closet.store.leave();
    this.#closets.delete(sessionId);
    // From their own shelf nothing goes: another tab of theirs may be at work with it.
    if (!this.#disk) this.#drop(closet.store.usedPictures());
  }

  /** Everything as it was in the beginning. */
  startAgain(sessionId: string): void {
    const used = this.#closets.get(sessionId)?.store.usedPictures() ?? [];
    this.forget(sessionId);
    this.#disk?.save(practiceStart(this.#env.now()));
    this.#drop(used);
  }

  /** The same picture is kept once for everybody, so it goes when nobody has it any more. */
  #drop(shas: Iterable<string>): void {
    const only = new Set(shas);
    for (const other of this.#closets.values()) for (const sha of other.store.usedPictures()) only.delete(sha);
    this.#pictures.remove([...only]);
  }

  get size(): number {
    return this.#closets.size;
  }
}

/* ------------------------------ who sees what ----------------------------- */

/**
 * The picture of the volunteer in this coat, if everybody may see it: made by
 * the engine this closet runs on, from the volunteer it has now, and marked
 * true by somebody who held the real coat.
 */
export function publicWorn(closet: Closet, piece: Piece): Worn | null {
  const { worn } = piece;
  if (!worn || worn.verdict !== true || worn.by !== closet.mode) return null;
  return worn.model === closet.store.model?.photo.sha ? worn : null;
}

/** May this picture be sent to whoever asks? Everything else needs a volunteer. */
export function mayShow(closet: Closet, sha: string, staff: boolean): boolean {
  const same = (photo: Photo | null | undefined) => photo?.sha === sha;
  if (same(closet.store.model?.photo)) return true;
  for (const piece of closet.store.everything()) {
    if (same(piece.photo) || same(piece.cut)) return true;
    // Two coats can share the same bytes, so one that is not shown says nothing about the other.
    if (piece.worn && same(piece.worn.picture) && (staff || publicWorn(closet, piece) !== null)) return true;
  }
  return false;
}
