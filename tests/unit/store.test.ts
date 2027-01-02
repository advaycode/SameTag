import { describe, expect, it } from "vitest";

import { ClosetStore, askOf, emptyCloset, holderOf, normalCode, type ClosetDisk, type ClosetState, type Photo } from "@/lib/server/closet/store";
import { UM_PER_CM } from "@/lib/measure/units";
import { TERMS_DATE } from "@/lib/shared/contract";

import { Clock, cm } from "../helpers/harness";

const DAY = 24 * 60 * 60 * 1000;

const photo = (name: string): Photo => ({ sha: name, file: null, type: "image/jpeg", width: 900, height: 1200, wall: ["#8fc0dc", "#8fc0dc"] });

/** A closet on a clock the test turns, with a disk that is only a variable. */
function setup(options: { maxPieces?: number; maxHangers?: number; maxUnread?: number } = {}) {
  const clock = new Clock();
  const dropped: string[] = [];
  let saved: ClosetState | null = null;
  const disk: ClosetDisk = { load: () => saved, save: (state) => (saved = structuredClone(state)) };
  const open = () => new ClosetStore({ now: clock.read, disk, onDropped: (shas) => dropped.push(...shas), ...options });
  const store = open();
  let count = 0;
  const hang = (title: string, extra: { no?: string | null; asks?: boolean } = {}) => {
    clock.advance(1000);
    return store.hang({ title, color: "#334455", lengths: cm(84, 56, 108), photo: photo(`photo-${(count += 1)}`), cut: null, no: extra.no ?? null, asks: extra.asks ?? true })!;
  };
  const child = (sleeve: number, width: number, extra: { show?: boolean; up?: boolean; size?: string } = {}) => {
    clock.advance(1000);
    return store.askForSize({ size: extra.size ?? "", sleeveReach: sleeve * UM_PER_CM, flatWidth: width * UM_PER_CM, show: extra.show ?? true, up: extra.up ?? true })!;
  };
  const bring = (sleeve: number | null, width: number | null, no: string | null = null, already: boolean | null = null) => {
    clock.advance(1000);
    return store.handIn({ title: "Yellow puffer", color: "#f2b705", lengths: cm(sleeve, width), photo: null, cut: null, no, already })!;
  };
  return { clock, store, open, dropped, hang, child, bring, saved: () => saved };
}

const taken = (result: ReturnType<ClosetStore["take"]>) => {
  if (!result.ok) throw new Error(result.reason);
  return result.tag;
};

describe("what a tag is matched with", () => {
  it("asks for what it said when it was torn, and again once the coat is back", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    const tag = taken(t.store.take(coat.id, "visitor"));
    expect(tag.asked).toBeNull();
    const child = t.child(59, 40);
    expect(t.store.piece(coat.id)!.askFor).toBeNull();
    t.store.letGo(tag.key);
    expect(t.store.piece(coat.id)!.askFor).toBe(child.id);
  });

  it("never gives the half of a coat that may come back to a small coat without a number", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    t.child(80, 60);
    const tag = taken(t.store.take(coat.id, "visitor"));
    expect(t.bring(62, 41).tag).toBeNull();
    expect(t.bring(62, 41, "1").tag).toBe(tag);
  });

  it("counts every small coat that came in, whether or not it had a number", () => {
    const t = setup();
    const child = t.child(59, 40);
    t.bring(62, 41, null, false);
    expect(t.store.counts()).toMatchObject({ smallIn: 1, extra: 1, smallOut: 0 });
    t.store.collected(child.code, child.pieceId!, "fits");
    expect(t.store.counts()).toMatchObject({ smallIn: 1, extra: 1, smallOut: 1 });
  });

  it("lets a child take a coat off the kids' rail, and the other half hears of it", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    t.child(80, 60);
    const tag = t.store.handOver(coat.no!)!;
    const { piece } = t.bring(62, 41, coat.no!);
    expect(t.store.smallHome(piece.id)).toBe(true);
    expect(t.store.wentHome(tag)).toBe(true);
    expect(t.store.piece(piece.id)).toBeNull();
    expect(t.store.counts()).toMatchObject({ smallIn: 1, smallOut: 1, coatsOut: 1 });
    const next = t.bring(62, 41);
    const late = t.child(59, 40);
    expect(late).toMatchObject({ status: "ready", pieceId: next.piece.id });
  });

  it("forgets a filled size after a month, and still counts it", () => {
    const t = setup();
    const child = t.child(59, 40);
    t.bring(62, 41);
    t.store.collected(child.code, child.pieceId!, "fits");
    t.clock.advance(29 * DAY);
    expect(t.store.hangerByKey(child.key)).not.toBeNull();
    t.clock.advance(2 * DAY);
    expect(t.store.hangerByKey(child.key)).toBeNull();
    expect(JSON.stringify(t.saved())).not.toContain(child.code);
    expect(t.store.counts()).toMatchObject({ smallIn: 1, smallOut: 1 });
  });

  it("forgets one from home that no volunteer read for a month, and none that somebody read", () => {
    const t = setup();
    const [unread, read] = [t.child(59, 40, { up: false }), t.child(59, 40, { up: false })];
    t.store.hangUp(read.id);
    t.clock.advance(29 * DAY);
    expect(t.store.hangerByKey(unread.key)).not.toBeNull();
    t.clock.advance(2 * DAY);
    expect(t.store.hangerByKey(unread.key)).toBeNull();
    expect(t.store.hangerByKey(read.key)).toMatchObject({ status: "waiting" });
    expect(JSON.stringify(t.saved())).not.toContain(unread.code);
  });
});

