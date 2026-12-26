import "server-only";

import { z } from "zod";

import { isAllowedResultHost } from "../config";
import { ProviderError, isProviderError, withdrawn, type Account, type CreateTryOnInput, type ImageContentType, type TryOnProvider, type TryOnState, type UploadedImage } from "./types";

/**
 * Clothsy AI try-on API, as documented at
 * https://clothsyai.fabricvton.com/docs/api (checked 25 Dec 2026).
 *
 *   POST /images        multipart, single "file" field  -> 201 { id, expiresAt }
 *   POST /tryons        JSON + Idempotency-Key          -> 202 { id, status, pollUrl }
 *   GET  /tryons/{id}                                   -> 200 { id, status, resultUrl, message? }
 *   GET  /account                                       -> 200 { credits, scope }
 *   the result link, public for 24 hours                -> 200 the finished image
 *
 * Errors are JSON { error, code }. This adapter branches on `code`.
 */
export const CLOTHSY_BASE_URL = "https://api.clothsyai.fabricvton.com/api/v1";

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,128}$/;
const TRYON_ID = /^[A-Za-z0-9_-]{1,128}$/;

const uploadSchema = z.object({ id: z.string().min(1), expiresAt: z.string().min(1) });
const startedSchema = z.object({ id: z.string().min(1) });
const tryOnSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["pending", "success", "failed"]),
  resultUrl: z.string().nullish(),
  message: z.string().nullish(),
});
const accountSchema = z.object({ credits: z.number(), scope: z.string() });
const errorSchema = z.object({ error: z.string().optional(), code: z.string().optional() });

export interface ClothsyOptions {
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Total tries per call, first attempt included. */
  maxAttempts?: number;
  timeoutMs?: number;
  /** Longest Retry-After this adapter waits out itself before handing the wait to the caller. */
  maxInlineWaitSeconds?: number;
  /** Hosts a finished picture may be fetched from. */
  resultHosts?: readonly string[];
}

interface CallOptions {
  method: "GET" | "POST";
  path: string;
  headers?: Record<string, string>;
  /** Rebuilt for every attempt, because a request body can be read only once. */
  body?: () => BodyInit;
  attempts?: number;
  /** Looked at before every attempt. */
  left?: AbortSignal;
  /** Stops a request that is on its way, too. Not for one that may have been paid for. */
  cut?: boolean;
}

const RETRYABLE_STATUS = new Set([500, 502, 503]);
const MAX_RESULT_BYTES = 16_000_000;

export class ClothsyProvider implements TryOnProvider {
  readonly kind = "live" as const;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;
  readonly #baseUrl: string;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #random: () => number;
  readonly #maxAttempts: number;
  readonly #timeoutMs: number;
  readonly #maxInlineWaitSeconds: number;
  readonly #resultHosts: readonly string[];

  constructor(options: ClothsyOptions) {
    if (!options.apiKey) throw new Error("ClothsyProvider needs an API key");
    this.#apiKey = options.apiKey;
    this.#fetch = options.fetch ?? fetch;
    this.#baseUrl = options.baseUrl ?? CLOTHSY_BASE_URL;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#random = options.random ?? Math.random;
    this.#maxAttempts = options.maxAttempts ?? 3;
    this.#timeoutMs = options.timeoutMs ?? 20_000;
    this.#maxInlineWaitSeconds = options.maxInlineWaitSeconds ?? 4;
    this.#resultHosts = options.resultHosts ?? ["*.fabricvton.com"];
  }

