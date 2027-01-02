"use client";

import { useEffect, useRef, useState } from "react";

import { PARTS, bestLine, clock, count, day, listOf, matching, paperLine, partName, placeLine, reasonsOf, seconds, sizeLine } from "@/lib/closet/words";
import { useNow } from "@/lib/client/clock";
import { onward } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";
import {
  SUPPORT_EMAIL,
  TERMS_DATE,
  TERMS_URL,
  WRONG_PARTS,
  type CounterDone,
  type CounterResponse,
  type PictureDTO,
  type RunDTO,
  type RunItemDTO,
  type StaffCoatDTO,
  type StaffHangerDTO,
} from "@/lib/shared/contract";

import { CoatPicture } from "../ui/Coat";
import { Lengths, isEmpty, useLength } from "../ui/Length";
import { Choice, Pair } from "../ui/Pair";
import { PhotoField, usePhoto } from "../ui/Photo";
import { useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./counter.module.css";
import { CoatLine, Figure, Frames, Rack, Said, Title, WriteAgain, inHangingOrder, toFirstGap, type Frame, type Task } from "./parts";

/** What happens at the rail: once a week, with a stack of coats on the floor. */

type Hung = Extract<CounterDone["said"], { kind: "hung" }>;

/* ------------------------------ hang a coat ----------------------------- */

export const Hang: Task = ({ counter: { state, send, busy, error } }) => {
  const examples = state.examples.filter((example) => example.audience === "adult");
  const [example, setExample] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [no, setNo] = useState("");
  const [asks, setAsks] = useState<"yes" | "no">("yes");
  const [tried, setTried] = useState(false);
  const photo = usePhoto("garment");
  const [sleeve, width, back] = [useLength("sleeveReach"), useLength("flatWidth"), useLength("backLength")];
  const [done, setDone] = useState<Hung | null>(null);
  const unit = useUnit();
  const title = <Title>Hang a coat</Title>;

  if (done) {
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>
            {done.title} is number {done.no}.
          </Said>
          <p className={ui.text}>
            {done.ask ? `Write this on its paper tag: ${paperLine(done.ask, unit)}` : "It asks for nothing. Whoever wants it can just take it."}
          </p>
          {done.cut ? null : <p className={ui.text}>We couldn’t tell the coat from the floor in that photo, so it hangs there without a picture. It can still be tried on. A floor in another color helps.</p>}
          <Pair>
            <a className={ui.go} href={`#hang/${Number(done.no) + 1}`}>
              Hang another
            </a>
            <a className={ui.go} href="#dress">
              Make the pictures
            </a>
          </Pair>
        </div>
      </>
    );
  }

  const chosen = examples.find((one) => one.id === example) ?? null;
  const ready = chosen !== null || (name.trim() !== "" && photo.photo !== null && [sleeve, width, back].every((length) => length.um !== null || isEmpty(length)));
  return (
    <>
      {title}
      <form
        className={ui.form}
        noValidate
        onKeyDown={onward}
        onSubmit={async (event) => {
          event.preventDefault();
          setTried(true);
          if (!ready) return toFirstGap(event.currentTarget);
          const lengths = chosen ? chosen.lengths : { sleeveReach: sleeve.um, flatWidth: width.um, backLength: back.um };
          const said = await send((api) => api.hang({ title: chosen?.title ?? name.trim(), no: no || null, lengths, asks: asks === "yes", example }, chosen ? null : photo.photo!.blob));
          if (said?.kind === "hung") setDone(said);
        }}
      >
        {chosen ? (
          <CoatLine coat={chosen}>
            <button type="button" className={ui.inline} onClick={() => setExample(null)}>
              Another coat
            </button>
          </CoatLine>
        ) : (
          <>
            <Rack label="No coat at hand? Take one of ours" coats={examples} onPick={(one) => setExample(one.id)} />
            <PhotoField pick={photo} name="Take its photo" alt="The coat you photographed" missing={tried && !photo.photo}>
              {tried && !photo.photo ? (
                <p>
                  <strong>It needs a photo.</strong> Zipped up and flat on a plain floor, from straight above. The coat only, no people.
                </p>
              ) : (
                <p>Zipped up and flat on a plain floor, from straight above. The coat only, no people.</p>
              )}
            </PhotoField>
            <div className={ui.field}>
              <label className={ui.name} htmlFor="title">
                What is it?
              </label>
              <input id="title" className={ui.words} enterKeyHint="next" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} aria-invalid={tried && name.trim() === "" ? true : undefined} aria-describedby="title-how" />
              <p id="title-how" className={ui.how}>
                {tried && name.trim() === "" ? <strong>Two words are enough, like camel overcoat.</strong> : "Two words, like camel overcoat. No brand."}
              </p>
            </div>
            <Lengths
              fields={[
                ["sleeveReach", sleeve],
                ["flatWidth", width],
                ["backLength", back],
              ]}
              strict={tried}
              optional
              more
            />
          </>
        )}
        <div className={ui.field}>
          <label className={ui.name} htmlFor="no">
            Number on its tag
          </label>
          <input id="no" className={ui.big} inputMode="numeric" enterKeyHint="next" autoComplete="off" size={4} placeholder={state.nextNo} value={no} onChange={(event) => setNo(event.target.value.replace(/\D/g, "").slice(0, 4))} />
        </div>
        <Choice
          question="Should its tag ask for a small coat?"
          name="asks"
          value={asks}
          options={[
            { value: "yes", text: "Yes" },
            { value: "no", text: "No, just give it away" },
          ]}
          onChange={setAsks}
        />
        <Trouble error={error} />
        <button className={ui.go} disabled={busy || photo.busy}>
          {busy ? "Hanging it up" : "Hang it up"}
        </button>
      </form>
    </>
  );
};

