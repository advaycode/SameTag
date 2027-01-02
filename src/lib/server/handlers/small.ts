import "server-only";

import { askSchema, familySchema, type AskedResponse } from "@/lib/shared/contract";

import type { Where } from "../closet/closet";
import { familyDTO, smallView } from "../closet/view";
import type { AppContext } from "../context";
import { ensureSession, failure, guardWrite, json, readJson, takeLimits } from "../http";
import { LIMITS, MAX_ASKS } from "../rate-limit";
import { closetOf } from "./access";

/**
 * The children's side. Nothing in this file can reach a try-on, and nothing
 * here asks for, accepts or stores anything about a child but two lengths.
 */

export async function handleSmall(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const { session, headers } = ensureSession(ctx, request);
  return json(200, smallView(closetOf(ctx, where, session)), headers);
}

/** Keep a small coat, or leave a size with the closet. */
export async function handleAsk(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  const limited = takeLimits(ctx, [
    [`ask:${where}:${session.id}`, LIMITS.smallActsPerSession],
    [`ask:${where}`, LIMITS.smallActsGlobal],
  ]);
  if (limited) return limited;
  const parsed = askSchema.safeParse(await readJson(request, 1024));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "Send a sleeve and a width.", {}, headers);
  if (where === "closet" && session.asked >= MAX_ASKS) return failure(409, "ASK_LIMIT", "This visit has asked for as many sizes as one visit can.", {}, headers);

  const { store } = closetOf(ctx, where, session);
  const { sleeveReach, flatWidth, show, coat } = parsed.data;
  // Not on any tag until a volunteer has read it.
  const hanger = store.askForSize({ size: "", sleeveReach, flatWidth, show, up: false });
  if (!hanger) return failure(503, "LIST_FULL", "The list is full. Please ask at the closet.", {}, headers);
  const kept = coat === null ? "kept" : store.keep(hanger.id, coat);
  if (kept !== "kept") {
    store.takeDown(hanger.id);
    if (kept === "enough") return failure(409, "KEPT_ENOUGH", "As many coats as can be kept from home are being kept already.", {}, headers);
    return failure(409, "COAT_TAKEN", "Somebody was a moment quicker. That coat is being kept for them.", {}, headers);
  }
  // Practising costs nothing in the real closet.
  if (where === "closet") session.asked += 1;
  const body: AskedResponse = { key: hanger.key, family: familyDTO(closetOf(ctx, where, session), hanger) };
  return json(201, body, headers);
}

/**
 * Behind a family's private link. The link carries its key after the #, which
 * browsers never send, and it arrives here in a body: so it is in no address
 * bar on the way, no server log and no referrer.
 */
export async function handleFamily(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const blocked = guardWrite(ctx, request);
  if (blocked) return blocked;
  const { session, headers } = ensureSession(ctx, request);
  const limited = takeLimits(ctx, [
    [`family:${where}:${session.id}`, LIMITS.smallActsPerSession * 3],
    [`family:${where}`, LIMITS.smallActsGlobal * 3],
  ]);
  if (limited) return limited;
  const parsed = familySchema.safeParse(await readJson(request, 1024));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "That link is not complete.", {}, headers);
  const closet = closetOf(ctx, where, session);
  const hanger = closet.store.hangerByKey(parsed.data.key);
  if (!hanger) return failure(404, "FAMILY_UNKNOWN", "Nothing is waiting under this link.", {}, headers);
  // By now it is a hook in the coat pool, and maybe one of several on this link. That page knows which.
  if (hanger.hook && parsed.data.act !== "look") return failure(409, "ALREADY_DONE", "There is a hook for this one already.", {}, headers);
  switch (parsed.data.act) {
    case "keep-hook":
      if (!parsed.data.card || !closet.store.keepHook(hanger.id, parsed.data.card)) return failure(409, "ALREADY_DONE", "Only a kid who has a coat from here can go on to a hook.", {}, headers);
      break;
    case "show":
      closet.store.setShow(hanger.id, true);
      break;
    case "keep-private":
      closet.store.setShow(hanger.id, false);
      break;
    case "take-down":
      closet.store.takeDown(hanger.id);
      // The answer that brought them their link has it, and the two lengths, too.
      session.presses.clear();
      return json(200, { gone: true }, headers);
    case "look":
      break;
  }
  return json(200, familyDTO(closet, hanger), headers);
}
