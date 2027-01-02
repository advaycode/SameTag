"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

import { beforeLine, day, listOf, sizeLine } from "@/lib/closet/words";
import { leaveHash } from "@/lib/client/hash";
import { gently, onward, toGap } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";
import { UM_PER_CM } from "@/lib/measure/units";
import { CARDS, type HookDTO, type SmallCoatDTO } from "@/lib/shared/contract";

import { EmptyFor, HungCoat, Mitten, Rail, cuffs, extent } from "../things/Hung";
import { KeepLink } from "../ui/KeepLink";
import { Lengths, useLength } from "../ui/Length";
import { Choice, Pair } from "../ui/Pair";
import { Pickup } from "../ui/Pickup";
import { PracticeNote } from "../ui/PracticeNote";
import { useSay } from "../ui/Say";
import { Trouble } from "../ui/Trouble";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import { Picture } from "./Cards";
import { Join } from "./Join";
import styles from "./pool.module.css";
import type { Pool } from "./usePool";

const spoken = (code: string) => code.replace(/-/g, " ");

const HEAD: Record<HookDTO["status"], (card: string) => string> = {
  asked: (card) => `We will look for the ${card}’s coat.`,
  waiting: (card) => `We are looking for the ${card}’s coat.`,
  ready: (card) => `A coat is here for the ${card}.`,
  tries: (card) => `Does it fit the ${card}?`,
  fits: (card) => `The ${card} has a coat that fits.`,
};

/** Inside a sentence. One that did not come from here has no name. */
const called = ({ title }: SmallCoatDTO) => (title ? `the ${title.charAt(0).toLowerCase()}${title.slice(1)}` : "the old coat");
const first = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What there is to hear about one of them. Another coat for the same kid is news, too. */
const stateOf = ({ status, coat }: HookDTO) => `${status} ${coat?.id ?? ""}`;
const newsOf = ({ card, status, coat }: HookDTO) => `${HEAD[status](card)}${coat?.title ? ` ${coat.title}.` : ""}`;

/** Everything behind one private link: a hook for each kid. */
export function Hooks({ pool, hooks, practice }: { pool: Pool; hooks: readonly HookDTO[]; practice: boolean }) {
  /** There is a form for one more. */
  const [more, setMore] = useState(false);
  /** The one they have put up last. */
  const [newest, setNewest] = useState<string | null>(null);
  const [link, setLink] = useState<"asks" | "new" | null>(null);
  const say = useSay();

  const form = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const had = useRef(false);
  useEffect(() => {
    if (more) {
      form.current?.scrollIntoView({ behavior: gently(), block: "start" });
      form.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    } else if (had.current && document.activeElement === document.body) opener.current?.focus();
    had.current = more;
  }, [more]);

  const question = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (link === "asks") question.current?.querySelector<HTMLElement>("[role=group]")?.focus();
  }, [link]);

  // What has become of one of them while the page was open.
  const before = useRef(new Map(hooks.map((hook) => [hook.id, stateOf(hook)])));
  useEffect(() => {
    for (const hook of hooks) if (before.current.has(hook.id) && before.current.get(hook.id) !== stateOf(hook)) say(newsOf(hook));
    before.current = new Map(hooks.map((hook) => [hook.id, stateOf(hook)]));
  }, [hooks, say]);

  const ready = hooks.find(({ status }) => status === "ready");
  const open = hooks.find(({ status }) => status === "asked" || status === "waiting");
  const one = hooks.length === 1 ? hooks[0]!.card : null;
  return (
    <>
      <div className={styles.behind} data-one={one !== null || undefined}>
        <h1 className="sr">{one ? `The ${one}’s hook` : "Your hooks"}</h1>
        <div className={styles.save}>
          <KeepLink practice={practice} renewed={link === "new"} wide />
          <Trouble error={pool.unheard} />
        </div>
        <ul className={styles.hooks}>
          {hooks.map((hook) => (
            <Hook key={hook.id} pool={pool} hook={hook} practice={practice} newest={hook.id === newest} />
          ))}
        </ul>
        <div className={styles.link}>
          <div>
            {hooks.length < CARDS.length && !more && (
              <button ref={opener} type="button" className={ui.plain} onClick={() => setMore(true)}>
                Put up another hook
              </button>
            )}
            <p>
              Once a volunteer has read it, a hook hangs for about a year after you last open this page. Once a coat fits, we delete the size. Only a tag that went home with a coat still says the sleeve.{" "}
              <button
                type="button"
                className={ui.inline}
                onClick={() => {
                  leaveHash();
                  window.scrollTo(0, 0);
                }}
              >
                See how the pool works
              </button>
            </p>
          </div>
          <div ref={question}>
            <p>
              {one ? `Only you know who the ${one} is.` : "Only you know who they are."}
              {link !== "asks" && (
                <>
                  {" "}
                  Somebody else has this link?{" "}
                  <button type="button" className={ui.inline} onClick={() => setLink("asks")}>
                    Make a new one
                  </button>
                </>
              )}
            </p>
            <Trouble error={pool.errorBy("link")} />
            {link === "asks" && (
              <Pair label="Make a new link?">
                <button type="button" className={ui.go} disabled={pool.asking} onClick={() => void pool.act({ act: "new-link" }, "link").then((done) => done && setLink("new"))}>
                  Yes, the old one stops working
                </button>
                <button type="button" className={ui.go} disabled={pool.between} onClick={() => setLink(null)}>
                  No, keep this one
                </button>
              </Pair>
            )}
            {practice && <PracticeNote task={ready ? `collect/${ready.code}` : open ? (open.status === "asked" ? "sizes" : "small") : null} />}
          </div>
        </div>
      </div>
      {more && (
        <div ref={form} className={styles.front}>
          <Join
            pool={pool}
            used={hooks.map(({ card }) => card)}
            another
            onUp={(id) => {
              setNewest(id);
              setMore(false);
            }}
            onDone={() => setMore(false)}
          />
        </div>
      )}
    </>
  );
}

