"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { count, day, extraLine } from "@/lib/closet/words";
import { NO_SERVER, pageAt } from "@/lib/client/address";
import { explain, type Where } from "@/lib/client/api";
import { useHash } from "@/lib/client/hash";
import { keepPlace } from "@/lib/client/place";
import { onWall } from "@/lib/client/wall";
import type { CounterResponse } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

import { SayProvider, useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./counter.module.css";
import { Collect, HandIn, HandOver, Missing } from "./door";
import { Figure, Title, WriteAgain, type Task } from "./parts";
import { Check, Dress, Hang, Off, Sizes, Volunteer, runLine } from "./rail";
import { useCounter, type Counter } from "./useCounter";

/**
 * The counter. Volunteers change every week, so every screen is one thing
 * that just happened at the closet, in the words somebody would use for it.
 */

const PLAIN_WALL = "#dfe3e5";

const some = (n: number, text: string) => (n > 0 ? `${n} ${text}` : "");

function sizesLine({ waiting }: CounterResponse): string {
  const fresh = waiting.filter((size) => size.status === "asked").length;
  const open = waiting.filter((size) => size.status === "waiting").length;
  return fresh > 0 ? `${fresh} new, ${open} missing` : `${open} missing`;
}

function checkLine({ coats }: CounterResponse): string {
  const open = coats.filter((coat) => coat.worn && coat.worn.checked === null).length;
  const judged = coats.filter((coat) => coat.worn && coat.worn.checked !== null);
  if (open > 0) return `${open} to check`;
  return judged.length > 0 ? `${judged.filter((coat) => coat.worn!.checked).length} of ${judged.length} true` : "";
}

const TASKS: ReadonlyArray<{ id: string; verb: string; task: Task; line?: (state: CounterResponse) => string; end?: true }> = [
  { id: "over", verb: "Someone is taking a coat", task: HandOver, line: ({ coats }) => some(coats.filter((coat) => coat.state === "aside").length, "kept") },
  { id: "small", verb: "A small coat came in", task: HandIn },
  { id: "collect", verb: "A child is collecting a coat", task: Collect, line: ({ waiting }) => some(waiting.filter((size) => size.status === "ready").length, "kept") },
  { id: "missing", verb: "We didn’t have it", task: Missing, end: true },
  { id: "hang", verb: "Hang a coat", task: Hang, line: ({ nextNo }) => `next is ${nextNo}` },
  { id: "dress", verb: "Dress the rail", task: Dress, line: runLine },
  { id: "check", verb: "Check the pictures", task: Check, line: checkLine },
  { id: "volunteer", verb: "The volunteer", task: Volunteer, line: ({ model }) => (model ? `until ${day(model.until, { year: true })}` : "nobody yet") },
  { id: "sizes", verb: "Sizes we are looking for", task: Sizes, line: sizesLine },
  { id: "off", verb: "Take something off a rail", task: Off },
];

export function CounterPage({ where }: { where: Where }) {
  return (
    <SayProvider>
      <Room where={where} />
    </SayProvider>
  );
}

function Room({ where }: { where: Where }) {
  const { api, heard, done, shut, load, send, busy, error, rewrite, written, clear } = useCounter(where);
  const [id = "", param = null] = useHash().split("/") as [string?, string?];
  const chosen = TASKS.find((task) => task.id === id) ?? null;
  const state = heard?.state ?? null;
  // The session ended. Whatever was typed waits behind the code.
  const locked = shut?.action === "code";
  // The volunteer may also be gone without an answer. Then the first thing to press is the promise about the next one.
  const fresh = useFresh(`${state === null || locked} ${state?.model == null} ${done} ${id}/${param ?? ""}`);

  // A new screen: what the last one had to say is over.
  const before = useRef(id);
  useEffect(() => {
    if (before.current === id) return;
    before.current = id;
    clear();
    window.scrollTo(0, 0);
    // Somebody may have kept a coat from home since the last look.
    void load();
  }, [id, clear, load]);

  const wall = state?.model?.picture.wall[0] ?? PLAIN_WALL;
  const colours = { "--wall": wall, "--on-wall": onWall(wall) } as CSSProperties;

  if (!state) {
    return (
      <main className={styles.page} style={colours}>
        <div className={styles.task}>
          <p className={styles.where}>
            <a href={pageAt(where === "practice" ? "/practice" : "/")}>SameTag</a>
            {where === "closet" ? <a href={pageAt("/practice/counter")}>Not a volunteer? Try the practice counter</a> : null}
          </p>
          <Title>Counter</Title>
          {shut?.action === "code" ? <Gate open={load} send={(code) => api.volunteer(code)} /> : shut ? <Trouble error={shut} /> : null}
        </div>
      </main>
    );
  }

  const Chosen = chosen?.task;
  const checking = id === "check" && state.coats.some((coat) => coat.worn?.checked === null);
  const wide = id === "dress" || (id === "check" && !checking);
  return (
    <main className={styles.page} style={colours} data-wide={wide ? "" : undefined} onClickCapture={() => keepPlace()()}>
      {!wide && !checking && state.model ? <Figure picture={state.model.picture} /> : null}
      <div className={styles.task} data-fresh={fresh}>
        <p className={styles.where}>
          {chosen ? <a href="#">Counter</a> : <a href={pageAt(where === "practice" ? "/practice" : "/")}>SameTag</a>}
          <span>{state.practice ? `Practice closet. Nothing here is real.${NO_SERVER ? " It is all in this browser, and nothing is sent." : ""}` : state.name}</span>
        </p>
        {locked ? (
          <>
            <Title>The code again, please</Title>
            <p className={ui.text}>This session has ended. What you typed is still here.</p>
            <Gate open={load} send={(code) => api.volunteer(code)} />
          </>
        ) : null}
        <div className={styles.work} hidden={locked}>
          {Chosen ? (
            // Its own state for each task, and for each coat or number it is about.
            <Chosen key={`${id}/${param ?? ""}`} counter={{ api, state, heardAt: heard!.at, send, busy, error, rewrite, written, clear }} param={param} />
          ) : (
            <Menu key="menu" state={state} paper={{ rewrite, written }} />
          )}
        </div>
      </div>
    </main>
  );
}

function Menu({ state, paper }: { state: CounterResponse; paper: Pick<Counter, "rewrite" | "written"> }) {
  return (
    <>
      <Title>What just happened?</Title>
      <WriteAgain counter={paper} />
      <nav aria-label="Counter">
        <ul className={styles.verbs}>
          {TASKS.map(({ id, verb, line, end }) => (
            <li key={id} data-end={end ? "" : undefined}>
              <a href={`#${id}`}>
                <span>{verb}</span>
                <small>{line?.(state)}</small>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <Score state={state} />
    </>
  );
}

/** What has really happened, counted by the closet itself. */
function Score({ state: { counts } }: { state: CounterResponse }) {
  if (counts.coatsOut + counts.smallIn + counts.smallOut === 0) return null;
  const extra = extraLine(counts);
  return (
    <p className={styles.score}>
      {count(counts.coatsOut, "big coat")} went home. {count(counts.smallIn, "small coat")} came in, {counts.smallOut} went home with a child.
      {extra ? ` ${extra}` : ""}
    </p>
  );
}

function Gate({ open, send }: { open: () => Promise<void>; send: (code: string) => Promise<unknown> }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);
  const say = useSay();
  const submit = useCallback(async () => {
    const back = keepPlace();
    setBusy(true);
    setError(null);
    try {
      await send(code.trim());
      say("The counter is open.");
      await open();
    } catch (cause) {
      setError(explain(cause));
    } finally {
      setBusy(false);
      back();
    }
  }, [code, open, say, send]);
  return (
    <form
      className={ui.form}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className={ui.field}>
        <label className={ui.name} htmlFor="code">
          Volunteer code
        </label>
        <input id="code" className={ui.big} type="password" autoComplete="current-password" value={code} onChange={(event) => setCode(event.target.value)} required />
      </div>
      <Trouble error={error} />
      <button className={ui.go} disabled={busy || code.trim() === ""}>
        Open the counter
      </button>
    </form>
  );
}
