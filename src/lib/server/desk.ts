import "server-only";

import type { ProviderCall } from "@/lib/shared/contract";

import type { Budget, BudgetAnswer } from "./budget";
import { ProviderError, isProviderError, withdrawn, type TryOnProvider } from "./providers/types";
import { newHandle } from "./session-store";
import type { PictureSource, Uploads } from "./uploads";

/**
 * One desk handles every try-on this server asks Clothsy for.
 *
 * The usual integration starts a try-on per click and polls it per browser.
 * That breaks as soon as a closet dresses a whole rail: a dozen pictures
 * polled every 2 seconds is six times the published read limit, and the
 * person at the door cannot get a turn. So the desk owns all of it:
 *
 *   two lanes     people waiting in front of a screen go first; dressing the
 *                 rail uses what is left and can never fill every slot
 *   one budget    starts, uploads and reads each stay inside the account's
 *                 published limits, whoever asked
 *   fewer reads   it learns how fast pictures can be and does not ask before
 *                 that; then the most overdue picture is asked first
 *   one pause     a 429 stops the whole account for as long as it says
 *   one payment   a job is known by its idempotency key, so asking twice for
 *                 the same picture returns the same job, also after a restart
 */

export type Lane = "visitor" | "rail";

export interface DeskOrder {
  lane: Lane;
  /** The same on every attempt at one intended try-on. */
  idempotencyKey: string;
  /**
   * A visitor's photo was uploaded by their own session and arrives as an id.
   * The volunteer's photo is a picture of the closet, uploaded once a day.
   */
  person: { imageId: string } | PictureSource;
  garment: PictureSource;
  title: string;
  /** Calls that were already made for this picture, such as the photo upload. */
  before?: readonly ProviderCall[];
  /** Known when picking a started try-on up again after a restart. */
  providerId?: string | null;
  /** Asked once more right before it is sent. false: whoever is in the picture has taken their yes back. */
  still?: () => boolean;
}

export type DeskPhase =
  | "queued" // waiting for a turn
  | "starting" // being sent
  | "making" // Clothsy is working on it
  | "done"
  | "failed" // it ran and did not work; the credit came back
  | "refused"; // it never started

export interface DeskJob {
  readonly id: string;
  readonly order: DeskOrder;
  phase: DeskPhase;
  providerId: string | null;
  resultUrl: string | null;
  /** Clothsy's own explanation when a picture failed. */
  message: string | null;
  error: ProviderError | null;
  /** Our own reason for not starting it. */
  held: Exclude<BudgetAnswer, "ok"> | null;
  /** Clothsy did not take it the last time, for a reason that passes. It is sent again without anybody asking. */
  again: boolean;
  calls: ProviderCall[];
  queuedAt: number;
  /** When it was ordered first. Earlier than `queuedAt` when it had been given up, and is asked about once more. */
  orderedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** Settles when the job leaves the queue: started, or refused. */
  readonly started: Promise<void>;
  /** Settles when there is nothing more to wait for. */
  readonly finished: Promise<void>;
}

/** Per minute. Each sits under what Clothsy publishes for one account. */
export const DESK_LIMITS = {
  /** Published: 12. */
  starts: 11,
  /** The rail may use this many, so a visitor can always start. */
  railStarts: 8,
  /** Published: 60 on one page and 600 on another. The stricter one counts. */
  reads: 52,
  /** The rail may use this many, so nobody at a screen is ever out of them. */
  railReads: 40,
} as const;

const MINUTE = 60_000;
/** The docs ask for a poll every 2 to 3 seconds. */
const READ_EVERY = 2000;
/** Before anything has been learned. */
const FIRST_READ = 4000;
/** Somebody who is watching is never kept waiting because the last pictures were slow. */
const LATEST_FIRST_READ = 16_000;
const GIVE_UP_AFTER = 10 * MINUTE;
/** Clothsy may not find an order it has only just taken. It is lost when it says so this many times in a row. */
const LOST_AFTER = 5;
const RETRY_AFTER = [4000, 12_000];

