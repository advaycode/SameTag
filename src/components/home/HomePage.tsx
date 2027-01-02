"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { halfOf, pageAt } from "@/lib/client/address";
import type { Where } from "@/lib/client/api";
import { holdPlace } from "@/lib/client/place";
import { useUnit } from "@/lib/client/unit";
import { onWall } from "@/lib/client/wall";
import type { Stage } from "@/lib/closet/stage";
import { count, day, halved, sizeLine } from "@/lib/closet/words";
import type { ClosetResponse, CoatDTO } from "@/lib/shared/contract";
import { priceLine, tagLines } from "@/lib/tag/shape";

import { passage } from "../passage/passage";
import { LooseMitten, Tag, TagBack, TagShadow } from "../things/Tag";
import { Places } from "../ui/Places";
import { SayProvider, useSay } from "../ui/Say";
import { Step } from "../ui/Step";
import ui from "../ui/ui.module.css";
import { useFresh } from "../ui/useFresh";
import styles from "./home.module.css";
import { HowView } from "./HowView";
import { PhotoView } from "./PhotoView";
import type { RailCoat } from "./rack/draw";
import type { Place } from "./rack/model";
import { Room } from "./rack/room";
import { hasNews, REMOVED, Status } from "./Status";
import { BackOfTag, TakeView } from "./TakeView";
import { useHome, type Forgotten, type Home } from "./useHome";
import { Wall } from "./Wall";

/**
 * The front page. Somebody stands behind a clothes rail. Slide a coat past
 * them and they are wearing it. Its tag says what it asks for.
 */

interface HomePageProps {
  where: Where;
  wall: string;
  data: ClosetResponse;
}

export function HomePage(props: HomePageProps) {
  return (
    <SayProvider>
      <Front {...props} />
    </SayProvider>
  );
}

const placesOf = (home: Home): Place[] =>
  Array.from({ length: home.closet.coats.length + 1 }, (_, at) => {
    const { coat, stage } = home.standing(at);
    return { id: coat?.id ?? null, worn: stage.worn, picture: stage.picture?.url ?? null };
  });

const railOf = (coats: readonly CoatDTO[]): RailCoat[] => coats.map(({ id, title, color, hung }) => ({ id, title, color, hung }));

/** The coat in this place first, then its neighbours, and so on. */
const fromTheFront = (coats: readonly CoatDTO[], place: number): CoatDTO[] => {
  const far = new Map(coats.map((coat, i) => [coat, Math.abs(i + 1 - place)]));
  return [...coats].sort((a, b) => far.get(a)! - far.get(b)!);
};

const alike = (a: Stage, b: Stage) => a.picture?.url === b.picture?.url && a.worn === b.worn;

