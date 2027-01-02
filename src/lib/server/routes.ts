import "server-only";

import type { Where } from "./closet/closet";
import type { AppContext } from "./context";
import { handleJudge, handleVolunteer } from "./handlers/access";
import { handleAct, handleCounter, handleHandIn, handleHang, handleModel } from "./handlers/counter";
import { handleHooks, handleJoin } from "./handlers/pool";
import { handleLetGo, handlePicture, handleRail, handleTag, handleTake } from "./handlers/rail";
import { handleAsk, handleFamily, handleSmall } from "./handlers/small";
import { handleClear, handleCreateTryOn, handleGetTryOn, handlePhoto, handleSeen } from "./handlers/tryon";
import { failure, once } from "./http";

/**
 * Every address this backend answers to, on one page. The app and the tests
 * both come in through `handle`, so what is tested is what is served.
 *
 * `:where` is "closet" for the real one, or "practice" for the visitor's own.
 */

type Handler = (ctx: AppContext, request: Request, where: Where, value: string) => Promise<Response>;

export const ROUTES: ReadonlyArray<readonly [method: "GET" | "POST" | "DELETE", path: string, handler: Handler]> = [
  // Anybody
  ["GET", ":where/rail", handleRail],
  ["GET", ":where/pictures/:value", handlePicture],
  ["POST", ":where/coats/:value/take", handleTake],
  ["GET", ":where/tags/:value", handleTag],
  ["DELETE", ":where/tags/:value", handleLetGo],
  // The children's side. None of these can reach a try-on.
  ["GET", ":where/small", handleSmall],
  ["POST", ":where/small/ask", handleAsk],
  ["POST", ":where/small/family", handleFamily],
  ["POST", ":where/pool/join", handleJoin],
  ["POST", ":where/pool/hooks", handleHooks],
  // See it on me: adults, after they agreed
  ["POST", ":where/photo", handlePhoto],
  ["POST", ":where/tryons", handleCreateTryOn],
  ["GET", ":where/tryons/:value", handleGetTryOn],
  ["POST", ":where/tryons/:value/seen", handleSeen],
  ["POST", ":where/clear", handleClear],
  // The counter: volunteers
  ["GET", ":where/counter", handleCounter],
  ["POST", ":where/counter/coats", handleHang],
  ["POST", ":where/counter/small", handleHandIn],
  ["POST", ":where/counter/model", handleModel],
  ["POST", ":where/counter/act", handleAct],
  // Codes
  ["POST", "judge", handleJudge],
  ["POST", "volunteer", handleVolunteer],
];

function match(pattern: string, parts: readonly string[]): { where: Where; value: string } | null {
  const wanted = pattern.split("/");
  if (wanted.length !== parts.length) return null;
  let where: Where = "closet";
  let value = "";
  for (let index = 0; index < wanted.length; index += 1) {
    const part = parts[index]!;
    if (wanted[index] === ":where") {
      if (part !== "closet" && part !== "practice") return null;
      where = part;
    } else if (wanted[index] === ":value") {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(part)) return null;
      value = part;
    } else if (wanted[index] !== part) return null;
  }
  return { where, value };
}

export async function handle(ctx: AppContext, request: Request): Promise<Response> {
  const parts = new URL(request.url).pathname.replace(/^\/api\//, "").replace(/\/$/, "").split("/");
  let otherMethod = false;
  for (const [method, pattern, handler] of ROUTES) {
    const found = match(pattern, parts);
    if (!found) continue;
    if (method !== request.method) {
      otherMethod = true;
      continue;
    }
    try {
      return await once(ctx, request, () => handler(ctx, request, found.where, found.value));
    } catch (error) {
      // The name of the problem and the address pattern. Never what was sent.
      ctx.log("handler-broke", { route: `${method} ${pattern}`, name: error instanceof Error ? error.name : "unknown" });
      return failure(500, "INTERNAL_ERROR", "Something went wrong on this server.");
    }
  }
  return otherMethod ? failure(405, "METHOD_NOT_ALLOWED", "This address does not do that.") : failure(404, "NOT_FOUND", "There is nothing at this address.");
}