/* ----------------------------- dress the rail --------------------------- */

const isMaking = (item: RunItemDTO) => item.state === "making" || item.state === "saving";
const how = (run: RunDTO) => ({
  done: run.items.filter((item) => item.state === "done").length,
  making: run.items.filter(isMaking).length,
  waiting: run.items.filter((item) => item.state === "waiting").length,
  failed: run.items.filter((item) => item.state === "failed").length,
});

/** "8 being made, 4 waiting": what is happening, in the words the screen uses for it. */
export function runLine({ run, coats }: CounterResponse): string {
  if (run && run.finishedAt === null) {
    const { making, waiting } = how(run);
    return `${making} being made, ${waiting} waiting`;
  }
  const without = coats.filter((coat) => coat.photographed && !coat.worn).length;
  if (coats.length === 0) return "no coats yet";
  return without > 0 ? `${without} without a picture` : "all there";
}

const altOf = (coat: { title: string }, live: boolean) => (live ? `AI-generated picture: the volunteer in ${coat.title}` : `Simulated picture: an AI-made volunteer in ${coat.title}`);

export const Dress: Task = ({ counter: { state, heardAt, send, busy, error, clear } }) => {
  const say = useSay();
  const { run, model, coats } = state;
  const running = run !== null && run.finishedAt === null;
  const now = useNow(running);
  const since = running ? Math.max(0, now - heardAt) : 0;
  const live = state.mode === "live";
  // The button that stops it comes up where the one was that starts it.
  const fresh = useFresh(String(running));

  // Each picture that lands is news, once.
  const landed = run ? how(run).done : 0;
  const before = useRef(landed);
  useEffect(() => {
    if (run && landed > before.current) say(`${landed} of ${run.items.length} are made.`);
    before.current = landed;
  }, [landed, run, say]);
  // It has stopped by itself. Whoever could not stop it does not have to try again.
  useEffect(() => {
    if (running) return clear;
  }, [running, clear]);

  if (!model) {
    return (
      <>
        <Title>Make the pictures</Title>
        <div className={ui.form}>
          <p className={ui.text}>One adult who agreed is photographed once. Then the whole rail can be shown on them.</p>
          <a className={ui.go} href="#volunteer">
            Add the volunteer
          </a>
        </div>
      </>
    );
  }

  const photographed = coats.filter((coat) => coat.photographed);
  const without = photographed.filter((coat) => !coat.worn);
  const unseen = running ? 0 : photographed.filter((coat) => coat.worn?.checked === null).length;
  const start = async (ids: string[] | null, offered?: number) => {
    if (!(await send((api) => api.act({ act: "dress", ids, offered })))) return;
    window.scrollTo({ top: 0 });
    say("The pictures are being made.");
  };
  // In practice there is nothing left to dress, so doing it again is what there is to see.
  const play = state.practice && !running && state.tryOnReady && photographed.length > 0 && photographed.every((coat) => coat.worn !== null && coat.worn.checked !== null);
  const price = (all: readonly StaffCoatDTO[]) => {
    if (!live) return `${count(all.length, "try-on")}. ${state.practice ? "Practice" : "A simulation"} uses no credits.`;
    const paid = all.filter((coat) => coat.paid).length;
    if (paid === all.length) return `${paid === 1 ? "It is" : "They are"} paid for already, so this uses no new credit.`;
    return `${count(all.length, "try-on")}, ${count(all.length - paid, "credit")}${state.credits === null ? "" : ` of ${state.credits}`}.${paid > 0 ? ` ${paid} of them ${paid === 1 ? "is" : "are"} paid for already.` : ""}`;
  };
  const frames: Frame[] = run
    ? run.items.map((item) => runFrame(item, coats, model.picture, item.state === "making" ? since : 0))
    : inHangingOrder(photographed).map((coat) => ({
        id: coat.id,
        no: coat.no,
        title: coat.title,
        state: coat.worn ? "done" : "waiting",
        picture: coat.worn?.picture ?? model.picture,
        alt: coat.worn ? altOf(coat, coat.worn.ai) : "",
        hung: coat.hung,
        said: null,
      }));
  return (
    <>
      <Title aside={run ? <time className={styles.clock}>{running ? clock(run.elapsedMs + since) : seconds(run.elapsedMs)}</time> : null}>
        {!run ? "Make the pictures" : running ? `${how(run).making} being made, ${how(run).waiting} waiting` : `${how(run).done} of ${run.items.length} made`}
      </Title>
      {run ? <Under run={run} live={live} /> : null}
      <div role="status" className={styles.reasons}>
        {run
          ? reasonsOf(run.items).map(({ coats, why }) => (
              <p key={why}>
                <strong>{coats}:</strong> {why}
              </p>
            ))
          : null}
      </div>
      {play ? (
        <div className={ui.form}>
          <button className={ui.go} disabled={busy} onClick={() => void start(photographed.map((coat) => coat.id))}>
            Make all {photographed.length} once more
          </button>
          <p className={ui.text}>{price(photographed)}</p>
          <Trouble error={error} />
        </div>
      ) : null}
      {unseen > 0 ? (
        <div className={ui.form}>
          <a className={ui.go} href="#check">
            Check the pictures
          </a>
          <p className={ui.text}>Nobody sees a picture on the rail before somebody here has said that it matches the coat.</p>
        </div>
      ) : null}
      {frames.length > 0 ? <Frames frames={frames} /> : null}
      <div className={ui.form} data-fresh={fresh}>
        <p className={ui.text}>
          {frames.length === 0
            ? "There is nothing on the rail to make pictures of yet."
            : live
              ? frames.some((frame) => frame.state === "done")
                ? "AI-generated pictures of one volunteer, all from one photo."
                : "The volunteer’s own photo. No picture has been made yet."
              : state.practice
                ? "Practice closet: an AI-made person in our own 3D coats."
                : "Simulation: AI person, 3D coats."}
        </p>
        {play ? null : <Trouble error={error} />}
        {running ? (
          <button className={ui.plain} disabled={busy} onClick={() => void send((api) => api.act({ act: "stop" }), { hold: false }).then((said) => said && say("Nothing more is started."))}>
            Stop after the ones being made
          </button>
        ) : frames.length === 0 ? (
          <a className={ui.go} href="#hang">
            Hang a coat
          </a>
        ) : !state.tryOnReady ? (
          <p className={ui.text}>This server has no Clothsy key yet, so no pictures can be made.</p>
        ) : without.length > 0 ? (
          <>
            <button className={ui.go} disabled={busy} onClick={() => void start(null, without.length)}>
              Make {count(without.length, "picture")}
            </button>
            <p className={ui.text}>{price(without)}</p>
          </>
        ) : unseen > 0 ? null : (
          <a className={ui.go} href="#check">
            Check the pictures
          </a>
        )}
      </div>
    </>
  );
};

