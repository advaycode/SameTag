import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import { PRESS_HEADER, WRITE_HEADER, type ApiErrorBody, type ImageKind } from "@/lib/shared/contract";

import type { AppContext } from "./context";
import { isProviderError } from "./providers/types";
import { MINUTE } from "./rate-limit";
import { trim, type Session } from "./session-store";

/**
 * What every handler shares: responses, the session cookie, the guards that
 * run before any work, and body reading that gives up on oversized requests.
 */

/* ------------------------------ responses ------------------------------ */

const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE, ...headers },
  });
}

export function failure(
  status: number,
  code: string,
  message: string,
  extra: { retryAfterSeconds?: number; field?: ImageKind } = {},
  headers: Record<string, string> = {},
): Response {
  const body: ApiErrorBody = { error: message, code };
  if (extra.retryAfterSeconds !== undefined) {
    body.retryAfterSeconds = extra.retryAfterSeconds;
    headers = { ...headers, "Retry-After": String(extra.retryAfterSeconds) };
  }
  if (extra.field) body.field = extra.field;
  return json(status, body, headers);
}

/** Turn a provider failure into our own response. The key never appears. */
export function fromProvider(ctx: AppContext, error: unknown, field?: ImageKind): Response {
  if (!isProviderError(error)) {
    ctx.log("unexpected-error", { name: error instanceof Error ? error.name : "unknown" });
    return failure(500, "INTERNAL_ERROR", "Something went wrong on this server.");
  }
  ctx.log("provider-error", { status: error.status, code: error.code });
  const extra = field ? { field } : {};
  switch (error.status) {
    case 401:
      // The operator's key problem, not the visitor's. Reported as a gateway fault.
      return failure(502, "PROVIDER_AUTH", "The try-on service did not accept this server's key.");
    case 402:
      return failure(402, "INSUFFICIENT_CREDITS", "No try-on credits are left.");
    case 403:
      return failure(403, "CONSENT_REQUIRED", "Consent is required.");
    case 404:
      return failure(404, "NOT_FOUND", "That try-on was not found.");
    case 410:
      return failure(410, "WITHDRAWN", "The photo was removed, so nothing was started.", extra);
    case 413:
      return failure(413, "IMAGE_TOO_LARGE", "An image is larger than 4 MB.", extra);
    case 422:
      return failure(422, error.code, "The try-on service could not use an image.", extra);
    case 429:
      return failure(429, "RATE_LIMITED", "Too many requests.", { retryAfterSeconds: error.retryAfterSeconds ?? 5 });
    case 504:
      return failure(504, "TIMEOUT", "The try-on service did not answer in time.");
    case 400:
      if (error.code === "INVALID_IMAGE_ID" || error.code === "UNSUPPORTED_IMAGE") {
        return failure(400, error.code, "An uploaded image can no longer be used.", extra);
      }
      return failure(500, "INTERNAL_ERROR", "The request to the try-on service was not accepted.");
    default:
      if (error.status === 502) return failure(502, error.code === "START_FAILED" ? "START_FAILED" : "INTERNAL_ERROR", "The try-on could not be started.");
      if (error.status === 503) return failure(503, "UNAVAILABLE", "Try-on is briefly unavailable.");
      return failure(500, "INTERNAL_ERROR", "The try-on service had a problem.");
  }
}

/* ------------------------------- sessions ------------------------------- */

const COOKIE = "sametag_sid";
const SECURE_COOKIE = "__Host-sametag_sid";

