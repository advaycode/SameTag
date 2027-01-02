"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { reachLine, spanLine } from "@/lib/closet/words";
import { asset } from "@/lib/client/address";
import { gently } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";
import { UM_PER_CM } from "@/lib/measure/units";
import { COATS, MAY_COME, begin, coatOf, fitOf, grow, passed, planOf, type Example } from "@/lib/practice/pool";

import { Hanger, HungCoat, Mitten, Rail, SHOULDER, cuffs } from "../things/Hung";
import { useSay } from "../ui/Say";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import { Picture } from "./Cards";
import styles from "./pool.module.css";

/**
 * The example: one coat comes in, and every kid in the row gets one. Each
 * coat that lands on a hook knocks the one that hung there loose. Who gets
 * which is worked out by the engine of the closet, here in the browser.
 */

/** How long a coat is on its way along the rail. The same number is in the stylesheet. */
const SLIDE_MS = 560;
/** From one that sets off to the next: time to see what the last one has set loose. */
const STEP_MS = 900;

const WORDS = ["No kid has", "One kid has", "Two kids have", "Three kids have", "Four kids have", "Five kids have"] as const;
const NTH = ["", "1st", "2nd", "3rd", "4th"] as const;

export function Wall({ onJoin }: { onJoin: () => void }) {
  const unit = useUnit();
  const say = useSay();
  const [example, setExample] = useState(begin);
  const plan = useMemo(() => planOf(example), [example]);
  const { passes, left, wanted } = plan;
  const [size, setSize] = useState(0);
  /** How many coats have set off. null: nobody has pressed yet. */
  const [turn, setTurn] = useState<number | null>(null);
  /** How many of them have landed. Only then does a kid have it, and what hung there is free. */
  const [landed, setLanded] = useState(0);
  const all = passes.length;
  const over = turn !== null && landed >= all;
  const running = turn !== null && !over;

  const lead = over ? after(all, left.length, example.kids.length) : example.later ? "They grew, and there is a new kid. One coat came in." : "An example: four kids need a winter coat. One came in.";
  // Whoever does not see it hears which coat it is.
  const news = over || example.came === null ? lead : `${lead} ${coatOf(example.came).title}.`;
  const told = useRef(false);
  useEffect(() => {
    if (!told.current) return void (told.current = true);
    if (!running) say(news);
  }, [news, running, say]);

  useEffect(() => {
    if (turn === null || turn === 0) return;
    const lands = setTimeout(() => setLanded(turn), SLIDE_MS);
    const next = turn < all ? setTimeout(() => setTurn(turn + 1), STEP_MS) : undefined;
    return () => {
      clearTimeout(lands);
      clearTimeout(next);
    };
  }, [turn, all]);

  const start = (next: Example) => {
    setExample(next);
    setTurn(null);
    setLanded(0);
  };
  const row = useRef<HTMLDivElement>(null);
  const press = () => {
    // On a low screen they press above or below what is about to move.
    row.current?.scrollIntoView({ block: "nearest", behavior: gently() });
    if (turn === null) {
      // For whoever wants nothing to move, all of them are there at once.
      const still = gently() === "auto";
      setTurn(still ? all : 1);
      if (still) setLanded(all);
      return;
    }
    if (!over) return;
    if (example.later) return start(begin(MAY_COME[size]));
    start(grow(passed(example, plan)));
  };
  const other = () => {
    const next = (size + 1) % MAY_COME.length;
    setSize(next);
    start(begin(MAY_COME[next]));
  };

  const place = new Map<string, number>();
  if (example.came) place.set(example.came, 0);
  const on = new Map(example.kids.map((kid) => [kid.card, kid.wears]));
  example.kids.forEach(({ wears }, index) => wears && place.set(wears, index + 1));
  passes.forEach(({ coat, to }, index) => {
    if (turn === null) return;
    if (turn > index) place.set(coat, example.kids.findIndex(({ card }) => card === to) + 1);
    if (landed > index) on.set(to as (typeof example.kids)[number]["card"], coat);
  });
  const worn = over ? passed(example, plan).worn : example.worn;
  const fresh = useFresh(`${example.came} ${example.later} ${over}`);

  return (
    <section className={styles.first} data-later={example.later || undefined} data-worn={(example.later && over) || undefined}>
      <div className={styles.say}>
        <h1>
          <span>Hand-me-downs</span> for the whole town.
        </h1>
        <p className={styles.lead}>{lead}</p>
        <p className={styles.note}>
          {over && wanted ? `Still looking for a sleeve of ${spanLine(wanted.need.sleeveReach, "sleeveReach", unit)}.` : turn === null ? "Each picture is a kid. The mittens show how far their arms reach." : "In real life, each move is one visit to the closet."}
        </p>
      </div>
      <div ref={row} className={styles.row}>
        <Rail className={styles.rail} />
        <div className={styles.man}>
          <img src={asset("/closet/you/camel-overcoat-alone.webp")} width={437} height={1100} alt="A man in the long camel coat he took at the closet" draggable={false} />
        </div>
        <div className={styles.hung}>
          <p className={styles.came} data-gone={turn !== null || undefined}>
            <strong>One came in.</strong> {!example.later && "He saw himself in a coat, took it, and brought this one."}
          </p>
          <ol className={styles.kids} aria-label="Kids in this example, from big to small">
            {example.kids.map((kid, index) => {
              const coat = on.get(kid.card) ?? null;
              const fit = fitOf(kid, coat);
              const fits = fit?.answer === "reaches";
              const ends = coat ? cuffs(coatOf(coat).hung) : null;
              const sleeve = kid.need.sleeveReach / UM_PER_CM;
              const out = fit ? -fit.delta.sleeveReach! / UM_PER_CM : sleeve - SHOULDER.x;
              return (
                <li key={kid.card} className={styles.kid} data-at={index + 1} data-fits={fits || undefined}>
                  <Picture card={kid.card} className={styles.over} />
                  <Mitten side="left" cuff={ends ? ends.left : [-SHOULDER.x, SHOULDER.y]} out={out} free={!ends} stays />
                  <Mitten side="right" cuff={ends ? ends.right : [SHOULDER.x, SHOULDER.y]} out={out} free={!ends} stays />
                  {!coat && <Hanger small />}
                  <p className={styles.fit}>
                    <span className="sr">{coat ? `The ${kid.card} has the ${coatOf(coat).title.toLowerCase()}.` : `The ${kid.card}:`} </span>
                    <strong>{fit ? reachLine(fit, unit) : "No coat"}</strong>
                    {example.later && over && coat && (worn[coat] ?? 0) > 1 && <span>{NTH[worn[coat]!]} kid in this coat</span>}
                  </p>
                </li>
              );
            })}
          </ol>
          <div aria-hidden="true">
            {COATS.filter(({ id }) => place.has(id)).map((coat) => {
              const turnOf = passes.findIndex(({ coat: id }) => id === coat.id);
              const going = turn !== null && turnOf >= 0 && turn > turnOf;
              // The new one is on its hook already, so it hangs there only until its turn comes.
              const loose = turnOf > 0 && landed >= turnOf && !going;
              return (
                // A coat that comes in later is another thing, so it does not slide there from where it was.
                <div key={`${coat.id} ${example.later}`} className={styles.coat} data-at={place.get(coat.id)} data-going={going || undefined} data-loose={loose || undefined} style={{ "--turn": turnOf < 0 ? 0 : all - turnOf } as CSSProperties}>
                  <div className={styles.sway}>
                    <HungCoat hung={{ ...coat.hung, url: asset(coat.hung.url) }} title="" color={coat.color} small eager />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className={styles.do} data-fresh={fresh}>
        <button type="button" className={ui.go} disabled={running} onClick={press}>
          {!over ? "Pass them down" : example.later ? "Start again" : "Let them grow"}
        </button>
        {!example.later && (
          <button type="button" className={ui.plain} disabled={running} onClick={other}>
            {size === MAY_COME.length - 1 ? "Try the big one" : "Try a smaller coat"}
          </button>
        )}
        <button type="button" className={`${ui.plain} ${styles.own}`} onClick={onJoin}>
          Get a coat for a kid
        </button>
      </div>
    </section>
  );
}

function after(got: number, left: number, all: number): string {
  if (left === 0) return `Now all ${all === 5 ? "five" : "four"} kids have one that fits.`;
  return `${WORDS[got]} one that fits now. ${left === 1 ? "One still waits" : `${["", "", "Two", "Three", "Four"][left]} still wait`} for a bigger one.`;
}
