import "server-only";

import { hooksSchema, joinSchema } from "@/lib/shared/contract";

import type { Where } from "../closet/closet";
import { poolView } from "../closet/view";
import type { AppContext } from "../context";
import { ensureSession, failure, forgetPresses, guardWrite, json, readJson, takeLimits } from "../http";
import { LIMITS, MAX_HOOKS } from "../rate-limit";
import { closetOf } from "./access";

/**
 * The coat pool, for whoever looks after a kid. Nothing in this file can reach
 * a try-on. A kid is a picture, two lengths, and whether they have a coat on.
 * The link's key comes in a body, as on the kids' page.
 */

/** One more kid. */
export async function handleJoin(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  const limited = takeLimits(ctx, [
    [`pool:${where}:${session.id}`, LIMITS.smallActsPerSession],
    [`pool:${where}`, LIMITS.smallActsGlobal],
  ]);
  if (limited) return limited;
  const parsed = joinSchema.safeParse(await readJson(request, 1024));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "Send a picture, a sleeve and a width.", {}, headers);
  if (where === "closet" && session.asked >= MAX_HOOKS) return failure(409, "HOOKS_ENOUGH", "This visit has put up as many hooks as one visit can.", {}, headers);

  const closet = closetOf(ctx, where, session);
  // No coat is kept, and no size is on a tag, before a volunteer has read it. In their own practice closet they are the volunteer.
  const joined = closet.store.join({ ...parsed.data, up: where === "practice" });
  if (!joined.ok) {
    switch (joined.reason) {
      case "link":
        return failure(404, "FAMILY_UNKNOWN", "There are no hooks under this link.", {}, headers);
      case "card":
        return failure(409, "CARD_TAKEN", "Another hook on this link has that picture.", {}, headers);
      case "enough":
        return failure(409, "HOOKS_ENOUGH", "This link holds as many hooks as one link can.", {}, headers);
      case "full":
        return failure(503, "LIST_FULL", "The list is full. Please ask at the closet.", {}, headers);
    }
  }
  // Practising costs nothing in the real closet.
  if (where === "closet") session.asked += 1;
  const { key } = joined.hanger;
  // Maybe a bigger one on this link has outgrown just the right one.
  return json(201, poolView(closet, key, closet.store.look(key)), headers);
}

/** Behind a link: look, and say what has changed. */
export async function handleHooks(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  const limited = takeLimits(ctx, [
    [`hooks:${where}:${session.id}`, LIMITS.smallActsPerSession * 3],
    [`hooks:${where}`, LIMITS.smallActsGlobal * 3],
  ]);
  if (limited) return limited;
  const parsed = hooksSchema.safeParse(await readJson(request, 1024));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "That link is not complete.", {}, headers);
  const act = parsed.data;
  const closet = closetOf(ctx, where, session);
  const { store } = closet;
  let { key } = act;
  // Somebody has opened it, whatever they do next.
  const hooks = store.look(key);
  if (hooks.length === 0) return failure(404, "FAMILY_UNKNOWN", "There are no hooks under this link.", {}, headers);
  // Only a hook that is on this very link.
  const id = "id" in act ? hooks.find((hook) => hook.id === act.id)?.id : undefined;
  if ("id" in act && id === undefined) return failure(404, "ALREADY_DONE", "That hook is not here any more.", {}, headers);

  let worked = true;
  switch (act.act) {
    case "look": break;
    case "measure": worked = store.measure(id!, act, act.has); break;
    case "not-this-one":
    case "it-fits": worked = store.answer(id!, act.coat, act.act === "it-fits"); break;
    case "show":
    case "keep-private": worked = store.setShow(id!, act.act === "show"); break;
    case "take-down": worked = store.takeDown(id!); break;
    case "new-link": key = store.newLink(key) ?? key; break;
  }
  if (!worked) return failure(409, "ALREADY_DONE", "That has changed in the meantime.", {}, headers);
  // Answers to earlier presses have the old link in them, or the size of a hook that is gone.
  if (act.act === "take-down" || act.act === "new-link") forgetPresses(session, request);
  return json(200, poolView(closet, key, store.hooksOf(key)), headers);
}
