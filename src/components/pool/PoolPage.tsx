"use client";

import { useEffect, useRef, type CSSProperties } from "react";

import type { Where } from "@/lib/client/api";
import { arrived } from "@/lib/client/door";
import { closeHash } from "@/lib/client/hash";
import { gently, keepPlace } from "@/lib/client/place";
import { onWall } from "@/lib/client/wall";

import { Places } from "../ui/Places";
import { PracticeNote } from "../ui/PracticeNote";
import { SayProvider } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { Hooks } from "./Hooks";
import { Join } from "./Join";
import styles from "./pool.module.css";
import { usePool } from "./usePool";
import { Wall } from "./Wall";

/**
 * The coat pool. Families put up a hook for a kid, with a picture over it
 * instead of a name. What gets too small for one goes on to the next, and the
 * closet works out who that is, from two lengths and nothing else.
 */

export interface PoolPageProps {
  where: Where;
  wall: string;
}

export function PoolPage(props: PoolPageProps) {
  return (
    <SayProvider>
      <Door {...props} />
    </SayProvider>
  );
}

/** Whoever pressed something in a hook is still at that hook afterwards, and not at the top of the page. */
const hookOf = (pressed: Element): string | undefined => {
  const hook = pressed.closest<HTMLElement>("[data-hook]")?.dataset.hook;
  return hook && `[data-hook="${hook}"] h2`;
};

function Door({ where, wall }: PoolPageProps) {
  const pool = usePool(where);
  const { behind } = pool;
  const practice = where === "practice";
  // Somebody may be on the way here through the hole in a tag.
  const page = useRef<HTMLElement>(null);
  useEffect(() => arrived(page.current!), []);

  const form = useRef<HTMLDivElement>(null);
  const toForm = () => {
    form.current?.scrollIntoView({ behavior: gently(), block: "start" });
    form.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  };

  return (
    <main ref={page} onClickCapture={({ target }) => keepPlace(hookOf(target as Element))()} className={styles.page} data-view={behind.at === "example" ? "example" : "hooks"} style={{ "--wall": wall, "--on-wall": onWall(wall) } as CSSProperties}>
      <Places where={where} here="pool" className={styles.top} />
      {behind.at === "example" ? (
        <>
          <Wall onJoin={toForm} />
          <div ref={form} className={styles.front}>
            <Join pool={pool} />
            <div className={styles.order}>
              <h2 className={ui.head}>Who comes first?</h2>
              <p className={`${ui.text} ${styles.text}`}>Kids without a coat come first.</p>
              <p className={`${ui.text} ${styles.text}`}>Then as many kids as possible. A long wait counts extra.</p>
              <p className={`${ui.text} ${styles.text}`}>Nobody gives up a coat before there is another one for them.</p>
              <p>{practice ? "Practice: these" : "An example: these"} kids are made up, the man is AI-made, and these coats are our own 3D renders. Who gets which coat is worked out as in a real closet.</p>
            </div>
          </div>
        </>
      ) : behind.at === "hooks" ? (
        <Hooks pool={pool} hooks={behind.hooks} practice={practice} />
      ) : (
        <div className={styles.words}>
          <h1>{behind.at === "looking" ? "One moment." : behind.said === "taken-down" ? "Taken down. Nothing about it is left here." : "No hook hangs under this link."}</h1>
          <Trouble error={pool.unheard} />
          {behind.at === "gone" && (
            <button type="button" className={ui.plain} onClick={closeHash}>
              See how the pool works
            </button>
          )}
          {behind.at === "gone" && practice && <PracticeNote unknown={behind.said === "unknown"} />}
        </div>
      )}
    </main>
  );
}
