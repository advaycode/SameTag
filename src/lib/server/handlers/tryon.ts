import "server-only";

import { createHash, createHmac } from "node:crypto";

import {
  CONSENT_HEADER,
  MAX_UPLOAD_REQUEST_BYTES,
  TERMS_DATE,
  createTryOnRequestSchema,
  seenSchema,
  type ProviderCall,
  type TryOnResponse,
  type UploadResponse,
} from "@/lib/shared/contract";

import type { Closet, Where } from "../closet/closet";
import { pictureSource } from "../closet/pictures";
import type { AppContext } from "../context";
import type { DeskJob } from "../desk";
import { ensureSession, failure, findSession, fromProvider, guardWrite, json, readForm, readJson, takeLimits } from "../http";
import { intakeImage } from "../image-intake";
import { allowedResult } from "../providers/clothsy";
import { isPracticePicture } from "../providers/simulation";
import { LIMITS, MINUTE } from "../rate-limit";
import { forgetIn, newHandle, type RequestRecord, type Session } from "../session-store";
import { closetOf, guardTryOn } from "./access";

/**
 * "See it on me": one adult, one photo, one coat from this rail. The browser
 * sends the photo and the id of a coat. The server owns everything else: the
 * coat's picture and title, the Clothsy ids, the idempotency key and the key
 * that pays.
 */

/** An upload this close to its end is not used for anything new. */
const EXPIRY_MARGIN_MS = 60_000;
const CAPPED = "This visit has made as many pictures as one visit can.";
const REFUSED_PHOTO = "Clothsy did not accept this photo.";
const REFUSED_COAT = "The photo of this coat was not accepted.";
/** How long an order may stand in line, or be sent back to it, before the page hears of it. */
const IN_LINE_MS = 1000;

/** Agreed to these terms, to other ones, or not at all. */
function refusedConsent(given: unknown): Response | null {
  if (given === TERMS_DATE) return null;
  if (typeof given === "string" && /^\d{4}-\d{2}-\d{2}$/.test(given)) {
    return failure(409, "TERMS_CHANGED", "The terms have changed since this page was opened.", { field: "person" });
  }
  return failure(403, "CONSENT_REQUIRED", "The visitor has to agree before any photo is sent.", { field: "person" });
}