interface Live extends DeskJob {
  nextReadAt: number;
  notBefore: number;
  attempts: number;
  counted: boolean;
  /** Started before this job was: how long it took is not known here. */
  collected: boolean;
  /** How many times in a row Clothsy did not know it. */
  unknown: number;
  /** Whoever is in the picture took their yes back. */
  left: AbortController;
  /** When its turn was taken, and when it was last asked about. */
  turnAt: number;
  lastReadAt: number;
  reading: Promise<void> | null;
  settleStarted: () => void;
  settleFinished: () => void;
}

export interface DeskOptions {
  provider: TryOnProvider | null;
  uploads: Uploads;
  budget: Budget;
  now: () => number;
  log: (event: string, data?: Record<string, string | number | boolean | null>) => void;
  /** Tests drive the desk by hand and pass false. */
  timers?: boolean;
}

export class Desk {
  readonly #provider: TryOnProvider | null;
  readonly #uploads: Uploads;
  readonly #budget: Budget;
  readonly #now: () => number;
  readonly #log: DeskOptions["log"];
  readonly #timers: boolean;
  readonly #byKey = new Map<string, Live>();
  readonly #byId = new Map<string, Live>();
  readonly #queue: Record<Lane, Live[]> = { visitor: [], rail: [] };
  readonly #making = new Set<Live>();
  readonly #used: Record<keyof typeof DESK_LIMITS, number[]> = { starts: [], railStarts: [], reads: [], railReads: [] };
  /** Calls to Clothsy that have been sent and not answered yet. */
  readonly #inflight = new Set<Promise<void>>();
  /** How long recent pictures took, newest last. */
  readonly #took: number[] = [];
  #pausedUntil = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: DeskOptions) {
    this.#provider = options.provider;
    this.#uploads = options.uploads;
    this.#budget = options.budget;
    this.#now = options.now;
    this.#log = options.log;
    this.#timers = options.timers ?? true;
  }

  /** Hand in an order. The same idempotency key always gives the same job. */
  submit(order: DeskOrder): DeskJob {
    const known = this.#byKey.get(order.idempotencyKey);
    // Refused: it never started. Failed with an error: we stopped looking, Clothsy may have it ready.
    if (known && known.phase !== "refused" && !(known.phase === "failed" && known.error !== null)) return known;
    // Then it is only asked about. It was ordered once, and that is enough.
    const providerId = order.providerId ?? known?.providerId ?? null;

    let settleStarted = () => {};
    let settleFinished = () => {};
    const now = this.#now();
    const job: Live = {
      id: newHandle(),
      order,
      phase: "queued",
      providerId,
      resultUrl: null,
      message: null,
      error: null,
      held: null,
      again: false,
      calls: known && providerId ? [...known.calls] : [...(order.before ?? [])],
      queuedAt: now,
      orderedAt: known?.phase === "failed" ? known.orderedAt : now,
      startedAt: null,
      finishedAt: null,
      started: new Promise((resolve) => (settleStarted = resolve)),
      finished: new Promise((resolve) => (settleFinished = resolve)),
      nextReadAt: 0,
      notBefore: 0,
      attempts: 0,
      counted: false,
      collected: providerId !== null,
      unknown: 0,
      left: new AbortController(),
      turnAt: 0,
      lastReadAt: 0,
      reading: null,
      settleStarted: () => settleStarted(),
      settleFinished: () => settleFinished(),
    };
    this.#byKey.set(order.idempotencyKey, job);
    this.#byId.set(job.id, job);
    if (job.collected) {
      // Already paid for: only the answer is missing.
      job.phase = "making";
      job.startedAt = now;
      job.nextReadAt = now;
      this.#making.add(job);
      this.#budget.resumed();
      job.counted = true;
      job.settleStarted();
    } else {
      this.#queue[order.lane].push(job);
    }
    this.#prune();
    this.#launch();
    return job;
  }

  get(id: string): DeskJob | null {
    return this.#byId.get(id) ?? null;
  }

  /** How many orders go before this one. 0 when it is not waiting. */
  ahead(job: DeskJob): number {
    const own = this.#queue[job.order.lane].indexOf(job as Live);
    if (own === -1) return 0;
    return job.order.lane === "visitor" ? own : own + this.#queue.visitor.length;
  }

  /** Visitors with a picture that is waiting or being made. */
  get visitors(): number {
    const open = [...this.#byId.values()].filter((job) => job.order.lane === "visitor" && job.finishedAt === null);
    return open.length;
  }

  /** Drop what is still waiting in the rail lane. Started pictures finish. */
  clearRail(): void {
    for (const job of this.#queue.rail.splice(0)) this.#refuse(job, null, null);
  }

  /**
   * Somebody took their yes back. What was not sent yet is never sent, what is
   * being made is not asked about any more, and the id of their photo and the
   * link to their picture are forgotten.
   */
  forget(ids: Iterable<string>): void {
    for (const id of ids) {
      const job = this.#byId.get(id);
      if (!job) continue;
      job.left.abort();
      this.#byId.delete(id);
      if (this.#byKey.get(job.order.idempotencyKey) === job) this.#byKey.delete(job.order.idempotencyKey);
      const queue = this.#queue[job.order.lane];
      const at = queue.indexOf(job);
      if (at !== -1) {
        queue.splice(at, 1);
        this.#refuse(job, withdrawn(), null);
      } else if (job.phase === "making") this.#letGo(job);
    }
    this.#schedule();
  }

  /** Somebody is looking at this job right now: ask at once if it is due. */
  async nudge(job: DeskJob): Promise<void> {
    const live = job as Live;
    if (live.phase === "queued") this.#launch();
    if (live.phase !== "making") return;
    if (live.reading) return live.reading;
    if (live.nextReadAt <= this.#now() && this.#now() >= this.#pausedUntil && this.#take("reads")) await this.#track(this.#read(live));
  }

  /**
   * Send everything that is due and wait until it has been answered. Nothing
   * in the running app waits here: a slow answer for one picture must never
   * hold up the next person.
   */
  async tick(): Promise<void> {
    this.#launch();
    while (this.#inflight.size > 0) {
      await Promise.all(this.#inflight);
      this.#launch();
    }
  }

  /** Choosing what goes out is one uninterrupted step, so nothing goes twice. */
  #launch(): void {
    if (this.#now() >= this.#pausedUntil) {
      for (let job = this.#nextToStart(); job; job = this.#nextToStart()) void this.#track(this.#start(job));
      const waiting = (job: Live) => (job.order.lane === "visitor" ? 0 : 1);
      const due = [...this.#making]
        .filter((job) => job.nextReadAt <= this.#now() && !job.reading)
        .sort((a, b) => waiting(a) - waiting(b) || a.nextReadAt - b.nextReadAt);
      for (const job of due) {
        const rail = job.order.lane === "rail";
        // Visitors were sorted to the front, so whoever is left is on the rail too.
        if (rail && !this.#has("railReads")) break;
        if (!this.#take("reads")) break;
        if (rail) this.#take("railReads");
        void this.#track(this.#read(job));
      }
    }
    this.#schedule();
  }

  #track(work: Promise<void>): Promise<void> {
    const tracked: Promise<void> = work.finally(() => {
      this.#inflight.delete(tracked);
      this.#schedule();
    });
    this.#inflight.add(tracked);
    return tracked;
  }

  /* ------------------------------ starting ------------------------------ */

  #nextToStart(): Live | null {
    const now = this.#now();
    for (const lane of ["visitor", "rail"] as const) {
      const queue = this.#queue[lane];
      const index = queue.findIndex((job) => job.notBefore <= now);
      if (index === -1) continue;
      if (lane === "rail" && !this.#has("railStarts")) continue;
      if (!this.#has("starts")) return null;
      this.#take("starts");
      if (lane === "rail") this.#take("railStarts");
      const job = queue.splice(index, 1)[0]!;
      job.turnAt = now;
      return job;
    }
    return null;
  }

  async #start(job: Live): Promise<void> {
    if (!this.#provider) return this.#refuse(job, new ProviderError(503, "UNAVAILABLE", "No try-on service is configured."), null);
    job.phase = "starting";
    try {
      if (!job.counted) {
        const answer = await this.#budget.reserveOne();
        if (answer !== "ok") return this.#refuse(job, null, answer);
        job.counted = true;
      }
      const { person } = job.order;
      const [photo, coat] = await Promise.all([
        "imageId" in person ? null : this.#uploads.ensure(this.#provider, person),
        this.#uploads.ensure(this.#provider, job.order.garment),
      ]);
      if (job.left.signal.aborted || job.order.still?.() === false) throw withdrawn();
      const personImageId = "imageId" in person ? person.imageId : photo!.providerId;
      const began = this.#now();
      this.#leaves(job);
      const created = await this.#provider.createTryOn(
        { personImageId, garmentImageId: coat.providerId, title: job.order.title, consent: true },
        job.order.idempotencyKey,
        job.left.signal,
      );
      if (photo) job.calls.push({ endpoint: "POST /images", what: "photo", ms: photo.ms, reused: photo.reused });
      job.calls.push(
        { endpoint: "POST /images", what: "piece", ms: coat.ms, reused: coat.reused },
        { endpoint: "POST /tryons", what: "start", ms: this.#now() - began, reused: false },
      );
      job.providerId = created.id;
      job.phase = "making";
      job.startedAt = this.#now();
      job.nextReadAt = this.#now() + this.#firstRead(job);
      this.#making.add(job);
      job.settleStarted();
      // It was on its way already. Nobody will ask for it.
      if (job.left.signal.aborted) this.#letGo(job);
    } catch (error) {
      this.#startFailed(job, error);
    }
  }

  /** A little before the fastest of the recent pictures was ready. */
  #firstRead(job: Live): number {
    const first = this.#took.length === 0 ? FIRST_READ : Math.max(READ_EVERY, Math.min(...this.#took) * 0.75);
    return job.order.lane === "visitor" ? Math.min(first, LATEST_FIRST_READ) : first;
  }

  /** Its turn was taken before the uploads. Clothsy counts from now. */
  #leaves(job: Live): void {
    for (const kind of job.order.lane === "rail" ? (["starts", "railStarts"] as const) : (["starts"] as const)) {
      const at = this.#used[kind].indexOf(job.turnAt);
      if (at !== -1) this.#used[kind].splice(at, 1);
      this.#used[kind].push(this.#now());
    }
  }

  #startFailed(job: Live, error: unknown): void {
    const known = isProviderError(error) ? error : new ProviderError(500, "INTERNAL_ERROR", "The try-on could not be prepared.");
    const now = this.#now();
    if (known.status === 429) this.#pause(known.retryAfterSeconds ?? 5);
    // Worth another go with the same key: nothing can be paid for twice.
    const again = [429, 500, 502, 503, 504].includes(known.status) && known === error;
    if (again && job.attempts < RETRY_AFTER.length && !job.left.signal.aborted) {
      job.notBefore = Math.max(now + RETRY_AFTER[job.attempts]!, this.#pausedUntil);
      job.attempts += 1;
      // Too many at once is waiting for a turn, like everybody in the line.
      job.again = known.status !== 429;
      job.phase = "queued";
      this.#queue[job.order.lane].unshift(job);
      return;
    }
    if (known.code === "INVALID_IMAGE_ID") {
      this.#uploads.forget(job.order.garment.key);
      if ("key" in job.order.person) this.#uploads.forget(job.order.person.key);
    }
    if (known.code === "GARMENT_REJECTED") this.#uploads.refuse(job.order.garment.key);
    if (known.code === "PERSON_PHOTO_REJECTED" && "key" in job.order.person) this.#uploads.refuse(job.order.person.key);
    this.#refuse(job, known, null);
  }

  #refuse(job: Live, error: ProviderError | null, held: DeskJob["held"]): void {
    if (job.counted) this.#budget.giveBack();
    job.counted = false;
    job.phase = "refused";
    job.error = error;
    job.held = held;
    job.finishedAt = this.#now();
    job.settleStarted();
    job.settleFinished();
  }

  /* ------------------------------- reading ------------------------------- */

  #read(job: Live): Promise<void> {
    job.reading ??= (async () => {
      const began = this.#now();
      job.lastReadAt = began;
      try {
        const state = await this.#provider!.getTryOn(job.providerId!);
        if (job.finishedAt !== null) return;
        job.unknown = 0;
        job.calls.push({ endpoint: "GET /tryons/{id}", what: "check", ms: this.#now() - began, reused: false });
        if (state.status === "success") {
          job.resultUrl = state.resultUrl;
          if (job.startedAt !== null && !job.collected) {
            this.#took.push(this.#now() - job.startedAt);
            if (this.#took.length > 25) this.#took.shift();
            this.#askAlike(job, this.#now() - job.startedAt);
          }
          this.#finish(job, "done");
        } else if (state.status === "failed") {
          // HTTP 200 with status "failed": it ran, it did not work, no charge.
          job.message = state.message;
          this.#finish(job, "failed");
        } else {
          const waited = this.#now() - (job.startedAt ?? began);
          if (waited > GIVE_UP_AFTER) {
            job.error = new ProviderError(504, "TIMEOUT", "The try-on did not finish.");
            this.#finish(job, "failed");
          } else {
            job.nextReadAt = this.#nextRead(job, waited > 2 * MINUTE ? 3 : 1);
          }
        }
      } catch (error) {
        if (job.finishedAt !== null) return;
        const known = isProviderError(error) ? error : new ProviderError(500, "INTERNAL_ERROR", "The try-on could not be read.");
        if (known.status === 429) this.#pause(known.retryAfterSeconds ?? 5);
        const late = this.#now() - (job.startedAt ?? began) > GIVE_UP_AFTER;
        const passes = known.status === 404 ? (job.unknown += 1) < LOST_AFTER : [429, 500, 502, 503, 504].includes(known.status);
        if (passes && !late) {
          job.nextReadAt = Math.max(this.#now() + READ_EVERY * 2, this.#pausedUntil);
        } else {
          job.error = late ? new ProviderError(504, "TIMEOUT", "The try-on did not finish.") : known;
          this.#finish(job, "failed");
        }
      } finally {
        job.reading = null;
      }
    })();
    return job.reading;
  }

  /**
   * One is ready, so others of the same age probably are: ask about them now.
   * On the rail that may use a quarter of the minute's reads that are left.
   * Pictures that take very different times would use them all up otherwise.
   */
  #askAlike(ready: Live, took: number): void {
    const alike = [...this.#making].filter((other) => other !== ready && other.startedAt !== null && this.#now() - other.startedAt >= took * 0.9);
    const rail = alike.filter((other) => other.order.lane === "rail").sort((a, b) => a.lastReadAt - b.lastReadAt);
    const few = Math.floor((DESK_LIMITS.railReads - this.#recent("railReads").length) / 4);
    for (const other of [...alike.filter((one) => one.order.lane === "visitor"), ...rail.slice(0, few)]) {
      other.nextReadAt = Math.min(other.nextReadAt, Math.max(this.#now(), other.lastReadAt + READ_EVERY));
    }
  }

  /** Nobody asks for it any more, but Clothsy goes on making it. Its credit stays set aside until it must be done. */
  #letGo(job: Live): void {
    if (job.counted) setTimeout(() => this.#budget.finished(), GIVE_UP_AFTER).unref();
    job.counted = false;
    this.#finish(job, "failed");
  }

  #finish(job: Live, phase: "done" | "failed"): void {
    job.phase = phase;
    job.finishedAt = this.#now();
    if (job.counted) this.#budget.finished();
    this.#making.delete(job);
    job.settleFinished();
  }

  /**
   * When the same picture is asked about again. People watching a screen get
   * the shortest interval. The coats on the rail take turns, as far apart as
   * the minute's reads allow: asked all together, the desk would know nothing
   * until the next round. Like this it hears within a moment that one is
   * ready, and #askAlike does the rest.
   */
  #nextRead(job: Live, slower: number): number {
    const visitors = [...this.#making].filter((other) => other.order.lane === "visitor").length;
    const reads = DESK_LIMITS.reads * 0.9;
    if (job.order.lane === "visitor") return this.#now() + Math.max(READ_EVERY, (visitors * MINUTE) / reads) * slower;
    const left = Math.min(DESK_LIMITS.railReads, Math.max(8, reads - visitors * (MINUTE / READ_EVERY)));
    const apart = (MINUTE / left) * slower;
    const turns = [...this.#making].filter((other) => other !== job && other.order.lane === "rail").map((other) => other.nextReadAt);
    let at = this.#now() + READ_EVERY * slower;
    for (const turn of turns.sort((a, b) => a - b)) if (Math.abs(turn - at) < apart) at = turn + apart;
    return at;
  }

  /* ------------------------------- limits -------------------------------- */

  #pause(seconds: number): void {
    this.#pausedUntil = Math.max(this.#pausedUntil, this.#now() + seconds * 1000);
    this.#log("desk-paused", { seconds });
  }

  #recent(kind: keyof typeof DESK_LIMITS): number[] {
    const since = this.#now() - MINUTE;
    const list = this.#used[kind];
    while (list.length > 0 && list[0]! <= since) list.shift();
    return list;
  }

  #has(kind: keyof typeof DESK_LIMITS): boolean {
    return this.#recent(kind).length < DESK_LIMITS[kind];
  }

  #take(kind: keyof typeof DESK_LIMITS): boolean {
    if (!this.#has(kind)) return false;
    this.#used[kind].push(this.#now());
    return true;
  }

  /* -------------------------------- timing ------------------------------- */

  /** When there is next something to do, or null when the desk is empty. */
  nextAt(): number | null {
    const times: number[] = [];
    for (const lane of ["visitor", "rail"] as const) {
      const queue = this.#queue[lane];
      if (queue.length === 0) continue;
      let at = Math.min(...queue.map((job) => job.notBefore));
      if (!this.#has("starts")) at = Math.max(at, this.#recent("starts")[0]! + MINUTE);
      if (lane === "rail" && !this.#has("railStarts")) at = Math.max(at, this.#recent("railStarts")[0]! + MINUTE);
      times.push(at);
    }
    for (const lane of ["visitor", "rail"] as const) {
      const making = [...this.#making].filter((job) => job.order.lane === lane);
      if (making.length === 0) continue;
      let at = Math.min(...making.map((job) => job.nextReadAt));
      if (!this.#has("reads")) at = Math.max(at, this.#recent("reads")[0]! + MINUTE);
      if (lane === "rail" && !this.#has("railReads")) at = Math.max(at, this.#recent("railReads")[0]! + MINUTE);
      times.push(at);
    }
    return times.length === 0 ? null : Math.max(Math.min(...times), this.#pausedUntil);
  }

  #schedule(): void {
    if (!this.#timers) return;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    const at = this.nextAt();
    if (at === null) return;
    this.#timer = setTimeout(() => this.#launch(), Math.min(MINUTE, Math.max(50, at - this.#now())));
    // An idle server should still be able to shut down.
    this.#timer.unref?.();
  }

  #prune(): void {
    if (this.#byId.size <= 600) return;
    for (const [id, job] of this.#byId) {
      if (this.#byId.size <= 500) return;
      if (job.finishedAt !== null) {
        this.#byId.delete(id);
        if (this.#byKey.get(job.order.idempotencyKey) === job) this.#byKey.delete(job.order.idempotencyKey);
      }
    }
  }
}