describe("one tag, two halves", () => {
  it("follows a coat out and a small one in, all the way to a child", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    const child = t.child(59, 40);
    expect(coat.no).toBe("1");
    expect(t.store.ask(t.store.piece(coat.id)!)).toEqual({ from: 59, to: 65 });

    const tag = taken(t.store.take(coat.id, "visitor"));
    expect(tag).toMatchObject({ no: "1", status: "aside", small: null });
    expect(t.store.piece(coat.id)?.status).toBe("aside");
    expect(t.store.handOver("1")).toBe(tag);
    expect(t.store.piece(coat.id)).toBeNull();
    expect(t.store.openHalves()).toEqual([tag]);

    const { piece, hanger, tag: same } = t.bring(62, 41, "1", false);
    expect(same).toBe(tag);
    expect(piece.no).toBe("1");
    expect(hanger?.id).toBe(child.id);
    expect(t.store.hangerFor(piece.id)?.code).toBe(child.code);
    expect(t.store.wentHome(tag)).toBe(false);

    expect(t.store.collected(child.code, child.pieceId!, "fits")?.id).toBe(child.id);
    expect(t.store.wentHome(tag)).toBe(true);
    expect(t.store.counts()).toMatchObject({ smallIn: 1, smallOut: 1, coatsOut: 1, waiting: 0, extra: 1 });
  });

  it("keeps the words that were on the paper when it was torn, unless the family takes its size back", () => {
    const t = setup();
    const child = t.child(59, 40);
    const [kept, gone] = [t.hang("Camel wool overcoat"), t.hang("Navy peacoat")];
    const tag = taken(t.store.take(kept.id, "visitor"));
    const over = t.store.handOver(gone.no!)!;
    expect([tag.asked, over.asked]).toEqual([{ from: 59, to: 65 }, { from: 59, to: 65 }]);

    // Somebody else brings that size. The rail asks for the next one, the torn half still says what it said.
    const next = t.child(70, 47);
    t.bring(62, 41, over.no, false);
    t.store.collected(child.code, child.pieceId!, "fits");
    expect([tag.asked, over.asked]).toEqual([{ from: 59, to: 65 }, { from: 59, to: 65 }]);
    expect(t.store.askOfTag(tag)).toEqual({ from: 70, to: 76 });

    const late = taken(t.store.take(t.hang("Olive parka").id, "somebody else"));
    expect(late.asked).toEqual({ from: 70, to: 76 });
    t.store.setShow(next.id, false);
    expect([late.asked, tag.asked]).toEqual([null, { from: 59, to: 65 }]);
  });

  it("has no half to give when a coat asked for nothing, and passes over it", () => {
    const t = setup();
    const free = t.store.handOver(t.hang("Navy peacoat").no!)!;
    expect(free).toMatchObject({ askFor: null, asked: null });
    expect(t.store.openHalves()).toEqual([]);
    t.child(80, 60);
    const torn = t.store.handOver(t.hang("Olive parka").no!)!;
    expect(t.store.openHalves()).toEqual([torn]);
    // The oldest coat that left was simply free. Its number is not on any half here.
    expect(t.bring(60, 40).tag).toBe(torn);
    // Naming it changes nothing: there is nothing to tie on.
    expect(t.bring(60, 40, free.no).tag).toBeNull();
    expect(t.store.askOfTag(free)).toBeNull();
  });

  it("gives somebody who had nothing to bring a pair as well", () => {
    const t = setup();
    t.child(80, 60);
    const [first, second] = [t.hang("Navy peacoat"), t.hang("Olive parka")];
    t.store.handOver(first.no!);
    t.store.handOver(second.no!);
    // A small coat with no number: the oldest open half gets it.
    const { tag } = t.bring(60, 40);
    expect(tag?.no).toBe(first.no);
    // And one with a number that already has its half completes the next.
    expect(t.bring(60, 40, first.no).tag?.no).toBe(second.no);
    // With no half open at all it is still welcome.
    const extra = t.bring(60, 40);
    expect(extra.tag).toBeNull();
    expect(extra.piece.no).toBeNull();
    expect(t.store.piece(extra.piece.id)).not.toBeNull();
  });

  it("works for a coat somebody simply took off the rail at the closet", () => {
    const t = setup();
    const coat = t.hang("Rust puffer");
    expect(t.store.handOver(coat.no!)).toMatchObject({ no: coat.no, status: "taken" });
    expect(t.store.handOver(coat.no!)).toBeNull();
    expect(t.store.handOver("999")).toBeNull();
  });
});

