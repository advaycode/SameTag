"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { herePath } from "@/lib/client/address";
import { createApi, explain, unanswered, type Where } from "@/lib/client/api";
import { openHash, useHash } from "@/lib/client/hash";
import { keepPlace } from "@/lib/client/place";
import type { HookDTO, HooksRequest, JoinRequest, PoolResponse } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

/** Everything the page of the coat pool knows and can do. Like the kids' page it has no way to a try-on. */

const LOOK_AGAIN_MS = 20_000;

export type Behind =
  /** No private link is open: the example. */
  | { at: "example" }
  | { at: "looking" }
  | { at: "hooks"; hooks: HookDTO[] }
  /** Nothing hangs under this link, or not any more. */
  | { at: "gone"; said: "unknown" | "taken-down" };

/** Something a button does to one hook, or to all of them. */
export type Act = Exclude<HooksRequest, { act: "look" }> extends infer T ? (T extends { key: string } ? Omit<T, "key"> : never) : never;
type Wanted = "join" | Act["act"];

const keyIn = (hash: string): string | null => (hash.startsWith("k=") ? hash.slice(2) : null);

export function usePool(where: Where) {
  const api = useMemo(() => createApi(where), [where]);
  // The key is behind the #, which no browser ever sends anywhere.
  const key = keyIn(useHash());
  const [heard, setHeard] = useState<{ key: string; hooks: HookDTO[]; said: "unknown" | "taken-down" } | null>(null);
  /** What a button answered, and under which hook. It stays until the next one is pressed. */
  const [refused, setRefused] = useState<{ under: string | null; by: string; what: Wanted; error: UiError; open: boolean } | null>(null);
  /** The last look did not work. The next one may. */
  const [unheard, setUnheard] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);
  /** Counts looks and presses. An answer from before the last press is old news. */
  const turn = useRef(0);
  /** The last press got no answer, so the next answer may be the one that got lost, with the hooks as they were then. */
  const unsure = useRef(false);

  /**
   * The link for which somebody wanted a new one, and nobody answered. If
   * there is a new one, the old one opens nothing, and only the same press
   * again brings the new one. So until it is answered the page stays as it is,
   * and no other button can be pressed.
   */
  const [lost, setLost] = useState<string | null>(null);
  const between = key !== null && lost === key;

  const load = useCallback(async () => {
    if (key === null) return;
    const mine = (turn.current += 1);
    try {
      const { hooks } = await api.lookAt(key);
      if (turn.current !== mine) return;
      setHeard({ key, hooks, said: "unknown" });
      setUnheard(null);
    } catch (cause) {
      if (turn.current !== mine) return;
      const problem = explain(cause);
      if (problem.code === "FAMILY_UNKNOWN" || problem.code === "BAD_REQUEST") setHeard((now) => ({ key, hooks: [], said: now?.key === key ? now.said : "unknown" }));
      else setUnheard(problem);
    }
  }, [api, key]);

  const over = key === null || between || (heard?.key === key && heard.hooks.length === 0);
  useEffect(() => {
    if (over) return;
    const again = () => {
      if (document.visibilityState === "visible") void load();
    };
    const now = setTimeout(again, 0);
    const timer = setInterval(again, LOOK_AGAIN_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(now);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load, over]);

  const router = useRouter();
  /** What hangs under a link now. */
  const show = (now: PoolResponse, said: "unknown" | "taken-down", here: string) => {
    if (now.key === key) {
      // They may have closed it meanwhile. Then it is asked for when they open it again.
      if (keyIn(window.location.hash.slice(1)) === key) setHeard({ key, hooks: now.hooks, said });
      return;
    }
    // Nothing else leads to a new link, so they get it also where they have gone meanwhile.
    if (herePath() !== here) return router.push(`${here}#k=${now.key}`);
    setHeard({ key: now.key, hooks: now.hooks, said });
    openHash(`k=${now.key}`);
    if (key === null) window.scrollTo(0, 0);
  };

  const attempt = async (what: Wanted, by: string, work: () => Promise<PoolResponse>, said: "unknown" | "taken-down" = "unknown"): Promise<PoolResponse | null> => {
    const here = herePath();
    const back = keepPlace(`[data-hook="${by}"] h2`);
    setBusy(true);
    setRefused(null);
    turn.current += 1;
    try {
      const now = await work();
      turn.current += 1;
      if (what === "new-link") setLost(null);
      show(now, said, here);
      if (unsure.current && now.key === key) void load();
      unsure.current = false;
      return now;
    } catch (cause) {
      const open = unanswered(cause);
      unsure.current = true;
      setRefused({ under: key, by, what, error: explain(cause), open });
      if (what === "new-link") setLost(open ? key : null);
      if (!(open && what === "new-link")) void load();
      return null;
    } finally {
      setBusy(false);
      back();
    }
  };

  /** One more kid: on a link of its own, or on the one that is open. Says which hook it is. */
  const join = async (kid: Omit<JoinRequest, "key">): Promise<string | null> => {
    const now = await attempt("join", "join", () => api.join({ key, ...kid }));
    return now?.hooks.find(({ card }) => card === kid.card)?.id ?? null;
  };

  const act = async (request: Act, by: string): Promise<boolean> =>
    (await attempt(request.act, by, () => api.hooks({ ...request, key: key! } as HooksRequest), "taken-down")) !== null;

  /** Another picture, or another number. What did not work was about the last one. */
  const clear = () => {
    if (!between) setRefused(null);
  };

  let behind: Behind = { at: "example" };
  if (key !== null) {
    if (heard?.key !== key) behind = { at: "looking" };
    else if (heard.hooks.length > 0) behind = { at: "hooks", hooks: heard.hooks };
    else behind = { at: "gone", said: refused?.open && refused.what === "take-down" ? "taken-down" : heard.said };
  }
  const no = refused?.under === key ? refused : null;
  return {
    behind,
    join,
    act,
    clear,
    /** Nothing but the button for a new link can be pressed: nobody knows whether this page's link still works. */
    between,
    busy: busy || between,
    /** Waiting for an answer. */
    asking: busy,
    /** What goes wrong is said where the button is. Without a name: when the page itself could not look. */
    errorBy: (by: string): UiError | null => (no?.by === by ? no.error : null),
    unheard: key !== null ? unheard : null,
  };
}

export type Pool = ReturnType<typeof usePool>;
