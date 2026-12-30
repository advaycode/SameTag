"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ApiError, createApi, explain, unanswered, type Api, type Where } from "@/lib/client/api";
import { closeHash, openHash, useHash } from "@/lib/client/hash";
import { readPhoto } from "@/lib/client/photo-file";
import { keepPlace } from "@/lib/client/place";
import { lastRail, rememberRail } from "@/lib/client/rail";
import { SeeItOnMe, type Look, type PickedPhoto, type SeeState } from "@/lib/client/see";
import { stageOf, type Stage } from "@/lib/closet/stage";
import type { ClosetResponse, CoatDTO, TagDTO } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

/** What became of a photo: the server let go of it, it never had it, or it could not be asked. */
export type Forgotten = "gone" | "never-sent" | "unreached";

/** Everything the front page knows and can do. How it looks is somebody else's job. */

export type View = "rail" | "how" | "tag" | "photo";

export interface Home {
  api: Api;
  closet: ClosetResponse;
  /** The coat in front. null: the volunteer with nothing on. */
  coat: CoatDTO | null;
  /** Its place on the rail. 0 is the empty hanger. */
  at: number;
  go: (at: number) => void;
  /** What there is to see at a place on the rail, whether or not it is in front. */
  standing: (at: number) => Standing;
  stage: Stage;
  view: View;
  open: (view: Exclude<View, "rail">) => void;
  close: () => void;

  see: SeeState;
  look: Look | null;
  seeing: Seeing;

  /** The visitor's own tag for the coat in front, once they are taking it. */
  tag: TagDTO | null;
  take: () => Promise<TagDTO | null>;
  /** false: it did not work, and the coat is still theirs. */
  letGo: () => Promise<boolean>;
  busy: boolean;
  /** What did not work for the coat in front, on the screen where it was tried. */
  error: UiError | null;
  /** A coat that left the rail while it was being looked at. */
  lost: Lost | null;
}

export interface Lost {
  no: string;
  /** It went home with them: the key of their half. */
  theirs: string | null;
}

export interface Standing {
  coat: CoatDTO | null;
  look: Look | null;
  stage: Stage;
}

export interface Seeing {
  /** "See it on me": goes on where it can, or asks for what is missing first. */
  start: () => void;
  pick: (photo: PickedPhoto) => void;
  agree: () => void;
  tryAgain: () => void;
  /** Look at the volunteer again, or at yourself. */
  showVolunteer: (volunteer: boolean) => void;
  forget: () => Promise<Forgotten>;
  unlock: (code: string) => Promise<void>;
}

/**
 * The first look should have everything in it: somebody wearing the coat, a
 * tag that asks for a small one, and coats on both sides.
 */
export function firstInFront(coats: readonly CoatDTO[]): number {
  let best = 0;
  let most = -Infinity;
  coats.forEach((coat, index) => {
    const points = (coat.state === "mine" ? 200 : coat.state === "rail" ? 40 : 0) + (coat.worn ? 40 : 0) + (coat.ask ? 20 : 0) - Math.abs(index - (coats.length - 1) / 2);
    if (points > most) [best, most] = [index + 1, points];
  });
  return best;
}

async function fetchStandIn(url: string): Promise<PickedPhoto> {
  const found = await fetch(url).catch(() => null);
  const read = found?.ok ? await readPhoto(await found.blob(), "person") : null;
  if (!read?.ok) throw new ApiError(0, "NETWORK", "The picture could not come.");
  return read.photo;
}

/** What a visitor did on a rail, for as long as this page is not loaded anew. */
interface Visit {
  api: Api;
  controller: SeeItOnMe;
  /** The coat in front, by id. null: the empty hanger. undefined: they have not been here yet. */
  front: string | null | undefined;
}

/**
 * Whoever looks at the children's coats while their picture is being made
 * finds it when they come back, in front of the coat they left. So this
 * outlives the page it belongs to.
 */
const visits = new Map<Where, Visit>();

function visitTo(where: Where): Visit {
  const known = visits.get(where);
  if (known) return known;
  const api = createApi(where);
  const visit: Visit = { api, controller: new SeeItOnMe({ api }), front: undefined };
  // On the server everybody would share it.
  if (typeof window !== "undefined") visits.set(where, visit);
  return visit;
}

