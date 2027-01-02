"use client";

import { useState } from "react";

import { movesLine } from "@/lib/closet/words";
import { onward } from "@/lib/client/place";
import type { CounterDone, SmallCoatDTO } from "@/lib/shared/contract";

import { isEmpty, Lengths, useLength } from "../ui/Length";
import { Pair } from "../ui/Pair";
import { PhotoField, usePhoto } from "../ui/Photo";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { CoatLine, Rack, Said, Title, WriteAgain, toFirstGap, type Task } from "./parts";
import type { Counter } from "./useCounter";

/**
 * Old coats of kids who have a better one now. At the counter somebody only
 * says whether it is back. It goes into a basket, and nobody looks it over
 * while its family stands there. That is a job for a quiet hour.
 */

/** One that did not come from here has no name yet. */
export const named = (coat: SmallCoatDTO): SmallCoatDTO => (coat.title ? coat : { ...coat, title: "A coat from home" });

/** What has become of the old one. */
type Old = "basket" | "later" | "theirs";

const SAID: Record<Old, string> = {
  basket: "Put the old one in the basket. Check it later, not in front of them.",
  later: "They can bring the old one any day. Then it is a small coat that came in.",
  theirs: "That is fine. The old one stays with them.",
};

interface LeftOldProps {
  counter: Counter;
  /** As they said it. */
  code: string;
  coat: SmallCoatDTO;
  onSettled: () => void;
}

/** Right after a better one fits. */
export function LeftOld({ counter: { send, busy, error }, code, coat, onSettled }: LeftOldProps) {
  const [old, setOld] = useState<Old | null>(null);
  const is = (what: Old) => {
    setOld(what);
    onSettled();
  };
  if (old) return <Said>{SAID[old]}</Said>;
  return (
    <div className={ui.form}>
      <p className={ui.name}>Did they leave the old one?</p>
      <Trouble error={error} />
      <Pair label="Did they leave the old one?">
        <button type="button" className={ui.go} disabled={busy} onClick={() => void send((api) => api.act({ act: "old-back", code, id: coat.id })).then((said) => said && is("basket"))}>
          Yes
        </button>
        <button type="button" className={ui.go} disabled={busy} onClick={() => is("later")}>
          Another day
        </button>
      </Pair>
      <button type="button" className={ui.plain} disabled={busy} onClick={() => void send((api) => api.act({ act: "old-stays", code })).then((said) => said && is("theirs"))}>
        No, they keep it
      </button>
    </div>
  );
}

interface TheSameProps {
  counter: Counter;
  /** One that went home from here, and who had it. */
  coat: SmallCoatDTO & { code: string };
  onYes: () => void;
  onNo: () => void;
}

/** A coat comes over the counter, and it may be one that went home from here. */
export function TheSame({ counter: { send, busy, error }, coat, onYes, onNo }: TheSameProps) {
  return (
    <div className={ui.form}>
      <CoatLine coat={coat}>It was with {coat.code}.</CoatLine>
      <Trouble error={error} />
      <Pair label="Is it this one?">
        <button type="button" className={ui.go} disabled={busy} onClick={() => void send((api) => api.act({ act: "old-back", code: coat.code, id: coat.id })).then((said) => said && onYes())}>
          It is this one
        </button>
        <button type="button" className={ui.go} onClick={onNo}>
          Another coat
        </button>
      </Pair>
    </div>
  );
}

const LOOK = ["The zipper works.", "No cord in the hood or the neck.", "No name inside.", "Clean, and the pockets are empty."];

type Wearable = Extract<CounterDone["said"], { kind: "wearable" }>;