/** The visitor's own photo, checked, stripped of metadata and passed on. It is not kept here. */
export async function handlePhoto(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  // Before a single byte of the photo is read.
  const refused = refusedConsent(request.headers.get(CONSENT_HEADER));
  if (refused) return refused;

  const { session, headers } = ensureSession(ctx, request);
  // Taken now, before anything is waited for. Taking a yes back ends this one and starts another.
  const { signal: left } = session.left;
  const closet = closetOf(ctx, where, session);
  const denied = guardTryOn(ctx, closet, session);
  if (denied) return denied;
  const limited = takeLimits(ctx, [
    [`upload:${where}:${session.id}`, LIMITS.uploadsPerSession],
    [`upload:${where}`, LIMITS.uploadsGlobal],
  ]);
  if (limited) return limited;

  const field = "person" as const;
  const arrived = ctx.now();
  const may = closet.budget.mayStart();
  const read = await readForm(request, MAX_UPLOAD_REQUEST_BYTES, field, headers);
  if (!read.ok) return read.response;
  const { form } = read;
  const file = form.get("file");
  if (!(file instanceof Blob)) return failure(400, "BAD_REQUEST", 'The upload needs one "file" field.', { field }, headers);
  const checked = await intakeImage(new Uint8Array(await file.arrayBuffer()));
  if (!checked.ok) return failure(checked.code === "IMAGE_TOO_LARGE" ? 413 : 400, checked.code, checked.message, { field }, headers);

  // The same photo once more, after the page was loaded anew or in a second window. Clothsy has it, so it is not sent again.
  const sha = createHash("sha256").update(checked.bytes).digest("base64url");
  unheard(session, closet, where);
  // Sent twice, because the first answer got lost: the one that pictures were made from.
  const same = [...session.images].filter(([, one]) => one.where === where && one.sha === sha && one.expiresAt - EXPIRY_MARGIN_MS > ctx.now());
  if (same.some(([, one]) => one.refused)) return failure(422, "PERSON_PHOTO_REJECTED", REFUSED_PHOTO, { field }, headers);
  const known = same.find(([, one]) => one.used) ?? same.at(-1);
  if (known && !left.aborted) {
    const [photo, { expiresAt }] = known;
    const body: UploadResponse = { photo, expiresAt: new Date(expiresAt).toISOString(), calls: [{ endpoint: "POST /images", what: "photo", ms: 0, reused: true }] };
    return json(201, body, headers);
  }

  // When no picture can be made, nobody's photo has a reason to leave.
  if (where === "closet" && session.generationsStarted >= ctx.config.sessionGenerationCap) return failure(403, "GENERATION_CAP", CAPPED, {}, headers);
  const possible = await may;
  if (possible === "empty") return failure(402, "INSUFFICIENT_CREDITS", "No try-on credits are left.", {}, headers);
  if (possible !== "ok") return refusal(ctx, { held: possible, error: null });

  // The coat they are looking at is needed next. It is not personal, so it
  // can travel at the same time instead of after the photo.
  const next = form.get("coat");
  const piece = typeof next === "string" ? closet.store.piece(next) : null;
  // No picture can be made of this one either.
  if (piece?.photo && closet.uploads.isRefused(piece.photo.sha)) return failure(422, "GARMENT_REJECTED", REFUSED_COAT, { field: "garment" }, headers);
  if (piece?.audience === "adult" && piece.photo && !closet.uploads.has(piece.photo.sha)) {
    if (ctx.limiter.take(`upload:${where}`, LIMITS.uploadsGlobal, MINUTE).ok) closet.uploads.ahead(closet.provider!, pictureSource(closet.pictures, piece.photo));
  }

  // "Remove my photo" may have come in the meantime. Then it is not sent, or not sent again.
  const removed = () => failure(410, "WITHDRAWN", "The photo was removed.", { field });
  if (left.aborted) return removed();
  const began = ctx.now();
  let uploaded;
  try {
    uploaded = await closet.provider!.uploadImage(checked.bytes, checked.contentType, left);
  } catch (error) {
    return left.aborted ? removed() : fromProvider(ctx, error, field);
  }
  if (left.aborted) return removed();
  const now = ctx.now();
  const stated = Date.parse(uploaded.expiresAt);
  const expiresAt = Math.min(Number.isFinite(stated) ? stated : Infinity, now + 24 * 60 * 60 * 1000);
  const photo = newHandle();
  session.images.set(photo, { where, sha, providerId: uploaded.id, expiresAt, consentAt: arrived, terms: TERMS_DATE, ms: now - began, used: false, refused: false, unanswered: new Map() });
  ctx.sessions.bound(session);

  const body: UploadResponse = {
    photo,
    expiresAt: new Date(expiresAt).toISOString(),
    calls: [{ endpoint: "POST /images", what: "photo", ms: now - began, reused: false }],
  };
  return json(201, body, headers);
}

