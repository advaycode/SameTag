/**
 * "See it on me", from the tap to the picture on the screen.
 *
 * What it promises:
 * - Nothing leaves the device before somebody agreed to the terms on the
 *   screen, for this photo, and then asked for a picture. Looking around, and
 *   picking a photo, never send anything.
 * - Two taps make one picture. One picture has one line of questions.
 * - Every picture is made from the original photo. A result is never used as
 *   the next input.
 * - A retry repeats the same request id, so the server reuses the same
 *   idempotency key and nothing is charged twice. It also knows the photo
 *   again, so not even a reload in the middle of the wait is.
 * - With another photo, or none, a late answer is thrown away.
 */

import { TERMS_DATE, type ProviderCall, type TakesDTO } from "@/lib/shared/contract";
import { refusesPhoto, sameAgain, toUiError, type UiError } from "@/lib/shared/errors";
import type { PhotoNote } from "@/lib/shared/photo-notes";

import { ApiError, explain, type Api } from "./api";
import { newId } from "./id";
import { createStore, type Store } from "./store";

export interface PickedPhoto {
  /** What will be sent: made smaller on this device, without place, date or camera. */
  blob: Blob;
  /** For this page only. */
  url: string;
  width: number;
  height: number;
  /** Colours of the left and right edge, so the wall can go on past them. */
  wall: [string, string];
  notes: PhotoNote[];
}

/** The real steps, each shown only while it is really happening. "fetching" is for practice: the photo of whoever stands in for them has to come first. */
export type Step = "fetching" | "sending" | "asking" | "queued" | "again" | "making" | "landing";

interface Asked {
  /** The moment of the tap. Everything is timed from here. */
  startedAt: number;
  requestId: string;
  job: string | null;
  /** What this server asked Clothsy for this picture, so far. */
  calls: readonly ProviderCall[];
}

export type Look = Asked &
  (
    | { phase: "working"; step: Step; ahead: number }
    /** No answer for two minutes. It may still come: ask again, never start again. */
    | { phase: "stalled" }
    | { phase: "ready"; picture: { url: string; width: number; height: number }; ai: boolean; ms: number }
    | { phase: "error"; error: UiError }
  );

export interface SeeState {
  photo: PickedPhoto | null;
  /** The date of the terms that were agreed to for this photo. */
  agreed: typeof TERMS_DATE | null;
  /** Clothsy will not use this photo. */
  refused: boolean;
  /** By coat. */
  looks: Readonly<Record<string, Look>>;
  /** All live waits so far, this one included. */
  takes: TakesDTO | null;
}

const EMPTY: SeeState = { photo: null, agreed: null, refused: false, looks: {}, takes: null };

export interface SeeDeps {
  api: Pick<Api, "sendPhoto" | "tryOn" | "picture" | "seen" | "clear">;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  newId?: () => string;
  random?: () => number;
  /** Resolves once the picture is here and decoded, so that showing it is instant. */
  loadPicture?: (url: string) => Promise<{ width: number; height: number }>;
  release?: (url: string) => void;
}

interface Run {
  readonly abort: AbortController;
}

/** The server keeps the question open for a while. This is only for when it does not. */
const ASK_AGAIN_MS = 1000;
const STALLED_AFTER_MS = 120_000;
const UPLOAD_MARGIN_MS = 2 * 60_000;
const MAX_RETRIES = 2;
const MAX_WAIT_SECONDS = 30;
const MAX_FAILED_QUESTIONS = 4;