function runFrame(item: RunItemDTO, coats: readonly StaffCoatDTO[], bare: PictureDTO, since: number): Frame {
  const coat = coats.find((one) => one.id === item.id) ?? null;
  const worn = item.state === "done" ? (coat?.worn ?? null) : null;
  const ms = item.ms === null ? null : item.ms + since;
  const said = {
    waiting: "waiting",
    making: ms === null ? "sending" : seconds(ms, 0),
    saving: "landing",
    done: ms === null ? "made" : seconds(ms),
    failed: "failed",
    stopped: "not sent",
  }[item.state];
  return {
    id: item.id,
    no: item.no,
    title: item.title,
    state: item.state === "saving" ? "making" : item.state,
    picture: worn?.picture ?? bare,
    alt: worn ? altOf(item, worn.ai) : "",
    hung: coat?.hung ?? null,
    said,
  };
}

/** The money and the manners of a run. */
function Under({ run, live }: { run: RunDTO; live: boolean }) {
  const running = run.finishedAt === null;
  const { failed } = how(run);
  const credits = run.creditsBefore === null ? null : `${live ? "Credits" : "Simulated credits"}: ${run.creditsBefore} before${run.creditsAfter === null ? "" : `, ${run.creditsAfter} after`}`;
  return (
    <p className={styles.under}>
      <span>{[credits, failed > 0 ? `${count(failed, "picture")} didn’t work` : null].filter(Boolean).join(". ")}</span>
      <span>{run.visitors > 0 ? `${count(run.visitors, "person", "people")} on a phone, and they go first` : running ? `At most ${run.perMinute} started a minute, so people on a phone go first` : ""}</span>
    </p>
  );
}

