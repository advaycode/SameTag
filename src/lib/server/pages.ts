import "server-only";

import { headers } from "next/headers";

import type { ClosetResponse, SmallResponse, TagDTO } from "@/lib/shared/contract";

import type { Closet, Where } from "./closet/closet";
import { railCoats, smallView, tagDTO, wallOf } from "./closet/view";
import { getAppContext, type AppContext } from "./context";
import { findSession } from "./http";
import { railView } from "./handlers/rail";
import type { Session } from "./session-store";

/**
 * What a page shows before its own code runs. A page cannot set a cookie, so
 * a new visitor first sees the closet as it is for everybody, and becomes
 * somebody with their first request.
 */

export interface First<T> {
  where: Where;
  /** The wall in the volunteer's photo. Every page of this closet stands in front of it. */
  wall: string;
  data: T;
}

async function open(where: Where): Promise<{ ctx: AppContext; closet: Closet; session: Session | null }> {
  const ctx = getAppContext();
  const session = findSession(ctx, new Request("http://localhost/", { headers: await headers() }));
  if (where === "closet") return { ctx, closet: ctx.closet, session };
  return { ctx, closet: session ? ctx.practice.for(session.id) : ctx.practice.untouched, session };
}

export async function firstRail(where: Where): Promise<First<ClosetResponse>> {
  const { ctx, closet, session } = await open(where);
  return { where, wall: wallOf(closet), data: railView(ctx, closet, session) };
}

/** The front door: the real closet, or the practice one while nothing hangs in the real one. */
export async function firstHome(): Promise<First<ClosetResponse>> {
  const { closet } = await open("closet");
  return firstRail(railCoats(closet, null).length > 0 ? "closet" : "practice");
}

export async function firstSmall(where: Where): Promise<First<SmallResponse>> {
  const { closet } = await open(where);
  return { where, wall: wallOf(closet), data: smallView(closet) };
}

/** The example there is the same for everybody, and a hook is only found by its link. */
export async function firstPool(where: Where): Promise<Omit<First<never>, "data">> {
  return { where, wall: wallOf((await open(where)).closet) };
}

export async function firstTag(where: Where, key: string): Promise<First<TagDTO | null>> {
  const { closet } = await open(where);
  const tag = closet.store.tag(key);
  return { where, wall: wallOf(closet), data: tag ? tagDTO(closet, tag) : null };
}
