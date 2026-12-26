import { asset } from "@/lib/client/address";
import { NO_VOLUNTEER_YET, smallView, wallOf } from "@/lib/server/closet/view";
import { createAppContext } from "@/lib/server/context";
import { railView } from "@/lib/server/handlers/rail";
import type { ClosetResponse, SmallResponse } from "@/lib/shared/contract";

import { CONFIG } from "../closet/config";

/**
 * What the pages show before their own code runs: the practice closet as it is
 * for everybody at the start. This runs once, while the copy is being made.
 */

const ctx = createAppContext({ config: CONFIG, provider: null, deskTimers: false });
const closet = ctx.practice.untouched;

/** The closet knows its pictures from the root, and this copy stands in a folder. */
const placed = <T>(data: T): T => JSON.parse(JSON.stringify(data).replace(/"(\/closet\/[^"]+)"/g, (_, file: string) => `"${asset(file)}"`)) as T;

export const wall = wallOf(closet);
export const plain = NO_VOLUNTEER_YET;
export const rail = (): ClosetResponse => placed(railView(ctx, closet, null));
export const small = (): SmallResponse => placed(smallView(closet));