/* -------------------------- it matches, or not -------------------------- */

const shownOf = (coat: StaffCoatDTO | null | undefined) => ({ id: coat?.id ?? null, url: coat?.worn?.picture.url ?? null });

export const Check: Task = ({ counter: { state, send, busy, error } }) => {
  const [asking, setAsking] = useState(false);
  const [again, setAgain] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const say = useSay();
  // In the order they were hung, like the coats on the floor.
  const dressed = inHangingOrder(state.coats.filter((coat) => coat.worn !== null));
  const open = dressed.filter((coat) => coat.worn!.checked === null);
  const wrong = dressed.filter((coat) => coat.worn!.checked === false);
  const { trick } = state;
  /** What is being compared. It stays in front until somebody has judged it, whatever else arrives meanwhile. */
  const [front, setFront] = useState(() => shownOf(open[0]));
  const coat = dressed.find((one) => one.id === again) ?? open.find((one) => one.id === front.id) ?? open[0] ?? null;
  const now = shownOf(coat);
  if (now.id !== front.id || now.url !== front.url) {
    // Another picture is under the same finger, whoever judged the last one, and wherever. Nobody has looked at it yet.
    setFront(now);
    setAsking(false);
    setFresh(true);
  }
  useEffect(() => {
    const looked = setTimeout(() => setFresh(false), 1000);
    return () => clearTimeout(looked);
  }, [front]);

  if (!coat?.worn) {
    // In practice somebody has checked them all already. Whoever wants to try it needs new ones.
    const play = state.trickNext && state.tryOnReady && (state.run === null || state.run.finishedAt !== null);
    return (
      <>
        <Title>{dressed.length === 0 ? "There are no pictures yet" : `${matching(dressed.length - wrong.length, count(dressed.length, "picture"))} the real coat`}</Title>
        {play ? (
          <div className={ui.form}>
            <p className={ui.text}>Try it yourself. Make them once more, and one will be wrong on purpose.</p>
            <button
              type="button"
              className={ui.go}
              disabled={busy}
              onClick={() => void send((api) => api.act({ act: "dress", ids: dressed.map((one) => one.id) })).then((said) => said && (window.location.hash = "dress"))}
            >
              Make all {dressed.length} once more
            </button>
            <Trouble error={error} />
          </div>
        ) : null}
        {dressed.length > 0 ? (
          <Frames
            frames={dressed.map((one) => ({
              id: one.id,
              no: one.no,
              title: one.title,
              state: "done",
              picture: one.worn!.picture,
              alt: altOf(one, one.worn!.ai),
              hung: one.hung,
              said: one.worn!.checked ? "matches" : "no match",
            }))}
          />
        ) : null}
        <div className={ui.form}>
          <p className={ui.text}>
            {dressed.length === 0
              ? "Make the pictures first."
              : state.practice
                ? "Practice closet: an AI-made person in our own 3D coats."
                : `Checked by hand, against the real coat: ${listOf(PARTS)}. If one of them is wrong, the picture stays off the rail.`}
          </p>
          {wrong.map((one) => (
            <CoatLine key={one.id} coat={one}>
              <p>
                No match: the {partName(one.worn!.wrong!)}.{trick?.no === one.no ? " That one was wrong on purpose." : ""}
              </p>
              <button type="button" className={ui.inline} disabled={busy} onClick={() => void send((api) => api.act({ act: "dress", ids: [one.id] })).then((said) => said && (window.location.hash = "dress"))}>
                Make its picture again{state.mode === "live" ? ", 1 credit" : ""}
              </button>
            </CoatLine>
          ))}
          {trick?.said ? (
            <p className={ui.text}>
              One of them is wrong on purpose. Look at the {trick.part} of No.&nbsp;{trick.no} again.
            </p>
          ) : null}
          {dressed.length > 0 ? (
            <p className={`${ui.text} ${styles.numbers}`}>
              <span>Look again at</span>
              {dressed.map((one) => (
                <button key={one.id} type="button" className={ui.inline} aria-label={`Look again at ${one.no} ${one.title}`} onClick={() => setAgain(one.id)}>
                  {one.no}
                </button>
              ))}
            </p>
          ) : null}
          {play ? null : <Trouble error={error} />}
          <a className={ui.go} href={dressed.length === 0 ? "#dress" : "#"}>
            {dressed.length === 0 ? "Make the pictures" : "Done"}
          </a>
        </div>
      </>
    );
  }

  const { worn } = coat;
  const judge = async (work: Parameters<typeof send>[0], text: string) => {
    if (!(await send(work))) return;
    setAsking(false);
    setAgain(null);
    say(text);
  };
  return (
    <>
      <Title>
        <span className={styles.nr}>No.&nbsp;{coat.no}</span> {coat.title}
      </Title>
      <figure className={styles.proof}>
        <Figure key={worn.picture.url} picture={worn.picture} alt={altOf(coat, worn.ai)} />
        <figcaption>{worn.ai ? "AI-generated picture" : state.practice ? "AI-made person, our own 3D coat" : "Simulation: AI person, 3D coat"}</figcaption>
      </figure>
      <div className={ui.form}>
        <div className={styles.real}>
          <CoatPicture hung={coat.hung} title={`The real ${coat.title}`} color={coat.color} className={styles.beside} />
          <p className={ui.text}>
            Hold the real coat next to the picture. Look at the {listOf(PARTS)}. If one of them is wrong, it doesn’t match.{trick?.said === null ? " One of these pictures is wrong on purpose." : ""}
          </p>
        </div>
        <Trouble error={error} />
        {asking ? (
          <div className={styles.picks} role="group" aria-label="What is wrong?">
            <p className={ui.name}>What is wrong?</p>
            {WRONG_PARTS.map((part) => (
              <button key={part} type="button" disabled={busy} onClick={() => void judge((api) => api.act({ act: "not-true", id: coat.id, picture: worn.picture.url, wrong: part }), "No match. It is off the rail.")}>
                The {partName(part)}
              </button>
            ))}
            <button type="button" onClick={() => setAsking(false)}>
              Nothing, go back
            </button>
          </div>
        ) : (
          <Pair label="Does the picture match the coat?">
            <button type="button" className={ui.go} disabled={busy || fresh} onClick={() => void judge((api) => api.act({ act: "true", id: coat.id, picture: worn.picture.url }), "It matches.")}>
              It matches
            </button>
            <button type="button" className={ui.go} disabled={busy || fresh} onClick={() => setAsking(true)}>
              It doesn’t
            </button>
          </Pair>
        )}
        <p className={ui.text}>
          {dressed.length - open.length + (coat.worn.checked === null ? 1 : 0)} of {dressed.length}
        </p>
      </div>
    </>
  );
};

