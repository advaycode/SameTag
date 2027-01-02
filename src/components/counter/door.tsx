"use client";

import { useState } from "react";

import { day, listOf, movesLine, paperLine, placeLine, sizeLine } from "@/lib/closet/words";
import { linkToHalf, pageAt } from "@/lib/client/address";
import { onward } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";
import { formatLength } from "@/lib/measure/units";
import type { CounterDone, CounterResponse, SmallCoatDTO, StaffCoatDTO } from "@/lib/shared/contract";
import { toUiError } from "@/lib/shared/errors";

import { Lengths, isEmpty, useLength } from "../ui/Length";
import { Choice, Pair } from "../ui/Pair";
import { PhotoField, usePhoto } from "../ui/Photo";
import { Qr } from "../ui/Qr";
import { useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { LeftOld, TheSame, named } from "./old";
import { CoatLine, Rack, Said, Title, WriteAgain, toFirstGap, type Task } from "./parts";

/** What happens at the door: somebody is standing there, so each of these is short. */

type Kind<K extends CounterDone["said"]["kind"]> = Extract<CounterDone["said"], { kind: K }>;

const digits = (text: string) => text.replace(/\D/g, "").slice(0, 4);

/**
 * A page that only they get. Every browser has a practice closet of its own, so
 * there a phone would find nothing under a code, and it is a link instead.
 */
function TheirPage({ link, label, shows, practice, children }: { link: string; label: string; shows: string; practice: boolean; children?: string }) {
  if (practice) {
    return (
      <>
        <a className={ui.plain} href={link} target="_blank">
          Open their page
        </a>
        <p className={ui.text}>It shows {shows}. At a real counter they scan a code for it. In the practice closet it opens in this browser only.</p>
      </>
    );
  }
  return (
    <>
      <Qr link={link} label={label} />
      <p className={ui.text}>
        If they scan this, their phone shows {shows}. {children}
      </p>
    </>
  );
}

/* --------------------------- a coat goes home --------------------------- */

export const HandOver: Task = ({ counter, param }) => {
  const { api, state, send, busy, error, clear } = counter;
  const [no, choose] = useState(param ? digits(param) : "");
  const setNo = (next: string) => {
    clear();
    choose(next);
  };
  const [done, setDone] = useState<Kind<"handed-over"> | null>(null);
  /** What went home by mistake and is here again. */
  const [back, setBack] = useState<Kind<"handed-over"> | null>(null);
  const say = useSay();
  const coat = state.coats.find((one) => one.no === no) ?? null;
  const title = <Title>Someone is taking a coat</Title>;

  if (done) {
    /** The other half is still here, for a small coat. */
    const open = done.asked && !done.torn;
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>
            {done.title}, number {done.no}, has gone home.
          </Said>
          <p className={ui.text}>
            {open
              ? "Tear the tag in two. The half with the words stays on the coat. Keep the half with the hole here: it goes on the small coat."
              : done.torn
                ? "Its other half has found its small coat already. The half with the words stays on this one."
                : "This one was simply free. There is nothing to tear."}
          </p>
          {open && done.key ? (
            <TheirPage
              link={linkToHalf(api.where, done.key)}
              label="Their half’s private page"
              shows="what becomes of the other half"
              practice={state.practice}
            />
          ) : null}
          <Trouble error={error} />
          {done.torn ? (
            <a className={ui.go} href="#">
              Done
            </a>
          ) : (
            <Pair>
              <a className={ui.go} href={open ? `#small/${done.no}` : "#small"}>
                They brought a small coat
              </a>
              <a className={ui.go} href="#">
                Done
              </a>
            </Pair>
          )}
          {/* Not once a small coat hangs on its other half: then it is a pair. */}
          {!done.torn && (!done.asked || state.openHalves.includes(done.no)) ? (
            <button
              type="button"
              className={ui.plain}
              disabled={busy}
              onClick={() =>
                void send((api) => api.act({ act: "take-back", no: done.no })).then((said) => {
                  if (!said) return;
                  setBack(done);
                  setDone(null);
                  choose("");
                })
              }
            >
              Wrong coat? Put number {done.no} back
            </button>
          ) : null}
        </div>
      </>
    );
  }

  // Somebody who kept a coat from home is the likeliest to stand here.
  const coats = [...state.coats].filter((one) => one.no !== null).sort((a, b) => Number(b.state === "aside") - Number(a.state === "aside"));
  return (
    <>
      {title}
      <form
        className={ui.form}
        onKeyDown={onward}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!coat) return;
          const said = await send((api) => api.act({ act: "hand-over", no, kept: coat.state === "aside" }));
          if (said?.kind === "handed-over") setDone(said);
        }}
      >
        {back && no === "" ? (
          <>
            <Said>Number {back.no} is back.</Said>
            {back.asked ? <p className={ui.text}>If its tag is torn already, write a new one with the same number.</p> : null}
          </>
        ) : null}
        <div className={ui.field}>
          <label className={ui.name} htmlFor="no">
            Number on the tag
          </label>
          <input id="no" className={ui.big} inputMode="numeric" enterKeyHint="done" autoComplete="off" size={4} value={no} onChange={(event) => setNo(digits(event.target.value))} />
        </div>
        {coat ? (
          <>
            <CoatLine coat={coat}>{coat.state === "aside" && coat.until ? `Kept until ${day(coat.until, { time: true })}. They can show you this number on their phone.` : "On the rail, kept for nobody."}</CoatLine>
            <WriteAgain counter={counter} only={coat.id} />
            <Trouble error={error} />
            <button className={ui.go} disabled={busy}>
              They are taking it
            </button>
            {coat.state === "aside" ? (
              <button type="button" className={ui.plain} disabled={busy} onClick={() => void send((api) => api.act({ act: "let-go", no })).then((said) => said && say("Back on the rail."))}>
                They don’t want it. Back on the rail
              </button>
            ) : null}
          </>
        ) : (
          <>
            {/* A 2 may be on its way to a 28. */}
            {no !== "" && !coats.some((one) => one.no?.startsWith(no)) ? <p className={ui.text}>There is no coat {no} on the rail.</p> : null}
            <Rack label="Or point at it" coats={coats} onPick={(one) => setNo(one.no ?? "")} note={(one) => (one.state === "aside" ? "kept for someone" : null)} />
          </>
        )}
      </form>
    </>
  );
};

