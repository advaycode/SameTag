"use client";

import { useId, useRef, useState } from "react";

import { onward, toGap } from "@/lib/client/place";
import { UM_PER_CM } from "@/lib/measure/units";
import type { Card } from "@/lib/shared/contract";

import { EmptyFor, Rail } from "../things/Hung";
import { Lengths, useLength } from "../ui/Length";
import { Choice } from "../ui/Pair";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import { Cards, Picture } from "./Cards";
import styles from "./pool.module.css";
import type { Pool } from "./usePool";

/** As far as the arms of somebody in the middle reach, until somebody has measured. */
const SOMEBODY = 50;

interface JoinProps {
  pool: Pool;
  /** Pictures that are on this link already. */
  used?: readonly Card[];
  /** They have one hanging here. */
  another?: boolean;
  /** It is up, and this is its id. */
  onUp?: (id: string) => void;
  /** They want no other one after all. */
  onDone?: () => void;
}

/** One more kid: a picture, two lengths, and whether they have a coat. Nobody is asked who it is. */
export function Join({ pool, used = [], another = false, onUp, onDone }: JoinProps) {
  const [card, setCard] = useState<Card | null>(null);
  const [sleeve, width] = [useLength("sleeveReach"), useLength("flatWidth")];
  const [has, setHas] = useState<"small" | "none" | null>(null);
  /** May a grown-up’s tag ask for it? Not unless they say so. */
  const [show, setShow] = useState(false);
  const [asked, setAsked] = useState(false);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);

  const put = async () => {
    setAsked(true);
    sleeve.done();
    width.done();
    // To the first thing that is missing.
    if (card === null) return toGap(form.current, "input[type=radio]:not(:disabled)");
    if (has === null) return toGap(form.current, `input[name="${id}-has"]`);
    if (sleeve.um === null || width.um === null) return toGap(form.current, "input[aria-invalid]");
    const up = await pool.join({ card, sleeveReach: sleeve.um, flatWidth: width.um, has: has === "small", show });
    if (up !== null) onUp?.(up);
  };

  return (
    <form ref={form} className={styles.join} onSubmit={(event) => event.preventDefault()} onInput={pool.clear} onKeyDown={onward} aria-labelledby={`${id}-title`}>
      <div className={styles.about}>
        <h2 id={`${id}-title`} className={ui.head} tabIndex={-1}>
          {another ? "Put up another hook." : "Get a coat for a kid."}
        </h2>
        <p className={`${ui.text} ${styles.text}`}>{another ? "For your kid," : "Every coat is free. Put up a hook for your kid,"} or any kid you know. Ask their grown-up first. No name, no age, no photo.</p>
      </div>

      <div className={styles.yours} aria-hidden="true">
        <Rail className={styles.short} />
        {card ? <Picture card={card} className={styles.over} /> : <span className={`${styles.blank} ${styles.over}`} />}
        <div className={styles.at}>
          <EmptyFor reachCm={sleeve.shown === null ? SOMEBODY : sleeve.shown / UM_PER_CM} />
        </div>
      </div>

      <div className={styles.side}>
        <Cards question="Let them pick a picture." name={`${id}-card`} value={card} used={used} missing={asked} onChange={setCard} />
        <div>
          <Choice
            question="What coat do they have?"
            name={`${id}-has`}
            value={has}
            options={[
              { value: "small", text: "One that is too small" },
              { value: "none", text: "None" },
            ]}
            onChange={setHas}
          />
          {asked && has === null && (
            <p className={ui.how}>
              <strong>Say which. Kids without one come first.</strong>
            </p>
          )}
        </div>
      </div>

      <div className={styles.side}>
        <div className={styles.measure}>
          <p className={`${ui.name} ${styles.name}`}>Measure a hoodie or a jacket that fits them now.</p>
          <Lengths fields={[["sleeveReach", sleeve], ["flatWidth", width]]} strict={asked} />
        </div>
        <div className={styles.put} data-fresh={useFresh("")}>
          <label className={ui.check}>
            <input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} />
            <span>Ask for this sleeve length on a grown-up’s tag, too. Whoever takes that coat then knows which small one to bring. No name is on it.</span>
          </label>
          <Trouble error={pool.errorBy("join")} />
          <div className={styles.up}>
            <button type="button" className={ui.go} disabled={pool.busy} onClick={() => void put()}>
              Put up the hook
            </button>
            {onDone ? (
              <button type="button" className={ui.plain} onClick={onDone}>
                Not now
              </button>
            ) : (
              <p>You get a page of your own. It says when a coat is here, and you pick it up at the closet.</p>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