export const CheckOld: Task = ({ counter }) => {
  const { state, send, busy, error, clear } = counter;
  const basket = state.basket.map(named);
  const [picked, setPicked] = useState<string | null>(null);
  /** This one is fine, but nobody has taped it: it is not from here. */
  const [tape, setTape] = useState<string | null>(null);
  const [done, setDone] = useState<Wearable | { kind: "gone"; title: string } | null>(null);
  const title = <Title>Check old coats</Title>;
  const coat = basket.find((one) => one.id === (tape ?? picked)) ?? (basket.length === 1 ? basket[0]! : null);
  const ready = (said: CounterDone["said"] | null) => {
    if (said?.kind !== "wearable") return;
    setDone(said);
    setPicked(null);
    setTape(null);
  };

  if (done) {
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>{done.kind === "gone" ? `${done.title} is out of the basket.` : done.code ? `It fits ${done.code}. Keep it behind the counter.` : `Hang ${done.title} on the rail for kids.`}</Said>
          {done.kind === "wearable" && done.code ? (
            <p className={ui.text}>
              Pin a note with that code to it. {movesLine(done.moves)}
            </p>
          ) : null}
          <WriteAgain counter={counter} />
          <Pair>
            <a className={ui.go} href="#">
              Done
            </a>
            {basket.length > 0 ? (
              <button type="button" className={ui.go} onClick={() => setDone(null)}>
                The next one
              </button>
            ) : null}
          </Pair>
        </div>
      </>
    );
  }
  if (!coat) {
    return (
      <>
        {title}
        <div className={ui.form}>
          {basket.length === 0 ? <p className={ui.text}>The basket is empty. When a kid gets a bigger coat, their old one comes here.</p> : <Rack label="In the basket" coats={basket} onPick={(one) => setPicked(one.id)} />}
        </div>
      </>
    );
  }
  const known = state.basket.find((one) => one.id === coat.id)!.title !== "";
  return (
    <>
      {title}
      <div className={ui.form}>
        {/* Its lengths were taped when it came the first time. */}
        {known ? <CoatLine coat={coat} /> : <p className={ui.text}>A coat that somebody had before. Nobody has measured it yet.</p>}
        {tape === coat.id ? (
          <Tape counter={counter} id={coat.id} onDone={ready} />
        ) : (
          <>
            <div>
              <p className={ui.name}>Are all four true?</p>
              <ul className={ui.text}>
                {LOOK.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
            <Trouble error={error} />
            <Pair label="Is it fit to wear?">
              <button type="button" className={ui.go} disabled={busy} onClick={() => (known ? void send((api) => api.act({ act: "wearable", id: coat.id })).then(ready) : setTape(coat.id))}>
                It is fine
              </button>
              <button
                type="button"
                className={ui.go}
                disabled={busy}
                onClick={() =>
                  void send((api) => api.act({ act: "remove", id: coat.id })).then((said) => {
                    if (!said) return;
                    setDone({ kind: "gone", title: coat.title });
                    setPicked(null);
                  })
                }
              >
                Not fit to wear
              </button>
            </Pair>
            {basket.length > 1 ? (
              <button
                type="button"
                className={ui.plain}
                onClick={() => {
                  clear();
                  setPicked(null);
                }}
              >
                Another one first
              </button>
            ) : null}
          </>
        )}
      </div>
    </>
  );
};

/** One that is not from here: what it is, and two lengths. */
function Tape({ counter: { send, busy, error }, id, onDone }: { counter: Counter; id: string; onDone: (said: CounterDone["said"] | null) => void }) {
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const photo = usePhoto("garment");
  const [sleeve, width] = [useLength("sleeveReach"), useLength("flatWidth")];
  const wrong = tried && name.trim() === "";
  return (
    <form
      className={ui.form}
      noValidate
      onKeyDown={onward}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (name.trim() === "" || [sleeve, width].some((length) => isEmpty(length) || length.um === null)) return toFirstGap(event.currentTarget);
        const lengths = { sleeveReach: sleeve.um, flatWidth: width.um, backLength: null };
        void send((api) => api.handIn({ title: name.trim(), color: null, lengths, no: null, already: null, old: id, example: null }, photo.photo?.blob ?? null)).then(onDone);
      }}
    >
      <div className={ui.field}>
        <label className={ui.name} htmlFor="old-title">
          What is it?
        </label>
        <input id="old-title" className={ui.words} enterKeyHint="next" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} aria-invalid={wrong || undefined} aria-describedby="old-title-how" />
        <p id="old-title-how" className={ui.how}>
          {wrong ? <strong>Two words are enough, like yellow puffer.</strong> : "Two words, like yellow puffer."}
        </p>
      </div>
      <Lengths
        fields={[
          ["sleeveReach", sleeve],
          ["flatWidth", width],
        ]}
        strict={tried}
      />
      <PhotoField pick={photo} name="Add a photo" alt="The coat you photographed">
        <p>Flat on a plain floor, from straight above. The coat only, no people.</p>
      </PhotoField>
      <Trouble error={error} />
      <button className={ui.go} disabled={busy || photo.busy}>
        Take it in
      </button>
    </form>
  );
}
