"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

import { nearly, type Need } from "@/lib/closet/match";
import { LENGTH_NAME, count, day, reachLine, sizeLine } from "@/lib/closet/words";
import type { Where } from "@/lib/client/api";
import { arrived } from "@/lib/client/door";
import { closeHash, leaveHash } from "@/lib/client/hash";
import { gently, keepPlace, onward, toGap } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";
import { onWall } from "@/lib/client/wall";
import { formatLength, UM_PER_CM, type Unit } from "@/lib/measure/units";
import type { Card, FamilyDTO, SmallCoatDTO, SmallResponse } from "@/lib/shared/contract";

import { Cards } from "../pool/Cards";
import { EmptyFor, HungCoat, MITTEN_LENGTH, Mitten, Rail, cuffs, extent } from "../things/Hung";
import { UnitSwitch, isEmpty, useLength, widest, type Length } from "../ui/Length";
import { KeepLink } from "../ui/KeepLink";
import { Pair } from "../ui/Pair";
import { Pickup } from "../ui/Pickup";
import { Places } from "../ui/Places";
import { PracticeNote } from "../ui/PracticeNote";
import { SayProvider, useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./small.module.css";
import { inOrder, useSettled, useSmall, type OnRail, type Small } from "./useSmall";

/**
 * The children's side of the closet: a separate door. No price, no camera,
 * nothing about who gave, and nobody is asked for more than two numbers.
 */

interface SmallPageProps {
  where: Where;
  wall: string;
  data: SmallResponse;
}

export function SmallPage(props: SmallPageProps) {
  return (
    <SayProvider>
      <Door {...props} />
    </SayProvider>
  );
}

function Door({ where, wall, data }: SmallPageProps) {
  const small = useSmall(where, data);
  const { behind } = small;
  // Somebody may be on the way here through the hole in a tag.
  const page = useRef<HTMLElement>(null);
  useEffect(() => arrived(page.current!), []);
  return (
    <main ref={page} onClickCapture={() => keepPlace()()} className={styles.page} data-view={behind.at === "rail" ? "rail" : "family"} style={{ "--wall": wall, "--on-wall": onWall(wall) } as CSSProperties}>
      <Places where={where} here="kids" className={styles.top} />
      {behind.at === "rail" ? (
        <OnTheRail small={small} />
      ) : behind.at === "family" ? (
        <Family small={small} family={behind.family} link={behind.link} />
      ) : (
        <div className={styles.words}>
          <h1>{behind.at === "looking" ? "One moment." : behind.said === "taken-down" ? "Taken down. Nothing about it is left here." : "Nothing is waiting under this link."}</h1>
          <Trouble error={small.error} />
          {behind.at === "gone" && (
            <button type="button" className={ui.plain} onClick={closeHash}>
              See the coats
            </button>
          )}
          {behind.at === "gone" && small.small.practice && <PracticeNote unknown={behind.said === "unknown"} />}
        </div>
      )}
    </main>
  );
}

/* -------------------------------- the rail ------------------------------- */

/** Nobody has asked for anything yet. "We will look for this one" is for after that. */
const NOT_TODAY = "Not today. Shall we look for it?";

/** A coat today may be better than one that fits some day. Whoever has the child in front of them knows that, and we don’t. */
function nearLine(near: readonly OnRail[], unit: Unit): string {
  const [first] = near;
  if (near.length !== 1 || !first?.reach) return `${count(near.length, "coat")} are a little too small. You can still keep one.`;
  const line = reachLine(first.reach, unit);
  return `The ${first.coat.title} is ${line.charAt(0).toLowerCase()}${line.slice(1)}. You can still keep it.`;
}

function OnTheRail({ small }: { small: Small }) {
  const { coats, practice } = small.small;
  const [sleeve, width] = [useLength("sleeveReach"), useLength("flatWidth")];
  const child: Need | null = sleeve.shown !== null && width.shown !== null ? { sleeveReach: sleeve.shown, flatWidth: width.shown } : null;
  /** With what is in the boxes. In the middle of the next number the page still shows the last one, and nobody asks for that. */
  const ask = (coat: string | null, show: boolean) => {
    if (sleeve.um !== null && width.um !== null) return void small.ask({ sleeveReach: sleeve.um, flatWidth: width.um }, coat, show);
    sleeve.done();
    width.done();
  };
  const hanging = inOrder(coats, child);
  const fit = hanging.filter(({ reach }) => reach?.answer === "reaches").length;
  const none = child !== null && fit === 0;
  const near = none ? hanging.filter(({ reach }) => reach !== null && nearly(reach)) : [];
  const unit = useUnit();

  const say = useSay();
  const missed = near.length > 0 ? `${NOT_TODAY} ${nearLine(near, unit)}` : NOT_TODAY;
  const news = useSettled(child ? (fit > 0 ? `${count(fit, "coat")} ${fit === 1 ? "fits" : "fit"}.` : missed) : "");
  useEffect(() => {
    if (news) say(news);
  }, [news, say]);

  // What fits hangs at the front, so look there.
  const rail = useRef<HTMLUListElement>(null);
  const front = child ? hanging[0]?.coat.id : null;
  useEffect(() => {
    if (front) rail.current?.scrollTo({ left: 0, behavior: gently() });
  }, [front]);

  // Everything on the rail has to fit the screen at one scale, so the page needs to know how much that is.
  const sizes = coats.map(extent);
  const tall = Math.max(50, ...sizes.map(({ down }) => down));
  const measures = { "--tall": tall.toFixed(1), "--all": (sizes.reduce((sum, { left, right }) => sum + left + right + GAP, 0) || 80).toFixed(1) };
  return (
    <>
      <h1 className={styles.head} data-none={none || undefined}>
        {none ? NOT_TODAY : "Kids’ coats are free, always."}
      </h1>
      <form className={styles.sizes} style={widest([sleeve, width])} onInput={small.clear} onSubmit={(event) => event.preventDefault()} onKeyDown={onward}>
        <div className={styles.how}>
          <p>Measure a hoodie or a jacket that fits them now.</p>
          <UnitSwitch />
        </div>
        <Size dimension="sleeveReach" length={sleeve} how="Middle of the back of the neck to the cuff." />
        <Size dimension="flatWidth" length={width} how="Zipped up and flat, armpit to armpit." />
      </form>
      {none && (
        <div className={styles.none}>
          {near.length > 0 && <p className={ui.text}>{nearLine(near, unit)}</p>}
          <Choices busy={small.busy} onChoose={(show) => ask(null, show)} />
          <Trouble error={small.error} />
        </div>
      )}
      <div className={styles.hanging} style={measures as CSSProperties}>
        <Rail className={styles.rail} />
        {coats.length === 0 ? (
          <p className={styles.bare}>No small coat is here today. Leave a size and we will look for it.</p>
        ) : (
          <ul ref={rail} className={styles.coats} aria-label="Children’s coats">
            {hanging.map((one, index) => (
              <SmallCoat key={one.coat.id} {...one} near={near.includes(one)} tall={tall} eager={index < FIRST_SCREEN} busy={small.busy} keep={child ? () => ask(one.coat.id, false) : null} />
            ))}
          </ul>
        )}
      </div>
      <div className={styles.after} data-none={none || undefined}>
        <Trouble error={none ? null : small.error} />
        {practice && <p>Practice: these coats are our own 3D renders. There is nothing to pick up.</p>}
      </div>
    </>
  );
}

/** Both keep the same place in line. What each of them does stands under it. */
function Choices({ busy, onChoose }: { busy: boolean; onChoose: (show: boolean) => void }) {
  const id = useId();
  return (
    <div className={styles.choices} role="group" aria-label="How should we look for it?" data-fresh={useFresh("")}>
      <button type="button" className={ui.go} disabled={busy} aria-describedby={`${id}-tag`} onClick={() => onChoose(true)}>
        Yes, put the size on a tag
      </button>
      <p id={`${id}-tag`}>The next free tag of a grown-up’s coat asks for this sleeve length. No name, no age, no photo.</p>
      <button type="button" className={ui.go} disabled={busy} aria-describedby={`${id}-off`} onClick={() => onChoose(false)}>
        Yes, but not on a tag
      </button>
      <p id={`${id}-off`}>Only the volunteers see it. Your place in line is the same.</p>
    </div>
  );
}

function Size({ dimension, length, how }: { dimension: "sleeveReach" | "flatWidth"; length: Length; how: string }) {
  const unit = useUnit();
  const id = useId();
  const wrong = isEmpty(length) ? null : length.problem;
  return (
    <div className={styles.size}>
      <label htmlFor={id}>{LENGTH_NAME[dimension]}</label>{" "}
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint={dimension === "sleeveReach" ? "next" : "done"}
        size={5}
        maxLength={8}
        {...length.box}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={`${id}-how`}
      />{" "}
      <span>{unit}</span>
      <p id={`${id}-how`}>{wrong ? <strong>{wrong}</strong> : how}</p>
    </div>
  );
}

/** At rest a little yarn shows, so the mittens read as mittens. */
const AT_REST = 2;
/** Centimetres of rail between two coats. The same number is in the stylesheet. */
const GAP = 9;
/** Centimetres kept free below the longest coat, a little less than in the stylesheet. The words are under that. */
const FREE = 20;
/** No screen shows more of them before somebody slides. The others load when they are needed. */
const FIRST_SCREEN = 8;

function SmallCoat({ coat, reach, near, keep, busy, eager, tall }: OnRail & { near: boolean; keep: (() => void) | null; busy: boolean; eager: boolean; tall: number }) {
  const unit = useUnit();
  const { left, right, down } = extent(coat);
  // How much longer the arm is than the sleeve: exactly that much bare yarn.
  const out = reach?.delta.sleeveReach == null ? AT_REST : -reach.delta.sleeveReach / UM_PER_CM;
  const ends = coat.hung ? cuffs(coat.hung) : null;
  const fits = reach?.answer === "reaches";
  return (
    <li className={styles.coat} data-answer={reach?.answer} style={{ "--left": left.toFixed(1), "--right": right.toFixed(1), "--down": down.toFixed(1) } as CSSProperties}>
      <div className={styles.at}>
        <HungCoat hung={coat.hung} lengths={coat.lengths} title={coat.title} color={coat.color} small eager={eager}>
          {ends && (
            <>
              <Mitten side="left" cuff={ends.left} out={out} most={tall + FREE - MITTEN_LENGTH - ends.left[1]} />
              <Mitten side="right" cuff={ends.right} out={out} most={tall + FREE - MITTEN_LENGTH - ends.right[1]} />
            </>
          )}
        </HungCoat>
      </div>
      <div className={styles.label}>
        {reach && <p className={styles.called}>{coat.title}</p>}
        <p className={styles.answer}>{reach ? reachLine(reach, unit) : coat.title}</p>
        <p>{sizeLine(coat.lengths, unit)}</p>
        {fits && keep && (
          <button type="button" className={ui.go} disabled={busy} onClick={keep} aria-label={`Keep the ${coat.title} for us`}>
            Keep it for us
          </button>
        )}
        {near && keep && (
          <button type="button" className={`${ui.plain} ${styles.anyway}`} disabled={busy} onClick={keep} aria-label={`Keep the ${coat.title} anyway`}>
            Keep it anyway
          </button>
        )}
      </div>
    </li>
  );
}

/* ------------------------------ a private link ---------------------------- */

const spoken = (code: string) => code.replace(/-/g, " ");

function Family({ small, family, link }: { small: Small; family: FamilyDTO; link: string }) {
  const unit = useUnit();
  const [sure, setSure] = useState(false);
  // It hangs in the coat pool by now. That page knows all about it, and this one only its size.
  const router = useRouter();
  const pool = small.small.practice ? "/practice/pool" : "/pool";
  useEffect(() => {
    if (family.pool) router.replace(`${pool}#k=${link}`);
  }, [family.pool, pool, link, router]);
  const { status, coat, code, until, show } = family;
  const size = `Sleeve ${formatLength(family.sleeveReach, unit)}, width ${formatLength(family.flatWidth, unit)}.`;

  const say = useSay();
  const before = useRef(status);
  useEffect(() => {
    if (before.current !== status) say(HEAD[status]);
    before.current = status;
  }, [status, say]);

  return (
    <div className={styles.family} data-fresh={useFresh(`${status} ${show}`)}>
      <Rail className={styles.rail} />
      {status !== "filled" && <Kept coat={coat} reachCm={family.sleeveReach / UM_PER_CM} />}
      <div className={styles.words}>
        <h1>{HEAD[status]}</h1>
        {status !== "filled" && (
          <p className={ui.text}>
            {status === "ready" ? "Say this at the counter:" : "Open this page again to see if it has come. Then say this at the counter:"} <strong aria-label={spoken(code)}>{code}</strong>
          </p>
        )}
        {status === "ready" && until && <p className={ui.text}>It is kept for you until {day(until, { time: true })}.</p>}
        {status === "ready" && <Pickup practice={small.small.practice} place={family.pickup} />}
        {(status === "asked" || status === "waiting") && (
          <p className={ui.text}>
            {size} {show ? (status === "asked" ? "A volunteer puts the sleeve length on a tag, with no name." : "The sleeve length goes on the next free tag, with no name.") : "It is on no tag. Only the volunteers see it."}
          </p>
        )}
        <Trouble error={small.error} />
        {status === "filled" && <NextOne small={small} />}
        {status !== "filled" && <KeepLink practice={small.small.practice}>We have no name and no number to call.</KeepLink>}
        {(status === "asked" || status === "waiting") && (
          <button type="button" className={ui.plain} disabled={small.busy} onClick={() => void small.act(show ? "keep-private" : "show")}>
            {show ? "Keep the size off the tags" : "Put the size on a tag"}
          </button>
        )}
        {status !== "filled" &&
          (sure ? (
            <Pair label={status === "ready" ? "Put the coat back?" : "Stop looking?"}>
              <button type="button" className={ui.go} disabled={small.busy} onClick={() => void small.act("take-down")}>
                {status === "ready" ? "Yes, put it back" : "Yes, stop looking"}
              </button>
              <button type="button" className={ui.go} onClick={() => setSure(false)}>
                No, keep it
              </button>
            </Pair>
          ) : (
            <button type="button" className={ui.plain} onClick={() => setSure(true)}>
              {status === "ready" ? "We don’t need it anymore" : "Stop looking"}
            </button>
          ))}
        <button type="button" className={ui.plain} onClick={leaveHash}>
          See the coats
        </button>
        {small.small.practice && <PracticeNote task={status === "filled" ? null : status === "ready" ? `collect/${code}` : status === "asked" ? "sizes" : "small"} />}
      </div>
    </div>
  );
}

/** They have what they came for. Once it gets too small, the same kid needs the next one, and a smaller kid needs this one. */
function NextOne({ small }: { small: Small }) {
  const [card, setCard] = useState<Card | null>(null);
  const [tried, setTried] = useState(false);
  const pictures = useRef<HTMLDivElement>(null);
  const put = () => {
    setTried(true);
    if (card === null) return toGap(pictures.current, "input");
    void small.act("keep-hook", card);
  };
  return (
    <>
      <p className={ui.text}>When it gets too small, we look for a bigger one, and this one can go to a smaller kid.</p>
      <div ref={pictures}>
        <Cards question="Want a hook for the next one? Pick a picture." name="next-card" value={card} missing={tried} onChange={setCard} />
      </div>
      <button type="button" className={ui.go} disabled={small.busy} onClick={put}>
        Put up the hook
      </button>
    </>
  );
}

const HEAD: Record<FamilyDTO["status"], string> = {
  asked: "We will look for this one.",
  waiting: "We are looking for this one.",
  ready: "A coat is here for you.",
  filled: "This one is taken care of.",
};

/** Their coat, or the hanger that waits for it. */
function Kept({ coat, reachCm }: { coat: SmallCoatDTO | null; reachCm: number }) {
  if (!coat) {
    return (
      <div className={styles.kept} style={{ "--tall": reachCm + 12 } as CSSProperties} role="img" aria-label="An empty hanger, with a pair of mittens as far out as this child’s arms reach">
        <div className={styles.at}>
          <EmptyFor reachCm={reachCm} />
        </div>
      </div>
    );
  }
  const ends = coat.hung ? cuffs(coat.hung) : null;
  // With room to grow a mitten is still partly in the sleeve, as it is on the rail.
  const sleeve = coat.lengths.sleeveReach;
  const out = sleeve === null ? AT_REST : reachCm - sleeve / UM_PER_CM;
  return (
    <div className={styles.kept} style={{ "--tall": extent(coat).down } as CSSProperties}>
      <div className={styles.at}>
        <HungCoat hung={coat.hung} lengths={coat.lengths} title={coat.title} color={coat.color} small eager>
          {ends && (
            <>
              <Mitten side="left" cuff={ends.left} out={out} />
              <Mitten side="right" cuff={ends.right} out={out} />
            </>
          )}
        </HungCoat>
      </div>
    </div>
  );
}