function within(work: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void work.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export async function handleCreateTryOn(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const session = findSession(ctx, request);
  if (!session) return failure(400, "INVALID_IMAGE_ID", "This visit has no photo. Send it again.", { field: "person" });
  const closet = closetOf(ctx, where, session);
  const denied = guardTryOn(ctx, closet, session);
  if (denied) return denied;

  const raw = await readJson(request, 4096);
  if (typeof raw !== "object" || raw === null) return failure(400, "BAD_REQUEST", "Send the request as JSON.");
  const refused = refusedConsent((raw as { terms?: unknown }).terms);
  if (refused) return refused;
  const parsed = createTryOnRequestSchema.safeParse(raw);
  if (!parsed.success) return failure(400, "BAD_REQUEST", "The try-on request was not valid.");
  const { photo, coat, requestId } = parsed.data;

  const piece = closet.store.piece(coat);
  if (!piece) return failure(404, "COAT_GONE", "That coat is no longer on the rail.");
  // Enforced here, not only in the page: a child's coat never reaches the
  // try-on service, whatever a browser asks for.
  if (piece.audience !== "adult") return failure(403, "ADULTS_ONLY", "The try-on is for adults only.");
  if (!piece.photo) return failure(409, "NO_COAT_PHOTO", "Nobody has photographed this coat yet.", { field: "garment" });
  if (closet.uploads.isRefused(piece.photo.sha)) return failure(422, "GARMENT_REJECTED", REFUSED_COAT, { field: "garment" });

  // A photo only resolves inside the visit, and the closet, it was sent in.
  const person = session.images.get(photo);
  if (!person || person.where !== where || person.expiresAt - EXPIRY_MARGIN_MS <= ctx.now()) {
    if (person?.where === where) session.images.delete(photo);
    return failure(400, "INVALID_IMAGE_ID", "The photo has expired. Send it again.", { field: "person" });
  }
  if (person.refused) return failure(422, "PERSON_PHOTO_REJECTED", REFUSED_PHOTO, { field: "person" });

  const payloadKey = JSON.stringify([where, photo, piece.id, piece.photo.sha]);
  let record: RequestRecord | undefined = session.requests.get(requestId);
  if (record && record.payloadKey !== payloadKey) return failure(409, "REQUEST_MISMATCH", "A retry must repeat the first request exactly.");
  if (!record) {
    unheard(session, closet, where);
    // This coat on this photo is there already, or ordered: they had left the page. It is the same picture, so nobody pays for it again.
    record = [...session.requests.values()].find((one) => one.payloadKey === payloadKey && stands(closet.desk.get(one.jobId)));
    const waited = record && session.jobs.get(record.jobId);
    if (record && waited) {
      waited.resumed = true;
      session.requests.set(requestId, record);
    } else record = undefined;
  }

  const before = record ? closet.desk.get(record.jobId) : null;
  // The desk stopped asking about it, but Clothsy may have it ready. It is the same picture, so it counts once and is paid for once.
  const late = before?.phase === "failed" && before.error !== null;
  if (!record || late) {
    // From here to the record being stored is one uninterrupted step, so a
    // double tap finds the record and joins the same job.
    if (!late && where === "closet" && session.generationsStarted >= ctx.config.sessionGenerationCap) {
      return failure(403, "GENERATION_CAP", CAPPED);
    }
    const limited = takeLimits(ctx, [[`start:${where}:${session.id}`, where === "practice" ? LIMITS.practiceStartsPerSession : LIMITS.startsPerSession]]);
    if (limited) return limited;
    const sent: ProviderCall = { endpoint: "POST /images", what: "photo", ms: person.used ? 0 : person.ms, reused: person.used };
    // Derived, not random: a retry after a dropped answer gets the same key. So does a page that was loaded anew in between.
    const own = `see-${createHmac("sha256", ctx.config.sessionSecret).update(`${session.id}:${requestId}`).digest("hex").slice(0, 48)}`;
    const idempotencyKey = record?.idempotencyKey ?? person.unanswered.get(payloadKey) ?? own;
    person.unanswered.delete(payloadKey);
    const job = closet.desk.submit({
      lane: "visitor",
      idempotencyKey,
      person: { imageId: person.providerId },
      garment: pictureSource(closet.pictures, piece.photo),
      title: piece.title,
      before: [sent],
    });
    person.used = true;
    record = { payloadKey, idempotencyKey, jobId: job.id };
    session.requests.set(requestId, record);
    const was = before ? session.jobs.get(before.id) : undefined;
    if (before) {
      session.jobs.delete(before.id);
      for (const [id, one] of session.requests) if (one.jobId === before.id) session.requests.set(id, record);
    }
    // Written down as a miss. It is none if they are still there when it comes. For those who had left the page it stays one.
    const missed = was?.counted === true;
    if (missed && !was.resumed && closet.provider?.kind === "live") closet.store.addMiss(-1);
    // Under the key of an earlier page Clothsy may have begun long before this tap, so its seconds say nothing.
    session.jobs.set(job.id, { where, photoAt: person.consentAt, counted: missed && was.resumed, resumed: was?.resumed ?? idempotencyKey !== own });
    if (where === "closet" && !late) session.generationsStarted += 1;
    ctx.sessions.bound(session);
  }

  const job = closet.desk.get(record.jobId);
  if (!job) return failure(404, "NOT_FOUND", "That picture is not available any more.");
  await within(job.started, Math.min(ctx.startWaitMs, IN_LINE_MS));
  // On its way to Clothsy: the answer comes in a moment. In line: say so now, and don't hold the page.
  for (let held = IN_LINE_MS; job.phase === "starting" && held < ctx.startWaitMs; held += IN_LINE_MS) await within(job.started, IN_LINE_MS);
  if (job.phase === "refused") {
    free(session, where, job);
    return refusal(ctx, job);
  }
  return json(202, answer(closet, job));
}

/** There, still to come, or given up by the desk while Clothsy may have it ready. Not one that did not start, did not work, or that Clothsy does not know any more. */
const stands = (job: DeskJob | null) => job !== null && job.phase !== "refused" && (job.phase !== "failed" || (job.error !== null && job.error.status !== 404));

/** As far as this server knows it never started, so it does not count, and it may be asked for again, with the same key. */
function free(session: Session, where: Where, job: DeskJob): void {
  if (session.jobs.delete(job.id) && where === "closet") session.generationsStarted = Math.max(0, session.generationsStarted - 1);
  for (const [requestId, record] of session.requests) {
    if (record.jobId !== job.id) continue;
    session.requests.delete(requestId);
    const [, photo] = JSON.parse(record.payloadKey) as [string, string];
    const person = session.images.get(photo);
    if (!person) continue;
    const { code = null, status = 0 } = job.error ?? {};
    if (code === "INVALID_IMAGE_ID") session.images.delete(photo);
    else if (code === "PERSON_PHOTO_REJECTED") person.refused = true;
    // No answer, too many at once, or held back here: none of that says that there is no order under this key.
    else if (status === 0 || status === 429 || status >= 500) person.unanswered.set(record.payloadKey, record.idempotencyKey);
  }
}

/** What did not start after they had left the page, so that nobody has asked about it yet. */
function unheard(session: Session, closet: Closet, where: Where): void {
  for (const [id, { where: its }] of session.jobs) {
    const job = its === where ? closet.desk.get(id) : null;
    if (job?.phase === "refused") free(session, where, job);
  }
}

/** Why the desk did not start a job, in our own words and codes. */
function refusal(ctx: AppContext, job: Pick<DeskJob, "held" | "error">): Response {
  if (job.held === "cap") return failure(403, "GENERATION_CAP", "This server has made as many pictures as it may.");
  if (job.held === "reserve") return failure(402, "CREDIT_RESERVE", "The credits that are left are kept in reserve.");
  const field = job.error?.code === "GARMENT_REJECTED" ? "garment" : job.error?.code === "PERSON_PHOTO_REJECTED" ? "person" : undefined;
  return fromProvider(ctx, job.error, field);
}

function stepOf(job: DeskJob): TryOnResponse["stage"] {
  if (job.phase === "making") return "making";
  if (job.phase !== "queued" && job.phase !== "starting") return "finished";
  return job.again ? "again" : job.phase === "queued" ? "queued" : "asking";
}

function answer(closet: Closet, job: DeskJob, resultUrl: string | null = null): TryOnResponse {
  const stage = stepOf(job);
  return {
    job: job.id,
    status: stage !== "finished" ? "pending" : resultUrl ? "success" : "failed",
    stage,
    ahead: closet.desk.ahead(job),
    resultUrl,
    message: job.phase === "failed" ? job.message : null,
    kind: closet.provider!.kind,
    calls: job.calls,
    took: resultUrl && job.finishedAt !== null ? job.finishedAt - job.orderedAt : null,
  };
}

/** How is my picture doing? Answered from the desk's memory, as soon as there is news. */
export async function handleGetTryOn(ctx: AppContext, request: Request, where: Where, jobId: string): Promise<Response> {
  const session = findSession(ctx, request);
  const record = session?.jobs.get(jobId);
  const closet = session ? closetOf(ctx, where, session) : null;
  // Somebody else's picture looks exactly like one that never existed.
  const job = record?.where === where ? closet!.desk.get(jobId) : null;
  if (!session || !record || !closet?.provider || !job) return failure(404, "NOT_FOUND", "That picture is not available in this visit.");
  const limited = takeLimits(ctx, [
    [`read:${jobId}`, LIMITS.readsPerJob],
    [`read:${session.id}`, LIMITS.readsPerSession],
  ]);
  if (limited) return limited;

  await closet.desk.nudge(job);
  // Nothing new yet: keep the question open until there is.
  if (job.phase === "making") await within(job.finished, ctx.holdMs);
  else if (job.phase === "queued" || job.phase === "starting") await within(job.started, ctx.holdMs / 3);
  if (job.phase === "refused") {
    free(session, where, job);
    const said = refusal(ctx, job);
    // Never with a status that means "ask me again": there is nothing left to ask about.
    return said.status === 429 || said.status >= 500 ? new Response(said.body, { status: 409, headers: said.headers }) : said;
  }
  if (job.phase === "failed") {
    // Misses are counted like hits, so the times on the page tell the whole story.
    if (!record.counted && closet.provider.kind === "live") closet.store.addMiss();
    record.counted = true;
    if (!job.error) return json(200, answer(closet, job));
    const said = fromProvider(ctx, job.error);
    const passes = said.status === 429 || (said.status >= 500 && job.error.code !== "INVALID_API_KEY");
    if (!passes) return said;
    // The desk has stopped asking, so an answer that means "ask me again" would never end. The same order, sent again, makes it look once more.
    return job.error.code === "TIMEOUT"
      ? failure(409, "TIMEOUT", "It was not ready after ten minutes, so this server stopped asking.")
      : failure(409, "UNAVAILABLE", "Clothsy did not answer about this one.");
  }
  if (job.phase !== "done") return json(200, answer(closet, job));
  const resultUrl = checkResultUrl(ctx, closet, job.resultUrl);
  if (!resultUrl) return failure(502, "RESULT_BLOCKED", "The result link was not on an expected host.");
  return json(200, answer(closet, job, resultUrl));
}

/** Only pass on a result link we expect. */
export function checkResultUrl(ctx: AppContext, closet: Closet, url: string | null): string | null {
  if (!url) return null;
  if (closet.provider?.kind === "simulation") return isPracticePicture(url) ? url : null;
  const allowed = allowedResult(url, ctx.config.resultHosts);
  if (!allowed) ctx.log("result-host-not-allowed", { host: hostOf(url) });
  return allowed?.toString() ?? null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "unreadable";
  }
}