describe("the wrong number, handed over", () => {
  it("hangs there again, asks for the same size, and is no open half any more", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    const child = t.child(59, 40);
    t.store.handOver("1");
    expect(t.store.openHalves()).toHaveLength(1);
    expect(t.store.takeBack("1")).toBe(true);
    expect(t.store.piece(coat.id)).toMatchObject({ status: "rail", askFor: child.id, leftAt: null });
    expect(t.store.openHalves()).toEqual([]);
    expect(t.store.counts().coatsOut).toBe(0);
    // The next small coat without a number is not given to a tag that nobody has.
    expect(t.bring(75, 50).tag).toBeNull();
    expect(t.store.takeBack("1")).toBe(false);
    expect(t.store.takeBack("7")).toBe(false);
  });

  it("is kept again for whoever had kept it at home, for as long as that still holds", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    const tag = taken(t.store.take(coat.id, "visitor"));
    t.store.handOver("1");
    expect(t.store.takeBack("1")).toBe(true);
    expect([t.store.tag(tag.key)?.status, t.store.piece(coat.id)?.status]).toEqual(["aside", "aside"]);
    t.store.handOver("1");
    t.clock.advance(3 * DAY);
    expect(t.store.takeBack("1")).toBe(true);
    expect([t.store.tag(tag.key), t.store.piece(coat.id)?.status]).toEqual([null, "rail"]);
  });

  it("stays gone once a small coat hangs on its other half", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    t.child(80, 60);
    t.store.handOver("1");
    t.bring(62, 41, "1");
    expect(t.store.takeBack("1")).toBe(false);
    expect(t.store.piece(coat.id)).toBeNull();
  });
});

describe("keeping a coat", () => {
  it("keeps two at most, and asking twice is the same tag", () => {
    const t = setup();
    const coats = ["One", "Two", "Three"].map((title) => t.hang(title));
    const tag = taken(t.store.take(coats[0]!.id, "a"));
    expect(taken(t.store.take(coats[0]!.id, "a"))).toBe(tag);
    expect(t.store.take(coats[0]!.id, "b")).toEqual({ ok: false, reason: "taken" });
    expect(t.store.take(coats[1]!.id, "a").ok).toBe(true);
    expect(t.store.take(coats[2]!.id, "a")).toEqual({ ok: false, reason: "too-many" });
    expect(t.store.take("nothing", "b")).toEqual({ ok: false, reason: "gone" });
  });

  it("stores who took it only as a hash", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    expect(taken(t.store.take(coat.id, "the-session-id")).holder).toBe(holderOf("the-session-id"));
    expect(JSON.stringify(t.saved())).not.toContain("the-session-id");
  });

  it("puts it back on the rail when they change their mind, or after two days", () => {
    const t = setup();
    const coat = t.hang("Camel wool overcoat");
    const tag = taken(t.store.take(coat.id, "a"));
    expect(t.store.letGo(tag.key)).toBe(true);
    expect(t.store.letGo(tag.key)).toBe(false);
    expect(t.store.piece(coat.id)?.status).toBe("rail");

    const again = taken(t.store.take(coat.id, "b"));
    t.clock.advance(2 * DAY - 1000);
    expect(t.store.tag(again.key)).not.toBeNull();
    t.clock.advance(1000);
    expect(t.store.tag(again.key)).toBeNull();
    expect(t.store.piece(coat.id)?.status).toBe("rail");
  });

  it("never keeps a child's coat this way", () => {
    const t = setup();
    const small = t.bring(70, 50).piece;
    expect(t.store.take(small.id, "a")).toEqual({ ok: false, reason: "gone" });
  });
});