class Halt extends Error {}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Halt());
    const stop = () => {
      clearTimeout(timer);
      reject(new Halt());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

async function loadPicture(url: string): Promise<{ width: number; height: number }> {
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.src = url;
  await image.decode();
  return { width: image.naturalWidth, height: image.naturalHeight };
}

/** This server refused the photo before it sent it on, so nobody but this page has it. */
const NOT_PASSED_ON = new Set(["INSUFFICIENT_CREDITS", "CREDIT_RESERVE", "GENERATION_CAP", "GARMENT_REJECTED"]);

/** Answers of the kind that is usually brief, but not these: asking again changes nothing. */
const FINAL = new Set(["RESULT_BLOCKED", "PROVIDER_AUTH", "LIVE_UNAVAILABLE"]);

const passing = (error: ApiError) => error.code === "NETWORK" || (error.status >= 500 && !FINAL.has(error.code));

export class SeeItOnMe {
  readonly store: Store<SeeState> = createStore(EMPTY);
  readonly #d: Required<SeeDeps>;
  readonly #runs = new Map<string, Run>();
  #sent: { handle: string; expiresAt: number } | null = null;
  #sending: Promise<string> | null = null;
  #visit = new AbortController();
  /** The server has, or may have, something of a photo. Until it says that it let go. */
  #told = false;

  constructor(deps: SeeDeps) {
    this.#d = {
      now: Date.now,
      sleep: pause,
      newId,
      random: Math.random,
      loadPicture,
      release: (url) => URL.revokeObjectURL(url),
      ...deps,
    };
  }

  /* ----------------------------- what a page can do ---------------------- */

  /** A photo was picked. It is only shown, on this device. Whatever was agreed to before is over. */
  pick(photo: PickedPhoto): void {
    this.#reset();
    this.store.set((state) => ({ ...EMPTY, photo, takes: state.takes }));
  }

  /** "I am 18 or older and I agree", pressed for this photo. */
  agree(): void {
    this.store.set((state) => (state.photo && !state.refused ? { ...state, agreed: TERMS_DATE } : state));
  }

  /**
   * One deliberate tap: this coat, on this photo. While it is being made
   * nothing happens. When something is still open, that goes on instead.
   */
  async see(coat: string, startedAt = this.#d.now()): Promise<void> {
    const { photo, agreed, refused, looks } = this.store.get();
    if (!photo || !agreed || refused || this.#runs.has(coat)) return;
    const look = looks[coat];
    // Made already, or refused for good. Another photo starts anew.
    if (look?.phase === "ready" || (look?.phase === "error" && look.error.action === "new-photo")) return;
    if (look?.phase === "stalled" || (look?.phase === "error" && sameAgain(look.error.action))) return this.#goOn(coat, look);
    const requestId = this.#d.newId();
    this.#set(coat, { phase: "working", step: "sending", ahead: 0, startedAt, requestId, job: null, calls: [] });
    await this.#run(coat, (run) => this.#make(coat, run, requestId));
  }

  /**
   * The same tap in the practice closet, where somebody AI-made stands in for
   * the visitor. Their photo is fetched once, for every coat that was tapped
   * meanwhile, and each of them is timed from its own tap.
   */
  async pretend(coat: string, fetchPhoto: () => Promise<PickedPhoto>): Promise<void> {
    const { photo, looks } = this.store.get();
    if (photo) return this.#asStandIn(coat);
    if (looks[coat]) return;
    const fetching = Object.keys(looks).length > 0;
    this.#set(coat, { phase: "working", step: "fetching", ahead: 0, startedAt: this.#d.now(), requestId: "", job: null, calls: [] });
    if (fetching) return;
    const { signal } = this.#visit;
    let standIn: PickedPhoto;
    try {
      standIn = await fetchPhoto();
    } catch (error) {
      if (signal.aborted) return;
      this.store.set((state) => ({ ...state, looks: {} }));
      throw error;
    }
    // The page went away, or a photo was picked. This one is not needed any more.
    if (signal.aborted) return this.#d.release(standIn.url);
    const tapped = Object.entries(this.store.get().looks);
    this.pick(standIn);
    await Promise.all(tapped.map(([id, look]) => this.#asStandIn(id, look.startedAt)));
  }

  /** The server may have forgotten their photo, or be a new practice closet. Somebody who does not exist is not asked again whether they agree. */
  async #asStandIn(coat: string, startedAt?: number): Promise<void> {
    this.agree();
    await this.see(coat, startedAt);
    const look = this.store.get().looks[coat];
    if (look?.phase !== "error" || look.error.action !== "agree") return;
    this.agree();
    await this.see(coat, look.startedAt);
  }

  /** After something that passes: the same request, with the same id. */
  async retry(coat: string): Promise<void> {
    const look = this.store.get().looks[coat];
    if (look?.phase !== "error" || !sameAgain(look.error.action)) return;
    await this.#goOn(coat, look);
  }

  /** Ask about a picture that is taking long. Never starts another one. */
  async askAgain(coat: string): Promise<void> {
    const look = this.store.get().looks[coat];
    if (look?.phase !== "stalled") return;
    await this.#goOn(coat, look);
  }

  /** Back to the volunteer for this coat. A picture that is being made is not waited for. */
  putBack(coat: string): void {
    this.#runs.get(coat)?.abort.abort();
    this.#runs.delete(coat);
    this.store.set((state) => {
      const looks = { ...state.looks };
      delete looks[coat];
      return { ...state, looks };
    });
  }

  /**
   * The photo, and every picture made from it, gone from this page and from the
   * server's memory. `held`: the server says that it has something, maybe from
   * before this page was loaded. false: it never had anything to pass on.
   */
  async forget(held = false): Promise<boolean> {
    this.#reset();
    this.store.set(EMPTY);
    if (!this.#told && !held) return false;
    // Now, and not when the answer is there: a photo that is sent in between is another one.
    this.#told = false;
    try {
      await this.#d.api.clear();
    } catch (error) {
      this.#told = true;
      throw error;
    }
    return true;
  }

  /** As if the page had gone away: nothing is asked for any more, and nothing is left here. */
  close(): void {
    this.#reset();
    this.store.set(EMPTY);
  }

  get busy(): boolean {
    return this.#runs.size > 0;
  }

  /* -------------------------------- inside -------------------------------- */

  #reset(): void {
    for (const run of this.#runs.values()) run.abort.abort();
    this.#runs.clear();
    this.#visit.abort();
    this.#visit = new AbortController();
    this.#sent = null;
    this.#sending = null;
    const { photo } = this.store.get();
    if (photo) this.#d.release(photo.url);
  }

  #set(coat: string, look: Look): void {
    this.store.set((state) => ({ ...state, looks: { ...state.looks, [coat]: look } }));
  }

  /** Change what is known about the picture this run is making, if it still is. */
  #note(coat: string, run: Run, change: Partial<Extract<Look, { phase: "working" }>>): void {
    const look = this.store.get().looks[coat];
    if (this.#runs.get(coat) === run && look?.phase === "working") this.#set(coat, { ...look, ...change });
  }

  /** This run is over, with this. Late ones say nothing. */
  #end(coat: string, run: Run, end: { phase: "stalled" } | { phase: "error"; error: UiError } | Omit<Extract<Look, { phase: "ready" }>, keyof Asked>): boolean {
    const look = this.store.get().looks[coat];
    if (this.#runs.get(coat) !== run || !look) return false;
    const { startedAt, requestId, job, calls } = look;
    this.#set(coat, { startedAt, requestId, job, calls, ...end });
    return true;
  }

  async #run(coat: string, work: (run: Run) => Promise<void>): Promise<void> {
    const run: Run = { abort: new AbortController() };
    this.#runs.set(coat, run);
    try {
      await work(run);
    } catch (error) {
      if (!(error instanceof Halt) && !run.abort.signal.aborted) this.#failed(coat, run, error);
    } finally {
      if (this.#runs.get(coat) === run) this.#runs.delete(coat);
    }
  }

  async #goOn(coat: string, look: Look): Promise<void> {
    if (this.#runs.has(coat)) return;
    const { startedAt, requestId, job, calls } = look;
    this.#set(coat, { startedAt, requestId, job, calls, phase: "working", step: job ? "making" : "sending", ahead: 0 });
    await this.#run(coat, (run) => (job ? this.#wait(coat, run, job) : this.#make(coat, run, requestId)));
  }

  #failed(coat: string, run: Run, cause: unknown): void {
    const error = explain(cause);
    if (!this.#end(coat, run, { phase: "error", error })) return;
    if (refusesPhoto(error.code)) this.store.set((state) => ({ ...state, refused: true, agreed: null }));
    if (error.action === "agree") {
      this.#sent = null;
      this.store.set((state) => ({ ...state, agreed: null }));
    }
  }

  /** The photo's id on the server. Sent once, however many coats follow. */
  #photo(coat: string): Promise<string> {
    if (this.#sent && this.#sent.expiresAt - this.#d.now() > UPLOAD_MARGIN_MS) return Promise.resolve(this.#sent.handle);
    // A no to the coat it was sent with says nothing about this one.
    if (this.#sending) return this.#sending.catch((error: unknown) => (error instanceof ApiError && error.code === "GARMENT_REJECTED" ? this.#photo(coat) : Promise.reject(error)));
    const { photo, agreed } = this.store.get();
    if (!photo || !agreed) return Promise.reject(new ApiError(403, "CONSENT_REQUIRED", "Not agreed."));
    // Not tied to one coat: the next one may already be waiting for it too.
    const { signal } = this.#visit;
    const before = this.#told;
    this.#told = true;
    const sending = this.#patiently(signal, () => this.#d.api.sendPhoto(photo.blob, agreed, coat, signal))
      .then(
        (sent) => {
          if (signal.aborted) throw new Halt();
          this.#sent = { handle: sent.photo, expiresAt: Date.parse(sent.expiresAt) };
          return sent.photo;
        },
        (error: unknown) => {
          if (error instanceof ApiError && NOT_PASSED_ON.has(error.code)) this.#told = before;
          throw error;
        },
      )
      .finally(() => {
        if (this.#sending === sending) this.#sending = null;
      });
    this.#sending = sending;
    return sending;
  }

  async #make(coat: string, run: Run, requestId: string): Promise<void> {
    const { signal } = run.abort;
    const photo = await this.#photo(coat);
    if (signal.aborted) return;
    const { agreed } = this.store.get();
    if (!agreed) throw new ApiError(403, "CONSENT_REQUIRED", "Not agreed.");
    this.#note(coat, run, { step: "asking" });
    // The browser names the coat. The server looks up its picture and title.
    const started = await this.#patiently(signal, () => this.#d.api.tryOn({ photo, coat, terms: agreed, requestId }, signal));
    this.#note(coat, run, { job: started.job, calls: started.calls, ahead: started.ahead, step: started.stage === "finished" ? "making" : started.stage });
    await this.#wait(coat, run, started.job);
  }

  async #wait(coat: string, run: Run, job: string): Promise<void> {
    const { api, now, sleep } = this.#d;
    const { signal } = run.abort;
    const giveUpAt = now() + STALLED_AFTER_MS;
    let failures = 0;
    let last = false;
    for (;;) {
      if (last || failures >= MAX_FAILED_QUESTIONS) return void this.#end(coat, run, { phase: "stalled" });
      // The time may have run out while this device slept. Then one more question comes first.
      last = now() >= giveUpAt;
      const asked = now();
      let answer;
      try {
        answer = await api.picture(job, signal);
        failures = 0;
      } catch (error) {
        if (signal.aborted) return;
        if (!(error instanceof ApiError)) throw error;
        if (error.status === 429) await sleep(Math.min(error.retryAfterSeconds ?? 5, MAX_WAIT_SECONDS) * 1000, signal);
        // Not the server's silence: this device has no connection for a moment.
        else if (error.code === "NETWORK") await sleep(this.#backoff(MAX_RETRIES), signal);
        else if (passing(error)) await sleep(this.#backoff((failures += 1)), signal);
        else {
          // It never started, and the server has let go of it. Going on means ordering it, with the same id.
          if (error.status === 409) this.#note(coat, run, { job: null });
          throw error;
        }
        continue;
      }
      if (signal.aborted) return;
      this.#note(coat, run, { calls: answer.calls, ahead: answer.ahead, step: answer.stage === "finished" ? "landing" : answer.stage });

      // HTTP 200 is not success. The status is.
      if (answer.status === "failed") return void this.#end(coat, run, { phase: "error", error: toUiError({ code: "TRYON_FAILED", message: answer.message }) });
      if (answer.status === "success" && answer.resultUrl) return this.#land(coat, run, job, { url: answer.resultUrl, ai: answer.kind === "live", took: answer.took ?? 0 });
      await sleep(Math.max(0, ASK_AGAIN_MS - (now() - asked)), signal);
    }
  }

  async #land(coat: string, run: Run, job: string, { url, ai, took }: { url: string; ai: boolean; took: number }): Promise<void> {
    let size;
    try {
      size = await this.#d.loadPicture(url);
    } catch {
      this.#end(coat, run, { phase: "error", error: toUiError({ code: "RESULT_LOAD_FAILED" }) });
      return;
    }
    const look = this.store.get().looks[coat];
    if (!look || run.abort.signal.aborted) return;
    // One that was ordered before the page was loaded anew did not come any faster for that.
    const ms = Math.max(took, Math.round(this.#d.now() - look.startedAt));
    if (!this.#end(coat, run, { phase: "ready", picture: { url, ...size }, ai, ms })) return;
    // Slow ones too: the closet's own numbers are only worth something with all of them.
    const { takes } = await this.#d.api.seen(job, ms).catch(() => ({ takes: null }));
    if (takes) this.store.set((state) => ({ ...state, takes }));
  }

  #backoff(attempt: number): number {
    return Math.round(Math.min(4000, 1000 * 2 ** (attempt - 1)) * (0.5 + this.#d.random() * 0.5));
  }

  /** Ride out what passes by itself. Always the same request. */
  async #patiently<T>(signal: AbortSignal, call: () => Promise<T>): Promise<T> {
    for (let retries = 0; ; retries += 1) {
      try {
        return await call();
      } catch (error) {
        if (signal.aborted) throw new Halt();
        if (!(error instanceof ApiError) || retries >= MAX_RETRIES) throw error;
        const wait = error.status === 429 ? (error.retryAfterSeconds ?? 5) : null;
        // A long wait is the visitor's to decide about.
        if (wait !== null ? wait > MAX_WAIT_SECONDS : !passing(error)) throw error;
        await this.#d.sleep(wait !== null ? wait * 1000 : this.#backoff(retries + 1), signal);
      }
    }
  }
}