/* --------------------------- a small coat came in ----------------------- */

/**
 * Which tags are still waiting for a small coat. Without a number it goes to
 * the oldest one whose coat has gone home. One that is only being kept has to
 * be named.
 */
export function halvesLine({ openHalves, coats }: Pick<CounterResponse, "openHalves" | "coats">, typed = ""): string {
  if (openHalves.includes(typed)) return `Number ${typed} is waiting for a small coat.`;
  const kept = openHalves.filter((no) => coats.some((coat) => coat.no === no));
  const gone = openHalves.filter((no) => !kept.includes(no));
  return (
    [
      // A 2 may be on its way to a 27.
      typed !== "" && !openHalves.some((no) => no.startsWith(typed)) ? `No tag ${typed} is waiting for one.` : null,
      gone.length > 0 ? `Waiting for a small coat: ${listOf(gone)}. If they left their half at home, leave this empty and it gets number ${gone[0]}.` : null,
      kept.length > 0 ? `${listOf(kept)} ${kept.length === 1 ? "is" : "are"} still being kept. If this coat is for ${kept.length === 1 ? "it, type that number" : "one of them, type its number"}.` : null,
    ]
      .filter(Boolean)
      .join(" ") || "Not needed. No tag is waiting for its other half."
  );
}

export const HandIn: Task = ({ counter, param }) => {
  const { state, send, busy, error, clear } = counter;
  const unit = useUnit();
  const examples = state.examples.filter((example) => example.audience === "child");
  const [example, setExample] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [no, setNo] = useState(param ? digits(param) : "");
  const [already, setAlready] = useState<"yes" | "no" | null>(null);
  const [tried, setTried] = useState(false);
  const photo = usePhoto("garment");
  const [sleeve, width] = [useLength("sleeveReach"), useLength("flatWidth")];
  const [done, setDone] = useState<Kind<"handed-in"> | null>(null);
  /** Which of those that went home from here it may be. */
  const [again, setAgain] = useState<string | null>(null);
  /** It is that one. */
  const [back, setBack] = useState(false);
  const title = <Title>A small coat came in</Title>;

  if (back) {
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>It is back. Put it in the basket.</Said>
          <p className={ui.text}>Check it later, not in front of them.</p>
          <Pair>
            <a className={ui.go} href="#">
              Done
            </a>
            <a className={ui.go} href="#old">
              Check it now
            </a>
          </Pair>
        </div>
      </>
    );
  }
  if (done) {
    const wanted = done.code !== null;
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>{wanted ? "It fits someone who asked." : "Nobody on the list is this size today. We still want it."}</Said>
          <p className={ui.text}>
            {done.no ? `Tie on the half with number ${done.no}. ` : ""}
            {wanted ? `Pin a note with ${done.code} to it, and keep it behind the counter. That is the code they will say.` : "Hang it on the rail for kids."} {movesLine(done.moves)}
          </p>
          <WriteAgain counter={counter} />
          <Pair>
            <a className={ui.go} href="#">
              Done
            </a>
            {wanted ? (
              <a className={ui.go} href={`#collect/${done.code}`}>
                They are here now
              </a>
            ) : (
              <a className={ui.go} href="#over">
                They are taking a coat
              </a>
            )}
          </Pair>
        </div>
      </>
    );
  }

  const out = state.out.map(({ code, coat }) => ({ ...named(coat), code }));
  const same = out.find((one) => one.id === again);
  if (same) {
    return (
      <>
        {title}
        <TheSame
          counter={counter}
          coat={same}
          onYes={() => setBack(true)}
          onNo={() => {
            clear();
            setAgain(null);
          }}
        />
      </>
    );
  }

  const chosen = examples.find((one) => one.id === example) ?? null;
  const lengths = chosen ? chosen.lengths : { sleeveReach: sleeve.um, flatWidth: width.um, backLength: null };
  const ready = chosen !== null || (name.trim() !== "" && [sleeve, width].every((length) => length.um !== null || isEmpty(length)));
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
          const said = await send((api) =>
            api.handIn({ title: chosen?.title ?? name.trim(), color: null, lengths, no: no || null, already: already === null ? null : already === "yes", example }, chosen ? null : (photo.photo?.blob ?? null)),
          );
          if (said?.kind === "handed-in") setDone(said);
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
            <Rack
              label="Is it one of these? We are expecting them"
              coats={out}
              onPick={(one) => {
                clear();
                setAgain(one.id);
              }}
              note={(one) => one.code}
            />
            <Rack label="No small coat at hand? Take one of ours" coats={examples} onPick={(one) => setExample(one.id)} note={({ lengths: { sleeveReach } }) => (sleeveReach === null ? null : `Sleeve ${formatLength(sleeveReach, unit)}`)} />
            <div className={ui.field}>
              <label className={ui.name} htmlFor="title">
                What is it?
              </label>
              <input id="title" className={ui.words} enterKeyHint="next" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} aria-invalid={tried && name.trim() === "" ? true : undefined} aria-describedby="title-how" />
              <p id="title-how" className={ui.how}>
                {tried && name.trim() === "" ? <strong>Two words are enough, like yellow puffer.</strong> : "Two words, like yellow puffer."}
              </p>
            </div>
            <Lengths
              fields={[
                ["sleeveReach", sleeve],
                ["flatWidth", width],
              ]}
              strict={tried}
              optional
              more
            />
            <PhotoField pick={photo} name="Add a photo" alt="The coat you photographed">
              <p>Flat on a plain floor, from straight above. The coat only, no people.</p>
            </PhotoField>
          </>
        )}
        {/* Only if a tag is waiting for its other half. */}
        {state.openHalves.length > 0 || no !== "" ? (
          <div className={ui.field}>
            <label className={ui.name} htmlFor="half">
              Number on their half of the tag
            </label>
            <input id="half" className={ui.big} inputMode="numeric" enterKeyHint="next" autoComplete="off" size={4} value={no} onChange={(event) => setNo(digits(event.target.value))} aria-describedby="half-how" />
            <p id="half-how" className={ui.how}>
              {halvesLine(state, no)}
            </p>
          </div>
        ) : null}
        <Choice
          question="Was this coat already on its way to a charity?"
          name="already"
          how="Ask them. We count the coats that came only because somebody asked."
          value={already}
          options={[
            { value: "no", text: "No" },
            { value: "yes", text: "Yes" },
          ]}
          onChange={setAlready}
        />
        {/* A family may read that it is here as soon as it is taken in. */}
        <p className={ui.text}>First look: the zipper works, there is no cord in the hood or the neck, the name label is cut out.</p>
        <Trouble error={error} />
        <button className={ui.go} disabled={busy || photo.busy}>
          Take it in
        </button>
      </form>
    </>
  );
};