function Front({ where, wall, data }: HomePageProps) {
  const home = useHome(where, data);
  const { closet, view, at } = home;
  const say = useSay();

  /** What is on the screen. A coat has to pass by before it can be anything else. */
  const [shown, setShown] = useState<{ at: number; stage: Stage }>(() => ({ at: home.at, stage: home.stage }));
  const [worded, setWorded] = useState(home.at);
  const [flat, setFlat] = useState(false);
  const [open, setOpen] = useState(false);
  const stage = shown.at === at && alike(shown.stage, home.stage) ? home.stage : shown.stage;
  const coat = closet.coats[shown.at - 1] ?? null;

  const root = useRef<HTMLElement>(null);
  const set = useRef<HTMLDivElement>(null);
  const far = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLElement>(null);
  const right = useRef<HTMLElement>(null);
  const rack = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const room = useRef<Room | null>(null);

  const latest = useRef(home);
  useEffect(() => {
    latest.current = home;
  });

  useEffect(() => {
    const now = latest.current;
    const { bare } = now.closet;
    const opening = document.documentElement.dataset.opening !== undefined && now.closet.coats[now.at - 1]?.ask != null;
    const one = new Room(
      { root: root.current!, set: set.current!, far: far.current!, tag: tag.current!, mittens: [left.current!, right.current!], rack: rack.current! },
      {
        show: (place) => {
          const here = latest.current.standing(place);
          setShown({ at: place, stage: here.stage });
          if (document.activeElement !== slider.current) say(here.coat ? `Number ${here.coat.no}. ${here.coat.title}.` : "No coat.");
        },
        // What a button does is about the coat whose name stands above it.
        word: (place) => {
          setWorded(place);
          latest.current.go(place);
        },
        flat: () => setTimeout(() => setFlat(true), 0),
        opened: () => {
          delete document.documentElement.dataset.opening;
          setOpen(true);
          try {
            sessionStorage.setItem("sametag:opened", "1");
          } catch {
            /* then it opens once more next time */
          }
        },
      },
      // On its first pass this page does not know yet what is open.
      { places: placesOf(now), coats: railOf(now.closet.coats), at: now.at, aspect: bare ? bare.width / bare.height : 0.75, view: window.location.hash === "#how" ? "how" : now.view, opening },
    );
    room.current = one;
    return () => {
      room.current = null;
      one.close();
    };
  }, [say]);

  const places = placesOf(home);
  const known = JSON.stringify([places, at]);
  useEffect(() => {
    const now = latest.current;
    const settled = room.current?.set(placesOf(now), railOf(now.closet.coats), now.at);
    if (!settled) return;
    const later = setTimeout(() => {
      setShown({ at: now.at, stage: now.stage });
      setWorded(now.at);
    }, 0);
    return () => clearTimeout(later);
  }, [known]);

  // The way to the children's coats needs a few things. Nobody has to wait for them.
  useEffect(() => {
    if (open) void passage.prepare(fromTheFront(latest.current.closet.coats, latest.current.at));
  }, [open, known]);
  const router = useRouter();
  const goThrough = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const { left: x, top: y, width, height } = event.currentTarget.getBoundingClientRect();
    const on = passage.through({
      hole: room.current?.hole(coat?.ask != null) ?? { x: x + width / 2, y: y + height / 2, k: 1, turn: 0, open: false },
      coats: fromTheFront(closet.coats, shown.at),
      wall,
      look: (views) => room.current?.leave(views),
      go: () => router.push(href),
      href: pageAt(href),
    });
    if (on) event.preventDefault();
  };

  const tagged = coat !== null;
  useEffect(() => room.current?.tagged(tagged), [tagged]);
  const fresh = useFresh(view === "rail" ? view : `${view} ${coat?.state}`);

  // What has the keyboard may go at any time: "See it on me" while the picture is being made, a form that was sent, the tag of a coat
  // that went home. Then what is open is what it is about, or else the name of the coat.
  useEffect(() => holdPlace(() => document.querySelector("[data-for]") ?? document.querySelector("main h2")), []);
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLElement>(null);
  // Before anything in what opens takes the keyboard. From a tag to the photo and back, it is still what opened the tag.
  useLayoutEffect(() => {
    if (view !== "rail") opener.current ??= document.activeElement as HTMLElement | null;
  }, [view]);
  useEffect(() => {
    room.current?.view(view);
    if (view !== "rail") {
      window.scrollTo({ top: 0 });
      // What they have to agree to has it already.
      if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    } else if (opener.current) {
      if (opener.current.isConnected) opener.current.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [view]);

  const { close } = home;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (view !== "rail") {
        if (event.key === "Escape") close();
        return;
      }
      const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (by === 0 || (event.target as Element).closest("input:not([type=range])")) return;
      event.preventDefault();
      room.current?.slide(by);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, view]);

  const [back, setBack] = useState(false);
  /** Somebody on the rail asked how the picture was made. That is on the back. */
  const [backFirst, setBackFirst] = useState(false);
  /** The coat whose tag was torn just now. */
  const [tornFor, setTornFor] = useState<string | null>(null);
  const torn = tornFor !== null && coat?.id === tornFor;
  const [was, setWas] = useState(view);
  if (was !== view) {
    setWas(view);
    // However the last one was put down, a tag is picked up with its front towards you, unless the back was asked for.
    if (view === "tag") setBack(backFirst);
    else setBackFirst(false);
  }
  // It tears once, and not again each time that coat comes back in front.
  if (tornFor !== null && !torn) setTornFor(null);
  const turned = view === "tag" && back;
  const turning = useFresh(String(back));

  const pictures = useMemo(() => {
    const urls = new Map<string, { url: string; width: number; height: number }>();
    for (const one of [stage.picture, home.stage.picture, ...[-1, 1].map((by) => (closet.coats[shown.at + by - 1] || shown.at + by === 0 ? home.standing(shown.at + by).stage.picture : null))]) if (one) urls.set(one.url, one);
    return [...urls.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `known` says when any of them changed
  }, [known, shown.at, stage.picture]);

  const inFront = home.standing(at).coat;
  const about = home.standing(worded);
  /** Nobody is wearing it, so it hangs beside them. On a phone that is in front of the words. */
  const beside = about.coat !== null && !about.stage.worn;
  const low = beside || places.some(({ id, worn }) => id !== null && !worn);
  // Behind a visitor is the wall of their own photo. A room may have another wall on its right: see `paint` in ./Wall for the menu, which is all that is written there.
  const [behind] = (stage.who === "me" ? stage.picture : closet.bare)?.wall ?? [wall];
  const said = coat ? `Tag number ${coat.no}. ${tagLines(coat.ask).join(" ")}` : "";

  return (
    <main
      ref={root}
      className={styles.room}
      style={{ "--wall": behind, "--on-wall": onWall(behind) } as CSSProperties}
      data-room=""
      data-view={view}
      data-flat={flat || undefined}
      data-open={open || undefined}
      data-fresh={fresh}
    >
      <div ref={set} className={styles.set}>
        <div ref={far} className={styles.far}>
          {closet.bare && <Wall url={closet.bare.url} wall={closet.bare.wall} on={stage.who === "volunteer"} />}
          {home.see.photo && <Wall url={home.see.photo.url} wall={home.see.photo.wall} on={stage.who === "me"} />}
          <div className={styles.person}>
            {pictures.map(({ url, width, height }) => {
              const on = url === stage.picture?.url;
              return <img key={url} src={url} width={width} height={height} alt={on ? stage.alt : ""} data-on={on || undefined} aria-hidden={!on || undefined} decoding="sync" draggable={false} />;
            })}
          </div>
        </div>

        <div ref={tag} className={styles.tag} data-back={turned || undefined}>
          <div className={styles.shade}>
            {coat?.state === "mine" && !turned ? (
              <>
                <div className={styles.upper}>
                  <TagShadow half="upper" />
                </div>
                <div className={styles.lower} data-torn={torn || undefined}>
                  <TagShadow half="lower" />
                </div>
              </>
            ) : (
              <TagShadow />
            )}
          </div>
          <div className={styles.card}>
            <div className={styles.face} aria-hidden="true">
              {coat && <Card coat={coat} torn={torn} />}
              <LooseMitten ref={left} side="left" className={coat?.ask ? styles.mitten : styles.none} />
              <LooseMitten ref={right} side="right" className={coat?.ask ? styles.mitten : styles.none} />
            </div>
            <div className={styles.behind} aria-hidden={!turned || undefined}>
              {view === "tag" && coat && (
                <>
                  <TagBack ask={coat.ask !== null} />
                  <div className={styles.made}>
                    <BackOfTag home={home} />
                  </div>
                </>
              )}
            </div>
          </div>
          <button type="button" className={styles.press} aria-label={view === "tag" ? "Put the tag back" : said} aria-expanded={view === "tag"} onClick={() => (view === "tag" ? close() : (room.current?.stay(shown.at), home.open("tag")))} />
        </div>

        {/* In front it hangs there for as long as nobody wears it. */}
        {flat &&
          [-1, coat && !stage.worn ? 0 : 1].map((side) => {
            const hung = closet.coats[shown.at - 1 + side]?.hung;
            const size = hung && { "--wide": hung.width / hung.ppcm, "--up": hung.hook[1] / hung.ppcm };
            return hung && <img key={side} src={hung.url} width={hung.width} height={hung.height} alt="" className={styles.hanging} data-side={side < 0 ? "left" : "right"} style={size as CSSProperties} draggable={false} />;
          })}
        <canvas ref={rack} className={styles.rack} aria-hidden="true" />
      </div>

      <Places where={where} here={view === "how" ? "how" : "coats"} front={{ coats: close, how: () => home.open("how"), kids: goThrough }} className={styles.top} />
      <input
        ref={slider}
        className={styles.slider}
        type="range"
        min={0}
        max={closet.coats.length}
        value={at}
        aria-label="Coats on the rail"
        aria-valuetext={inFront ? `Number ${inFront.no}, ${inFront.title}` : "No coat"}
        disabled={view !== "rail"}
        onChange={(event) => room.current?.slideTo(Number(event.target.value))}
      />
      <i className={styles.ring} />
      <Arrows home={home} low={low} slide={(by) => room.current?.slide(by, 1)} />

      <section className={styles.words} data-words="" data-beside={beside || undefined} data-news={hasNews(home) || undefined} inert={view !== "rail"} onClick={({ target }) => (target as Element).closest("button:not([data-own] *)") && room.current?.stay(at)}>
        <Words
          home={home}
          at={worded}
          onHow={() => {
            setBackFirst(true);
            home.open("tag");
          }}
        />
      </section>

      {view !== "rail" && (
        <section ref={panel} className={styles.reading} data-for={view} data-words="" data-beside={beside || undefined} tabIndex={-1} aria-label={view === "how" ? "How it works" : view === "tag" ? said : "See it on me"}>
          {view === "how" ? (
            <HowView practice={closet.practice} close={close} />
          ) : view === "tag" ? (
            <>
              <TakeView
                home={home}
                onTorn={() => {
                  setBack(false);
                  setTornFor(coat?.id ?? null);
                }}
              />
              <p className={styles.more} data-fresh={turning}>
                <button type="button" className={ui.plain} aria-expanded={back} onClick={() => setBack((now) => !now)}>
                  {back ? "Turn the tag round again" : "How was this picture made?"}
                </button>
                <button type="button" className={ui.plain} onClick={close}>
                  Back to the rail
                </button>
              </p>
              <p>{stage.note}</p>
            </>
          ) : (
            <>
              <PhotoView home={home} />
              <p className={styles.behindIt}>{stage.note}</p>
            </>
          )}
        </section>
      )}
    </main>
  );
}

