import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { TERMS_DATE, type RunDTO, type RunItemDTO } from "@/lib/shared/contract";

import type { Budget } from "../budget";
import { DESK_LIMITS, type Desk, type DeskJob } from "../desk";
import { isProviderError, type TryOnProvider } from "../providers/types";
import type { Uploads } from "../uploads";
import { hasAiLabel } from "./label";
import type { PictureStore } from "./disk";
import { keepPicture, pictureSource } from "./pictures";
import type { ClosetStore, Piece, Run, RunItem } from "./store";

/**
 * Dressing the rail: one volunteer, one photo, every coat.
 *
 *   one first     until one picture of this volunteer has worked, only one is
 *                 asked for. A photo the AI cannot use costs one try, not
 *                 twelve
 *   then all      the rest go to the desk's rail lane, which keeps inside
 *                 Clothsy's limits and lets visitors go first
 *   nothing lost  the list is on disk before anything is sent. After a
 *                 restart, started pictures are collected and the others are
 *                 asked for with the same key, so none is paid for twice
 *   stop is stop  that is on disk too: a restart does not begin again what
 *                 somebody has stopped
 *   exact bytes   a finished picture is kept as it was sent, by its SHA-256,
 *                 and refused when Clothsy's own AI label is not in the file
 */

export interface RunOptions {
  store: ClosetStore;
  pictures: PictureStore;
  provider: TryOnProvider | null;
  desk: Desk;
  uploads: Uploads;
  budget: Budget;
  now: () => number;
  log: (event: string, data?: Record<string, string | number | boolean | null>) => void;
  requireLabel: boolean;
}

export type StartAnswer = "started" | "unavailable" | "no-model" | "old-terms" | "photo-refused" | "nothing" | "busy";

/** `rest`: nothing more is started, and this is what the coats still in line say. */
type Outcome = { worked: true } | { worked: false; rest?: string };
const DONE: Outcome = { worked: true };
const NEXT: Outcome = { worked: false };

const MAX_MISSES = 3;
const REFUSED_COAT = "Clothsy could not use this photo of the coat. Take the coat off the rail and hang it again with another photo.";
/** Whatever the first coat says about its own picture: for this one nothing was ordered, so nothing is paid for either. */
const NOT_SENT = "The first one did not work, so this one was not sent.";

/** Problems with the volunteer's photo or the account. One coat less will not fix them. */
const STOPS_EVERYTHING = new Set(["PERSON_PHOTO_REJECTED", "INSUFFICIENT_CREDITS", "INVALID_API_KEY", "CONSENT_REQUIRED", "UNAVAILABLE"]);

export class RailRun {
  readonly #o: RunOptions;
  readonly #jobs = new Map<string, DeskJob>();
  readonly #saving = new Set<string>();
  #working: Promise<void> | null = null;
  #stopped = false;

  constructor(options: RunOptions) {
    this.#o = options;
  }

  get busy(): boolean {
    return this.#working !== null;
  }

  /** Settles when the rail is dressed, or as dressed as it will get. */
  async settled(): Promise<void> {
    await this.#working;
  }

  /** Coats that have no picture of this volunteer yet, and can get one. */
  missing(): Piece[] {
    const { store, provider, uploads } = this.#o;
    const model = store.model;
    if (!model || !provider) return [];
    return store
      .pieces("adult")
      .filter((piece) => piece.photo !== null && !uploads.isRefused(piece.photo.sha) && (piece.worn === null || piece.worn.by !== provider.kind || piece.worn.model !== model.photo.sha));
  }