describe("the number on the paper", () => {
  it("counts up, takes the closet's own number, and never uses one twice", () => {
    const t = setup();
    expect(t.hang("One").no).toBe("1");
    expect(t.hang("Two", { no: "27" }).no).toBe("27");
    expect(t.hang("Three").no).toBe("28");
    expect(t.store.isFreeNo("27")).toBe(false);
    expect(t.store.hang({ title: "Four", color: "#000000", lengths: cm(1, 1), photo: null, cut: null, no: "27", asks: true })).toBeNull();
  });

  it("stays taken after the coat left, until its pair has been finished for a season", () => {
    const t = setup();
    t.child(80, 60);
    const coat = t.hang("One", { no: "27" });
    t.store.handOver("27");
    t.clock.advance(200 * DAY);
    // Still half a tag out there.
    expect(t.store.isFreeNo("27")).toBe(false);
    t.bring(60, 40, "27");
    expect(t.store.isFreeNo("27")).toBe(false);
    expect(coat.no).toBe("27");
    for (const piece of t.store.pieces("child")) t.store.remove(piece.id);
  });
});

describe("which size a tag asks for", () => {
  it("spreads the waiting children over the tags, longest wait first", () => {
    const t = setup();
    const [first, second] = [t.child(59, 40), t.child(70, 47)];
    const coats = [t.hang("One"), t.hang("Two"), t.hang("Three")];
    expect(coats.map((coat) => t.store.piece(coat.id)!.askFor)).toEqual([first.id, second.id, first.id]);
  });

  it("keeps what is written on paper for as long as that child waits", () => {
    const t = setup();
    const first = t.child(59, 40);
    const coat = t.hang("One");
    t.child(70, 47);
    expect(t.store.piece(coat.id)!.askFor).toBe(first.id);
    const { hanger } = t.bring(62, 41);
    expect(hanger?.id).toBe(first.id);
    // That child has a coat now: the tag asks for the next one.
    expect(t.store.ask(t.store.piece(coat.id)!)).toEqual({ from: 70, to: 76 });
  });

  it("asks for nothing when nobody waits, when the closet cannot spare it, or when the family said no", () => {
    const t = setup();
    const coat = t.hang("One");
    expect(t.store.ask(t.store.piece(coat.id)!)).toBeNull();
    const child = t.child(59, 40, { show: false });
    expect(t.store.ask(t.store.piece(coat.id)!)).toBeNull();
    t.store.setShow(child.id, true);
    expect(t.store.ask(t.store.piece(coat.id)!)).toEqual({ from: 59, to: 65 });
    const spare = t.hang("Two", { asks: false });
    expect(t.store.ask(t.store.piece(spare.id)!)).toBeNull();
  });

  it("puts nothing a stranger typed on a tag before a volunteer has read it", () => {
    const t = setup();
    const coat = t.hang("One");
    const child = t.child(59, 40, { up: false });
    expect(child.status).toBe("asked");
    expect(t.store.ask(t.store.piece(coat.id)!)).toBeNull();
    expect(t.store.counts().waiting).toBe(0);
    // Not kept for them either: nobody has said this is a real child yet.
    expect(t.bring(62, 41).hanger).toBeNull();
    // Hanging it up offers what is already on the rail.
    expect(t.store.hangUp(child.id)).toBe(true);
    expect(t.store.hanger(child.id)).toMatchObject({ status: "ready", read: true });
  });

  it("rounds to whole centimetres and never to a coat that is too short", () => {
    expect(askOf({ sleeveReach: 59.2 * UM_PER_CM })).toEqual({ from: 60, to: 65 });
    expect(askOf({ sleeveReach: 59 * UM_PER_CM })).toEqual({ from: 59, to: 65 });
  });
});

