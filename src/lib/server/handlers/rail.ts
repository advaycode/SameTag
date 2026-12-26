import "server-only";

import type { ClosetResponse } from "@/lib/shared/contract";

import { mayShow, type Closet, type Where } from "../closet/closet";
import { STAND_IN } from "../closet/practice";
import { railCoats, pictureDTO, tagDTO, theirTags } from "../closet/view";
import type { AppContext } from "../context";
import { ensureSession, failure, findSession, guardWrite, json, takeLimits } from "../http";
import { LIMITS } from "../rate-limit";
import type { Session } from "../session-store";
import { closetOf, staffState, tryOnAccess } from "./access";

/** The rail, and one coat from it: look, keep, change your mind. */

const PRACTICE_CAP = 60;

export function railView(ctx: AppContext, closet: Closet, session: Session | null): ClosetResponse {
  const { store } = closet;
  const access = tryOnAccess(ctx, closet, session);
  if (access.available && !access.locked) closet.budget.look();
  const cap = closet.where === "practice" ? PRACTICE_CAP : ctx.config.sessionGenerationCap;
  const model = store.model;
  return {
    name: closet.name,
    practice: closet.where === "practice",
    bare: model ? pictureDTO(closet.where, model.photo) : null,
    standIn: closet.where === "practice" ? pictureDTO(closet.where, STAND_IN) : null,
    coats: railCoats(closet, session?.id ?? null),
    yours: theirTags(closet, session?.id ?? null),
    counts: store.counts(),
    takes: store.takes(),
    tryOn: {
      mode: closet.mode,
      available: access.available,
      unavailableReason: access.reason,
      locked: access.locked,
      left: Math.max(0, Math.min(cap - (closet.where === "practice" ? 0 : (session?.generationsStarted ?? 0)), closet.budget.left)),
      holds: [...(session?.images.values() ?? []), ...(session?.jobs.values() ?? [])].some((one) => one.where === closet.where),
    },
  };
}

export async function handleRail(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const { session, headers } = ensureSession(ctx, request);
  return json(200, railView(ctx, closetOf(ctx, where, session), session), headers);
}

/**
 * Keep a coat. This is the whole request: the page has two buttons, "I have a
 * small coat" and "I'll just take it", and which one was pressed is not sent.
 */
export async function handleTake(ctx: AppContext, request: Request, where: Where, id: string): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  const limited = takeLimits(ctx, [[`take:${session.id}`, LIMITS.smallActsPerSession]]);
  if (limited) return limited;
  const closet = closetOf(ctx, where, session);
  const result = closet.store.take(id, session.id);
  if (!result.ok) {
    if (result.reason === "gone") return failure(404, "COAT_GONE", "That coat is no longer on the rail.", {}, headers);
    if (result.reason === "taken") return failure(409, "COAT_TAKEN", "That coat is being kept for somebody else.", {}, headers);
    if (result.reason === "enough") return failure(409, "KEPT_ENOUGH", "As many coats as can be kept from home are being kept already.", {}, headers);
    return failure(409, "TAG_LIMIT", "Two coats are being kept for you already.", {}, headers);
  }
  return json(200, tagDTO(closet, result.tag), headers);
}

/** A tag is opened by its private link, on any device. */
export async function handleTag(ctx: AppContext, request: Request, where: Where, key: string): Promise<Response> {
  const { session, headers } = ensureSession(ctx, request);
  const closet = closetOf(ctx, where, session);
  const tag = closet.store.tag(key);
  const dto = tag ? tagDTO(closet, tag) : null;
  if (!dto) return failure(404, "TAG_UNKNOWN", "This tag is not in use.", {}, headers);
  return json(200, dto, headers);
}

export async function handleLetGo(ctx: AppContext, request: Request, where: Where, key: string): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  const closet = closetOf(ctx, where, session);
  if (!closet.store.letGo(key)) return failure(404, "TAG_UNKNOWN", "This tag is not in use.", {}, headers);
  // The answer that brought them this tag says that the coat is kept. It is not any more, so the same press again is a new one.
  session.presses.clear();
  return json(200, { gone: true }, headers);
}

/** One picture, byte for byte as it is kept. */
export async function handlePicture(ctx: AppContext, request: Request, where: Where, sha: string): Promise<Response> {
  const session = findSession(ctx, request);
  const closet = where === "closet" ? ctx.closet : session ? closetOf(ctx, where, session) : null;
  const staff = staffState(ctx, where, session);
  const allowed = closet !== null && /^[0-9a-f]{64}$/.test(sha) && mayShow(closet, sha, staff.available && !staff.locked);
  const picture = allowed ? closet.pictures.get(sha) : null;
  if (!picture) return failure(404, "NOT_FOUND", "There is no such picture.");
  return new Response(picture.bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": picture.type,
      "Content-Length": String(picture.bytes.byteLength),
      // Named by its content, so it never changes. Not for long: a volunteer
      // may withdraw, and then it has to disappear from other people's caches.
      "Cache-Control": "private, max-age=3600",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
