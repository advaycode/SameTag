"use client";

import { useEffect, useId, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";

import type { Dimension } from "@/lib/closet/match";
import { HOW_TO_TAPE, LENGTH_NAME, LIMITS, lengthProblem } from "@/lib/closet/words";
import { setUnit, useUnit } from "@/lib/client/unit";
import { UM_PER_CM, formatNumber, parseLength, type Unit } from "@/lib/measure/units";

import styles from "./ui.module.css";
import { useFresh } from "./useFresh";

interface Typed {
  text: string;
  unit: Unit;
}

/** So long without a key, and the number counts as typed. Nobody is corrected in the middle of one. */
const PAUSE_MS = 1000;

export interface Length {
  /** What to show in the box, in the unit that is on now. */
  text: string;
  um: number | null;
  /**
   * The length a page shows something for. On the way from "80" to "58" there
   * is a "5" in the box, and that is no size: until the next one is typed, the
   * page keeps what it said about the last one.
   */
  shown: number | null;
  /** What is wrong with it, once somebody has stopped typing. */
  problem: string | null;
  /** They are through with it, whatever the clock says. */
  done: () => void;
  /** All of this belongs to one box. */
  box: Pick<ComponentProps<"input">, "value" | "onChange" | "onBlur" | "onKeyDown">;
}

function read(text: string, unit: Unit, dimension: Dimension) {
  const parsed = parseLength(text, unit);
  const [least, most] = LIMITS[dimension];
  return { parsed, um: parsed.ok && parsed.um >= least * UM_PER_CM && parsed.um <= most * UM_PER_CM ? parsed.um : null };
}

/** One length in a form. Switching units rewrites the box, never the length. */
export function useLength(dimension: Dimension): Length {
  const unit = useUnit();
  const [typed, setTyped] = useState<Typed>({ text: "", unit: "cm" });
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(() => setTyping(false), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typing, typed]);
  const first = read(typed.text, typed.unit, dimension);
  // What was no length in the unit it was typed in is read in the one that is on now.
  const { um, parsed } = first.um === null ? read(typed.text, unit, dimension) : first;
  const [last, setLast] = useState<number | null>(null);
  const shown = um ?? (typing ? last : null);
  if (shown !== last) setLast(shown);
  const text = typed.unit === unit || first.um === null ? typed.text : formatNumber(first.um, unit, 1);
  const done = () => setTyping(false);
  return {
    text,
    um,
    shown,
    problem: um !== null || typing ? null : lengthProblem(parsed.ok ? "out-of-range" : parsed.reason, unit, dimension),
    done,
    box: {
      value: text,
      onChange: (event) => {
        setTyped({ text: event.target.value, unit });
        setTyping(true);
      },
      onBlur: done,
      onKeyDown: ({ key }) => {
        if (key === "Enter") done();
      },
    },
  };
}

export const isEmpty = (length: Length) => length.text.trim() === "";

/** How wide this is in the big letters of a box, in the size of those letters. */
const emsOf = (text: string) => [...text].reduce((sum, sign) => sum + (/\d/.test(sign) ? 0.71 : /[¼-¾⅛-⅞]/.test(sign) ? 1.01 : 0.37), 0);

/** For boxes that belong together: the widest number in them. "24 13/16" gets smaller letters than "62", and nothing is ever cut off. */
export const widest = (lengths: readonly Length[]) => ({ "--ems": Math.max(1, ...lengths.map(({ text }) => emsOf(text))).toFixed(2) }) as CSSProperties;

interface LengthsProps {
  fields: ReadonlyArray<readonly [Dimension, Length]>;
  /** Say what is wrong with a box, also with an empty one. */
  strict?: boolean;
  /** Nothing typed is fine: the page then says "not measured yet", and never guesses. */
  optional?: boolean;
  /** More boxes come after these. A phone writes that on its keyboard. */
  more?: boolean;
  /** Anything that goes in front, in the same row. */
  children?: ReactNode;
}

/** The numbers from the tape, side by side, and one line on how to lay it. */
export function Lengths({ fields, strict = false, optional = false, more = false, children }: LengthsProps) {
  const unit = useUnit();
  const id = useId();
  return (
    <div className={styles.field}>
      <div className={styles.row} style={widest(fields.map(([, value]) => value))}>
        {children}
        {fields.map(([dimension, value], index) => {
          const wrong = strict && !(optional && isEmpty(value)) ? value.problem : null;
          const here = `${id}-${dimension}`;
          return (
            <div key={dimension}>
              <label className={styles.name} htmlFor={here}>
                {LENGTH_NAME[dimension]} <span className={styles.aside}>{unit}</span>
              </label>
              <input
                id={here}
                className={styles.big}
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint={more || index < fields.length - 1 ? "next" : "done"}
                size={4}
                maxLength={8}
                {...value.box}
                aria-invalid={wrong ? true : undefined}
                aria-describedby={`${here}-wrong ${id}-how`}
              />
              <p id={`${here}-wrong`} className={styles.how}>
                {wrong ? <strong>{wrong}</strong> : null}
              </p>
            </div>
          );
        })}
      </div>
      <div id={`${id}-how`} className={styles.how}>
        {fields.map(([dimension]) => (
          <p key={dimension}>
            <strong>{LENGTH_NAME[dimension]}:</strong> {HOW_TO_TAPE[dimension]}
          </p>
        ))}
        {optional ? <p>Not taped yet? Leave it empty.</p> : null}
      </div>
      <UnitSwitch />
    </div>
  );
}

export function UnitSwitch() {
  const unit = useUnit();
  const other: Unit = unit === "cm" ? "in" : "cm";
  return (
    <span data-fresh={useFresh(unit)}>
      <button type="button" className={styles.inline} onClick={() => setUnit(other)}>
        Use {other === "cm" ? "centimeters" : "inches"}
      </button>
    </span>
  );
}