/* ------------------------------ the volunteer --------------------------- */

export const Volunteer: Task = ({ counter: { state, send, busy, error, clear } }) => {
  const [signed, setSigned] = useState(false);
  const [until, setUntil] = useState("");
  const [sure, setSure] = useState(false);
  const [adding, setAdding] = useState(false);
  const photo = usePhoto("person");
  // A release is somebody's. Another photo may be of somebody else.
  const [shown, setShown] = useState(photo.photo);
  if (photo.photo !== shown) {
    setShown(photo.photo);
    if (shown !== null) {
      setSigned(false);
      setUntil("");
    }
  }
  const say = useSay();
  const pictures = state.coats.filter((coat) => coat.worn).length;
  const title = <Title>The volunteer</Title>;

  if (state.model && !adding) {
    return (
      <>
        {title}
        <div className={ui.form}>
          <p className={ui.text}>
            {state.practice ? "In the practice closet it is an AI-made person. Nobody real is in these pictures." : `Their release ends on ${day(state.model.until, { year: true })}. That day the photo and every picture go by themselves.`}
          </p>
          <Trouble error={error} />
          {sure ? (
            <>
              <p className={ui.name}>Remove the photo and {count(pictures, "picture")}?</p>
              <Pair label="Remove them?">
                <button
                  type="button"
                  className={ui.go}
                  disabled={busy}
                  onClick={() =>
                    void send((api) => api.act({ act: "remove-model" })).then((said) => {
                      if (!said) return;
                      setSure(false);
                      say("The photo and every picture made from it are gone.");
                    })
                  }
                >
                  Yes, remove them
                </button>
                <button
                  type="button"
                  className={ui.go}
                  onClick={() => {
                    // If they are gone after all, because only the answer got lost, this shows it.
                    clear();
                    setSure(false);
                  }}
                >
                  No, keep them
                </button>
              </Pair>
            </>
          ) : (
            <>
              <button type="button" className={ui.go} onClick={() => setSure(true)}>
                Remove this photo and {pictures === 1 ? "the picture" : `all ${pictures} pictures`}
              </button>
              {state.practice ? null : (
                <button type="button" className={ui.plain} onClick={() => setAdding(true)}>
                  Take a new photo instead
                </button>
              )}
            </>
          )}
          {state.practice ? null : (
            <p className={ui.text}>
              That empties this server.{state.mode === "live" ? ` Clothsy keeps its own copies for up to 90 days. Write to ${SUPPORT_EMAIL} to have them deleted sooner.` : null}
            </p>
          )}
        </div>
      </>
    );
  }

  if (state.practice) {
    return (
      <>
        {title}
        <div className={ui.form}>
          <p className={ui.text}>The volunteer and their pictures are gone, as a real one’s would be. The coats still hang there.</p>
          <Trouble error={error} />
          <button type="button" className={ui.go} disabled={busy} onClick={() => void send((api) => api.act({ act: "start-again" })).then((said) => said && say("The practice closet is as it was at the start."))}>
            Start the practice closet again
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      {title}
      <form
        className={ui.form}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!photo.photo || !signed || until === "") return;
          const { blob } = photo.photo;
          if (await send((api) => api.model({ release: true, terms: TERMS_DATE, until }, blob))) {
            say("The volunteer is ready.");
            window.location.hash = "dress";
          }
        }}
      >
        {pictures > 0 ? <p className={ui.name}>{pictures === 1 ? "The picture" : `All ${pictures} pictures`} made so far {pictures === 1 ? "goes" : "go"} with the old photo.</p> : null}
        <p className={ui.text}>One adult, one photo, every coat. They sign first: anyone who opens this closet sees the pictures. Clothsy keeps the photo for 90 days, its staff can see it to check quality and safety, and its AI is trained on it.</p>
        <label className={ui.check}>
          <input type="checkbox" checked={signed} onChange={(event) => setSigned(event.target.checked)} />
          <span>I have their signed release on paper. They are 18 or older.</span>
        </label>
        <a className={ui.plain} href={TERMS_URL} target="_blank" rel="noreferrer">
          Clothsy’s terms of {day(TERMS_DATE, { year: true })}
        </a>
        <div className={ui.field}>
          <label className={ui.name} htmlFor="until">
            The day the release ends
          </label>
          <input id="until" className={ui.words} type="date" value={until} onChange={(event) => setUntil(event.target.value)} required aria-describedby="until-how" />
          <p id="until-how" className={ui.how}>
            That day the photo and every picture of them go by themselves.
          </p>
        </div>
        <PhotoField pick={photo} name="Pick their photo" alt="The photo you picked">
          <p>One adult, head to knees, facing the camera, arms a little away from the body, a plain wall behind them.</p>
        </PhotoField>
        <Trouble error={error} />
        <button className={ui.go} disabled={busy || photo.busy || !signed || until === "" || !photo.photo}>
          This is our volunteer
        </button>
      </form>
    </>
  );
};

