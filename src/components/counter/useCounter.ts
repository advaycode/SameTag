"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createApi, explain, unanswered, type Api, type Where } from "@/lib/client/api";
import { keepPlace } from "@/lib/client/place";
import type { CounterDone, CounterResponse, StaffCoatDTO } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

/** The counter as this page last heard it, and when, on this page's clock. */
export interface Heard {
  state: CounterResponse;
  at: number;
}

export interface Counter {
  api: Api;
  state: CounterResponse;
  heardAt: number;
  /**
   * Do something and take over the closet as it is afterwards. null: it did
   * not work. `hold` as below; not for what somebody watches while it goes on.
   */
  send: (work: (api: Api) => Promise<CounterDone>, options?: { hold: boolean }) => Promise<CounterDone["said"] | null>;
  busy: boolean;
  error: UiError | null;
  /** Coats whose paper tag has the wrong words. */
  rewrite: readonly StaffCoatDTO[];
  /** These tags have been written again, with the words they are listed with. */
  written: (coats: readonly StaffCoatDTO[]) => void;
  /** Forget the last error. */
  clear: () => void;
}

/** What each paper tag says, by coat, as far as this page knows. */
export type Paper = Map<string, string>;

const wordsOf = ({ ask }: StaffCoatDTO) => (ask ? `${ask.from}-${ask.to}` : "");

export function write(paper: Paper, coats: readonly StaffCoatDTO[]): void {
  for (const coat of coats) paper.set(coat.id, wordsOf(coat));
}

/**
 * Whose paper asks for something else than the page. What changed it does not
 * matter: something done here, on another device, or by a family on a phone. A
 * coat seen for the first time has the right words, because whoever hung it
 * was told what to write. One that is being kept has to say what the phone of
 * whoever kept it says, because this paper is the half they take home.
 */
export function toRewrite(paper: Paper, { coats }: Pick<CounterResponse, "coats">): StaffCoatDTO[] {
  write(paper, coats.filter((coat) => !paper.has(coat.id)));
  return coats.filter((coat) => paper.get(coat.id) !== wordsOf(coat));
}

/** The screen that leaves a new size says itself what to write, and on which tags. */
export function toldThere({ state, said }: CounterDone): StaffCoatDTO[] {
  if (said.kind !== "missing") return [];
  const tags = state.waiting.find((size) => size.code === said.code)?.tags ?? [];
  return state.coats.filter((coat) => coat.no !== null && tags.includes(coat.no));
}

const NONE: readonly StaffCoatDTO[] = [];

const RUN_EVERY = 1000;
const REST_EVERY = 15_000;

export function useCounter(where: Where) {
  const api = useMemo(() => createApi(where), [where]);
  const [heard, setHeard] = useState<Heard | null>(null);
  /**
   * The closet as it was at a press that nobody answered. What they pressed on
   * may have left it with that press, and they have to be able to press again.
   * So this is what they see until there is an answer, or until they go on to
   * something else.
   */
  const [held, setHeld] = useState<Heard | null>(null);
  /** Why there is nothing to show: a code is needed, or the server is not there. */
  const [shut, setShut] = useState<UiError | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);
  /** How many presses have worked. After each of them something else may be under the finger. */
  const [done, setDone] = useState(0);
  const [rewrite, setRewrite] = useState(NONE);
  const turn = useRef(0);
  /** The last press did not work, or nobody here knows whether it did. */
  const unsure = useRef(false);

  const paper = useRef<Paper>(new Map());
  const last = useRef<Heard | null>(null);
  const hear = useCallback((state: CounterResponse) => {
    last.current = { state, at: performance.now() };
    setHeard(last.current);
    setRewrite(toRewrite(paper.current, state));
    setShut(null);
    // The counter is open again, so nothing has to say that it is not.
    setError((now) => (now?.action === "code" ? null : now));
  }, []);

  const load = useCallback(async () => {
    const mine = (turn.current += 1);
    try {
      const state = await api.counter();
      // An answer from before the last change is old news.
      if (turn.current === mine) hear(state);
    } catch (cause) {
      const problem = explain(cause);
      if (turn.current !== mine) return;
      if (problem.code === "VOLUNTEER_UNAVAILABLE") {
        setHeard(null);
        setHeld(null);
      }
      setShut(problem);
    }
  }, [api, hear]);

  const running = heard?.state.run?.finishedAt === null;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const next = async () => {
      if (document.visibilityState === "visible") await load();
      if (!stopped) timer = setTimeout(next, running ? RUN_EVERY : REST_EVERY);
    };
    timer = setTimeout(next, running ? RUN_EVERY : 0);
    const back = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [load, running]);

  const send: Counter["send"] = useCallback(
    async (work, { hold } = { hold: true }) => {
      const back = keepPlace();
      const before = last.current;
      setBusy(true);
      setError(null);
      turn.current += 1;
      try {
        const answer = await work(api);
        turn.current += 1;
        if (answer.said.kind === "started-again") paper.current.clear();
        write(paper.current, toldThere(answer));
        setHeld(null);
        hear(answer.state);
        setDone((n) => n + 1);
        // It may be the answer that got lost the first time, with the closet as it was then.
        if (unsure.current) void load();
        unsure.current = false;
        return answer.said;
      } catch (cause) {
        unsure.current = true;
        setError(explain(cause));
        setHeld((now) => (hold && unanswered(cause) ? (now ?? before) : null));
        // Somebody else may have been quicker: show it as it is now.
        void load();
        return null;
      } finally {
        setBusy(false);
        back();
      }
    },
    [api, hear, load],
  );

  const written: Counter["written"] = useCallback((coats) => {
    write(paper.current, coats);
    setRewrite((now) => now.filter((coat) => !coats.includes(coat)));
  }, []);
  const clear = useCallback(() => {
    setError(null);
    setHeld(null);
  }, []);
  return { api, heard: held ?? heard, done, shut, load, send, busy, error, rewrite, written, clear };
}