/**
 * The picture is on the visitor's screen. The page sends how long that took
 * from the tap, because only it knows. A time that cannot be true is not used:
 * less than this server spent itself, or longer than the photo has been here.
 */
export async function handleSeen(ctx: AppContext, request: Request, where: Where, jobId: string): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const session = findSession(ctx, request);
  const record = session?.jobs.get(jobId);
  const closet = session ? closetOf(ctx, where, session) : null;
  const job = record?.where === where ? closet!.desk.get(jobId) : null;
  if (!record || !closet || !job || job.phase !== "done") return failure(404, "NOT_FOUND", "That picture is not available in this visit.");
  const parsed = seenSchema.safeParse(await readJson(request, 256));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "Send the time in milliseconds.");
  if (!record.counted && !record.resumed && closet.provider?.kind === "live") {
    const least = job.finishedAt! - job.orderedAt;
    const most = ctx.now() - Math.min(record.photoAt, job.orderedAt) + 30_000;
    if (parsed.data.ms >= least && parsed.data.ms <= most) closet.store.addTake(parsed.data.ms);
    else ctx.log("take-not-believed", { ms: parsed.data.ms, least, most });
  }
  record.counted = true;
  return json(200, { takes: closet.store.takes() });
}

/**
 * Forget the photo: its id at Clothsy, and every picture made from it. A
 * try-on that still waits for its turn is never sent. The visit goes on: the
 * coat that is kept for them, the codes they typed and the number of pictures
 * they have made stay as they are.
 *
 * In practice somebody stands in for them, and only that one goes: their own
 * photo may be at work in the real closet at that very moment.
 */
export async function handleClear(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const session = findSession(ctx, request);
  if (session && where === "closet") {
    session.left.abort();
    session.left = new AbortController();
    // Not a miss: nobody waited for these to the end.
    for (const record of session.jobs.values()) record.counted = true;
    ctx.closet.desk.forget(forgetIn(session, "closet"));
  }
  if (session) ctx.practice.known(session.id)?.desk.forget(forgetIn(session, "practice"));
  return json(200, { cleared: true });
}