function whereTheyLeft(coats: readonly CoatDTO[], front: Visit["front"]): number {
  if (front === null) return 0;
  return coats.findIndex(({ id }) => id === front) + 1 || firstInFront(coats);
}

const LOOK_AGAIN_MS = 20_000;
const NOBODY: SeeState = { photo: null, agreed: null, refused: false, looks: {}, takes: null };

export function useHome(where: Where, page: ClosetResponse): Home {
  const [{ api, controller, front: left, first }] = useState(() => ({ ...visitTo(where), first: lastRail(where) ?? page }));
  const [closet, setCloset] = useState(first);
  // By coat and not by place: a coat hung meanwhile moves the others along.
  const [front, setFront] = useState<{ id: string | null; at: number }>(() => {
    const at = whereTheyLeft(first.coats, left);
    return { id: first.coats[at - 1]?.id ?? null, at };
  });
  useEffect(() => {
    visitTo(where).front = front.id;
  }, [where, front.id]);
  const [volunteer, setVolunteer] = useState(false);
  const [busy, setBusy] = useState(false);
  /** `was`: nobody answered, and this is how the coat hung there. If it does not any more, it has worked after all. */
  const [trouble, setTrouble] = useState<{ coat: string; on: View; error: UiError; was?: CoatDTO["state"] } | null>(null);

  const see = useSyncExternalStore(controller.store.subscribe, controller.store.get, () => NOBODY);
  useEffect(() => {
    // Back from a tunnel or from the lock screen: ask about what nobody answered.
    const again = () => {
      if (document.visibilityState !== "visible") return;
      for (const [id, look] of Object.entries(controller.store.get().looks)) if (look.phase === "stalled") void controller.askAgain(id);
    };
    const stay = (event: BeforeUnloadEvent) => {
      if (where === "closet" && controller.busy) event.preventDefault();
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("beforeunload", stay);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("beforeunload", stay);
    };
  }, [controller, where]);

  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = (turn.current += 1);
    try {
      const now = await api.rail();
      // An answer that was overtaken by a newer question is old news.
      if (turn.current !== mine) return;
      rememberRail(where, now);
      setCloset(now);
    } catch {
      /* What is on the screen stays. The next look may work. */
    }
  }, [api, where]);
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") void load();
    };
    // The page came without a visitor in it. The first look tells which coat is theirs.
    const now = setTimeout(again, 0);
    const timer = setInterval(again, LOOK_AGAIN_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(now);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load]);

  const { coats } = closet;
  const hash = useHash();
  const opened = hash === "tag" || hash === "photo";
  // The coat they left may have been hung after this page was rendered. Then the first look finds it, unless they are at another one by then.
  const [late, setLate] = useState(() => (left != null && !first.coats.some(({ id }) => id === left) ? left : null));
  if (late !== null && (opened || closet !== first)) {
    const place = coats.findIndex(({ id }) => id === late) + 1;
    setLate(null);
    if (place > 0 && !opened) setFront({ id: late, at: place });
  }
  const found = front.id === null ? 0 : coats.findIndex((one) => one.id === front.id) + 1;
  // A coat that went home while it was in front: whatever hangs in its place now.
  const at = front.id !== null && found === 0 ? Math.min(front.at, coats.length) : found;
  const [lost, setLost] = useState<Lost | null>(null);
  const go = useCallback(
    (next: number) => {
      setLost(null);
      setLate(null);
      const place = Math.max(0, Math.min(coats.length, next));
      setFront({ id: place === 0 ? null : (coats[place - 1]?.id ?? null), at: place });
    },
    [coats],
  );

  const standing = (place: number): Standing => {
    const one = coats[place - 1] ?? null;
    const its = one ? (see.looks[one.id] ?? null) : null;
    return { coat: one, look: its, stage: stageOf({ closet, coat: one, photo: see.photo, look: its, volunteer }) };
  };
  const { coat, look, stage } = standing(at);
  const tag = coat?.state === "mine" ? (closet.yours.find(({ no }) => no === coat.no) ?? null) : null;

  // What is in front, for when it is gone. `key`: it was kept for them.
  const [seen, setSeen] = useState<{ id: string; no: string; key: string | null } | null>(null);
  if (coat && coat.id === front.id && (coat.id !== seen?.id || (tag?.key ?? null) !== seen.key)) setSeen({ id: coat.id, no: coat.no, key: tag?.key ?? null });
  const gone = front.id !== null && found === 0;
  // How it all works can be read without a coat.
  const view: View = hash === "how" ? "how" : coat && !gone && opened ? hash : "rail";
  useEffect(() => {
    if (!gone) return;
    if (seen && (opened || seen.key)) {
      const { no, key } = seen;
      // Their own went home with them, unless the closet had to take it off the rail. Their half knows.
      void (key ? api.tag(key) : Promise.reject(new Error("not theirs"))).then(
        ({ status }) => setLost({ no, theirs: status === "taken" ? key : null }),
        () => setLost({ no, theirs: null }),
      );
    }
    // An open tag is never swapped for another one: it is put down, and the page says why.
    if (opened) closeHash();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the rail changed under it
    setFront({ id: coat?.id ?? null, at });
  }, [gone, opened, seen, api, coat, at]);

  const id = coat?.id ?? null;
  const make = useCallback(
    (what: "see" | "retry" | "askAgain") => {
      if (id === null) return;
      setLate(null);
      setTrouble(null);
      setVolunteer(false);
      // How many are left, and the middle of the waits, change with every one.
      void controller[what](id).then(load, (cause: unknown) => setTrouble({ coat: id, on: "rail", error: explain(cause) }));
    },
    [controller, id, load],
  );

  /** In the practice closet somebody AI-made stands in for the visitor, so nobody has to send a photo to a pretend AI. */
  const standIn = closet.standIn?.url ?? null;
  const pretend = useCallback(async () => {
    if (standIn === null || id === null) return;
    setLate(null);
    setTrouble(null);
    setVolunteer(false);
    try {
      await controller.pretend(id, () => fetchStandIn(standIn));
      await load();
    } catch (cause) {
      setTrouble({ coat: id, on: "rail", error: explain(cause) });
    }
  }, [standIn, controller, id, load]);

  const { locked, available } = closet.tryOn;
  const seeing: Seeing = {
    start: () => {
      if (closet.practice) void pretend();
      else if (see.photo && see.agreed && !see.refused && !locked && available) make("see");
      else openHash("photo");
    },
    pick: (photo) => controller.pick(photo),
    agree: () => {
      controller.agree();
      closeHash();
      make("see");
    },
    tryAgain: () => {
      if (look?.phase === "stalled") return make("askAgain");
      if (look?.phase !== "error") return;
      switch (look.error.action) {
        case "retry":
        case "wait":
          return make("retry");
        case "again":
          return make("see");
        case "new-photo":
        case "agree":
        case "code":
          return closet.practice ? void pretend() : openHash("photo");
        case "reload":
          return window.location.reload();
        default:
          if (id !== null) controller.putBack(id);
      }
    },
    showVolunteer: setVolunteer,
    forget: async () => {
      setVolunteer(false);
      const what = await controller.forget(closet.tryOn.holds).then(
        (told): Forgotten => (told ? "gone" : "never-sent"),
        (): Forgotten => "unreached",
      );
      void load();
      return what;
    },
    unlock: async (code) => {
      await api.judge(code);
      await load();
    },
  };

  const attempt = async <T,>(work: (coatId: string) => Promise<T>): Promise<T | null> => {
    if (id === null) return null;
    const back = keepPlace("[data-for]");
    setBusy(true);
    setTrouble(null);
    try {
      const result = await work(id);
      await load();
      return result;
    } catch (cause) {
      const open = unanswered(cause);
      setTrouble({ coat: id, on: "tag", error: explain(cause), was: open ? coat?.state : undefined });
      if (open) void load();
      return null;
    } finally {
      setBusy(false);
      back();
    }
  };
  const take = () => attempt((coatId) => api.take(coatId));
  const letGo = async () => tag !== null && (await attempt(() => api.letGo(tag.key))) !== null;

  return {
    api,
    closet,
    coat,
    at,
    go,
    standing,
    stage,
    view,
    open: openHash,
    close: closeHash,
    see,
    look,
    seeing,
    tag,
    take,
    letGo,
    busy,
    error: trouble && trouble.coat === id && trouble.on === view && (trouble.was ?? coat?.state) === coat?.state ? trouble.error : null,
    lost,
  };
}