function isHttps(ctx: AppContext, request: Request): boolean {
  // Not every proxy passes on how it was asked. Whoever runs this server has said it.
  if (ctx.config.publicOrigin && /^https:/i.test(ctx.config.publicOrigin)) return true;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return forwarded ? forwarded === "https" : new URL(request.url).protocol === "https:";
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

function sessionCookie(ctx: AppContext, request: Request, value: string, maxAgeSeconds: number): string {
  const secure = isHttps(ctx, request);
  const name = secure ? SECURE_COOKIE : COOKIE;
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

export function findSession(ctx: AppContext, request: Request): Session | null {
  return ctx.sessions.get(readCookie(request, isHttps(ctx, request) ? SECURE_COOKIE : COOKIE));
}

export function ensureSession(ctx: AppContext, request: Request): { session: Session; headers: Record<string, string> } {
  const existing = findSession(ctx, request);
  if (existing) return { session: existing, headers: {} };
  const session = ctx.sessions.create();
  // From another site the cookie is left out, also when there is one. A new one would end that visit.
  if (request.headers.get("sec-fetch-site") === "cross-site") return { session, headers: {} };
  return { session, headers: { "Set-Cookie": sessionCookie(ctx, request, session.id, 24 * 60 * 60) } };
}

/* ------------------------------- guards -------------------------------- */

/**
 * Refuse writes that did not come from this app's own page. The cookie is
 * SameSite=Strict, the custom header cannot be set cross-site without a
 * CORS preflight this server never grants, and Origin must match.
 */
export function guardWrite(ctx: AppContext, request: Request): Response | null {
  const blocked = () => failure(403, "CROSS_SITE", "This request did not come from the app.");
  if (request.headers.get(WRITE_HEADER) !== "1") return blocked();
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return blocked();
  const origin = request.headers.get("origin");
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return blocked();
    }
    const expected = new Set<string>();
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (host) expected.add(host.split(",")[0]!.trim());
    expected.add(new URL(request.url).host);
    if (ctx.config.publicOrigin) {
      try {
        expected.add(new URL(ctx.config.publicOrigin).host);
      } catch {
        /* ignore a malformed setting */
      }
    }
    if (!expected.has(originHost)) return blocked();
  }
  return null;
}

/** A page asks again for its last one only, however long it has been lying in a pocket. Somebody may have a few pages open. */
const LAST_PRESSES = 4;

/**
 * Do what a button asks for, once. When its answer gets lost, the page sends
 * the same press again, under the same id, and gets the first answer: no coat
 * hangs there twice, and no family is left without its link.
 */
export async function once(ctx: AppContext, request: Request, work: () => Promise<Response>): Promise<Response> {
  const press = pressOf(request);
  if (press === null || guardWrite(ctx, request)) return work();
  const presses = findSession(ctx, request)?.presses;
  if (!presses) return work();
  let answer = presses.get(press);
  if (!answer) {
    answer = work();
    presses.set(press, answer);
    trim(presses, LAST_PRESSES);
  }
  try {
    const response = await answer;
    // Refused, so nothing was done: the next one is a new try.
    if (!response.ok) presses.delete(press);
    return response.clone();
  } catch (error) {
    presses.delete(press);
    throw error;
  }
}

/** Which press this is. null: it came without an id. */
function pressOf(request: Request): string | null {
  const id = request.headers.get(PRESS_HEADER);
  return id !== null && /^[0-9a-f-]{36}$/.test(id) ? `${request.method} ${new URL(request.url).pathname} ${id}` : null;
}

/**
 * Forget what earlier presses were answered: something in there is not to be
 * found any more. This one stays. If its own answer gets lost, a new link
 * would be known to nobody.
 */
export function forgetPresses(session: Session, request: Request): void {
  const mine = pressOf(request);
  for (const press of [...session.presses.keys()]) if (press !== mine) session.presses.delete(press);
}

/** Per-minute ceilings. Nothing is counted unless every one of them allows it. */
export function takeLimits(ctx: AppContext, checks: Array<[key: string, limit: number]>): Response | null {
  for (const [key, limit] of checks) {
    const result = ctx.limiter.peek(key, limit, MINUTE);
    if (!result.ok) return failure(429, "RATE_LIMITED", "Too many requests.", { retryAfterSeconds: result.retryAfterSeconds });
  }
  for (const [key, limit] of checks) ctx.limiter.take(key, limit, MINUTE);
  return null;
}

/** Compare a typed code with the configured one without leaking timing. */
export function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/* -------------------------------- bodies -------------------------------- */

/** Read a body, giving up as soon as it exceeds `limit` bytes. */
export async function readBounded(request: Request, limit: number): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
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
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readJson(request: Request, limit: number): Promise<unknown | undefined> {
  const bytes = await readBounded(request, limit);
  if (!bytes) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return undefined;
  }
}

export type FormResult = { ok: true; form: FormData } | { ok: false; response: Response };

/** Read a multipart form with a hard ceiling on the whole request. */
export async function readForm(request: Request, limit: number, field: ImageKind, headers: Record<string, string>): Promise<FormResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return { ok: false, response: failure(400, "BAD_REQUEST", "Send this as multipart form data.", { field }, headers) };
  }
  const raw = await readBounded(request, limit);
  if (!raw) return { ok: false, response: failure(413, "PAYLOAD_TOO_LARGE", "The upload is larger than 4 MB.", { field }, headers) };
  try {
    return { ok: true, form: await new Response(raw as BodyInit, { headers: { "content-type": contentType } }).formData() };
  } catch {
    return { ok: false, response: failure(400, "BAD_REQUEST", "The upload could not be read.", { field }, headers) };
  }
}