/* ------------------------------ open sizes ------------------------------ */

export const Sizes: Task = ({ counter }) => {
  const { state, send, busy, error, clear } = counter;
  const unit = useUnit();
  const say = useSay();
  const [sure, setSure] = useState<{ act: "take-down" | "filled"; id: string } | null>(null);
  const [fresh, setFresh] = useState(false);
  const ask = (what: { act: "take-down" | "filled"; id: string }) => {
    setSure(what);
    // A second tap by mistake must not be the answer.
    setFresh(true);
    setTimeout(() => setFresh(false), 1000);
  };
  /** The size that was changed last, the coat that was behind the counter for it, and what hung on the rail for kids then. */
  const [last, setLast] = useState<{ code: string; kept: string | null; rail: readonly string[] } | null>(null);
  const act = (body: { act: "hang-up" | "take-down" | "filled"; id: string }, text: string) => {
    const code = state.waiting.find((size) => size.id === body.id)?.code ?? "";
    const kept = state.small.find((coat) => coat.keptFor === code)?.id ?? null;
    const rail = state.small.filter((coat) => coat.keptFor === null).map((coat) => coat.id);
    void send((api) => api.act(body)).then((said) => {
      setSure(null);
      if (!said) return;
      setLast({ code, kept, rail });
      say(text);
    });
  };
  // Either way a coat has to be put somewhere else, or stay where it is for somebody else.
  const was = state.small.find((coat) => coat.id === last?.kept);
  const found = state.small.find((coat) => last !== null && coat.keptFor === last.code && last.rail.includes(coat.id));
  const move = was ? placeLine(was) : found ? `${found.title} is their size. Take it off the rail for kids and keep it behind the counter for ${found.keptFor}.` : null;
  const order: StaffHangerDTO["status"][] = ["asked", "waiting", "ready"];
  const sizes = [...state.waiting].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const [real, examples] = [sizes.filter(({ example }) => !example), sizes.filter(({ example }) => example)];
  const list = (of: readonly StaffHangerDTO[]) => (
    <ul className={styles.sizes} data-fresh={fresh || undefined}>
      {of.map((size) => (
        <Size key={size.id} size={size}>
          {size.status === "asked" ? (
            <button type="button" className={ui.inline} disabled={busy} onClick={() => act({ act: "hang-up", id: size.id }, "It is on the list.")}>
              Put it on the list
            </button>
          ) : null}
          {sure?.id === size.id ? (
            <>
              {/* Not the same buttons as before: the keyboard goes to the answer that changes nothing. */}
              <button
                key="no"
                type="button"
                className={ui.inline}
                autoFocus
                onClick={() => {
                  clear();
                  setSure(null);
                }}
              >
                No, keep it on the list
              </button>
              <button key="yes" type="button" className={ui.inline} disabled={busy || fresh} onClick={() => act(sure, sure.act === "filled" ? "Filled another way." : "Taken off the list.")}>
                {sure.act === "filled" ? "Yes, it is filled" : "Yes, take it off"}
              </button>
            </>
          ) : (
            <>
              <button type="button" className={ui.inline} disabled={busy} onClick={() => ask({ act: "filled", id: size.id })}>
                Filled another way
              </button>
              <button type="button" className={ui.inline} disabled={busy} onClick={() => ask({ act: "take-down", id: size.id })}>
                Not needed anymore
              </button>
            </>
          )}
        </Size>
      ))}
    </ul>
  );
  return (
    <>
      <Title>Sizes we are looking for</Title>
      <div className={ui.form}>
        {state.best ? <p className={ui.text}>{bestLine(state.best, unit)}</p> : null}
        <Trouble error={error} />
        {move ? <Said key={move}>{move}</Said> : null}
        <WriteAgain counter={counter} />
        {sizes.length === 0 ? <p className={styles.said}>Nobody is waiting.</p> : null}
        {real.length > 0 ? list(real) : null}
        {examples.length > 0 ? (
          <>
            <p className={ui.text}>{real.length > 0 ? "And example sizes. No child is waiting for these." : "Example sizes. No child is waiting for these."}</p>
            {list(examples)}
          </>
        ) : null}
        <a className={ui.go} href="#missing">
          Add a size
        </a>
      </div>
    </>
  );
};

