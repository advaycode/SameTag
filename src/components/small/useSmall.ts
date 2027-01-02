"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { nearly, reach, whatReaches, type Need, type Reach } from "@/lib/closet/match";
import { herePath } from "@/lib/client/address";
import { createApi, explain, unanswered, type Where } from "@/lib/client/api";
import { openHash, useHash } from "@/lib/client/hash";
import { keepPlace } from "@/lib/client/place";
import type { Card, FamilyDTO, FamilyRequest, SmallCoatDTO, SmallResponse } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

/** Everything the children's page knows and can do. It has no way to a try-on, on purpose. */

const LOOK_AGAIN_MS = 20_000;

export interface OnRail {
  coat: SmallCoatDTO;
  /** null until two lengths are typed. */
  reach: Reach | null;
}

export type Behind =
  /** No private link is open: the rail. */
  | { at: "rail" }
  | { at: "looking" }
  | { at: "family"; family: FamilyDTO; link: string }
  /** Nothing waits under this link, or not any more. */
  | { at: "gone"; said: "unknown" | "taken-down" };

/** What a button on this page is for. */
type Wanted = "ask" | Exclude<FamilyRequest["act"], "look">;

/** What fits first and closest, then what is only a little too small, then the rest as they hang. */
export function inOrder(coats: readonly SmallCoatDTO[], child: Need | null): OnRail[] {
  if (!child) return coats.map((coat) => ({ coat, reach: null }));
  const fits = whatReaches(child, coats);
  const rest = coats.filter((coat) => !fits.includes(coat)).map((coat) => ({ coat, reach: reach(coat.lengths, child) }));
  const missing = ({ reach: { delta } }: (typeof rest)[number]) => Math.max(-delta.sleeveReach!, -delta.flatWidth!);
  const near = rest.filter(({ reach }) => nearly(reach)).sort((a, b) => missing(a) - missing(b));
  return [...fits.map((coat) => ({ coat, reach: reach(coat.lengths, child) })), ...near, ...rest.filter((one) => !near.includes(one))];
}

export function useSmall(where: Where, first: SmallResponse) {
  const api = useMemo(() => createApi(where), [where]);
  const [small, setSmall] = useState(first);
  /**
   * The rail as it was at a press that nobody answered. The coat may be kept
   * for them already, and only the same press again brings them the link to it.
   */
  const [held, setHeld] = useState<SmallResponse | null>(null);
  /** What a button answered. It stays until the next one is pressed. `open`: nobody answered, and this is what they wanted. */
  const [refused, setRefused] = useState<{ under: string | null; error: UiError; open: Wanted | null } | null>(null);
  /** The last look did not work. The next one may. */
  const [unheard, setUnheard] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);

  // The key is behind the #, which no browser ever sends anywhere.
  const hash = useHash();
  const key = hash.startsWith("k=") ? hash.slice(2) : null;
  const [heard, setHeard] = useState<{ key: string; family: FamilyDTO | null; said: "unknown" | "taken-down" } | null>(null);

  const load = useCallback(async () => {
    try {
      if (key === null) setSmall(await api.small());
      else {
        setHeard({ key, family: await api.look(key), said: "unknown" });
      }
      setUnheard(null);
    } catch (cause) {
      const problem = explain(cause);
      if (key !== null && (problem.code === "FAMILY_UNKNOWN" || problem.code === "BAD_REQUEST")) setHeard({ key, family: null, said: "unknown" });
      else if (key !== null) setUnheard(problem);
    }
  }, [api, key]);

  const over = key !== null && heard?.key === key && heard.family === null;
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

  const attempt = async (what: Wanted, work: () => Promise<void>): Promise<boolean> => {
    const back = keepPlace();
    setBusy(true);
    setRefused(null);
    try {
      await work();
      setHeld(null);
      return true;
    } catch (cause) {
      const open = unanswered(cause);
      setRefused({ under: key, error: explain(cause), open: open ? what : null });
      setHeld((now) => (what === "ask" && open ? (now ?? small) : null));
      void load();
      return false;
    } finally {
      setBusy(false);
      back();
    }
  };

  /** Another size is typed. What did not work was about the last one. */
  const clear = () => {
    setRefused(null);
    setHeld(null);
  };

  const router = useRouter();
  /** Keep a coat for this child, or leave only the size with the closet. */
  const ask = (child: Need, coat: string | null, show: boolean) =>
    attempt("ask", async () => {
      const here = herePath();
      const { key: theirs, family } = await api.ask({ ...child, show, coat });
      // They were on another page before the answer came. Only this link leads to what is kept for them, so they get it there.
      if (herePath() !== here) return router.push(`${here}#k=${theirs}`);
      setHeard({ key: theirs, family, said: "unknown" });
      openHash(`k=${theirs}`);
      window.scrollTo(0, 0);
    });

  /** `card`: the picture over the hook that they want. */
  const act = (what: Exclude<Wanted, "ask">, card?: Card) =>
    attempt(what, async () => {
      if (key === null) return;
      const family = await api.family({ key, act: what, card });
      setHeard({ key, family: "gone" in family ? null : family, said: "taken-down" });
    });

  const no = refused?.under === key ? refused : null;
  let behind: Behind = { at: "rail" };
  if (key !== null) {
    if (heard?.key !== key) behind = { at: "looking" };
    else if (heard.family) behind = { at: "family", family: heard.family, link: key };
    else behind = { at: "gone", said: no?.open === "take-down" ? "taken-down" : heard.said };
  }
  /** Nobody heard the answer, but the page shows by now that it has worked. */
  const worked = no?.open != null && (behind.at === "gone" || (behind.at === "family" && no.open === (behind.family.show ? "show" : "keep-private")));

  const error = no && !worked ? no.error : key !== null ? unheard : null;
  return { small: held ?? small, behind, ask, act, clear, busy, error };
}

export type Small = ReturnType<typeof useSmall>;

/** Says something once it has stopped changing, so typing two digits is not two announcements. */
export function useSettled<T>(value: T, ms = 600): T {
  const [settled, setSettled] = useState(value);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
    const timer = setTimeout(() => setSettled(latest.current), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