/**
 * To the coat before this one and to the one after it, each on a tag that lies on the coat it is about. At an end of the rail
 * one of them has nothing to do, but it stays: whoever got there with the keyboard is still on it. `low`: somewhere on this rail
 * is a coat that nobody wears. On a phone its tag hangs where the arrow would be, so the arrow is lower, on every coat: if it
 * only made room for that one, the tag would come up under the thumb that is about to press again.
 */
function Arrows({ home: { closet, at }, low, slide }: { home: Home; low: boolean; slide: (by: 1 | -1) => void }) {
  if (closet.coats.length === 0) return null;
  return ([-1, 1] as const).map((by) => {
    const next = closet.coats[at - 1 + by];
    const way = by < 0 ? "previous" : "next";
    return (
      <button key={by} type="button" className={styles.arrow} data-side={by < 0 ? "left" : "right"} data-low={low || undefined} aria-disabled={!next || undefined} aria-label={next ? `See the ${way} coat: ${next.title}` : `No ${way} coat`} onClick={() => next && slide(by)}>
        <span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M22 12H5M12 4.5 4.5 12l7.5 7.5" />
          </svg>
        </span>
      </button>
    );
  });
}

/** Whole on the rail. Once it is theirs, the lower half is theirs too. */
function Card({ coat, torn }: { coat: CoatDTO; torn: boolean }) {
  if (coat.state !== "mine") return <Tag no={coat.no} ask={coat.ask} mittens={false} label="" />;
  return (
    <>
      <div className={styles.upper}>
        <Tag no={coat.no} ask={coat.ask} half="upper" mittens={false} label="" />
      </div>
      <div className={styles.lower} data-torn={torn || undefined}>
        <Tag no={coat.no} ask={coat.ask} half="lower" label="" />
      </div>
    </>
  );
}