  /** What Clothsy began to make in an earlier run, and never finished with, by the key it was ordered with. A coat's key changes with every answer. */
  #begun(): Record<string, string> {
    const { store, provider } = this.#o;
    const { model, run } = store;
    const begun: Record<string, string> = {};
    if (!model || !run || run.engine !== provider?.kind) return begun;
    const open = new Set(store.pieces("adult").map((piece) => piece.photo && tryOnKey(model.photo.sha, piece)));
    for (const [key, id] of [...Object.entries(run.begun ?? {}), ...run.items.map((item) => [item.key, item.providerId] as const)]) if (id !== null && open.has(key)) begun[key] = id;
    return begun;
  }

  /** The coats of those pictures. They only have to be collected. */
  paid(): ReadonlySet<string> {
    const { store } = this.#o;
    const { model } = store;
    const begun = this.#begun();
    return new Set(model ? store.pieces("adult").flatMap((piece) => (piece.photo && tryOnKey(model.photo.sha, piece) in begun ? [piece.id] : [])) : []);
  }

  /** `ids` picks coats on purpose, also ones that already have a picture. */
  start(ids: readonly string[] | null): StartAnswer {
    const { store, provider, uploads, now } = this.#o;
    if (!provider) return "unavailable";
    if (this.busy) return "busy";
    const model = store.model;
    if (!model) return "no-model";
    // What they signed was about other terms than the ones that hold now.
    if (model.terms !== TERMS_DATE) return "old-terms";
    if (uploads.isRefused(model.photo.sha)) return "photo-refused";
    const wanted = ids ? store.pieces("adult").filter((piece) => piece.photo !== null && ids.includes(piece.id)) : this.missing();
    if (wanted.length === 0) return "nothing";
    // Oldest first, so the rail fills in the order it was hung.
    wanted.reverse();
    const begun = this.#begun();
    store.setRun({
      id: randomUUID(),
      engine: provider.kind,
      model: model.photo.sha,
      startedAt: now(),
      finishedAt: null,
      begun,
      items: wanted.map((piece) => {
        const key = tryOnKey(model.photo.sha, piece);
        return { pieceId: piece.id, key, providerId: begun[key] ?? null, startedAt: null, state: "open", ms: null, message: null };
      }),
      creditsBefore: null,
      creditsAfter: null,
    });
    this.#go();
    return "started";
  }

  /** What has not started yet does not start. What has is already paid for. */
  stop(): boolean {
    const { store, desk } = this.#o;
    if (!this.busy) return false;
    this.#stopped = true;
    if (store.run) {
      store.run.stopped = true;
      this.#closeRest(store.run, null, (item) => item.providerId === null);
    }
    desk.clearRail();
    return true;
  }

  /** After a restart: collect what was started, and ask again for the rest, if that is still wanted. */
  resume(): void {
    const { store, provider, now } = this.#o;
    const run = store.run;
    if (!run || run.finishedAt !== null || this.busy || !provider) return;
    // The other engine does not know these pictures and was never asked for them.
    const same = (run.engine ?? provider.kind) === provider.kind;
    // Somebody pressed Stop, or the release was signed for other terms than the ones that hold now.
    const more = same && !run.stopped && store.model?.terms === TERMS_DATE;
    for (const item of run.items) if (item.state === "open" && !(item.providerId === null ? more : same)) this.#close(run, item, "stopped", null);
    if (run.items.some((item) => item.state === "open")) {
      store.setRun(run);
      return this.#go();
    }
    run.finishedAt = now();
    this.#touch(run);
  }

  view(): RunDTO | null {
    const { store, desk, now, provider } = this.#o;
    const run = store.run;
    // Without a key it is still the real closet: what a simulation did before is not shown as its pictures, seconds and credits.
    const engine = provider?.kind ?? "live";
    if (!run || (run.engine ?? engine) !== engine) return null;
    return {
      startedAt: new Date(run.startedAt).toISOString(),
      finishedAt: run.finishedAt === null ? null : new Date(run.finishedAt).toISOString(),
      elapsedMs: (run.finishedAt ?? now()) - run.startedAt,
      items: run.items.flatMap((item): RunItemDTO[] => {
        const piece = store.piece(item.pieceId);
        if (!piece) return [];
        const job = this.#jobs.get(item.pieceId);
        const making = job ? job.phase === "making" || job.phase === "starting" : item.providerId !== null;
        const state = item.state !== "open" ? item.state : this.#saving.has(item.pieceId) ? "saving" : making ? "making" : "waiting";
        const since = item.startedAt ?? job?.startedAt ?? null;
        const ms = item.ms ?? (state === "making" && since !== null ? now() - since : null);
        return [{ id: piece.id, no: piece.no, title: piece.title, color: piece.color, state, ahead: job && state === "waiting" ? desk.ahead(job) : 0, ms, message: item.message }];
      }),
      creditsBefore: run.creditsBefore,
      creditsAfter: run.creditsAfter,
      perMinute: DESK_LIMITS.railStarts,
      visitors: desk.visitors,
    };
  }

  /* -------------------------------- the work ------------------------------ */

  #go(): void {
    const run = this.#o.store.run!;
    this.#stopped = false;
    this.#jobs.clear();
    this.#working = this.#dress(run)
      .then(async () => {
        run.creditsAfter = await this.#o.budget.read();
      })
      .catch((error: unknown) => {
        this.#o.log("rail-run-broke", { name: error instanceof Error ? error.name : "unknown" });
        for (const item of run.items) if (item.state === "open") this.#close(run, item, "stopped", "This server had a problem. Nothing more was started.");
      })
      .finally(() => {
        run.finishedAt = this.#o.now();
        this.#touch(run);
        this.#working = null;
      });
  }

  async #dress(run: Run): Promise<void> {
    const { store, provider, budget } = this.#o;
    if (run.creditsBefore === null) {
      run.creditsBefore = await budget.read();
      this.#touch(run);
    }
    const open = () => run.items.filter((item) => item.state === "open");

    // One picture of this volunteer has to work before the rest are asked for. One that is only being made has not.
    let proven = run.items.some((item) => item.state === "done") || store.pieces("adult").some((piece) => piece.worn?.by === provider!.kind && piece.worn.model === run.model);
    let misses = 0;
    while (!proven && open().length > 0 && !this.#stopped) {
      // One that is paid for already says the same as a new one, for nothing.
      const outcome = await this.#one(run, open().find((item) => item.providerId !== null) ?? open()[0]!);
      if (outcome.worked) proven = true;
      else if (outcome.rest !== undefined) return this.#closeRest(run, outcome.rest);
      else if ((misses += 1) >= MAX_MISSES) return this.#closeRest(run, "Three in a row did not work, so the rest were not started.");
    }

    await Promise.all(
      open().map(async (item) => {
        const outcome = await this.#one(run, item);
        // The account or the photo is the problem: spare the coats still in line.
        if (!outcome.worked && outcome.rest !== undefined) this.stop();
      }),
    );
  }

  async #one(run: Run, item: RunItem): Promise<Outcome> {
    const { store, pictures, desk, uploads, provider, now, log } = this.#o;
    const piece = store.piece(item.pieceId);
    const model = store.model;
    if (!piece?.photo || !model || model.photo.sha !== run.model || (this.#stopped && item.providerId === null)) {
      this.#close(run, item, "stopped", null);
      return NEXT;
    }
    if (item.providerId === null && uploads.isRefused(piece.photo.sha)) {
      this.#close(run, item, "failed", REFUSED_COAT);
      return NEXT;
    }
    // How long it took is only known when this server was there all the time.
    const resumed = item.providerId !== null;
    const job = desk.submit({
      lane: "rail",
      idempotencyKey: item.key,
      person: pictureSource(pictures, model.photo),
      garment: pictureSource(pictures, piece.photo),
      title: piece.title,
      providerId: item.providerId,
      // Nor for a coat that went home while it stood in line.
      still: () => !this.#stopped && store.model?.photo.sha === run.model && store.piece(item.pieceId) !== null,
    });
    this.#jobs.set(item.pieceId, job);

    await job.started;
    if (job.providerId && item.providerId === null) {
      item.providerId = job.providerId;
      item.startedAt = job.startedAt;
      this.#touch(run);
    }
    await job.finished;

    if (job.phase === "refused") {
      if ((!job.error || job.error.code === "WITHDRAWN") && !job.held) {
        this.#close(run, item, "stopped", null);
        return NEXT;
      }
      const why = refusedBecause(job);
      this.#close(run, item, "failed", why);
      return job.held !== null || STOPS_EVERYTHING.has(job.error!.code) ? { worked: false, rest: why } : NEXT;
    }
    if (job.phase === "failed") {
      // "Making it again" is only ever said when the next press is a new order.
      if (job.error === null) {
        store.answered(piece.id);
        this.#close(run, item, "failed", `${asSentence(job.message) ?? "Clothsy did not finish this one. The credit came back."} Making it again is a new try-on.`);
        return NEXT;
      }
      if (job.error.status === 404) {
        store.answered(piece.id);
        this.#close(run, item, "failed", "Clothsy does not have this one any more. Making it again uses a new credit.");
        return NEXT;
      }
      // Clothsy never said that it failed. The same key gets the same picture next time.
      const why = job.error.code === "TIMEOUT" ? "Not ready after ten minutes." : job.error.code === "INVALID_API_KEY" ? "Clothsy did not accept this server's key." : "Clothsy did not answer about this one.";
      this.#close(run, item, "failed", `${why} Make the pictures again to collect it. It is not paid for twice.`);
      return STOPS_EVERYTHING.has(job.error.code) ? { worked: false, rest: why } : NEXT;
    }

    if (store.model?.photo.sha !== run.model) {
      // The volunteer withdrew while it was being made: it is never fetched.
      this.#close(run, item, "stopped", null);
      return NEXT;
    }

    // Finished. From here on nothing is asked of the AI again.
    item.ms = resumed ? null : job.finishedAt! - (item.startedAt ?? job.startedAt ?? job.finishedAt!);
    this.#saving.add(item.pieceId);
    try {
      const bytes = await provider!.fetchResult(job.resultUrl!);
      if (provider!.kind === "live" && this.#o.requireLabel && !hasAiLabel(bytes)) {
        this.#close(run, item, "failed", "The file came without Clothsy's AI label, so it was not kept. Making it again fetches the same file, at no cost.");
        return { worked: false, rest: NOT_SENT };
      }
      const picture = await keepPicture(pictures, bytes);
      if (!picture) {
        store.answered(piece.id);
        this.#close(run, item, "failed", "The file could not be read as a picture. Making it again uses a new credit.");
        return NEXT;
      }
      const hung = store.setWorn(piece.id, { picture, by: provider!.kind, model: run.model, madeAt: now(), ms: item.ms, calls: [...job.calls], verdict: null, wrong: null });
      if (!hung) {
        // The coat left, or the volunteer withdrew, while it was being made. If it is put
        // back, the same key gets this same picture: it is paid for already.
        if (!store.usedPictures().has(picture.sha)) pictures.remove([picture.sha]);
        if (store.model?.photo.sha === run.model) this.#close(run, item, "failed", "This coat was off the rail when its picture came. Make the pictures again to collect it. It is not paid for twice.");
        else this.#close(run, item, "stopped", null);
        return NEXT;
      }
      store.answered(piece.id);
      this.#close(run, item, "done", null);
      return DONE;
    } catch (error) {
      const { code, host = null } = isProviderError(error) ? error : { code: "unknown" };
      log("result-not-saved", { code, host });
      if (code === "RESULT_EXPIRED") store.answered(piece.id);
      // Otherwise the same key gets the same finished picture next time.
      this.#close(run, item, "failed", code === "RESULT_EXPIRED" ? "The link to this picture has expired. Making it again uses a new credit." : "The finished picture could not be fetched. Trying again costs nothing.");
      return code === "RESULT_BLOCKED" ? { worked: false, rest: NOT_SENT } : NEXT;
    } finally {
      this.#saving.delete(item.pieceId);
    }
  }

  #close(run: Run, item: RunItem, state: RunItem["state"], message: string | null): void {
    item.state = state;
    item.message = message;
    this.#touch(run);
  }

  /** Everything that has had no turn yet. */
  #closeRest(run: Run, message: string | null, which: (item: RunItem) => boolean = () => true): void {
    for (const item of run.items) if (item.state === "open" && !this.#jobs.has(item.pieceId) && which(item)) this.#close(run, item, "stopped", message);
  }

  /** Only the run that is still current is written down. */
  #touch(run: Run): void {
    if (this.#o.store.run === run) this.#o.store.touchRun();
  }
}