describe("a child's place in line", () => {
  it("offers a coat to the longest wait it reaches", () => {
    const t = setup();
    const [tall, first, second] = [t.child(75, 50), t.child(60, 40), t.child(59, 40)];
    expect(t.bring(63, 44).hanger?.id).toBe(first.id);
    expect(t.bring(63, 44).hanger?.id).toBe(second.id);
    expect(t.bring(63, 44).hanger).toBeNull();
    expect(t.store.hanger(tall.id)?.status).toBe("waiting");
  });

  it("does not guess when the tape is missing", () => {
    const t = setup();
    t.child(60, 40);
    expect(t.bring(null, 44).hanger).toBeNull();
  });

  it("is kept when the coat did not fit, and that coat is never offered to them again", () => {
    const t = setup();
    const first = t.child(60, 40);
    const second = t.child(60, 40);
    const { piece } = t.bring(63, 44);
    expect(t.store.collected(first.code, first.pieceId!, "no")?.id).toBe(first.id);
    expect(t.store.hanger(first.id)).toMatchObject({ status: "waiting", since: first.since, tried: [piece.id] });
    // It goes straight to the next child it reaches.
    expect(t.store.hanger(second.id)).toMatchObject({ status: "ready", pieceId: piece.id });
    expect(t.store.collected(second.code, second.pieceId!, "no")).not.toBeNull();
    expect(t.store.piece(piece.id)?.status).toBe("rail");
    expect(t.store.counts().smallOut).toBe(0);
  });

  it("is kept for a week, then the coat goes to the next child, and back on the rail", () => {
    const t = setup();
    const first = t.child(60, 40);
    const { piece } = t.bring(63, 44);
    t.clock.advance(7 * DAY);
    expect(t.store.hangers()[0]).toMatchObject({ id: first.id, status: "waiting", since: first.since });
    expect(t.store.piece(piece.id)?.status).toBe("rail");
  });

  it("looks at the whole rail again for a child whose coat went on to the next one", () => {
    const t = setup();
    const [first, second] = [t.child(60, 40), t.child(60, 40)];
    const [red, blue] = [t.bring(63, 44).piece, t.bring(63, 44).piece];
    expect([t.store.hanger(first.id)?.pieceId, t.store.hanger(second.id)?.pieceId]).toEqual([red.id, blue.id]);
    t.clock.advance(7 * DAY + 5000);
    t.store.sweep();
    // Neither came. Each of them is asked about the other coat, and none hangs there that would fit somebody who waits.
    expect([t.store.hanger(first.id)?.pieceId, t.store.hanger(second.id)?.pieceId]).toEqual([blue.id, red.id]);
    expect(t.store.pieces("child").filter(({ status }) => status === "rail")).toHaveLength(0);
    t.clock.advance(7 * DAY + 5000);
    t.store.sweep();
    expect(t.store.hangers().map(({ status }) => status)).toEqual(["waiting", "waiting"]);
    expect(t.store.pieces("child").filter(({ status }) => status === "rail")).toHaveLength(2);
  });

  it("is asked about the other coat that hangs there when they did not come for the first", () => {
    const t = setup();
    const child = t.child(60, 40);
    const [red, blue] = [t.bring(63, 44).piece, t.bring(63, 44).piece];
    expect(t.store.hanger(child.id)?.pieceId).toBe(red.id);
    t.clock.advance(7 * DAY);
    t.store.sweep();
    expect(t.store.hanger(child.id)).toMatchObject({ status: "ready", pieceId: blue.id });
    expect(t.store.piece(red.id)?.status).toBe("rail");
  });

  it("goes down the whole line when nobody comes, once each, and then on the rail for everybody", () => {
    const t = setup();
    const line = [t.child(60, 40), t.child(60, 40), t.child(60, 40)];
    const { piece } = t.bring(63, 44);
    const offered: Array<string | null> = [];
    for (let week = 0; week < 5; week += 1) {
      offered.push(t.store.hangers().find(({ status }) => status === "ready")?.id ?? null);
      t.clock.advance(7 * DAY);
      t.store.sweep();
    }
    expect(offered).toEqual([...line.map(({ id }) => id), null, null]);
    expect(t.store.piece(piece.id)?.status).toBe("rail");
    // They all keep their place, and the next coat goes to whoever has waited longest.
    const { hanger } = t.bring(63, 44);
    expect(hanger?.id).toBe(line[0]!.id);
  });

  it("keeps a coat a family found from home for two days, not a week", () => {
    const t = setup();
    const { piece } = t.bring(63, 44);
    const asked = t.child(60, 40, { up: false });
    expect(t.store.keep(asked.id, piece.id)).toBe("kept");
    expect(t.store.hanger(asked.id)).toMatchObject({ status: "ready", readyUntil: t.clock.now + 2 * DAY });
    // Nobody else can have it in the meantime.
    const other = t.child(60, 40, { up: false });
    expect(t.store.keep(other.id, piece.id)).toBe("taken");
    t.clock.advance(2 * DAY);
    // Not collected. It is on the rail again, and still nothing is on a tag.
    expect(t.store.piece(piece.id)?.status).toBe("rail");
    expect(t.store.hanger(asked.id)).toMatchObject({ status: "asked", read: false });
  });

  it("does not have to wait for a stranger: the closet can fill it another way", () => {
    const t = setup();
    const first = t.child(60, 40);
    const second = t.child(60, 40);
    const { piece } = t.bring(63, 44);
    expect(t.store.filledElsewhere(first.id)).toBe(true);
    expect(t.store.hanger(second.id)?.pieceId).toBe(piece.id);
    expect(t.store.counts()).toMatchObject({ smallOut: 0, waiting: 0 });
    expect(t.store.takeDown(second.id)).toBe(true);
    expect(t.store.piece(piece.id)?.status).toBe("rail");
  });

  it("finds a small coat that hangs here already, the closest fit first", () => {
    const t = setup();
    const [loose, close] = [t.bring(65, 50).piece, t.bring(61, 43).piece];
    const first = t.child(60, 40);
    expect(first).toMatchObject({ status: "ready", pieceId: close.id });
    const second = t.child(60, 40);
    expect(second).toMatchObject({ status: "ready", pieceId: loose.id });
    expect(t.child(60, 40).status).toBe("waiting");
  });

  it("finds the next one on the rail when the first did not fit, or was taken out of the closet", () => {
    const t = setup();
    const [loose, close] = [t.bring(65, 50).piece, t.bring(61, 43).piece];
    const child = t.child(60, 40);
    expect(child.pieceId).toBe(close.id);
    t.store.collected(child.code, child.pieceId!, "no");
    expect(t.store.hanger(child.id)).toMatchObject({ status: "ready", pieceId: loose.id, tried: [close.id] });
    t.store.remove(loose.id);
    expect(t.store.hanger(child.id)).toMatchObject({ status: "waiting", pieceId: null });
  });

  it("serves the family that is put on the list, not somebody else in the line", () => {
    const t = setup();
    const waits = t.child(80, 60);
    const asked = t.child(60, 40, { up: false });
    const { piece } = t.bring(61, 43);
    // Nobody has read that request yet, so the coat hangs on the rail for kids.
    expect(piece.status).toBe("rail");
    t.store.hangUp(asked.id);
    expect(t.store.hanger(asked.id)).toMatchObject({ status: "ready", pieceId: piece.id });
    expect(t.store.hanger(waits.id)!.status).toBe("waiting");
  });

  it("finds a code however it is read out", () => {
    const t = setup();
    const child = t.child(60, 40);
    expect(child.code).toMatch(/^[A-Z]{3}-\d{3}$/);
    expect(normalCode("kdt 417")).toBe("KDT417");
    expect(t.store.hangerByCode(child.code.toLowerCase().replace("-", " "))?.id).toBe(child.id);
  });
});

