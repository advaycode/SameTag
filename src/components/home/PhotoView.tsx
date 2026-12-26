"use client";

import { useEffect, useRef, useState } from "react";

import { explain } from "@/lib/client/api";
import { SUPPORT_EMAIL, TERMS_URL } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

import { Pair } from "../ui/Pair";
import { PhotoField, usePhoto } from "../ui/Photo";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import type { Home } from "./useHome";

/**
 * Between "See it on me" and the picture: a photo, and a yes. Nothing on
 * these screens sends anything until the button that says "I agree".
 */
export function PhotoView({ home }: { home: Home }) {
  const { closet, coat, see, look, seeing, close } = home;
  const { tryOn } = closet;
  // The button that led here is gone. What they agree to comes first.
  const statement = useRef<HTMLHeadingElement>(null);
  /** It did not work with this photo, and it never will. */
  const another = see.refused || (look?.phase === "error" && look.error.action === "new-photo");
  const asking = see.photo !== null && !another;
  useEffect(() => {
    if (asking) statement.current?.focus();
  }, [asking]);
  if (!coat) return null;
  if (!tryOn.available) return <Off reason={tryOn.unavailableReason} close={close} />;
  if (tryOn.locked) return <Code home={home} />;
  // What was made already can be had again for nothing, after the last one too.
  if (tryOn.left <= 0 && !tryOn.holds) {
    return (
      <div className={ui.form}>
        <h2 className={ui.head}>There are no more try-ons for now</h2>
        <p className={ui.text}>Every picture costs the closet a credit, so there are only so many, for each visit and for everyone together. The coats are still yours to take.</p>
        <button type="button" className={ui.go} onClick={close}>
          Back to the coats
        </button>
      </div>
    );
  }
  if (!see.photo || another) return <Pick home={home} another={another} />;
  return (
    <div className={ui.form}>
      <h2 ref={statement} tabIndex={-1} className={ui.statement}>
        Clothsy, the AI company, keeps your photo, the coat’s photo and the picture for 90 days, even if it fails, and trains its AI on them.
      </h2>
      <div className={ui.mine}>
        <img src={see.photo.url} width={see.photo.width} height={see.photo.height} alt="The photo you picked" />
        <p className={ui.text}>Optional. You don’t need a photo to get the coat.</p>
        <p>
          It has to be a photo of you that is yours to use. Clothsy’s staff can see what it keeps, to check quality and safety. The link to your picture stops after 24 hours, their copies stay. To have them deleted sooner, write to {SUPPORT_EMAIL}. That does not undo what the AI has learned.{" "}
          <a href={TERMS_URL} target="_blank" rel="noreferrer">
            Clothsy’s terms
          </a>
        </p>
      </div>
      <Pair>
        <button type="button" className={ui.go} onClick={seeing.agree}>
          I am 18 or older and I agree
        </button>
        <button
          type="button"
          className={ui.go}
          onClick={() => {
            void seeing.forget();
            close();
          }}
        >
          No, keep the volunteer
        </button>
      </Pair>
    </div>
  );
}

function Pick({ home: { see, seeing, close }, another }: { home: Home; another: boolean }) {
  const picked = usePhoto("person");
  const { photo } = picked;
  return (
    <div className={ui.form}>
      <h2 className={ui.head}>{see.refused ? "Clothsy could not use that photo" : another ? "Another photo of you, standing" : "A photo of you, standing"}</h2>
      <PhotoField pick={picked} name="Pick a photo" alt="The photo you picked">
        <p>You alone, head to knees, facing the camera, arms a little away from your body. It stays on this device until you agree.</p>
      </PhotoField>
      <p className={ui.text}>Optional. You don’t need a photo to get the coat.</p>
      <Pair>
        <button type="button" className={ui.go} disabled={!photo} onClick={() => photo && seeing.pick(picked.keep()!)}>
          Use this one
        </button>
        <button type="button" className={ui.go} onClick={close}>
          Keep the volunteer
        </button>
      </Pair>
    </div>
  );
}

function Code({ home: { seeing, close } }: { home: Home }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={ui.form}
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        await seeing.unlock(code.trim()).catch((cause: unknown) => setError(explain(cause)));
        setBusy(false);
      }}
    >
      <h2 className={ui.head}>This part has a code</h2>
      <p className={ui.text}>Every picture costs the closet a credit, so for now it is for guests. The coats are for everyone. Judges: the code is in the testing notes on Devpost.</p>
      <div className={ui.field}>
        <label className={ui.name} htmlFor="guest-code">
          Access code
        </label>
        <input id="guest-code" className={ui.words} type="password" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} />
      </div>
      <Trouble error={error} />
      <Pair>
        <button className={ui.go} disabled={busy || code.trim() === ""}>
          Go on
        </button>
        <button type="button" className={ui.go} onClick={close}>
          Keep the volunteer
        </button>
      </Pair>
    </form>
  );
}

function Off({ reason, close }: { reason: "missing-key" | "missing-judge-code" | null; close: () => void }) {
  return (
    <div className={ui.form}>
      <h2 className={ui.head}>Seeing it on you is switched off here</h2>
      <p className={ui.text}>
        {reason === "missing-key" ? "This server has no Clothsy key, so it can’t make a new picture. " : reason === "missing-judge-code" ? "Whoever runs this server has not set an access code yet. " : ""}
        The coats are still yours to take.
      </p>
      <button type="button" className={ui.go} onClick={close}>
        Back to the coats
      </button>
    </div>
  );
}
