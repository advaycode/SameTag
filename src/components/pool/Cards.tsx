import { SHAPES } from "@/lib/closet/cards";
import { CARDS, type Card } from "@/lib/shared/contract";

import ui from "../ui/ui.module.css";
import styles from "./cards.module.css";

/** A square of white card with a picture on it. In the pool that is a kid's name. */
export function Picture({ card, className = "" }: { card: Card; className?: string }) {
  const { fill, line } = SHAPES[card];
  return (
    <svg className={`${styles.picture} ${className}`} viewBox="-16 -16 132 132" aria-hidden="true">
      <path d={fill} fill="currentColor" />
      {line && <path d={line} fill="none" stroke="currentColor" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

interface CardsProps {
  question: string;
  name: string;
  value: Card | null;
  /** Hanging over another hook of theirs. */
  used?: readonly Card[];
  /** They went on without one, and there is none yet. */
  missing?: boolean;
  onChange: (card: Card) => void;
}

/** One of twelve. Real radio buttons underneath, each with the word for its picture. */
export function Cards({ question, name, value, used = [], missing = false, onChange }: CardsProps) {
  return (
    <fieldset>
      <legend className={ui.name}>{question}</legend>
      <div className={styles.cards}>
        {CARDS.map((card) => (
          <label key={card}>
            <input type="radio" className="sr" name={name} value={card} checked={value === card} disabled={used.includes(card)} onChange={() => onChange(card)} />
            <Picture card={card} />
            <span className="sr">{card}</span>
          </label>
        ))}
      </div>
      {missing && value === null && (
        <p className={ui.how}>
          <strong>Pick one first.</strong>
        </p>
      )}
    </fieldset>
  );
}