describe("what is written down", () => {
  it("is everything, so a restart changes nothing", () => {
    const t = setup();
    const child = t.child(60, 40);
    const coat = t.hang("Camel wool overcoat");
    const tag = taken(t.store.take(coat.id, "a"));
    t.store.addTake(21_300);
    const again = t.open();
    expect(again.snapshot()).toEqual(t.store.snapshot());
    expect(again.tag(tag.key)?.no).toBe(tag.no);
    expect(again.hangerByKey(child.key)?.code).toBe(child.code);
    expect(again.takes()).toEqual({ count: 1, middleMs: 21_300, slowestMs: 21_300, missed: 0 });
  });

  it("knows a child only as two numbers, a wait and a code", () => {
    const t = setup();
    t.child(60, 40, { size: "10" });
    expect(Object.keys(t.saved()!.hangers[0]!).sort()).toEqual(
      ["code", "doneAt", "filledBy", "flatWidth", "id", "key", "pieceId", "read", "readyUntil", "show", "since", "size", "sleeveReach", "status", "tried"].sort(),
    );
  });

  it("starts a practice closet as a copy, so nobody changes the original", () => {
    const start = emptyCloset();
    const clock = new Clock();
    const store = new ClosetStore({ now: clock.read, start });
    store.askForSize({ size: "", sleeveReach: 600_000, flatWidth: 400_000, show: true, up: true });
    expect(start.hangers).toHaveLength(0);
  });

  it("stops at its size limit instead of growing without end", () => {
    const t = setup({ maxPieces: 2 });
    t.hang("One");
    t.hang("Two");
    expect(t.hang("Three")).toBeNull();
    expect(t.store.handIn({ title: "Small", color: "#000000", lengths: cm(60, 40), photo: null, cut: null, no: null, already: null })).toBeNull();
  });

  it("keeps room at the counter, however many sizes strangers leave from home", () => {
    const t = setup({ maxHangers: 4, maxUnread: 2 });
    const first = t.child(59, 40, { up: false });
    t.child(59, 40, { up: false });
    expect(t.child(59, 40, { up: false })).toBeNull();
    expect(t.child(61, 41)).not.toBeNull();
    // One that is read makes room for the next one from home.
    t.store.hangUp(first.id);
    expect(t.child(59, 40, { up: false })).not.toBeNull();
    expect(t.child(61, 41)).toBeNull();
  });
});