  async uploadImage(bytes: Uint8Array, contentType: ImageContentType, left?: AbortSignal): Promise<UploadedImage> {
    const extension = contentType === "image/png" ? "png" : "jpg";
    const data = await this.#call({
      method: "POST",
      path: "/images",
      left,
      cut: true,
      body: () => {
        const form = new FormData();
        // One field, named "file". fetch sets the multipart boundary itself.
        form.append("file", new Blob([bytes as BlobPart], { type: contentType }), `upload.${extension}`);
        return form;
      },
    });
    const parsed = uploadSchema.safeParse(data);
    if (!parsed.success) throw new ProviderError(502, "BAD_PROVIDER_RESPONSE", "Upload response was not in the documented shape.");
    return parsed.data;
  }

  async createTryOn(input: CreateTryOnInput, idempotencyKey: string, left?: AbortSignal): Promise<{ id: string }> {
    if (!IDEMPOTENCY_KEY.test(idempotencyKey)) throw new Error("Idempotency key must be 8 to 128 letters, digits, _ or -");
    if (input.consent !== true) throw new ProviderError(403, "CONSENT_REQUIRED", "Consent is required.");
    // Serialised once: every retry sends byte-identical JSON with the same key.
    const payload = JSON.stringify({
      personImageId: input.personImageId,
      garmentImageId: input.garmentImageId,
      title: input.title,
      consent: true,
    });
    const data = await this.#call({
      method: "POST",
      path: "/tryons",
      left,
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: () => payload,
    });
    const parsed = startedSchema.safeParse(data);
    if (!parsed.success) throw new ProviderError(502, "BAD_PROVIDER_RESPONSE", "Try-on response was not in the documented shape.");
    return { id: parsed.data.id };
  }

  async getTryOn(id: string): Promise<TryOnState> {
    if (!TRYON_ID.test(id)) throw new ProviderError(404, "NOT_FOUND", "Unknown try-on id.");
    const data = await this.#call({ method: "GET", path: `/tryons/${encodeURIComponent(id)}`, attempts: 2 });
    return this.#tryOn(data);
  }

  async getAccount(): Promise<Account> {
    const data = await this.#call({ method: "GET", path: "/account", attempts: 2 });
    const parsed = accountSchema.safeParse(data);
    if (!parsed.success) throw new ProviderError(502, "BAD_PROVIDER_RESPONSE", "Account response was not in the documented shape.");
    return parsed.data;
  }

  /**
   * Fetch a finished picture. The link is public, so the key is never sent
   * with it, and every hop has to be on the allow list: a link is data from
   * outside, and this server fetches nothing else from anywhere.
   */
  async fetchResult(url: string): Promise<Uint8Array> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.#download(url);
      } catch (cause) {
        const error = isProviderError(cause) ? cause : new ProviderError(504, "NETWORK", "The finished picture could not be fetched.");
        // A link that is a day old is dead, and one that is a second old may not work yet. Asking again tells them apart.
        const passes = error.status >= 500 || error.status === 429 || error.code === "RESULT_EXPIRED";
        if (attempt >= this.#maxAttempts || !passes) throw error;
        await this.#sleep(error.retryAfterSeconds !== undefined ? Math.min(10, error.retryAfterSeconds) * 1000 : this.#backoffMs(attempt));
      }
    }
  }

  async #download(url: string): Promise<Uint8Array> {
    let next = url;
    for (let hop = 0; hop < 4; hop += 1) {
      const target = allowedResult(next, this.#resultHosts);
      if (!target) throw new ProviderError(400, "RESULT_BLOCKED", "The result link is not on an expected host.", undefined, URL.canParse(next) ? new URL(next).hostname : undefined);
      const response = await this.#fetch(target, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(this.#timeoutMs) });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        if (!location) break;
        next = new URL(location, target).toString();
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        // After 24 hours the link is dead for good.
        const gone = response.status === 403 || response.status === 404 || response.status === 410;
        throw new ProviderError(response.status, gone ? "RESULT_EXPIRED" : "RESULT_UNAVAILABLE", `The result link answered ${response.status}.`, parseRetryAfter(response.headers.get("retry-after")));
      }
      const bytes = await readUpTo(response, MAX_RESULT_BYTES);
      if (!bytes) throw new ProviderError(413, "RESULT_TOO_LARGE", "The finished picture is larger than expected.");
      return bytes;
    }
    throw new ProviderError(400, "RESULT_BLOCKED", "The result link led nowhere.");
  }

  #tryOn(data: unknown): TryOnState {
    const parsed = tryOnSchema.safeParse(data);
    if (!parsed.success) throw new ProviderError(502, "BAD_PROVIDER_RESPONSE", "Try-on response was not in the documented shape.");
    const { id, status } = parsed.data;
    const resultUrl = parsed.data.resultUrl ?? null;
    // HTTP 200 does not mean the try-on worked. `status` decides.
    if (status === "success" && !resultUrl) {
      throw new ProviderError(502, "BAD_PROVIDER_RESPONSE", "Try-on finished without a result link.");
    }
    return { id, status, resultUrl: status === "success" ? resultUrl : null, message: parsed.data.message ?? null };
  }

  #backoffMs(attempt: number): number {
    const base = Math.min(4000, 1000 * 2 ** (attempt - 1)); // 1 s, 2 s, 4 s
    return Math.round(base * (0.5 + this.#random() * 0.5)); // jitter: 50% to 100%
  }

  async #call(options: CallOptions): Promise<unknown> {
    const attempts = Math.max(1, options.attempts ?? this.#maxAttempts);
    for (let attempt = 1; ; attempt += 1) {
      const last = attempt >= attempts;
      let response: Response;
      if (options.left?.aborted) throw withdrawn();
      const late = AbortSignal.timeout(this.#timeoutMs);
      try {
        response = await this.#fetch(`${this.#baseUrl}${options.path}`, {
          method: options.method,
          headers: { Authorization: `Bearer ${this.#apiKey}`, Accept: "application/json", ...options.headers },
          body: options.body?.(),
          redirect: "error",
          signal: options.cut && options.left ? AbortSignal.any([late, options.left]) : late,
        });
      } catch (cause) {
        if (options.cut && options.left?.aborted) throw withdrawn();
        if (last) {
          const timedOut = cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError");
          throw new ProviderError(504, timedOut ? "TIMEOUT" : "NETWORK", "Could not reach the try-on service.");
        }
        await this.#sleep(this.#backoffMs(attempt));
        continue;
      }

      if (response.ok) {
        try {
          return (await response.json()) as unknown;
        } catch {
          throw new ProviderError(502, "BAD_PROVIDER_RESPONSE", "The try-on service sent a response that was not JSON.");
        }
      }

      const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
      const detail = errorSchema.safeParse(await response.json().catch(() => ({})));
      const code = (detail.success && detail.data.code) || fallbackCode(response.status);
      const message = (detail.success && detail.data.error) || `Try-on service answered ${response.status}.`;

      if (response.status === 429) {
        const wait = retryAfter ?? 5;
        if (!last && wait <= this.#maxInlineWaitSeconds) {
          await this.#sleep(wait * 1000);
          continue;
        }
        throw new ProviderError(429, "RATE_LIMITED", message, wait);
      }
      if (RETRYABLE_STATUS.has(response.status) && !last) {
        await this.#sleep(this.#backoffMs(attempt));
        continue;
      }
      // 400, 401, 402, 403, 404, 413 and 422 are never retried unchanged.
      throw new ProviderError(response.status, code, message, retryAfter);
    }
  }
}

/** The link as a URL when it is https, carries no login and is on the list. */
export function allowedResult(url: string, hosts: readonly string[]): URL | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
    return isAllowedResultHost(parsed.hostname, hosts) ? parsed : null;
  } catch {
    return null;
  }
}

async function readUpTo(response: Response, limit: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get("content-length") ?? 0) > limit) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.min(120, Math.ceil(seconds));
}

function fallbackCode(status: number): string {
  switch (status) {
    case 401:
      return "INVALID_API_KEY";
    case 402:
      return "INSUFFICIENT_CREDITS";
    case 403:
      return "CONSENT_REQUIRED";
    case 404:
      return "NOT_FOUND";
    case 413:
      return "IMAGE_TOO_LARGE";
    case 422:
      return "IMAGE_REJECTED";
    case 502:
      return "START_FAILED";
    case 503:
      return "UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL_ERROR" : "BAD_REQUEST";
  }
}