/**
 * The same volunteer, coat, title and attempt always give the same key, so
 * Clothsy recognises a picture it has already been asked for.
 */
export function tryOnKey(model: string, piece: Pick<Piece, "photo" | "title" | "attempt">): string {
  return `rail-${createHash("sha256").update([model, piece.photo?.sha, piece.title, piece.attempt].join("\n")).digest("hex").slice(0, 48)}`;
}

/** What Clothsy wrote, so that a sentence of ours can follow it. */
function asSentence(text: string | null): string | null {
  const said = text?.trim();
  return said ? said.replace(/[^.!?]$/, "$&.") : null;
}

function refusedBecause(job: DeskJob): string {
  if (job.held === "cap") return "This server's own limit on try-ons is reached.";
  if (job.held === "reserve") return "The credits that are left are kept in reserve.";
  switch (job.error?.code) {
    case "PERSON_PHOTO_REJECTED":
      return "Clothsy could not use the volunteer's photo. It needs one adult, facing the camera.";
    case "GARMENT_REJECTED":
      return REFUSED_COAT;
    case "INSUFFICIENT_CREDITS":
      return "No Clothsy credits are left.";
    case "INVALID_API_KEY":
      return "Clothsy did not accept this server's key.";
    case "RATE_LIMITED":
      return "Clothsy asked us to slow down. Make the pictures again in a minute.";
    case "UNAVAILABLE":
      return "Clothsy is not working right now. Make the pictures again later. It is not paid for twice.";
    case "IMAGE_REJECTED":
    case "UNSUPPORTED_IMAGE":
    case "IMAGE_TOO_LARGE":
      return "Clothsy could not use one of the two photos. Look at the photo of this coat first.";
    case "INVALID_IMAGE_ID":
      return "An upload had expired. Make the pictures again and it is sent once more.";
    case "CONSENT_REQUIRED":
      return "Clothsy did not accept the consent this server sent. Nothing was charged.";
    default:
      // The answer may be all that got lost. The same key finds the same picture.
      return "This one could not be started. Make the pictures again. It is not paid for twice.";
  }
}