describe("the volunteer's pictures", () => {
  const worn = (name: string, model: string) => ({ picture: photo(name), by: "live" as const, model, madeAt: 0, ms: 20_000, calls: [], verdict: null, wrong: null });

  it("disappear with one button: the photo and every picture made from it", () => {
    const t = setup();
    const [one, two] = [t.hang("One"), t.hang("Two")];
    t.store.setModel({ photo: photo("me"), terms: TERMS_DATE, until: t.clock.now + 90 * DAY });
    expect(t.store.setWorn(one.id, worn("worn-1", "me"))).toBe(true);
    expect(t.store.setWorn(two.id, worn("worn-2", "me"))).toBe(true);
    expect(t.store.removeModel()).toBe(true);
    expect(t.dropped.sort()).toEqual(["me", "worn-1", "worn-2"]);
    expect(t.store.model).toBeNull();
    expect(t.store.pieces().every((piece) => piece.worn === null)).toBe(true);
    // A picture that arrives after that is not kept.
    expect(t.store.setWorn(one.id, worn("worn-3", "me"))).toBe(false);
  });

  it("disappear by themselves on the day the release ends", () => {
    const t = setup();
    const coat = t.hang("One");
    t.store.setModel({ photo: photo("me"), terms: TERMS_DATE, until: t.clock.now + DAY });
    t.store.setWorn(coat.id, worn("worn-1", "me"));
    t.clock.advance(DAY);
    expect(t.store.model).toBeNull();
    expect(t.dropped.sort()).toEqual(["me", "worn-1"]);
  });

  it("are counted only once a person has checked them", () => {
    const t = setup();
    const [one, two, three] = [t.hang("One"), t.hang("Two"), t.hang("Three")];
    t.store.setModel({ photo: photo("me"), terms: TERMS_DATE, until: t.clock.now + 90 * DAY });
    for (const [index, coat] of [one, two, three].entries()) t.store.setWorn(coat.id, worn(`worn-${index}`, "me"));
    expect(t.store.counts()).toMatchObject({ checked: 0, true: 0 });
    t.store.judge(one.id, true, null);
    t.store.judge(two.id, false, "collar");
    expect(t.store.counts()).toMatchObject({ checked: 2, true: 1 });
    expect(t.store.piece(two.id)?.worn).toMatchObject({ verdict: false, wrong: "collar" });
  });

  it("take the coat's own pictures with them when the coat is removed", () => {
    const t = setup();
    const coat = t.hang("One");
    t.store.setModel({ photo: photo("me"), terms: TERMS_DATE, until: t.clock.now + 90 * DAY });
    t.store.setWorn(coat.id, worn("worn-1", "me"));
    t.store.remove(coat.id);
    expect(t.dropped.sort()).toEqual(["photo-1", "worn-1"]);
  });
});