/** What takes the place of the buttons under a hook. */
type Asks = "down" | "other" | null;

function Hook({ pool, hook, practice, newest }: { pool: Pool; hook: HookDTO; practice: boolean; newest: boolean }) {
  const unit = useUnit();
  const { id, card, code, status, show, sleeveReach, flatWidth, has, coat, from, wears, old, back, until, pickup } = hook;
  const [asks, setAsks] = useState<Asks>(null);

  // To a new one, wherever it hangs.
  const here = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!newest) return;
    window.scrollTo(0, 0);
    here.current?.scrollIntoView({ block: "nearest" });
    here.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [newest]);

  // The keyboard goes along to what is asked, and back to the button that it came from.
  const asked = useRef<Asks>(null);
  useEffect(() => {
    const to = asks === "other" ? "form input" : asks === "down" ? "[role=group]" : asked.current ? `[data-asks=${asked.current}]` : null;
    if (to) (here.current?.querySelector<HTMLElement>(to) ?? here.current?.querySelector<HTMLElement>("h2"))?.focus();
    asked.current = asks;
  }, [asks]);

  const hangs = coat ?? (status === "fits" ? wears : null);
  const reachCm = sleeveReach === null ? null : sleeveReach / UM_PER_CM;
  const ends = hangs?.hung ? cuffs(hangs.hung) : null;
  // What fits comes down to the hands. Before that nobody knows.
  const out = status === "fits" ? 0 : 2;
  // How far down it goes, with the mittens.
  const down = hangs ? extent(hangs).down + 16 : (reachCm ?? 45) + 16;
  return (
    <li ref={here} className={styles.hook} data-hook={id} data-fresh={useFresh(`${stateOf(hook)} ${show}`)} style={{ "--down": down.toFixed(1) } as CSSProperties}>
      <div className={styles.hanging}>
        <Rail className={styles.short} />
        <Picture card={card} className={styles.over} />
        <div className={styles.at}>
          {hangs ? (
            <HungCoat hung={hangs.hung} lengths={hangs.lengths} title={hangs.title} color={hangs.color} small eager>
              {ends && (
                <>
                  <Mitten side="left" cuff={ends.left} out={out} />
                  <Mitten side="right" cuff={ends.right} out={out} />
                </>
              )}
            </HungCoat>
          ) : (
            <EmptyFor reachCm={reachCm ?? 45} />
          )}
        </div>
      </div>
      <div className={styles.about}>
        <h2 className={ui.head} tabIndex={-1}>
          {HEAD[status](card)}
        </h2>
        {status === "ready" && (
          <p className={ui.text}>
            Say{" "}
            <strong className={styles.code} aria-label={spoken(code)}>
              {code}
            </strong>{" "}
            at the counter{until && ` ${beforeLine(until)}`}.{has && " If nobody at home needs the old coat, bring it if you can. It may fit a smaller kid. If not, come anyway."}
          </p>
        )}
        {status === "ready" && <Pickup practice={practice} place={pickup} />}
        {status === "tries" && coat && (
          <p className={ui.text}>
            {from ? `${first(called(coat))} got too small for the ${from}. Try it on, and say here if it fits.` : `Try ${called(coat)} on at home, and say here if it fits.${until ? ` On ${day(until)} it counts as theirs.` : ""}`}
          </p>
        )}
        {(status === "asked" || status === "waiting") && (
          <>
            <p className={ui.text}>
              {sizeLine({ sleeveReach, flatWidth }, unit)}. {has ? "Has one that is too small." : "Has no coat."}
            </p>
            <p className={ui.text}>
              {status === "asked" ? "A volunteer reads it first. " : ""}
              {show ? "The sleeve length goes on the next free tag, with no name." : "It is on no tag."} Look here again to see if one has come.
            </p>
          </>
        )}
        {status === "fits" && (
          <p className={ui.text}>
            {old ? `${first(called(old))} got too small. If nobody at home needs it, bring it any day. It may fit a smaller kid.` : "When it gets too small, we look for a bigger one, and this one can go to a smaller kid."}
          </p>
        )}
        {back.length > 0 && (
          <p className={ui.text}>
            Bring {listOf(back.map(called))} back when you can. {back.length > 1 ? "They may fit other kids." : "It may fit another kid."}
          </p>
        )}
        <Trouble error={pool.errorBy(id)} />
        {asks === "other" ? (
          <Measure pool={pool} hook={hook} onDone={() => setAsks(null)} />
        ) : asks === "down" ? (
          <Pair label={`Take the ${card} down?`}>
            <button type="button" className={ui.go} disabled={pool.busy} onClick={() => void pool.act({ act: "take-down", id }, id)}>
              Yes, take it down
            </button>
            <button type="button" className={ui.go} onClick={() => setAsks(null)}>
              No, keep it
            </button>
          </Pair>
        ) : (
          <div className={styles.acts}>
            {status === "tries" && coat && (
              <Pair>
                <button type="button" className={ui.go} disabled={pool.busy} onClick={() => void pool.act({ act: "it-fits", id, coat: coat.id }, id)}>
                  It fits
                </button>
                <button type="button" className={ui.go} disabled={pool.busy} onClick={() => void pool.act({ act: "not-this-one", id, coat: coat.id }, id)}>
                  It doesn’t fit
                </button>
              </Pair>
            )}
            {status === "fits" && (
              <button type="button" className={ui.go} data-asks="other" onClick={() => setAsks("other")}>
                It got too small
              </button>
            )}
            {status === "ready" && coat && (
              <button type="button" className={ui.plain} disabled={pool.busy} onClick={() => void pool.act({ act: "not-this-one", id, coat: coat.id }, id)}>
                Not this one
              </button>
            )}
            {(status === "asked" || status === "waiting") && (
              <>
                <button type="button" className={ui.plain} data-asks="other" onClick={() => setAsks("other")}>
                  Measure again
                </button>
                <button type="button" className={ui.plain} disabled={pool.busy} onClick={() => void pool.act({ act: show ? "keep-private" : "show", id }, id)}>
                  {show ? "Keep the size off the tags" : "Put the size on a tag"}
                </button>
              </>
            )}
            <button type="button" className={ui.plain} data-asks="down" onClick={() => setAsks("down")}>
              Take this hook down
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

/** Two new lengths for the same kid. */
function Measure({ pool, hook, onDone }: { pool: Pool; hook: HookDTO; onDone: () => void }) {
  const [sleeve, width] = [useLength("sleeveReach"), useLength("flatWidth")];
  const [has, setHas] = useState<"small" | "none">(hook.has ? "small" : "none");
  const [asked, setAsked] = useState(false);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const send = async () => {
    setAsked(true);
    sleeve.done();
    width.done();
    if (sleeve.um === null || width.um === null) return toGap(form.current, "input[aria-invalid]");
    if (await pool.act({ act: "measure", id: hook.id, sleeveReach: sleeve.um, flatWidth: width.um, has: has === "small" }, hook.id)) onDone();
  };
  return (
    <form ref={form} className={ui.form} onSubmit={(event) => event.preventDefault()} onInput={pool.clear} onKeyDown={onward}>
      <div className={styles.measure}>
        <p className={ui.name}>Measure a hoodie or a jacket that fits them now.</p>
        <Lengths fields={[["sleeveReach", sleeve], ["flatWidth", width]]} strict={asked} />
      </div>
      <Choice
        question="What coat do they have?"
        name={`${id}-has`}
        value={has}
        options={[
          { value: "small", text: "One that is too small" },
          { value: "none", text: "None" },
        ]}
        onChange={setHas}
      />
      <Pair>
        <button type="button" className={ui.go} disabled={pool.busy} onClick={() => void send()}>
          Look for one
        </button>
        <button type="button" className={ui.go} onClick={onDone}>
          Not now
        </button>
      </Pair>
    </form>
  );
}
