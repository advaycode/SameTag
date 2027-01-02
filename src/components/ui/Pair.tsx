import type { ReactNode } from "react";

import styles from "./ui.module.css";
import { useFresh } from "./useFresh";

/** Two answers of exactly the same size, because neither is the right one. With a label it is a question, and the keyboard can be taken to it. */
export function Pair({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className={styles.pair} role={label ? "group" : undefined} aria-label={label} tabIndex={label ? -1 : undefined} data-fresh={useFresh("")}>
      {children}
    </div>
  );
}

interface ChoiceProps<T> {
  question: string;
  name: string;
  value: T | null;
  options: ReadonlyArray<{ value: T; text: string }>;
  /** What the answer is for, if that is not plain. */
  how?: string;
  onChange: (value: T) => void;
}

/** A question with a few answers, side by side. Real radio buttons underneath. */
export function Choice<T extends string>({ question, name, value, options, how, onChange }: ChoiceProps<T>) {
  return (
    <fieldset className={styles.choice} aria-describedby={how && `${name}-how`}>
      <legend className={styles.name}>{question}</legend>
      <div className={styles.options}>
        {options.map((option) => (
          <label key={option.value}>
            <input type="radio" className="sr" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.text}</span>
          </label>
        ))}
      </div>
      {how && (
        <p id={`${name}-how`} className={styles.how}>
          {how}
        </p>
      )}
    </fieldset>
  );
}
