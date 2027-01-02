"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { count, day, extraLine, matching } from "@/lib/closet/words";
import { pageAt } from "@/lib/client/address";
import { explain, type Where } from "@/lib/client/api";
import { useHash } from "@/lib/client/hash";
import { keepPlace } from "@/lib/client/place";
import { onWall } from "@/lib/client/wall";
import type { CounterResponse } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

import { Places } from "../ui/Places";
import { SayProvider, useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./counter.module.css";
import { Collect, HandIn, HandOver, Missing } from "./door";
import { CheckOld } from "./old";
import { Figure, Title, WriteAgain, type Task } from "./parts";
import { Check, Dress, Hang, Off, Sizes, Volunteer, runLine } from "./rail";
import { useCounter, type Counter } from "./useCounter";

/**
 * The counter, where the volunteers are. They change every week, so every
 * screen is one thing that just happened at the closet, in the words somebody
 * would use for it.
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
  return judged.length > 0 ? matching(judged.filter((coat) => coat.worn!.checked).length, String(judged.length)) : "";
}

interface Verb {
  id: string;
  verb: string;
  task: Task;
  line?: (state: CounterResponse) => string;
}

/** With somebody in front of you. */
const NOW: readonly Verb[] = [
  { id: "over", verb: "Someone is taking a coat", task: HandOver, line: ({ coats }) => some(coats.filter((coat) => coat.state === "aside").length, "kept") },
  { id: "small", verb: "A small coat came in", task: HandIn },
  { id: "collect", verb: "A child is collecting a coat", task: Collect, line: ({ waiting }) => some(waiting.filter((size) => size.status === "ready").length, "kept") },
  { id: "missing", verb: "We didn’t have their size", task: Missing },
];

/** Whenever there is time. What is in the basket can help a kid, so then that comes first. */
const LATER: readonly Verb[] = [
  { id: "hang", verb: "Hang a coat", task: Hang, line: ({ nextNo }) => `next is ${nextNo}` },
  { id: "dress", verb: "Make the pictures", task: Dress, line: runLine },
  { id: "check", verb: "Check the pictures", task: Check, line: checkLine },
  { id: "volunteer", verb: "The volunteer’s photo", task: Volunteer, line: ({ model }) => (model ? `until ${day(model.until, { year: true })}` : "nobody yet") },
  { id: "sizes", verb: "Sizes we are looking for", task: Sizes, line: sizesLine },
  { id: "old", verb: "Check old coats", task: CheckOld, line: ({ basket }) => some(basket.length, "in the basket") },
  { id: "off", verb: "Take something off a rail", task: Off },
];
const later = ({ basket }: CounterResponse) => (basket.length === 0 ? LATER : [...LATER].sort((a, b) => Number(b.id === "old") - Number(a.id === "old")));
const TASKS = [...NOW, ...LATER];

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
        <Places where={where} here="volunteers" />
        <div className={styles.task}>
          <p className={styles.where}>
            <span>For the volunteers at the counter.</span>
            {where === "closet" ? <a href={pageAt("/practice/counter")}>Not one of them? Try the practice counter</a> : null}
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
    // The menu too: the name of the site comes up where "Back to the counter" was.
    <main className={styles.page} style={colours} data-wide={wide ? "" : undefined} data-fresh={fresh} onClickCapture={() => keepPlace()()}>
      <Places where={where} here="volunteers" />
      {!wide && !checking && state.model ? <Figure picture={state.model.picture} /> : null}
      <div className={styles.task}>
        <p className={styles.where}>
          {chosen ? <a href="#">Back to the counter</a> : <span>For the volunteers at the counter.</span>}
          <span>{state.practice ? "This is a practice closet with made-up coats." : state.name}</span>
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
      <Title small>Pick what just happened.</Title>
      <nav aria-label="Counter">
        <Verbs of={NOW} state={state} />
        <h2 className={styles.later}>When nobody is waiting</h2>
        {/* Paper does not know what the page knows, until somebody writes it. */}
        <WriteAgain counter={paper} />
        <Verbs of={later(state)} state={state} />
      </nav>
      <Score state={state} />
    </>
  );
}

const Verbs = ({ of, state }: { of: readonly Verb[]; state: CounterResponse }) => (
  <ul className={styles.verbs}>
    {of.map(({ id, verb, line }) => (
      <li key={id}>
        <a href={`#${id}`}>
          <span>{verb}</span>
          <small>{line?.(state)}</small>
        </a>
      </li>
    ))}
  </ul>
);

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
