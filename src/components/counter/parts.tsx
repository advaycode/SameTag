"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { rewriteLines, sizeLine } from "@/lib/closet/words";
import { useUnit } from "@/lib/client/unit";
import type { CoatDTO, HungDTO, LengthsDTO, PictureDTO } from "@/lib/shared/contract";

import { CoatPicture } from "../ui/Coat";
import ui from "../ui/ui.module.css";
import styles from "./counter.module.css";
import type { Counter } from "./useCounter";

export type Task = (props: { counter: Counter; param: string | null }) => ReactNode;

/** Every screen after the first one starts at its heading, for whoever cannot see it change. */
let opened = false;

/** What this screen is, as large as it gets. */
export function Title({ children, aside, small }: { children: ReactNode; aside?: ReactNode; small?: true }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (opened) ref.current?.focus({ preventScroll: true });
    opened = true;
  }, []);
  return (
    <div className={styles.head}>
      <h1 ref={ref} tabIndex={-1} className={styles.title} data-small={small && ""}>
        {children}
      </h1>
      {aside}
    </div>
  );
}

/** Something is still missing, and it may be above the screen. Take the reader to the first of it. */
export function toFirstGap(form: HTMLFormElement | null): void {
  // Whoever sends it has typed all of it. Not every phone leaves the box when a button is tapped.
  const { activeElement: here } = document;
  if (here instanceof HTMLElement && form?.contains(here)) here.blur();
  requestAnimationFrame(() => form?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
}

/** What came of it. The button that did it is gone, so the reader is taken here. */
export function Said({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <p ref={ref} tabIndex={-1} className={styles.said}>
      {children}
    </p>
  );
}

/** Some tags ask for something else now. The page knows, but paper does not, until somebody says that it is written. */
export function WriteAgain({ counter: { rewrite, written }, only }: { counter: Pick<Counter, "rewrite" | "written">; only?: string }) {
  const unit = useUnit();
  const coats = only === undefined ? rewrite : rewrite.filter((coat) => coat.id === only);
  const lines = rewriteLines(coats, unit);
  if (lines.length === 0) return null;
  return (
    <div>
      {lines.map((line) => {
        const [which, what] = line.split(": ");
        return (
          <p key={line} className={ui.text}>
            {which}: <span className={styles.whole}>{what}</span>
          </p>
        );
      })}
      <button type="button" className={ui.plain} onClick={() => written(coats)}>
        Written
      </button>
    </div>
  );
}

/** The volunteer, standing at the edge of the page, in front of the same wall. */
export function Figure({ picture, alt = "" }: { picture: PictureDTO; alt?: string }) {
  // The exact file, never through an image service: an AI picture carries its label inside.
  return <img className={styles.figure} src={picture.url} width={picture.width} height={picture.height} alt={alt} />;
}

interface Hanging {
  id: string;
  title: string;
  color: string;
  no?: string | null;
  hung: HungDTO | null;
}

interface RackProps<T extends Hanging> {
  label: string;
  coats: readonly T[];
  onPick: (coat: T) => void;
  chosen?: string | null;
  note?: (coat: T) => string | null;
}

/** Coats to point at. Faster than a number, and nobody has to read. */
export function Rack<T extends Hanging>({ label, coats, onPick, chosen, note }: RackProps<T>) {
  if (coats.length === 0) return null;
  return (
    <div role="group" aria-label={label}>
      <p className={ui.name} aria-hidden>
        {label}
      </p>
      <ul className={styles.rack}>
        {coats.map((coat) => (
          <li key={coat.id}>
            <button type="button" onClick={() => onPick(coat)} aria-pressed={chosen === undefined ? undefined : chosen === coat.id}>
              <CoatPicture hung={coat.hung} title="" color={coat.color} />
              <b>
                {coat.no ? `No.\u00a0${coat.no} ` : ""}
                {coat.title}
              </b>
              {note?.(coat) ? <span>{note(coat)}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One coat, on a line of its own. */
export function CoatLine({ coat, children }: { coat: { hung: HungDTO | null; title: string; color: string; no?: string | null; lengths: LengthsDTO }; children?: ReactNode }) {
  const unit = useUnit();
  return (
    <div className={styles.coat}>
      <CoatPicture hung={coat.hung} title="" color={coat.color} className={styles.thumb} />
      <div>
        <p className={styles.name}>
          {coat.no ? `No.\u00a0${coat.no} ` : ""}
          {coat.title}
        </p>
        <p className={ui.text}>{sizeLine(coat.lengths, unit)}</p>
        {children ? <div className={ui.text}>{children}</div> : null}
      </div>
    </div>
  );
}

export type FrameState = "waiting" | "making" | "done" | "stopped" | "failed";

export interface Frame {
  id: string;
  no: string | null;
  title: string;
  state: FrameState;
  /** The volunteer as they came, or in this coat. */
  picture: PictureDTO;
  alt: string;
  hung: HungDTO | null;
  /** "12 s", "waiting", "no match": in the corner under the number, so no longer than that. On a phone there are 114 pixels for it. */
  said: string | null;
}

/** One photo, as often as there are coats. While one waits, its coat hangs beside them; while it is made, it is held up in front. */
export function Frames({ frames }: { frames: readonly Frame[] }) {
  const n = frames.length;
  const columns = n <= 4 ? Math.max(n, 2) : n <= 8 ? 4 : n <= 18 ? 6 : 8;
  return (
    <ol className={styles.sheet} data-columns={columns}>
      {frames.map((frame) => (
        <OneFrame key={frame.id} frame={frame} />
      ))}
    </ol>
  );
}

/** A new picture takes the place of the last one when all of it has come. Until then it is on its way, and the frame is never empty. */
function OneFrame({ frame }: { frame: Frame }) {
  const { url, width, height } = frame.picture;
  const [first] = useState(url);
  const [here, setHere] = useState({ url, width, height });
  useEffect(() => {
    if (here.url === url) return;
    let gone = false;
    const arrived = () => {
      if (!gone) setHere({ url, width, height });
    };
    const image = new Image();
    image.src = url;
    // Not to be had: then the frame shows that, too.
    void image.decode().then(arrived, arrived);
    return () => {
      gone = true;
    };
  }, [here.url, url, width, height]);
  const coming = frame.state === "done" && here.url !== url;
  return (
    <li data-state={coming ? "making" : frame.state}>
      <img key={here.url} className={styles.body} src={here.url} width={here.width} height={here.height} decoding={here.url === first ? "async" : "sync"} alt={coming ? "" : frame.alt} />
      {frame.hung ? <img className={styles.held} src={frame.hung.url} width={frame.hung.width} height={frame.hung.height} decoding="async" alt="" /> : null}
      <p>
        <b>{frame.no ? `No.\u00a0${frame.no}` : null}</b>
        <span className="sr"> {frame.title}: </span>
        <span>{coming ? "landing" : frame.said}</span>
      </p>
    </li>
  );
}

/** Newest first on the rail, so the first one hung is the last one here. */
export const inHangingOrder = <T extends Pick<CoatDTO, "id">>(coats: readonly T[]) => [...coats].reverse();
