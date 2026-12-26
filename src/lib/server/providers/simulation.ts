import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import practice from "@/lib/practice/garments.json";

import { ProviderError, type Account, type CreateTryOnInput, type ImageContentType, type TryOnProvider, type TryOnState, type UploadedImage } from "./types";

/**
 * A deterministic stand-in for Clothsy, for the practice closet, development
 * and automated tests. It makes NO request to anybody: the "result" is one of
 * the app's own pictures of an AI-made person in a 3D coat (see art/people).
 * The app says so on every screen that shows one, and a live closet never
 * uses it.
 *
 * Titles can steer it, so recovery screens can be exercised by hand:
 *   "#fail"    the try-on ends with status "failed" (under HTTP 200)
 *   "#reject"  creation is refused with 422 GARMENT_REJECTED
 *   "#slow"    the try-on stays pending for five minutes
 */
/** What it shows for a coat it has no picture of: the same person with no coat. */
export const BARE_PICTURE = practice.bare.file;

interface SimImage {
  expiresAt: number;
  sha: string;
}

interface SimJob {
  createdAt: number;
  readyAt: number;
  title: string;
  /** Whose photo it was, by its content. */
  person: string;
  outcome: "success" | "failed";
  charged: boolean;
}

export interface SimulationOptions {
  now?: () => number;
  delayMs?: number;
  /** How far one try-on may take longer or shorter than that: 0.4 is 40% either way. */
  spread?: number;
  credits?: number;
  newId?: () => string;
  /** The picture that belongs to a coat, by its title, and to whoever is in the photo with this SHA-256. */
  look?: (title: string, person: string) => string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class SimulationProvider implements TryOnProvider {
  readonly kind = "simulation" as const;
  readonly #now: () => number;
  readonly #delayMs: number;
  readonly #spread: number;
  readonly #newId: () => string;
  readonly #look: NonNullable<SimulationOptions["look"]>;
  readonly #images = new Map<string, SimImage>();
  readonly #jobs = new Map<string, SimJob>();
  readonly #keys = new Map<string, { jobId: string; payload: string }>();
  #credits: number;

  /** Counters for tests: how often each provider call was made. */
  readonly calls = { upload: 0, create: 0, get: 0, account: 0 };

  constructor(options: SimulationOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#delayMs = options.delayMs ?? 3500;
    this.#spread = options.spread ?? 0;
    this.#credits = options.credits ?? 100;
    this.#newId = options.newId ?? randomUUID;
    this.#look = options.look ?? (() => null);
  }

  async uploadImage(bytes: Uint8Array, contentType: ImageContentType): Promise<UploadedImage> {
    this.calls.upload += 1;
    if (contentType !== "image/jpeg" && contentType !== "image/png") throw new ProviderError(400, "UNSUPPORTED_IMAGE", "The file isn't a JPEG or PNG.");
    if (bytes.byteLength > 4 * 1024 * 1024) throw new ProviderError(413, "IMAGE_TOO_LARGE", "The file is larger than 4 MB.");
    this.#prune();
    const id = `img_sim_${this.#newId()}`;
    const expiresAt = this.#now() + DAY_MS;
    this.#images.set(id, { expiresAt, sha: createHash("sha256").update(bytes).digest("hex") });
    return { id, expiresAt: new Date(expiresAt).toISOString() };
  }

  async createTryOn(input: CreateTryOnInput, idempotencyKey: string): Promise<TryOnState> {
    this.calls.create += 1;
    if (input.consent !== true) throw new ProviderError(403, "CONSENT_REQUIRED", "consent wasn't true.");
    const payload = JSON.stringify(input);
    const earlier = this.#keys.get(idempotencyKey);
    // Same key: hand back the earlier try-on, never a second one.
    if (earlier) return this.#state(earlier.jobId);

    for (const id of [input.personImageId, input.garmentImageId]) {
      const image = this.#images.get(id);
      if (!image || image.expiresAt <= this.#now()) throw new ProviderError(400, "INVALID_IMAGE_ID", "An image id is unknown or has expired.");
    }
    if (this.#credits <= 0) throw new ProviderError(402, "INSUFFICIENT_CREDITS", "The account has no credits left.");
    if (input.title.includes("#reject")) throw new ProviderError(422, "GARMENT_REJECTED", "This item isn't available for virtual try-on.");

    const id = this.#newId();
    const now = this.#now();
    // No two try-ons take equally long. The same key always takes the same time.
    const chance = createHash("sha256").update(idempotencyKey).digest().readUInt32BE(0) / 2 ** 32;
    const delay = input.title.includes("#slow") ? 5 * 60 * 1000 : Math.round(this.#delayMs * (1 + this.#spread * (2 * chance - 1)));
    this.#jobs.set(id, {
      createdAt: now,
      readyAt: now + delay,
      title: input.title,
      person: this.#images.get(input.personImageId)!.sha,
      outcome: input.title.includes("#fail") ? "failed" : "success",
      charged: false,
    });
    this.#keys.set(idempotencyKey, { jobId: id, payload });
    return { id, status: "pending", resultUrl: null, message: null };
  }

  async getTryOn(id: string): Promise<TryOnState> {
    this.calls.get += 1;
    return this.#state(id);
  }

  async getAccount(): Promise<Account> {
    this.calls.account += 1;
    return { credits: this.#credits, scope: "key" };
  }

  async fetchResult(url: string): Promise<Uint8Array> {
    if (!isPracticePicture(url)) throw new ProviderError(400, "RESULT_BLOCKED", "Not one of the practice pictures.");
    return new Uint8Array(await readFile(path.join(/* turbopackIgnore: true */ process.cwd(), "public", ...url.split("/").filter(Boolean))));
  }

  #state(id: string): TryOnState {
    const job = this.#jobs.get(id);
    if (!job) throw new ProviderError(404, "NOT_FOUND", "No try-on with that id belongs to this account.");
    if (job.readyAt > this.#now()) return { id, status: "pending", resultUrl: null, message: null };
    if (job.outcome === "failed") {
      return { id, status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." };
    }
    if (!job.charged) {
      job.charged = true;
      this.#credits = Math.max(0, this.#credits - 1);
    }
    return { id, status: "success", resultUrl: this.#look(job.title, job.person) ?? BARE_PICTURE, message: null };
  }

  /** Keep memory bounded on a long-running dev server. */
  #prune(): void {
    const now = this.#now();
    for (const [id, image] of this.#images) if (image.expiresAt <= now) this.#images.delete(id);
    if (this.#jobs.size > 500) {
      const cutoff = now - DAY_MS;
      for (const [id, job] of this.#jobs) if (job.createdAt < cutoff) this.#jobs.delete(id);
      for (const [key, entry] of this.#keys) if (!this.#jobs.has(entry.jobId)) this.#keys.delete(key);
    }
  }
}

/** Only files this app ships, by their exact shape: never a path from outside. */
export function isPracticePicture(url: string): boolean {
  return /^\/closet\/(?:worn|you)\/[a-z0-9-]+\.jpg$/.test(url);
}