function Size({ size, children }: { size: StaffHangerDTO; children: React.ReactNode }) {
  const unit = useUnit();
  const where =
    size.status === "asked"
      ? size.show
        ? "New, asked for on a phone. Read it before it goes on a tag."
        : "New, asked for on a phone. Look for it quietly, on no tag."
      : size.status === "ready"
        ? `${size.coatTitle ?? "A coat"} is kept for them.`
        : size.rests
          ? "Nobody came for it twice. We look again when they open their page."
          : size.tags.length > 0
            ? `On the tag of ${size.tags.join(", ")}.`
            : size.show
              ? "Waiting for a tag."
              : "We look for it quietly, on no tag.";
  return (
    <li>
      <p className={styles.name}>
        {size.size ? `Size ${size.size}. ` : ""}
        {sizeLine(size, unit)}
      </p>
      <p className={ui.text}>
        {size.code}. {size.has === false ? "Has no coat. " : ""}
        {where}
      </p>
      <p className={styles.acts}>{children}</p>
    </li>
  );
}

/* ------------------------------ off a rail ------------------------------ */

export const Off: Task = ({ counter }) => {
  const { state, send, busy, error, clear } = counter;
  const [chosen, setChosen] = useState<string | null>(null);
  /** The child that the last one was kept for. */
  const [gone, setGone] = useState<{ title: string; code: string } | null>(null);
  const say = useSay();
  const list = [...state.coats, ...state.small];
  const coat = list.find((one) => one.id === chosen) ?? null;
  const next = gone ? state.waiting.find((one) => one.status === "ready" && one.code === gone.code) : undefined;
  const pick = (one: StaffCoatDTO) => {
    clear();
    setGone(null);
    setChosen(one.id);
  };
  return (
    <>
      <Title>Take something off a rail</Title>
      <div className={ui.form}>
        <p className={ui.text}>For a mistake, or a coat that turned out to be broken. A coat that goes home with someone goes through “Someone is taking a coat” or “A child is collecting a coat”.</p>
        {gone ? (
          <>
            <Said>{gone.title} is off the rail.</Said>
            <p className={ui.text}>{next ? `It was kept for ${gone.code}. ${next.coatTitle ?? "Another one"} is their size too: take it off the rail for kids and keep it behind the counter.` : `It was kept for ${gone.code}. They are waiting again.`}</p>
          </>
        ) : null}
        <WriteAgain counter={counter} />
        <Trouble error={error} />
        {coat ? (
          <>
            <CoatLine coat={coat}>{coat.state === "aside" ? "Somebody is counting on this one." : null}</CoatLine>
            <Pair label="Take it off, with its pictures?">
              <button
                type="button"
                className={ui.go}
                disabled={busy}
                onClick={() =>
                  void send((api) => api.act({ act: "remove", id: coat.id })).then((said) => {
                    if (!said) return;
                    setChosen(null);
                    if (coat.keptFor) setGone({ title: coat.title, code: coat.keptFor });
                    else say(`${coat.title} is off the rail.`);
                  })
                }
              >
                Take it off
              </button>
              <button
                type="button"
                className={ui.go}
                onClick={() => {
                  clear();
                  setChosen(null);
                }}
              >
                Leave it
              </button>
            </Pair>
          </>
        ) : list.length === 0 ? (
          <p className={styles.said}>Both rails are empty.</p>
        ) : (
          <>
            <Rack label="Coats" coats={state.coats} onPick={pick} />
            <Rack label="Kids’ coats" coats={state.small} onPick={pick} />
          </>
        )}
      </div>
    </>
  );
};
