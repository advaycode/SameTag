import type { ClosetResponse } from "@/lib/shared/contract";

import type { Where } from "./api";

/**
 * The rail as this visitor last saw it, for as long as the page is not loaded
 * anew. Going back brings the front page as the server made it: for nobody in
 * particular, and before they took a coat. This one knows what is theirs.
 */
const last = new Map<Where, ClosetResponse>();

/** Only a browser has one. On the server everybody would share it. */
export const lastRail = (where: Where): ClosetResponse | null => last.get(where) ?? null;

export function rememberRail(where: Where, rail: ClosetResponse): void {
  last.set(where, rail);
}

/** A coat was given back on another page, so it is not true any more. */
export function forgetRail(where: Where): void {
  last.delete(where);
}
