"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import { TAPE_LINE, bringLine, day } from "@/lib/closet/words";
import { createApi, explain, unanswered, type Where } from "@/lib/client/api";
import { useUnit } from "@/lib/client/unit";
import { keepPlace } from "@/lib/client/place";
import { forgetRail } from "@/lib/client/rail";
import { onWall } from "@/lib/client/wall";
import type { TagDTO } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";
import { tagLines } from "@/lib/tag/shape";

import { HungCoat, Rail } from "../things/Hung";
import { Tag } from "../things/Tag";
import { KeepLink } from "../ui/KeepLink";
import { Pickup } from "../ui/Pickup";
import { Places } from "../ui/Places";
import { PracticeNote } from "../ui/PracticeNote";
import { SayProvider, useSay } from "../ui/Say";
import { Step } from "../ui/Step";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./half.module.css";

/**
 * Behind the private link on a grown-up's half of a tag. The only news it
 * ever has is what became of the other half. No dates, no names, no sizes.
 */

const LOOK_AGAIN_MS = 15_000;

interface HalfPageProps {
  where: Where;
  wall: string;
  tagKey: string;
  data: TagDTO | null;
}

export function HalfPage(props: HalfPageProps) {
  return (
    <SayProvider>
      <Half {...props} />
    </SayProvider>
  );
}

const HEADS: Record<TagDTO["other"], string> = {
  closet: "The other half is still at the closet.",
  "small-coat": "The other half hangs on a small coat now.",
  home: "The other half went home. It fit.",
};

export function headOf(tag: TagDTO | null): string {
  if (!tag) return "Nothing is being kept under this link.";
  if (tag.other !== "closet") return HEADS[tag.other];
  if (tag.status === "aside") return tag.until ? `Kept for you until ${day(tag.until, { time: true })}.` : "Kept for you.";
  // Nobody asked for a small coat, so there is nothing to wait for.
  return tag.ask ? HEADS.closet : "It is yours. Wear it.";
}

/** The hour is the reader's own. The server does not know it, so its page comes without one. */
const never = () => () => undefined;
const useHere = () => useSyncExternalStore(never, () => true, () => false);

function Half({ where, wall, tagKey, data }: HalfPageProps) {
  const api = useMemo(() => createApi(where), [where]);
  const [tag, setTag] = useState(data);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const unit = useUnit();
  const say = useSay();
  const home = where === "practice" ? "/practice" : "/";

  /** true: nothing is kept under this link any more. */
  const look = useCallback(async (): Promise<boolean> => {
    try {
      setTag(await api.tag(tagKey));
    } catch (cause) {
      if (explain(cause).code === "TAG_UNKNOWN") {
        setTag(null);
        return true;
      }
      /* Anything else passes. What is on the screen was true a moment ago. */
    }
    return false;
  }, [api, tagKey]);

  // The rail they came from still says that it is kept for them.
  useEffect(() => {
    if (tag === null) forgetRail(where);
  }, [tag, where]);

  const done = tag === null || (tag.other === "home" && tag.status === "taken");
  useEffect(() => {
    if (done) return;
    const again = () => {
      if (document.visibilityState === "visible") void look();
    };
    // Back shows a page as it was the last time. A lot may have happened to the coat since.
    const now = setTimeout(again, 0);
    const timer = setInterval(again, LOOK_AGAIN_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(now);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [done, look]);

  const here = useHere();
  const head = gone ? "Back on the rail." : headOf(tag && !here ? { ...tag, until: null } : tag);
  const fresh = useFresh(`${tag?.status} ${tag?.other}`);
  const before = useRef(head);
  useEffect(() => {
    if (before.current !== head) say(head);
    before.current = head;
  }, [head, say]);

  const letGo = async () => {
    const back = keepPlace();
    setBusy(true);
    setError(null);
    try {
      await api.letGo(tagKey);
      setGone(true);
      setTag(null);
    } catch (cause) {
      const problem = explain(cause);
      // It has left meanwhile. The page as it is now says so better.
      if (problem.code === "TAG_UNKNOWN") await look();
      else setError(problem);
      // It may have worked, and only the answer got lost.
      if (unanswered(cause)) void look().then((left) => setGone(left));
    } finally {
      setBusy(false);
      back();
    }
  };

  return (
    <main className={styles.page} style={{ "--wall": wall, "--on-wall": onWall(wall) } as CSSProperties} data-empty={tag ? undefined : ""} data-fresh={fresh}>
      <Places where={where} here="coats" inside className={styles.top} />
      {tag && <Rail className={styles.rail} />}
      {tag && (
        <div className={styles.things}>
          <div className={styles.coat}>
            <HungCoat hung={tag.hung} title={tag.title} color={tag.color} eager />
            <div className={styles.half}>
              <span className={styles.yarn} aria-hidden="true" />
              <Tag no={tag.no} ask={tag.printed} half="lower" label={`Your half of tag number ${tag.no}. ${tagLines(tag.printed).join(" ")}`} />
            </div>
          </div>
        </div>
      )}
      <div className={styles.words}>
        {/* The last of the four, for as long as somebody can still bring one. */}
        {tag?.other === "closet" && tag.ask && <Step no={4}>Bring a small one, if you have one.</Step>}
        <h1>{head}</h1>
        {tag && <Next tag={here ? tag : { ...tag, until: null }} bring={bringLine(tag, unit)} />}
        {tag?.other === "closet" && tag.ask && <p className={ui.how}>{TAPE_LINE}</p>}
        {tag?.status === "aside" && <Pickup practice={where === "practice"} place={tag.pickup} />}
        {tag && hasNews(tag) && <KeepLink practice={where === "practice"} />}
        <Trouble error={tag ? error : null} />
        <p className={styles.ways}>
          {tag?.status === "aside" && (
            <button type="button" className={ui.plain} disabled={busy} onClick={() => void letGo()}>
              {/* Next to news about the small coat it has to say which one is meant. */}
              {tag.other === "closet" ? "Change my mind" : "Let the big coat go"}
            </button>
          )}
          <Link className={ui.plain} href={home}>
            Back to the coats
          </Link>
        </p>
        {where === "practice" && <PracticeNote unknown={!tag && !gone} task={!tag || tag.other === "home" ? null : tag.other === "closet" ? `small/${tag.no}` : "collect"} />}
      </div>
    </main>
  );
}

/** There is something to come back for: the coat itself, or what becomes of the other half, and of that small coat after its first kid. */
const hasNews = ({ status, other, ask, moved }: TagDTO) => status === "aside" || other === "small-coat" || (other === "closet" && ask !== null) || moved > 0;

function Next({ tag, bring }: { tag: TagDTO; bring: string }): ReactNode {
  if (tag.status === "aside") {
    return (
      <p className={ui.text}>
        {/* The headline says until when, for as long as it has no better news. */}
        When you pick it up, say {tag.no}. {tag.other === "closet" ? bring : tag.until ? `Your coat is kept until ${day(tag.until, { time: true })}.` : null}
      </p>
    );
  }
  // The old coat of that kid went on to a smaller one, and so on. Only how many: never who, and never when.
  if (tag.other === "home") {
    return <p className={ui.text}>{tag.moved > 1 ? `Because of that small coat, ${tag.moved} kids got one that fits.` : "When it gets too small, it can go to a smaller kid. Open this page again some day: it says how many kids got one."}</p>;
  }
  if (tag.other === "small-coat") return <p className={ui.text}>This page will say when it has gone home with a child.</p>;
  return tag.ask ? <p className={ui.text}>If you find a small coat after all, bring it any day. Say {tag.no}.</p> : null;
}
