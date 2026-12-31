"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { CoatDTO, TagDTO } from "@/lib/shared/contract";
import { askAnswerLine, whoAsksFor } from "@/lib/closet/stage";
import { LIVE_CALLS, PARTS, backLines, bringLine, day, takesLine, wantedLine } from "@/lib/closet/words";
import { halfOf } from "@/lib/client/address";
import { onward } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";

import { Lengths, useLength } from "../ui/Length";
import { Pair } from "../ui/Pair";
import { Pickup } from "../ui/Pickup";
import { useSay } from "../ui/Say";
import { StepNumber } from "../ui/Step";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./home.module.css";
import type { Home } from "./useHome";

/**
 * Next to the tag, close up. First the coat, and nothing is asked in return.
 * What its tag asks for comes after that, when it is theirs already. The server
 * is never told what they make of it.
 */
export function TakeView({ home, onTorn }: { home: Home; onTorn?: () => void }) {
  const { coat, tag } = home;
  useNews(home);
  if (!coat) return null;
  if (coat.state === "mine") return tag && <Kept home={home} coat={coat} tag={tag} />;
  if (coat.state === "aside") {
    return (
      <div className={ui.form}>
        <h2 className={ui.head}>Someone is coming for this one</h2>
        <p className={ui.text}>Is it you? Open the link of your pickup page. If they change their mind, it hangs here again.</p>
      </div>
    );
  }
  return <Free home={home} asks={coat.ask !== null} onTorn={onTorn} />;
}

/** The third step. */
function Free({ home: { take, busy, error }, asks, onTorn }: { home: Home; asks: boolean; onTorn?: () => void }) {
  const fresh = useFresh("");
  const keep = async () => {
    if (await take()) onTorn?.();
  };
  return (
    <div className={styles.taking} data-fresh={fresh}>
      <h2 className={`${ui.head} ${styles.step}`}>
        <StepNumber no={3} /> Take it. It’s free.
      </h2>
      <p className={ui.text}>{asks ? "It’s yours to keep, even if you have nothing to bring." : "It’s yours to keep."} Try it on when you pick it up.</p>
      <Trouble error={error} />
      <button type="button" className={ui.go} disabled={busy} onClick={() => void keep()}>
        I’ll take it
      </button>
    </div>
  );
}

/** It is theirs. The last step is the only thing anybody asks of them, and it can wait until they are at home. */
function Kept({ home, coat, tag }: { home: Home; coat: CoatDTO; tag: TagDTO }) {
  const { closet, letGo, busy, error } = home;
  const [measuring, setMeasuring] = useState(false);
  const fresh = useFresh(String(measuring));
  const unit = useUnit();
  if (measuring) return <Measure coat={coat} rail={closet.coats} onDone={() => setMeasuring(false)} />;
  return (
    <div className={styles.taking} data-fresh={fresh}>
      <h2 className={ui.head}>{tag.until ? `Kept for you until ${day(tag.until, { time: true })}` : "Kept for you"}</h2>
      <p className={ui.text}>
        When you pick it up, say {tag.no}. {!tag.ask && bringLine(tag, unit)}
      </p>
      <Pickup practice={closet.practice} place={tag.pickup} />
      <Trouble error={error} />
      <Pair>
        <Link className={ui.go} href={halfOf(home.api.where, tag.key)} prefetch={false}>
          Open my pickup page
        </Link>
        <button type="button" className={ui.go} disabled={busy} onClick={() => void letGo()}>
          Change my mind
        </button>
      </Pair>
      {tag.ask && (
        <>
          <h3 className={`${styles.step} ${styles.last}`}>
            <StepNumber no={4} /> Can you bring a small one?
          </h3>
          <p className={ui.text}>{wantedLine(tag, unit, closet.practice)}</p>
          <button type="button" className={ui.plain} onClick={() => setMeasuring(true)}>
            Measure a small coat
          </button>
        </>
      )}
    </div>
  );
}

/** With the small coat and a tape in front of them: is it the size that is missing? */
function Measure({ coat, rail, onDone }: { coat: CoatDTO; rail: readonly CoatDTO[]; onDone: () => void }) {
  const fresh = useFresh("");
  const sleeve = useLength("sleeveReach");
  return (
    <form className={ui.form} noValidate data-fresh={fresh} onSubmit={(event) => event.preventDefault()} onKeyDown={onward}>
      <Lengths fields={[["sleeveReach", sleeve]]} strict={sleeve.text.trim() !== ""} />
      <p className={ui.text} aria-live="polite">
        {sleeve.shown === null ? "Lay the tape on the small coat. The number stays on this device." : askAnswerLine(whoAsksFor(sleeve.shown, coat, rail))}
      </p>
      <button type="button" className={ui.go} onClick={onDone}>
        Done
      </button>
    </form>
  );
}

/** Says what has become of the coat whose tag is open: after a press, also when only its answer got lost, and when somebody else was quicker. */
function useNews({ coat, tag }: Home): void {
  const say = useSay();
  const id = coat?.id ?? null;
  const said =
    coat?.state === "rail" ? "Back on the rail." : coat?.state === "aside" ? "Someone is coming for this one." : tag ? `Number ${tag.no} is kept for you${tag.until ? ` until ${day(tag.until, { time: true })}` : ""}.` : null;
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
        {!live && <li>{ours ? "Practice: an AI-made person, our own 3D coat. A live picture takes these calls to Clothsy:" : "Simulation. A live picture takes these calls to Clothsy:"}</li>}
        {(ours ? LIVE_CALLS : lines).map((line) => (
          <li key={line.text}>
            {live ? line.text : line.text.replace(/( started)? in [\d.]+\ss|, ready within [\d.]+\ss/, "$1")} <code>{line.call}</code>
          </li>
        ))}
      </ol>
      {!ours && (
        <p>
          {[live ? "Made by Clothsy’s AI." : null, !mine && coat.worn?.checked ? `Checked by hand against the real coat: ${PARTS.join(", ")}.` : null, mine ? takes : null].filter(Boolean).join(" ")}
        </p>
      )}
    </>
  );
}
