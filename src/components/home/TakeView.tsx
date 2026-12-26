"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { WRONG_PARTS } from "@/lib/shared/contract";
import { askAnswerLine, whoAsksFor } from "@/lib/closet/stage";
import { LIVE_CALLS, backLines, bringLine, day, takesLine } from "@/lib/closet/words";
import { onward } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";

import { Lengths, useLength } from "../ui/Length";
import { Pair } from "../ui/Pair";
import { useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import type { Home } from "./useHome";

/** The private page of a grown-up's half. */
export const halfOf = ({ api }: Pick<Home, "api">, key: string) => `${api.where === "practice" ? "/practice" : ""}/t/${key}`;

/**
 * Next to the tag, close up. Two answers of the same size, and the server is
 * never told which one it was: both keep the coat, and that is all they do.
 */
export function TakeView({ home, onTorn }: { home: Home; onTorn?: () => void }) {
  const { coat, closet, tag, take, letGo, busy, error } = home;
  const [measuring, setMeasuring] = useState(false);
  const unit = useUnit();
  const sleeve = useLength("sleeveReach");
  useNews(home);
  if (!coat) return null;

  const keep = async () => {
    if (await take()) onTorn?.();
  };

  if (coat.state === "mine") {
    if (!tag) return null;
    return (
      <div className={ui.form}>
        <h2 className={ui.head}>{tag.until ? `Yours until ${day(tag.until, { time: true })}` : "Yours"}</h2>
        <p className={ui.text}>
          Say {tag.no} at the counter. {bringLine(tag, unit)}
        </p>
        <Trouble error={error} />
        <Pair>
          <Link className={ui.go} href={halfOf(home, tag.key)} prefetch={false}>
            Open your half
          </Link>
          <button type="button" className={ui.go} disabled={busy} onClick={() => void letGo()}>
            Change my mind
          </button>
        </Pair>
      </div>
    );
  }

  if (coat.state === "aside") {
    return (
      <div className={ui.form}>
        <h2 className={ui.head}>Someone is coming for this one</h2>
        <p className={ui.text}>Is it you? Open the link of your half. If they change their mind, it hangs here again.</p>
      </div>
    );
  }

  if (measuring) {
    return (
      <form className={ui.form} noValidate onSubmit={(event) => event.preventDefault()} onKeyDown={onward}>
        <Lengths fields={[["sleeveReach", sleeve]]} strict={sleeve.text.trim() !== ""} />
        <p className={ui.text} aria-live="polite">
          {sleeve.shown === null ? "Lay the tape on the small coat. The number stays on this device." : askAnswerLine(whoAsksFor(sleeve.shown, coat, closet.coats))}
        </p>
        <Trouble error={error} />
        <Pair>
          <button type="button" className={ui.go} disabled={busy} onClick={() => void keep()}>
            Keep this one for me
          </button>
          <button type="button" className={ui.go} onClick={() => setMeasuring(false)}>
            Back
          </button>
        </Pair>
      </form>
    );
  }

  return (
    <div className={ui.form}>
      <Trouble error={error} />
      {coat.ask ? <p className={ui.text}>{closet.practice ? "In a real closet, a child this size is waiting for a coat." : "There is no coat here yet for a child this size."}</p> : null}
      {coat.ask ? (
        <Pair label="Do you have a small coat?">
          <button type="button" className={ui.go} disabled={busy} onClick={() => setMeasuring(true)}>
            I have a small coat
          </button>
          <button type="button" className={ui.go} disabled={busy} onClick={() => void keep()}>
            I’ll just take it
          </button>
        </Pair>
      ) : (
        <button type="button" className={ui.go} disabled={busy} onClick={() => void keep()}>
          I’ll take it
        </button>
      )}
    </div>
  );
}

/** Says what has become of the coat whose tag is open: after a press, also when only its answer got lost, and when somebody else was quicker. */
function useNews({ coat, tag }: Home): void {
  const say = useSay();
  const id = coat?.id ?? null;
  const said =
    coat?.state === "rail" ? "Back on the rail." : coat?.state === "aside" ? "Someone is coming for this one." : tag ? `Number ${tag.no} is yours${tag.until ? ` until ${day(tag.until, { time: true })}` : ""}.` : null;
  const before = useRef({ id, said });
  useEffect(() => {
    const was = before.current;
    before.current = { id, said };
    if (said !== null && was.id === id && was.said !== said) say(said);
  }, [id, said, say]);
}

/** The other side of the card: how the picture on the screen was made. */
export function BackOfTag({ home }: { home: Home }) {
  const { coat, look, stage, closet, see } = home;
  if (!coat) return null;
  const mine = stage.who === "me" && look?.phase === "ready";
  const lines = mine ? backLines(look.calls, look.ms) : coat.worn ? backLines(coat.worn.calls, coat.worn.ms) : [];
  const live = mine ? look.ai : (coat.worn?.ai ?? false);
  const takes = takesLine(see.takes ?? closet.takes);
  const ours = lines.length === 0 && closet.practice && coat.worn !== null;
  if (lines.length === 0 && !ours) return <p className={ui.text}>There is no picture of this coat yet.</p>;
  return (
    <>
      <ol className={ui.lines}>
        {!live && <li>{ours ? "An AI-made person in our own 3D coat. On the real rail Clothsy’s AI makes the picture, with these calls:" : "Simulation: nothing was sent. A live picture takes these calls:"}</li>}
        {(ours ? LIVE_CALLS : lines).map((line) => (
          <li key={line.text}>
            {live ? line.text : line.text.replace(/( started)? in [\d.]+\ss|, ready within [\d.]+\ss/, "$1")} <code>{line.call}</code>
          </li>
        ))}
      </ol>
      {!ours && (
        <p>
          {live ? "Made by Clothsy’s AI." : "Clothsy’s AI was not asked."}
          {!mine && coat.worn?.checked ? ` Checked by hand against the real coat: ${WRONG_PARTS.join(", ")}.` : ""}
          {mine && takes ? ` ${takes}` : ""}
        </p>
      )}
    </>
  );
}
