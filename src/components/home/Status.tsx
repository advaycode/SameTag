"use client";

import { useEffect, useRef } from "react";

import { takesLine } from "@/lib/closet/words";
import { useNow } from "@/lib/client/clock";
import type { Look, Step } from "@/lib/client/see";
import { SUPPORT_EMAIL, type ClosetResponse } from "@/lib/shared/contract";
import type { Recovery } from "@/lib/shared/errors";

import { useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import type { Home } from "./useHome";

/** The real steps, said only while they are really happening. */
const STEPS: Record<Step, string> = {
  fetching: "Fetching somebody to stand in for you",
  sending: "Sending your photo",
  asking: "Asking for the picture",
  queued: "Waiting for a free slot",
  again: "Clothsy didn’t take it. Trying again",
  making: "Clothsy is making it",
  landing: "Here it comes",
};

/** Clothsy is only named while it is really asked. */
const stepsIn = ({ practice, tryOn }: ClosetResponse): Record<Step, string> => ({
  ...STEPS,
  ...(practice ? { sending: "Sending their photo" } : {}),
  ...(tryOn.mode === "simulation" ? { again: "It wasn’t taken. Trying again", making: "A simulation is making it" } : {}),
});

const DO: Record<Recovery, string> = {
  retry: "Try again",
  wait: "Try again",
  again: "Try once more",
  "new-photo": "Pick another photo",
  agree: "Read it again",
  code: "Type the code",
  reload: "Reload the page",
  "other-coat": "Back to the volunteer",
  none: "Back to the volunteer",
};

/** Seconds since the tap, on the visitor's own clock. No percentage: nobody knows one. */
function Wait({ look, steps }: { look: Extract<Look, { phase: "working" }>; steps: Record<Step, string> }) {
  // The controller counts from the tap in clock time, so it goes on through a sleep.
  useNow(true, 100);
  // eslint-disable-next-line react-hooks/purity -- a clock is only right when it is read
  const passed = Math.max(0, Math.floor((Date.now() - look.startedAt) / 1000));
  return (
    <>
      <p className={ui.head} data-clock="">
        {passed} s
      </p>
      <p className={ui.text}>
        {steps[look.step]}
        {look.step === "queued" && look.ahead > 0 ? `, ${look.ahead} before you` : ""}
      </p>
    </>
  );
}

/** Somebody waits for a picture and sees the clock, not the volunteer. */
const waits = ({ look, stage }: Pick<Home, "look" | "stage">) => look?.phase === "working" && (stage.who === "me" || look.step === "fetching");

/** What is happening to their picture, or did not. On a phone it is more urgent than anything else there is to read. */
export const hasNews = ({ look, stage, error }: Pick<Home, "look" | "stage" | "error">) => (look ? waits({ look, stage }) || look.phase === "stalled" || look.phase === "error" : error !== null);

/** What there is to say about "See it on me" for the coat in front, below its name. */
export function Status({ home }: { home: Home }) {
  const { look, coat, stage, see, seeing, closet, view, error } = home;
  const say = useSay();
  const steps = stepsIn(closet);

  const phase = look?.phase ?? null;
  const step = look?.phase === "working" ? look.step : null;
  const title = coat?.title ?? "";
  const doing = step ? steps[step] : null;
  const before = useRef<string | null>(null);
  useEffect(() => {
    const now = `${phase}/${step}`;
    if (before.current === now) return;
    before.current = now;
    if (doing) say(`${doing}.`);
    else if (phase === "ready") say(`Here you are in ${title}.`);
  }, [phase, step, doing, title, say]);

  if (!look) return view === "rail" ? <Trouble error={error} /> : null;
  switch (look.phase) {
    case "working":
      return waits({ look, stage }) ? <Wait look={look} steps={steps} /> : null;
    case "stalled":
      return (
        <>
          <p className={ui.text}>No answer for two minutes. It may still come. Asking again starts nothing new.</p>
          <button type="button" className={ui.go} onClick={seeing.tryAgain}>
            Ask again
          </button>
        </>
      );
    case "error":
      return (
        <>
          <Trouble error={look.error} />
          <button type="button" className={ui.go} onClick={seeing.tryAgain}>
            {DO[look.error.action]}
          </button>
        </>
      );
    case "ready": {
      const takes = takesLine(see.takes ?? closet.takes);
      return stage.who === "me" && takes ? <p>{takes}</p> : null;
    }
  }
}

/** After "Remove my photo": what is gone, and what this app cannot take back. */
export const REMOVED = `Gone from this page and from this server. Clothsy keeps its copy for up to 90 days. To have it deleted sooner, write to ${SUPPORT_EMAIL}.`;
