import "server-only";

import type { AppMode, TryOnStatus } from "@/lib/shared/contract";

/** A failure reported by, or on the way to, the try-on provider. */
export class ProviderError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds: number | undefined;
  /** Where a link led that is not followed. Only the host: the link itself is a secret. */
  readonly host: string | undefined;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number, host?: string) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.host = host;
  }
}

/**
 * Asked by name and not by class. The built server holds this file twice, once
 * for its pages and once for its API, and what one half throws is no instance
 * of the other half's class.
 */
export const isProviderError = (error: unknown): error is ProviderError => error instanceof Error && error.name === "ProviderError";

export type ImageContentType = "image/jpeg" | "image/png";

export interface UploadedImage {
  id: string;
  expiresAt: string;
}

export interface CreateTryOnInput {
  personImageId: string;
  garmentImageId: string;
  title: string;
  consent: true;
}

export interface TryOnState {
  id: string;
  status: TryOnStatus;
  resultUrl: string | null;
  message: string | null;
}

export interface Account {
  credits: number;
  scope: string;
}

/** Not sent, because the person took their yes back. */
export const withdrawn = () => new ProviderError(410, "WITHDRAWN", "The photo was removed before this was sent.");

/**
 * The only door to a try-on engine. Two implementations exist: the real
 * Clothsy adapter and a labelled simulation for development and tests.
 */
export interface TryOnProvider {
  readonly kind: AppMode;
  /** `left`: they took their yes back. Nothing more is sent, and an upload is cut off. */
  uploadImage(bytes: Uint8Array, contentType: ImageContentType, left?: AbortSignal): Promise<UploadedImage>;
  /**
   * `idempotencyKey` must be the same on every retry of one intended try-on. Only the id is taken from the
   * answer: a key that was used before may be answered with the state of today, and that is for `getTryOn`.
   */
  createTryOn(input: CreateTryOnInput, idempotencyKey: string, left?: AbortSignal): Promise<{ id: string }>;
  getTryOn(id: string): Promise<TryOnState>;
  getAccount(): Promise<Account>;
  /** The finished picture, byte for byte as the provider serves it. */
  fetchResult(url: string): Promise<Uint8Array>;
}