/* ------------------------- a child is collecting ------------------------ */

const plainCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const Collect: Task = ({ counter, param }) => {
  const { state, send, busy, error, clear } = counter;
  const [code, type] = useState(param ?? "");
  // Whatever could not be done was about another coat.
  const setCode = (next: string) => {
    clear();
    type(next);
  };
  const [picked, setPicked] = useState<string | null>(null);
  /** `coat`: the one in the volunteer's hand. `listed`: under a code. `old`: what they had on, if it may come back now. */
  const [done, setDone] = useState<{ how: Kind<"collected">["how"]; tagged: boolean; coat: string; listed: boolean; old: SmallCoatDTO | null } | null>(null);
  /** Has somebody said what becomes of the old one? */
  const [settled, setSettled] = useState(false);
  const unit = useUnit();
  const title = <Title small>A child is collecting a coat</Title>;

  if (done) {
    // The closet has looked again, and something on the rail for kids is their size, too.
    const next = done.how === "no" ? state.waiting.find((one) => one.status === "ready" && plainCode(one.code) === plainCode(code)) : undefined;
    // The one that did not fit. Another child may be waiting for just that one.
    const first = state.small.find((one) => one.id === done.coat);
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>{done.how === "tries" ? "It went home with them." : done.how === "fits" ? "It fits. It went home." : next ? `Not this one. ${next.coatTitle ?? "Another one"} is their size too.` : "Not this one. Their place in line is kept."}</Said>
          <p className={ui.text}>
            {done.how === "tries"
              ? "They say on their page whether it fits. If it doesn’t, they keep their place in line. After two weeks without a word it counts as theirs."
              : done.how === "fits"
                ? done.tagged
                  ? "Whoever has the other half of the tag can see that now. They can’t see who, or when."
                  : null
                : [
                    next ? "It is kept for them now, so take it off the rail for kids." : null,
                    first ? (next && !first.keptFor ? `${first.title} goes there instead.` : placeLine(first)) : null,
                    next ? null : "It won’t be offered to this one again.",
                  ]
                    .filter(Boolean)
                    .join(" ")}
          </p>
          {done.how === "fits" && !done.listed && state.waiting.length > 0 ? (
            // Nobody typed a code for this one, so the closet would go on looking for them.
            <p className={ui.text}>
              Were they on the list?{" "}
              <a className={ui.inline} href="#sizes">
                Take their size off it
              </a>
            </p>
          ) : null}
          {done.old ? <LeftOld counter={counter} code={code} coat={done.old} onSettled={() => setSettled(true)} /> : null}
          <WriteAgain counter={counter} />
          {done.old && !settled ? null : next ? (
            <Pair label="Do they try it on?">
              <button type="button" className={ui.go} onClick={() => setDone(null)}>
                They try it on
              </button>
              <a className={ui.go} href="#">
                Another day
              </a>
            </Pair>
          ) : (
            <a className={ui.go} href="#">
              Done
            </a>
          )}
        </div>
      </>
    );
  }

  const kept = state.small.filter((coat) => coat.keptFor !== null);
  const free = state.small.filter((coat) => coat.keptFor === null);
  const off = free.find((one) => one.id === picked) ?? null;
  const coat = code.trim() === "" ? null : (kept.find((one) => plainCode(one.keptFor!) === plainCode(code)) ?? null);
  const size = coat ? state.waiting.find((one) => one.code === coat.keptFor) : undefined;
  const unknown = coat === null && plainCode(code).length >= 6;
  /** Theirs is a good code. There is only nothing for them yet. */
  const early = unknown ? state.waiting.find((one) => plainCode(one.code) === plainCode(code)) : undefined;
  /** Off the rail. If they have said a code, their wait is over with it. */
  const wear = async (one: StaffCoatDTO) => {
    const said = await send((api) => api.act({ act: "small-home", id: one.id, ...(early && { code: early.code }) }));
    if (said) setDone({ how: "fits", tagged: one.no !== null, coat: one.id, listed: Boolean(early), old: said.kind === "collected" ? said.old : null });
  };
  if (off) {
    return (
      <>
        {title}
        <div className={ui.form}>
          <CoatLine coat={off}>{early ? `On the rail for kids. ${early.code} asked for: ${sizeLine(early, unit).toLowerCase()}.` : "On the rail for kids, kept for nobody."}</CoatLine>
          <Trouble error={error} />
          <Pair label="Does it fit?">
            <button type="button" className={ui.go} disabled={busy} onClick={() => void wear(off)}>
              It fits
            </button>
            <button
              type="button"
              className={ui.go}
              onClick={() => {
                clear();
                setPicked(null);
              }}
            >
              It doesn’t
            </button>
          </Pair>
        </div>
      </>
    );
  }
  /** About the coat on this screen. By now another one may be kept under that code. */
  const answer = async (how: Kind<"collected">["how"]) => {
    if (!coat) return;
    const said = await send((api) => api.act({ act: "collected", code, id: coat.id, how }));
    if (said?.kind === "collected") setDone({ how, tagged: coat.no !== null, coat: coat.id, listed: true, old: said.old });
  };
  return (
    <>
      {title}
      <div className={ui.form}>
        <div className={ui.field}>
          <label className={ui.name} htmlFor="pickup">
            Their code
          </label>
          <input id="pickup" className={ui.big} data-code="" enterKeyHint="done" onKeyDown={onward} autoComplete="off" autoCapitalize="characters" spellCheck={false} size={8} maxLength={12} value={code} onChange={(event) => setCode(event.target.value)} aria-describedby="pickup-how" />
          <p id="pickup-how" className={ui.how}>
            Three letters and three digits. Don’t ask for a name.
          </p>
        </div>
        {coat ? (
          <>
            <CoatLine coat={coat}>{size ? `They asked for: ${sizeLine(size, unit).toLowerCase()}.` : null}</CoatLine>
            <Trouble error={error} />
            <Pair label="Does it fit?">
              <button type="button" className={ui.go} disabled={busy} onClick={() => void answer("fits")}>
                It fits
              </button>
              <button type="button" className={ui.go} disabled={busy} onClick={() => void answer("no")}>
                It doesn’t
              </button>
            </Pair>
            {/* Only from the pool: they can say on their page how it went. */}
            {size && size.has !== null ? (
              <button type="button" className={ui.plain} disabled={busy} onClick={() => void answer("tries")}>
                They try it on at home
              </button>
            ) : null}
          </>
        ) : (
          <>
            {/* The coat may be gone because somebody was quicker. That is said here, where the page has gone back to. */}
            <Trouble error={unknown && !early ? toUiError({ code: "CODE_UNKNOWN" }) : error} />
            {early ? (
              <p role="status" className={ui.text}>
                {early.status === "asked" ? `Nobody has read the size of ${early.code} yet.` : `No coat is kept for ${early.code} right now.${free.length > 0 ? " Look on the rail for kids." : ""}`}
              </p>
            ) : null}
            {early?.status === "asked" ? (
              <a className={ui.inline} href="#sizes">
                Put it on the list first
              </a>
            ) : null}
            {kept.length > 0 ? (
              <Rack label="Kept for a child" coats={kept} onPick={(one) => setCode(one.keptFor ?? "")} note={(one) => one.keptFor} />
            ) : (
              <p className={ui.text}>No coat is being kept for a child right now.</p>
            )}
            <Rack
              label="Or off the rail for kids"
              coats={free}
              onPick={(one) => {
                clear();
                setPicked(one.id);
              }}
            />
          </>
        )}
      </div>
    </>
  );
};

