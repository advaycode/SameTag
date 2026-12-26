import "server-only";

import type { ImageContentType, TryOnProvider } from "./providers/types";

/** A picture this server may send for a try-on: a coat, or the volunteer. */
export interface PictureSource {
  /** Changes whenever the picture does, so an old upload is never reused. */
  key: string;
  load: () => Promise<{ bytes: Uint8Array; contentType: ImageContentType } | null>;
}

export interface Upload {
  providerId: string;
  /** Milliseconds spent on the upload. 0 when an earlier one was used again. */
  ms: number;
  reused: boolean;
}

const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

interface Sent {
  providerId: string;
  expiresAt: number;
  /** How long sending it took, until the first picture made with it says so on its tag. */
  unclaimedMs: number | null;
}

/**
 * One upload serves everybody. Clothsy lets an uploaded image be used in any
 * number of try-ons for 24 hours, so each coat, and the volunteer's photo, is
 * sent once a day however many pictures are made from it, and people who ask
 * at the same moment share the same upload. A visitor's own photo never comes
 * through here: it stays with their session.
 */
export class Uploads {
  readonly #now: () => number;
  readonly #ready = new Map<string, Sent>();
  readonly #inflight = new Map<string, Promise<Sent>>();
  readonly #refused = new Set<string>();

  constructor(options: { now: () => number }) {
    this.#now = options.now;
  }

  async ensure(provider: TryOnProvider, source: PictureSource): Promise<Upload> {
    const sent = this.#valid(source.key) ?? (await this.#send(provider, source));
    const ms = sent.unclaimedMs;
    sent.unclaimedMs = null;
    return { providerId: sent.providerId, ms: ms ?? 0, reused: ms === null };
  }

  /**
   * Send a coat on its way while something else is still being sent, so that
   * nobody waits for one upload after the other. If it fails, whoever needs
   * the picture asks again.
   */
  ahead(provider: TryOnProvider, source: PictureSource): void {
    if (!this.has(source.key)) this.#send(provider, source).catch(() => undefined);
  }

  has(key: string): boolean {
    return this.#valid(key) !== null || this.#inflight.has(key);
  }

  #valid(key: string): Sent | null {
    const known = this.#ready.get(key);
    return known && known.expiresAt - EXPIRY_MARGIN_MS > this.#now() ? known : null;
  }

  #send(provider: TryOnProvider, source: PictureSource): Promise<Sent> {
    const running = this.#inflight.get(source.key);
    if (running) return running;
    const upload = (async (): Promise<Sent> => {
      const picture = await source.load();
      if (!picture) throw new Error("The picture is missing.");
      const began = this.#now();
      const answer = await provider.uploadImage(picture.bytes, picture.contentType);
      const stated = Date.parse(answer.expiresAt);
      const day = this.#now() + 24 * 60 * 60 * 1000;
      const sent: Sent = { providerId: answer.id, expiresAt: Number.isFinite(stated) ? Math.min(stated, day) : day, unclaimedMs: this.#now() - began };
      this.#ready.set(source.key, sent);
      if (this.#ready.size > 1000) this.#ready.delete(this.#ready.keys().next().value!);
      return sent;
    })().finally(() => {
      this.#inflight.delete(source.key);
    });
    this.#inflight.set(source.key, upload);
    return upload;
  }

  /** The provider no longer accepts this upload: send the picture again next time. */
  forget(key: string): void {
    this.#ready.delete(key);
  }

  /** The provider will not use this picture. Remembered so nobody asks again. */
  refuse(key: string): void {
    this.#refused.add(key);
    if (this.#refused.size > 1000) this.#refused.delete(this.#refused.values().next().value!);
  }

  isRefused(key: string): boolean {
    return this.#refused.has(key);
  }
}