interface WordsProps {
  home: Home;
  at: number;
  onHow: () => void;
}

function Words({ home, at, onHow }: WordsProps) {
  const { closet, seeing, see } = home;
  const { coat, look, stage } = home.standing(at);
  const unit = useUnit();
  const say = useSay();
  const [removed, setRemoved] = useState<Forgotten | null>(null);
  const removedLine = (what: Forgotten) =>
    closet.practice ? "The picture is gone." : what === "gone" && closet.tryOn.mode === "simulation" ? "Gone from this page and from this server." : REMOVED_LINE[what];
  const forget = () =>
    void seeing.forget().then((what) => {
      setRemoved(what);
      say(removedLine(what));
    });
  const me = stage.who === "me";
  const waiting = look?.phase === "working";
  // After a reload the photo is gone from the page, but not from the server.
  const holds = see.photo !== null || (closet.tryOn.holds && !closet.practice && !removed);
  // While a picture is made the buttons are gone, and what stood below them is in their place.
  const fresh = useFresh(`${look?.phase} ${me} ${holds} ${removed}`);
  const title = coat?.title ?? "No coat yet";
  const longest = Math.max(...title.split(/[\s-]+/).map((word) => word.length));

  return (
    <>
      <Step no={me || waiting ? 2 : 1} className={styles.what} after={coat ? <><span className="sr">Coat </span>{at} of {closet.coats.length}</> : closet.coats.length > 0 && count(closet.coats.length, "coat")} />
      {home.lost && (
        <p role="status" className={styles.lost}>
          {home.lost.theirs ? (
            <>
              Number {home.lost.no} has gone home with you.{" "}
              <Link className={ui.inline} href={halfOf(home.api.where, home.lost.theirs)} prefetch={false}>
                See your half of its tag
              </Link>
            </>
          ) : (
            `Number ${home.lost.no} has just left the rail. This is the next one.`
          )}
        </p>
      )}
      <h2 className={styles.name} style={{ "--longest": longest, "--two": halved(title) } as CSSProperties}>
        {title}
      </h2>
      {coat && <p className={styles.price}>{coat.state === "mine" ? mineLine(home, coat) : coat.state === "aside" ? "Someone is coming for this one." : priceLine(coat.ask)}</p>}
      <p className={styles.size}>{coat ? sizeLine(coat.lengths, unit, "This coat") : closet.coats.length > 0 ? "Slide a coat in front of them." : "Nothing hangs here right now."}</p>
      <p className={styles.note}>
        {stage.note}
        {stage.worn && (
          <>
            {stage.note.endsWith(".") ? " " : ". "}
            {/* On a phone it is only "How?". */}
            <button type="button" className={`${ui.inline} ${styles.how}`} aria-label="How was this picture made?" onClick={onHow}>
              How<span> was this picture made</span>?
            </button>
          </>
        )}
      </p>
      {coat && (
        <div className={styles.now}>
          <Status home={home} />
        </div>
      )}
      <div className={styles.slips} data-waiting={waiting || undefined} data-fresh={fresh}>
        {coat && !waiting && (!me || look?.phase !== "ready") && look?.phase !== "error" && look?.phase !== "stalled" && (
          <button
            type="button"
            className={ui.go}
            onClick={() => {
              setRemoved(null);
              if (look?.phase === "ready") seeing.showVolunteer(false);
              else seeing.start();
            }}
          >
            {look?.phase === "ready" ? "Show me again" : "See it on me"}
          </button>
        )}
        {coat && coat.state !== "aside" && (
          <button type="button" className={ui.go} onClick={() => home.open("tag")}>
            {coat.state === "mine" ? "Your tag" : "Take it"}
          </button>
        )}
      </div>
      {(holds || removed) && (
        // These are about the visitor and not about the coat in front, so they do not hold the rail.
        <p className={styles.more} data-own="" data-fresh={fresh}>
          {me && !waiting && (
            <button type="button" className={ui.plain} onClick={() => seeing.showVolunteer(true)}>
              Show the volunteer
            </button>
          )}
          {holds && (
            <button type="button" className={ui.plain} onClick={forget}>
              {closet.practice ? "Remove my picture" : "Remove my photo"}
            </button>
          )}
          {removed && !see.photo && <span>{removedLine(removed)}</span>}
          {removed === "unreached" && !see.photo && (
            <button type="button" className={ui.plain} onClick={forget}>
              Try again
            </button>
          )}
        </p>
      )}
    </>
  );
}

const REMOVED_LINE: Record<Forgotten, string> = {
  gone: REMOVED,
  "never-sent": "Gone. It was never sent.",
  unreached: "Gone from this page. The server could not be reached, so it may still have it.",
};

function mineLine({ tag }: Home, coat: CoatDTO): string {
  return tag?.until && tag.no === coat.no ? `Kept for you until ${day(tag.until, { time: true })}.` : "Kept for you.";
}