/* --------------------------- we didn't have it -------------------------- */

export const Missing: Task = ({ counter: { api, state, send, busy, error } }) => {
  const [size, setSize] = useState("");
  const [tried, setTried] = useState(false);
  const [sleeve, width] = [useLength("sleeveReach"), useLength("flatWidth")];
  const [done, setDone] = useState<(Kind<"missing"> & { show: boolean }) | null>(null);
  const unit = useUnit();
  const title = <Title>We didn’t have their size</Title>;

  if (done) {
    const link = `${window.location.origin}${pageAt(`${api.where === "practice" ? "/practice" : ""}/small`)}#k=${done.key}`;
    const theirs = state.waiting.find((one) => one.code === done.code);
    const nos = theirs?.tags ?? [];
    const asks = state.coats.find((coat) => coat.ask !== null && coat.no !== null && nos.includes(coat.no));
    const here = theirs?.status === "ready" ? theirs.coatTitle : null;
    return (
      <>
        {title}
        <div className={ui.form}>
          <Said>
            {here ? `${here} fits. Keep it behind the counter.` : "We are looking for it."} Their code is {done.code}.
          </Said>
          {theirs ? <p className={ui.text}>{sizeLine(theirs, unit)}.</p> : null}
          <TheirPage link={link} label="The family’s private link" shows="when a coat is here" practice={state.practice}>
            We can’t reach them, so without it they have to ask.
          </TheirPage>
          {done.show && !here ? (
            <p className={ui.text}>{asks?.ask ? `Write this on the paper ${nos.length === 1 ? "tag" : "tags"} of ${nos.join(", ")}: ${paperLine(asks.ask, unit)}` : "Every tag is asking for another size right now. A coat you hang later will ask for this one."}</p>
          ) : null}
          {here ? (
            <Pair label="Do they try it on?">
              <a className={ui.go} href={`#collect/${done.code}`}>
                They try it on
              </a>
              <a className={ui.go} href="#">
                Another day
              </a>
            </Pair>
          ) : (
            <a className={ui.go} href="#">
              Done
            </a>
          )}
        </div>
      </>
    );
  }

  const submit = async (show: boolean, form: HTMLFormElement | null) => {
    setTried(true);
    if (sleeve.um === null || width.um === null) return toFirstGap(form);
    const [sleeveReach, flatWidth] = [sleeve.um, width.um];
    const said = await send((to) => to.act({ act: "missing", size: size.trim(), sleeveReach, flatWidth, show }));
    if (said?.kind === "missing") setDone({ ...said, show });
  };
  return (
    <>
      {title}
      <form className={ui.form} noValidate onSubmit={(event) => event.preventDefault()} onKeyDown={onward}>
        <Lengths
          fields={[
            ["sleeveReach", sleeve],
            ["flatWidth", width],
          ]}
          strict={tried}
        >
          <div data-first="">
            <label className={ui.name} htmlFor="size">
              Size
            </label>
            <input id="size" className={ui.big} enterKeyHint="next" autoComplete="off" size={4} maxLength={12} value={size} onChange={(event) => setSize(event.target.value)} />
          </div>
        </Lengths>
        <p className={ui.text}>No name, no age, no photo. Ask which they want:</p>
        <Trouble error={error} />
        <Pair label="May the size be on a tag?">
          <button type="button" className={ui.go} disabled={busy} onClick={(event) => void submit(true, event.currentTarget.form)}>
            Put the size on a tag
          </button>
          <button type="button" className={ui.go} disabled={busy} onClick={(event) => void submit(false, event.currentTarget.form)}>
            Look quietly, on no tag
          </button>
        </Pair>
      </form>
    </>
  );
};
