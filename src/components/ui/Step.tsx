import type { ReactNode } from "react";

import styles from "./step.module.css";

/**
 * The whole swap in four steps. The first screen says all of them, every
 * screen after it says which one somebody is at, and the film counts them the
 * same way.
 */
export const STEPS = [
  { what: "Pick a coat.", more: "They are all free." },
  { what: "See it on you.", more: "AI puts it on a photo of you." },
  { what: "Take it.", more: "It’s yours to keep." },
  { what: "Bring a small one", more: "for a kid, if you have one." },
] as const;

export type StepNo = 1 | 2 | 3 | 4;

/** Its number, on a small paper tag. */
export function StepNumber({ no }: { no: StepNo }) {
  return <span className={styles.no}>{no}</span>;
}

interface StepProps {
  no: StepNo;
  className?: string;
  /** Other words than its own. */
  children?: ReactNode;
  /** How far somebody is in it. */
  after?: ReactNode;
}

/** Which step this screen is. */
export function Step({ no, className = "", children, after }: StepProps) {
  return (
    <p className={`${styles.step} ${className}`}>
      <span className="sr">Step </span>
      <StepNumber no={no} />
      <span>
        {children ?? STEPS[no - 1]!.what}
        {after && <span className={styles.after}> {after}</span>}
      </span>
    </p>
  );
}

/** All four, on one piece of yarn. */
export function Steps() {
  return (
    <ol className={styles.steps}>
      {STEPS.map(({ what, more }, i) => (
        <li key={what}>
          {/* The list counts by itself for whoever hears it. */}
          <span aria-hidden="true">
            <StepNumber no={(i + 1) as StepNo} />
          </span>
          <span>
            <strong>{what}</strong> {more}
          </span>
        </li>
      ))}
    </ol>
  );
}
