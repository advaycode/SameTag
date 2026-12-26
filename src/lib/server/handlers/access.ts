import "server-only";

import { codeRequestSchema } from "@/lib/shared/contract";

import type { Closet, Where } from "../closet/closet";
import { liveState, volunteerState } from "../config";
import type { AppContext } from "../context";
import { ensureSession, failure, guardWrite, json, readJson, sameSecret, takeLimits } from "../http";
import { LIMITS } from "../rate-limit";
import type { Session } from "../session-store";

/** Who may do what: which closet, the judges' code, the volunteers' code. */

export function closetOf(ctx: AppContext, where: Where, session: Session): Closet {
  return where === "practice" ? ctx.practice.for(session.id) : ctx.closet;
}

export interface StaffState {
  available: boolean;
  locked: boolean;
}

export function staffState(ctx: AppContext, where: Where, session: Session | null): StaffState {
  // Everybody is a volunteer in their own practice closet.
  if (where === "practice") return { available: true, locked: false };
  const state = volunteerState(ctx.config);
  return { available: state.available, locked: state.available && state.gated && !session?.staff };
}

/** May this session change what the closet has? */
export function guardStaff(ctx: AppContext, where: Where, session: Session): Response | null {
  const state = staffState(ctx, where, session);
  if (!state.available) return failure(503, "VOLUNTEER_UNAVAILABLE", "The counter is not set up on this server.");
  if (state.locked) return failure(401, "VOLUNTEER_CODE_REQUIRED", "Type the volunteer code first.");
  return null;
}

export interface TryOnAccess {
  available: boolean;
  reason: "missing-key" | "missing-judge-code" | null;
  locked: boolean;
}

export function tryOnAccess(ctx: AppContext, closet: Closet, session: Session | null): TryOnAccess {
  if (closet.where === "practice") return { available: true, reason: null, locked: false };
  const live = liveState(ctx.config);
  return { available: live.available && closet.provider !== null, reason: live.reason, locked: live.available && live.gated && !session?.unlocked };
}

/** May this visitor ask for a picture of themselves? */
export function guardTryOn(ctx: AppContext, closet: Closet, session: Session): Response | null {
  const access = tryOnAccess(ctx, closet, session);
  if (!access.available) return failure(503, "LIVE_UNAVAILABLE", "Try-on is not set up on this server.");
  if (access.locked) return failure(401, "JUDGE_CODE_REQUIRED", "Type the access code first.");
  return null;
}

interface Door {
  /** Prefix for the guess limiter, so the two codes are counted apart. */
  key: "judge" | "staff";
  expected: string | null;
  wrong: "INVALID_JUDGE_CODE" | "INVALID_VOLUNTEER_CODE";
  open: (session: Session) => void;
}

async function tryCode(ctx: AppContext, request: Request, door: Door): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  if (!door.expected) return failure(400, "BAD_REQUEST", "No code is needed here.", {}, headers);
  const limited = takeLimits(ctx, [
    [`${door.key}:${session.id}`, LIMITS.codeTriesPerSession],
    [`${door.key}:global`, LIMITS.codeTriesGlobal],
  ]);
  if (limited) return limited;
  const parsed = codeRequestSchema.safeParse(await readJson(request, 2048));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "Send the code as JSON.", {}, headers);
  if (!sameSecret(parsed.data.code.trim(), door.expected)) return failure(401, door.wrong, "That code was not accepted.", {}, headers);
  door.open(session);
  return json(200, { unlocked: true }, headers);
}

export function handleJudge(ctx: AppContext, request: Request): Promise<Response> {
  return tryCode(ctx, request, {
    key: "judge",
    expected: ctx.config.judgeCode,
    wrong: "INVALID_JUDGE_CODE",
    open: (session) => {
      session.unlocked = true;
    },
  });
}

export function handleVolunteer(ctx: AppContext, request: Request): Promise<Response> {
  return tryCode(ctx, request, {
    key: "staff",
    expected: ctx.config.volunteerCode,
    wrong: "INVALID_VOLUNTEER_CODE",
    open: (session) => {
      session.staff = true;
    },
  });
}
