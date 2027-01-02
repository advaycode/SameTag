import { describe, expect, it } from "vitest";

import { UM_PER_CM } from "@/lib/measure/units";
import { ClosetStore, askOf, type ClosetDisk, type ClosetState, type Hanger } from "@/lib/server/closet/store";
import type { Card } from "@/lib/shared/contract";

import { Clock, cm } from "../helpers/harness";

/** Hooks in the coat pool, as the closet keeps them: who wears what, and what becomes of it. */

const DAY = 24 * 60 * 60 * 1000;
type Size = readonly [sleeve: number, width: number];

function setup(options: { maxHangers?: number } = {}) {
  const clock = new Clock();
  let saved: ClosetState | null = null;
  const disk: ClosetDisk = { load: () => saved, save: (state) => (saved = structuredClone(state)) };
  const open = () => new ClosetStore({ now: clock.read, disk, ...options });
  const store = open();
  const need = ([sleeveReach, flatWidth]: Size) => ({ sleeveReach: sleeveReach * UM_PER_CM, flatWidth: flatWidth * UM_PER_CM });
  const coat = (title: string, [sleeve, width]: Size) => ({ title, color: "#334455", lengths: cm(sleeve, width), photo: null, cut: null });
  const kid = (card: Card, size: Size, extra: { has?: boolean; key?: string; show?: boolean; up?: boolean } = {}): Hanger => {
    clock.advance(1000);
    const joined = store.join({ key: extra.key ?? null, card, ...need(size), has: extra.has ?? true, show: extra.show ?? true, up: extra.up ?? true });
    if (!joined.ok) throw new Error(joined.reason);
    return joined.hanger;
  };
  const bring = (title: string, size: Size, no: string | null = null) => {
    clock.advance(1000);
    return store.handIn({ ...coat(title, size), no, already: false })!;
  };
  const hang = (title = "Camel wool overcoat") => {
    clock.advance(1000);
    return store.hang({ ...coat(title, [84, 56]), no: null, asks: true })!;
  };
  /** What a volunteer does with the coat that is kept for them. */
  const fits = (hanger: Hanger) => store.collected(hanger.code, hanger.pieceId!, "fits");
  const tries = (hanger: Hanger) => store.collected(hanger.code, hanger.pieceId!, "tries");
  const leaves = (hanger: Hanger) => store.cameBack(hanger.code, hanger.hook!.old!);
  /** They come, it fits, and they leave the old one, which is looked over and taped if it is not from here. */
  const swap = (hanger: Hanger, old?: readonly [title: string, size: Size]) => {
    clock.advance(1000);
    expect(fits(hanger)).toBe(hanger);
    const left = hanger.hook!.old === null ? null : leaves(hanger);
    return left ? store.wearable(left.id, old ? coat(...old) : null) : null;
  };
  /** What the counter still looks out for. */
  const out = () => store.out().map(({ hanger, piece }) => [hanger.hook!.card, piece.title]);
  /** What is kept for each of them right now. */
  const kept = (...hangers: Hanger[]) => hangers.map(({ id, status, pieceId }) => (store.hanger(id) && status === "ready" ? store.worn(pieceId)!.title : null));
  return { clock, store, open, need, coat, kid, bring, hang, fits, tries, leaves, swap, out, kept, saved: () => saved };
}

describe("a coat that goes down the line", () => {
  it("helps four kids, one after the other, although each of them came with a coat nobody here knew", () => {
    const t = setup();
    const grownUp = t.hang();
    const [moon, boat, leaf, star] = [t.kid("moon", [62, 41]), t.kid("boat", [54, 37]), t.kid("leaf", [46, 33]), t.kid("star", [38, 29], { has: false })];
    const tag = t.store.handOver(grownUp.no!)!;
    const yellow = t.bring("Yellow puffer", [65.7, 45.7], grownUp.no);
    expect([yellow.tag, yellow.hanger]).toEqual([tag, moon]);
    // What the others have on is not from here, so nobody can know yet where this ends.
    expect(t.store.lineOf(yellow.piece.id)).toBe(1);

    t.swap(moon, ["Gray parka", [56, 40.8]]);
    expect(t.kept(boat, leaf, star)).toEqual(["Gray parka", null, null]);
    t.swap(boat, ["Blue fleece", [48, 36.6]]);
    expect(t.kept(leaf, star)).toEqual(["Blue fleece", null]);
    t.swap(leaf, ["Mint puffer", [40, 34.4]]);
    expect(t.kept(star)).toEqual(["Mint puffer"]);
    expect(t.swap(star)).toBeNull();

    expect([moon, boat, leaf, star].map(({ status }) => status)).toEqual(["filled", "filled", "filled", "filled"]);
    // One was brought, four went home, and the half of whoever brought it knows that.
    expect(t.store.counts()).toMatchObject({ smallIn: 1, smallOut: 4, waiting: 0 });
    expect(t.store.movedBy(tag.small!.pieceId)).toBe(4);
  });

  it("is planned to its end once all of it is from here, and only the first coat is promised", () => {
    const t = setup();
    const [moon, boat, star] = [t.kid("moon", [62, 41]), t.kid("boat", [54, 37]), t.kid("star", [46, 33], { has: false })];
    t.bring("Yellow puffer", [65, 45]);
    t.swap(moon, ["Gray parka", [56, 41]]);
    t.swap(boat, ["Blue fleece", [48, 37]]);
    t.swap(star);
    // A winter later.
    t.clock.advance(300 * DAY);
    for (const [hanger, size] of [[moon, [70, 45]], [boat, [62, 41]], [star, [54, 37]]] as const) expect(t.store.measure(hanger.id, t.need(size), true)).toBe(true);
    const fish = t.kid("fish", [46, 33], { has: false });
    const green = t.bring("Green duffle", [72, 54]);
    expect(t.store.lineOf(green.piece.id)).toBe(4);
    expect(t.kept(moon, boat, star, fish)).toEqual(["Green duffle", null, null, null]);
    expect(t.store.wearable(t.swap(moon)!.id)).toBeNull();
    t.swap(boat);
    t.swap(star);
    expect(t.kept(fish)).toEqual(["Blue fleece"]);
    t.swap(fish);
    // The same coat on one kid after the other.
    expect(t.store.worn(fish.hook!.wears)).toMatchObject({ title: "Blue fleece", kids: 2 });
    expect(t.store.movedBy(green.piece.id)).toBe(4);
  });

  it("goes to a kid who has none first, and their size is the first on a tag", () => {
    const t = setup();
    const moon = t.kid("moon", [60, 41]);
    t.clock.advance(20 * DAY);
    const star = t.kid("star", [59, 40], { has: false });
    expect(t.store.ask(t.hang())).toEqual(askOf(star));
    t.bring("Yellow puffer", [62, 45]);
    expect(t.kept(moon, star)).toEqual([null, "Yellow puffer"]);
  });

  it("is worth asking for by name when one coat would help more than one kid", () => {
    const t = setup();
    expect(t.store.best()).toBeNull();
    const moon = t.kid("moon", [54, 37]);
    t.bring("Gray parka", [56, 41]);
    t.swap(moon);
    t.kid("star", [50, 36], { has: false });
    // One that fits the star helps the star, and that is all it does.
    expect(t.store.best()).toBeNull();
    t.clock.advance(300 * DAY);
    expect(t.store.measure(moon.id, t.need([62, 41]), true)).toBe(true);
    expect(t.store.best()).toEqual({ need: t.need([62, 41]), helps: 2 });
    // It has come, so nobody has to look out for it any more.
    t.bring("Yellow puffer", [65, 45]);
    expect(t.store.best()).toBeNull();
  });

  it("is not thrown off by a family that keeps the old one", () => {
    const t = setup();
    const moon = t.kid("moon", [62, 41]);
    t.bring("Yellow puffer", [65, 45]);
    t.fits(moon);
    const [{ hanger, piece }] = t.store.out() as [ReturnType<typeof t.store.out>[number]];
    expect([hanger, piece]).toMatchObject([{ id: moon.id }, { title: "", kids: 0 }]);
    expect(t.store.keepsOld(moon.code)).toBe(true);
    expect([t.store.out(), t.store.cameBack(moon.code, piece.id), t.store.keepsOld(moon.code)]).toEqual([[], null, false]);
    // And it counts for nothing, because it never was here.
    expect(t.store.counts()).toMatchObject({ smallIn: 1, smallOut: 1 });
    expect(t.saved()!.pieces).toHaveLength(1);
  });

  it("waits in the basket until somebody has looked it over, and nobody is told of it before", () => {
    const t = setup();
    const [moon, boat] = [t.kid("moon", [62, 41]), t.kid("boat", [54, 37])];
    t.bring("Yellow puffer", [65, 45]);
    t.fits(moon);
    const left = t.leaves(moon)!;
    expect(t.store.basket()).toEqual([left]);
    expect([boat.status, t.store.out()]).toEqual(["waiting", []]);
    // One that nobody has taped yet is no coat anybody can have.
    expect(t.store.wearable(left.id)).toBeNull();
    expect(t.store.smallHome(left.id)).toBe(false);
    // Or its zipper is broken, and that is the end of it.
    expect(t.store.remove(left.id)).toBe(true);
    expect([t.store.basket(), boat.status]).toEqual([[], "waiting"]);
  });
});

describe("one home", () => {
  it("passes what gets too small down by itself, and the closet hears nothing of it", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    const moon = t.kid("moon", [55, 38], { has: false, key: boat.key });
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    expect(t.kept(moon)).toEqual([null]);
    t.store.measure(boat.id, t.need([66, 45]), true);
    const green = t.bring("Green duffle", [70, 50]);
    expect(t.kept(boat, moon)).toEqual(["Green duffle", null]);
    const list = t.store.hangers().map(({ id }) => id);
    t.fits(boat);
    // Two kids gone from the list at once would say who lives together. So at the counter nothing else has happened.
    expect(t.store.hangers().map(({ id }) => id)).toEqual(list.filter((id) => id !== boat.id));
    expect([moon.status, t.out()]).toEqual(["waiting", [["boat", "Gray parka"]]]);
    // Their page asks them to try it on, and nobody else needs to know.
    t.store.look(boat.key);
    expect([moon.status, t.kept(moon), t.store.handedDownBy(moon), t.store.hangers()]).toEqual(["ready", ["Gray parka"], "boat", []]);
    expect(t.store.answer(moon.id, moon.pieceId!, true)).toBe(true);
    // It has never left the house.
    expect(moon).toMatchObject({ status: "filled", sleeveReach: 0, hook: { old: null } });
    expect(t.store.worn(moon.hook!.wears)).toMatchObject({ title: "Gray parka", kids: 2 });
    expect([t.store.out(), t.store.basket()]).toEqual([[], []]);
    expect(t.store.counts()).toMatchObject({ smallIn: 2, smallOut: 3 });
    expect(t.store.movedBy(green.piece.id)).toBe(2);
  });

  it("gets it at the closet when the smaller one joins later, and from home when the page is opened first", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    t.store.measure(boat.id, t.need([66, 45]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(boat);
    const moon = t.kid("moon", [55, 38], { has: false, key: boat.key, up: false });
    expect(moon.status).toBe("asked");
    t.store.look(boat.key);
    // Nobody has to read it for what never comes to the closet.
    expect([moon.status, t.kept(moon), moon.read]).toEqual(["ready", ["Gray parka"], false]);
  });

  it("keeps its place in line when the old one is no good for the smaller one, and then the closet can have it", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    const moon = t.kid("moon", [55, 38], { has: false, key: boat.key });
    const { since } = moon;
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    t.store.measure(boat.id, t.need([66, 45]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(boat);
    t.store.look(boat.key);
    expect(t.store.answer(moon.id, moon.pieceId!, false)).toBe(true);
    expect(moon).toMatchObject({ status: "waiting", since, pieceId: null });
    expect(moon.hook).not.toHaveProperty("back");
    t.store.look(boat.key);
    expect([moon.status, t.out()]).toEqual(["waiting", [["boat", "Gray parka"]]]);
    // The next one that comes in can be theirs again.
    t.bring("Blue fleece", [57, 40]);
    expect(t.kept(moon)).toEqual(["Blue fleece"]);
  });

  it("is never told that a coat fits which nobody there has said a word about", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    const moon = t.kid("moon", [55, 38], { has: false, key: boat.key });
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    t.store.measure(boat.id, t.need([66, 45]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(boat);
    // It is as good as theirs, so nothing else is kept for them, for two weeks.
    t.bring("Blue fleece", [57, 40]);
    expect(t.kept(moon)).toEqual([null]);
    t.store.look(boat.key);
    t.clock.advance(14 * DAY);
    t.store.sweep();
    expect([moon.status, t.kept(moon)]).toEqual(["ready", ["Blue fleece"]]);
    expect(moon.hook!.tries).toBeUndefined();
    expect(t.out()).toEqual([["boat", "Gray parka"]]);
  });

  it("can leave the old one at the closet all the same, or keep it there for the smaller one", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    const moon = t.kid("moon", [55, 38], { has: false, key: boat.key });
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    t.store.measure(boat.id, t.need([66, 45]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(boat);
    expect(t.store.keepsOld(boat.code)).toBe(true);
    expect([t.out(), t.store.keepsOld(boat.code)]).toEqual([[], false]);
    t.store.look(boat.key);
    expect(t.kept(moon)).toEqual(["Gray parka"]);
    // They bring it after all, and it goes the way of every other coat.
    const gray = t.leaves(boat)!;
    expect([moon.status, moon.pieceId, t.store.basket()]).toEqual(["waiting", null, [gray]]);
    t.store.wearable(gray.id);
    expect([moon.status, t.kept(moon), moon.hook!.tries]).toEqual(["ready", ["Gray parka"], undefined]);
  });

  it("is not promised one old coat twice, and each coat goes to the one it helps the most", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    const moon = t.kid("moon", [55, 38], { has: false, key: boat.key });
    const leaf = t.kid("leaf", [56, 38], { has: false, key: boat.key });
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    t.store.measure(boat.id, t.need([66, 45]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(boat);
    t.store.look(boat.key);
    expect(t.kept(moon, leaf)).toEqual(["Gray parka", null]);
  });

  it("gives the closet what nobody there can wear", () => {
    const t = setup();
    const boat = t.kid("boat", [60, 41], { has: false });
    const star = t.kid("star", [38, 29], { has: false, key: boat.key });
    t.bring("Gray parka", [60, 42]);
    t.swap(boat);
    t.store.measure(boat.id, t.need([66, 45]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(boat);
    t.store.look(boat.key);
    expect(star.status).toBe("waiting");
    expect(t.out()).toEqual([["boat", "Gray parka"]]);
  });

  it("has one link, a picture for each kid, and twelve at most", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    const again = (card: Card, key: string) => t.store.join({ key, card, ...t.need([50, 38]), has: false, show: true, up: true });
    expect(again("star", star.key)).toEqual({ ok: false, reason: "card" });
    expect(again("moon", "k".repeat(24))).toEqual({ ok: false, reason: "link" });
    // The link of a family that left a size on the kids' page has no hooks.
    const { key } = t.store.askForSize({ size: "", ...t.need([50, 38]), show: true, up: true })!;
    expect(again("moon", key)).toEqual({ ok: false, reason: "link" });
    for (const card of ["moon", "boat", "leaf", "fish", "house", "cloud", "kite", "tree", "sun", "apple", "bell"] as const) t.kid(card, [50, 38], { key: star.key });
    expect(t.store.hooksOf(star.key)).toHaveLength(12);
    expect(again("star", star.key)).toEqual({ ok: false, reason: "enough" });
    // Somebody else has a star, too.
    expect(t.kid("star", [50, 38]).key).not.toBe(star.key);
  });

  it("can have a new link, and the old one opens nothing", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    t.kid("moon", [60, 42], { key: star.key });
    const old = star.key;
    const key = t.store.newLink(old)!;
    expect(key).not.toBe(old);
    expect([t.store.hooksOf(old), t.store.look(old), t.store.hangerByKey(old), t.store.newLink(old)]).toEqual([[], [], null, null]);
    expect(t.store.hooksOf(key).map(({ hook }) => hook!.card)).toEqual(["star", "moon"]);
  });

  it("takes one down and leaves the others", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    const moon = t.kid("moon", [60, 42], { key: star.key });
    t.bring("Blue fleece", [52, 40]);
    expect(t.kept(star)).toEqual(["Blue fleece"]);
    expect(t.store.takeDown(star.id)).toBe(true);
    expect(t.store.hooksOf(star.key)).toEqual([moon]);
    expect(t.store.pieces("child").map(({ status }) => status)).toEqual(["rail"]);
  });
});

describe("two numbers", () => {
  it("are deleted as soon as a coat fits, and everything that was tried on with them", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    const plain = t.store.askForSize({ size: "10", ...t.need([62, 41]), show: true, up: true })!;
    t.bring("Blue fleece", [52, 40]);
    t.store.collected(star.code, star.pieceId!, "no");
    t.bring("Gray parka", [53, 41]);
    t.fits(star);
    t.store.filledElsewhere(plain.id);
    for (const { id } of [star, plain]) expect(t.saved()!.hangers.find((each) => each.id === id)).toMatchObject({ status: "filled", sleeveReach: 0, flatWidth: 0, tried: [] });
    // Nothing that could be read as a size is planned with, or asked for on a tag.
    expect(t.store.ask(t.hang())).toBeNull();
    t.bring("Tiny", [25, 20]);
    expect(t.kept(star, plain)).toEqual([null, null]);
  });

  it("are asked for again when it gets too small, and then the wait begins anew", () => {
    const t = setup();
    const star = t.kid("star", [50, 38], { has: false });
    t.bring("Blue fleece", [52, 40]);
    t.swap(star);
    t.clock.advance(200 * DAY);
    const sun = t.kid("sun", [57, 41]);
    t.clock.advance(1000);
    expect(t.store.measure(star.id, t.need([56, 40]), true)).toBe(true);
    expect(star).toMatchObject({ status: "waiting", since: t.clock.now, doneAt: null, filledBy: null, hook: { own: false } });
    expect(t.store.worn(star.hook!.wears)!.title).toBe("Blue fleece");
    t.bring("Gray parka", [60, 44]);
    expect(t.kept(sun, star)).toEqual(["Gray parka", null]);
  });

  it("keep the place in line of whoever tried one on at home, and it was no good", () => {
    const t = setup();
    const star = t.kid("star", [50, 38], { has: false });
    const { since } = star;
    t.bring("Blue fleece", [52, 40]);
    t.clock.advance(3 * DAY);
    t.fits(star);
    t.clock.advance(10 * DAY);
    t.store.measure(star.id, t.need([53, 38]), true);
    expect(star.since).toBe(since);
  });

  it("can be put right while they wait, and a coat that was kept for the old ones goes to somebody else", () => {
    const t = setup();
    const [star, sun] = [t.kid("star", [50, 38]), t.kid("sun", [51, 38])];
    const { since } = star;
    t.bring("Blue fleece", [52, 40]);
    expect(t.kept(star, sun)).toEqual(["Blue fleece", null]);
    t.store.measure(star.id, t.need([58, 42]), false);
    expect(t.kept(star, sun)).toEqual([null, "Blue fleece"]);
    expect(star).toMatchObject({ since, hook: { own: false, wears: null } });
    expect(t.store.measure(star.id, { sleeveReach: 0, flatWidth: 0 }, true)).toBe(false);
    expect(t.store.measure("nobody", t.need([50, 38]), true)).toBe(false);
  });
});

describe("when nobody comes", () => {
  it("keeps a coat a week, twice, and then no more until somebody opens the link", () => {
    const t = setup();
    const [star, sun] = [t.kid("star", [50, 38]), t.kid("sun", [50, 38])];
    const coat = t.hang();
    t.bring("Blue fleece", [52, 40]);
    t.bring("Gray parka", [53, 41]);
    expect(t.kept(star, sun)).toEqual(["Blue fleece", "Gray parka"]);
    t.fits(sun);
    t.clock.advance(7 * DAY);
    // The first week is over. There is nothing else, so it hangs there.
    t.store.sweep();
    expect([star.status, star.hook!.away]).toEqual(["waiting", 1]);
    t.bring("Mint puffer", [54, 41]);
    expect(t.kept(star)).toEqual(["Mint puffer"]);
    t.clock.advance(7 * DAY);
    t.bring("Red anorak", [51, 39]);
    expect([t.kept(star), star.hook!.away]).toEqual([[null], 2]);
    // And no grown-up is asked to look for it.
    expect(t.store.ask(t.store.piece(coat.id)!)).toBeNull();
    t.store.look(star.key);
    expect([t.kept(star), star.hook!.away]).toEqual([["Red anorak"], 0]);
  });

  it("says not this one from home, and the place in line stays", () => {
    const t = setup();
    const [star, sun] = [t.kid("star", [50, 38]), t.kid("sun", [50, 38])];
    const { since } = star;
    t.bring("Blue fleece", [52, 40]);
    const blue = star.pieceId!;
    expect(t.store.answer(star.id, blue, false)).toBe(true);
    expect([t.kept(star, sun), star.since, star.hook!.away ?? 0]).toEqual([[null, "Blue fleece"], since, 0]);
    expect(t.store.answer(star.id, blue, false)).toBe(false);
    // And not one that they have not seen: by now it may be another coat.
    expect(t.store.answer(sun.id, star.id, false)).toBe(false);
    // Nobody can say from home that a coat fits which hangs here.
    expect(t.store.answer(sun.id, blue, true)).toBe(false);
  });

  it("gives them a second chance and no third, however often they only look", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    const { piece } = t.bring("Blue fleece", [52, 40]);
    const weeks = Array.from({ length: 4 }, () => {
      const before = t.kept(star)[0];
      for (let day = 0; day < 7; day += 1) {
        t.clock.advance(DAY);
        t.store.look(star.key);
      }
      return before;
    });
    expect(weeks).toEqual(["Blue fleece", "Blue fleece", null, null]);
    expect([star.status, t.store.piece(piece.id)!.status]).toEqual(["waiting", "rail"]);
  });

  it("gives that coat to others, and back to them only if nobody needs it and somebody looks", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    t.bring("Blue fleece", [52, 40]);
    t.clock.advance(7 * DAY);
    t.store.sweep();
    expect([t.kept(star), t.store.pieces("child").map(({ status }) => status)]).toEqual([[null], ["rail"]]);
    t.store.look(star.key);
    expect(t.kept(star)).toEqual(["Blue fleece"]);
    t.clock.advance(7 * DAY);
    const sun = t.kid("sun", [50, 38]);
    expect(t.kept(star, sun)).toEqual([null, "Blue fleece"]);
    t.store.look(star.key);
    expect(t.kept(star, sun)).toEqual([null, "Blue fleece"]);
  });

  it("keeps a hook for more than a year, and not for ever", () => {
    const t = setup();
    const [seen, forgotten] = [t.kid("star", [50, 38]), t.kid("moon", [50, 38])];
    t.clock.advance(399 * DAY);
    expect(t.store.look(seen.key)).toHaveLength(1);
    t.clock.advance(2 * DAY);
    expect(t.store.hangers()).toEqual([seen]);
    expect(t.store.hooksOf(forgotten.key)).toEqual([]);
  });

  it("keeps one that no volunteer has read for as long as somebody opens its link, and a month after that", () => {
    const t = setup();
    const [seen, forgotten] = [t.kid("star", [50, 38], { up: false }), t.kid("moon", [50, 38], { up: false })];
    for (let week = 0; week < 6; week += 1) {
      t.clock.advance(7 * DAY);
      t.store.look(seen.key);
    }
    expect([t.store.hangers(), t.store.hooksOf(forgotten.key)]).toEqual([[seen], []]);
    t.clock.advance(30 * DAY);
    expect(t.store.hangers()).toEqual([]);
  });

  it("leaves nothing of a hook that is gone", () => {
    const t = setup();
    const [star, moon] = [t.kid("star", [50, 38]), t.kid("moon", [60, 42])];
    for (const [title, size, hanger] of [["Blue fleece", [52, 40], star], ["Gray parka", [62, 44], moon]] as const) {
      t.bring(title, size);
      t.fits(hanger);
    }
    expect(t.saved()!.pieces).toHaveLength(4);
    t.store.takeDown(star.id);
    t.clock.advance(401 * DAY);
    t.store.sweep();
    // What they had on before was never from here, and nobody waits for it any more.
    expect([t.saved()!.hangers, t.saved()!.pieces.map(({ title }) => title).sort()]).toEqual([[], ["Blue fleece", "Gray parka"]]);
  });

  it("writes down that somebody looked once a day, and no more", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    const { seen } = star.hook!;
    t.clock.advance(DAY / 2);
    t.store.look(star.key);
    expect(star.hook!.seen).toBe(seen);
    t.clock.advance(DAY / 2);
    t.store.look(star.key);
    expect(star.hook!.seen).toBe(t.clock.now);
  });
});

describe("a coat that is tried on at home", () => {
  const taken = () => {
    const t = setup();
    const star = t.kid("star", [50, 38], { has: false });
    const blue = t.bring("Blue fleece", [52, 40]).piece;
    t.clock.advance(3 * DAY);
    return { ...t, star, blue, since: star.since };
  };

  it("is theirs once they say that it fits, and only then", () => {
    const t = taken();
    expect(t.tries(t.star)).toBe(t.star);
    // Their two numbers stay until then, and so does their place.
    expect(t.star).toMatchObject({ status: "ready", since: t.since, sleeveReach: 50 * UM_PER_CM, readyUntil: t.clock.now + 14 * DAY, hook: { tries: true, wears: null } });
    expect([t.store.hangers(), t.out(), t.store.piece(t.blue.id), t.store.counts()]).toMatchObject([[], [["star", "Blue fleece"]], null, { smallOut: 0, waiting: 0 }]);
    // No second answer at the counter: it is not there any more.
    expect([t.fits(t.star), t.store.filledElsewhere(t.star.id), t.store.smallHome(t.blue.id, t.star.code)]).toEqual([null, false, false]);
    expect(t.store.answer(t.star.id, t.blue.id, true)).toBe(true);
    expect(t.star).toMatchObject({ status: "filled", sleeveReach: 0, hook: { wears: t.blue.id } });
    expect([t.out(), t.store.counts()]).toMatchObject([[], { smallOut: 1 }]);
  });

  it("has to come back if it does not fit, and nobody is told of it before", () => {
    const t = taken();
    const sun = t.kid("sun", [50, 38]);
    t.tries(t.star);
    t.clock.advance(5 * DAY);
    expect(t.store.answer(t.star.id, t.blue.id, false)).toBe(true);
    expect(t.star).toMatchObject({ status: "waiting", since: t.since, pieceId: null, hook: { back: [t.blue.id] } });
    expect([t.out(), sun.status]).toEqual([[["star", "Blue fleece"]], "waiting"]);
    const back = t.store.cameBack(t.star.code, t.blue.id)!;
    expect([t.store.basket(), t.star.hook!.back, t.store.counts().smallOut]).toEqual([[back], [], 0]);
    expect(t.store.cameBack(t.star.code, t.blue.id)).toBeNull();
    t.store.wearable(back.id);
    // Never again for the one it did not fit.
    expect(t.kept(t.star, sun)).toEqual([null, "Blue fleece"]);
  });

  it("fits if nobody says anything for two weeks, and comes back any day if they bring it", () => {
    const silent = taken();
    silent.tries(silent.star);
    silent.clock.advance(14 * DAY);
    silent.store.sweep();
    expect(silent.star).toMatchObject({ status: "filled", hook: { wears: silent.blue.id } });
    // Bringing it is also a way to say that it does not fit.
    const brought = taken();
    brought.tries(brought.star);
    expect(brought.store.cameBack(brought.star.code, brought.blue.id)).toBe(brought.blue);
    expect([brought.star.status, brought.star.since, brought.out()]).toEqual(["waiting", brought.since, []]);
  });

  it("still carries the half of its tag when it comes back", () => {
    const t = setup();
    const star = t.kid("star", [50, 38], { has: false });
    const coat = t.hang();
    const tag = t.store.handOver(coat.no!)!;
    const blue = t.bring("Blue fleece", [52, 40], coat.no).piece;
    t.tries(star);
    expect([blue.no, t.store.wentHome(tag)]).toEqual([coat.no, false]);
    t.store.answer(star.id, blue.id, false);
    t.store.wearable(t.store.cameBack(star.code, blue.id)!.id);
    const sun = t.kid("sun", [50, 38]);
    t.fits(sun);
    expect([blue.no, t.store.wentHome(tag), t.store.movedBy(blue.id)]).toEqual([coat.no, true, 1]);
  });

  it("is no good either when they measure again, or is theirs when they take the hook down", () => {
    const again = taken();
    again.tries(again.star);
    again.store.measure(again.star.id, again.need([56, 40]), false);
    expect(again.star).toMatchObject({ status: "waiting", since: again.since, sleeveReach: 56 * UM_PER_CM, hook: { back: [again.blue.id] } });
    const gone = taken();
    gone.tries(gone.star);
    gone.store.takeDown(gone.star.id);
    expect([gone.store.hangers(), gone.out(), gone.store.counts().smallOut]).toEqual([[], [], 1]);
  });

  it("is only for kids with a hook, whose page can ask how it went", () => {
    const t = setup();
    const child = t.store.askForSize({ size: "", ...t.need([50, 38]), show: true, up: true })!;
    t.bring("Blue fleece", [52, 40]);
    expect(t.tries(child)).toBeNull();
    expect(child.status).toBe("ready");
  });

  it("can be one of several that did not fit, and each is known by itself", () => {
    const t = taken();
    for (const [title, size] of [["Gray parka", [53, 41]], ["Mint puffer", [54, 41]]] as const) {
      t.tries(t.star);
      t.store.answer(t.star.id, t.star.pieceId!, false);
      t.bring(title, size);
    }
    expect(t.out()).toEqual([["star", "Blue fleece"], ["star", "Gray parka"]]);
    expect(t.kept(t.star)).toEqual(["Mint puffer"]);
    const gray = t.store.out()[1]!.piece.id;
    expect(t.store.cameBack(t.star.code, gray)!.title).toBe("Gray parka");
    expect([t.out(), t.kept(t.star)]).toEqual([[["star", "Blue fleece"]], ["Mint puffer"]]);
  });
});

describe("a coat from the rail for kids", () => {
  it("ends the wait of a kid in line who puts it on there, and another one that was kept for them is free again", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    t.bring("Blue fleece", [52, 40]);
    const gray = t.bring("Gray parka", [54, 41]).piece;
    expect([t.kept(star), gray.status]).toEqual([["Blue fleece"], "rail"]);
    expect(t.store.smallHome(gray.id, star.code)).toBe(true);
    expect(star).toMatchObject({ status: "filled", hook: { wears: gray.id } });
    expect(t.store.pieces("child").map(({ title, status }) => [title, status])).toEqual([["Blue fleece", "rail"]]);
    expect([t.store.smallHome(gray.id, star.code), t.store.smallHome(t.store.pieces("child")[0]!.id, "AAA-000")]).toEqual([false, false]);
  });
});

describe("a coat that is worn out", () => {
  it("still counts for everybody who had it", () => {
    const t = setup();
    const coat = t.hang();
    const star = t.kid("star", [50, 38], { has: false });
    const tag = t.store.handOver(coat.no!)!;
    const blue = t.bring("Blue fleece", [52, 40], coat.no).piece;
    t.fits(star);
    t.store.measure(star.id, t.need([58, 42]), true);
    t.bring("Gray parka", [60, 44]);
    t.fits(star);
    const left = t.leaves(star)!;
    expect(t.store.remove(left.id)).toBe(true);
    expect([t.store.piece(blue.id), t.store.basket(), t.store.counts().smallOut, t.store.movedBy(tag.small!.pieceId)]).toEqual([null, [], 2, 1]);
  });
});

describe("from the kids' page to the pool", () => {
  it("is one picture, once a coat from here fits", () => {
    const t = setup();
    const child = t.store.askForSize({ size: "", ...t.need([59, 40]), show: true, up: true })!;
    expect(t.store.keepHook(child.id, "star")).toBe(false);
    t.bring("Yellow puffer", [62, 41]);
    t.fits(child);
    expect(t.store.keepHook(child.id, "star")).toBe(true);
    expect(t.store.keepHook(child.id, "moon")).toBe(false);
    expect(t.store.hooksOf(child.key)).toMatchObject([{ status: "filled", hook: { card: "star", own: false } }]);
    // It is not forgotten after a month any more.
    t.clock.advance(60 * DAY);
    t.store.measure(child.id, t.need([66, 44]), true);
    t.bring("Green duffle", [70, 50]);
    t.fits(child);
    expect(t.leaves(child)!.title).toBe("Yellow puffer");
  });
});

describe("what is written down of the pool", () => {
  it("is everything, so a restart changes nothing", () => {
    const t = setup();
    const moon = t.kid("moon", [62, 41]);
    t.kid("boat", [54, 37], { key: moon.key });
    t.bring("Yellow puffer", [65, 45]);
    t.swap(moon, ["Gray parka", [56, 41]]);
    const again = t.open();
    expect(again.snapshot()).toEqual(t.store.snapshot());
    expect(again.hooksOf(moon.key).map(({ status }) => status)).toEqual(["filled", "ready"]);
  });

  it("knows a kid only as a picture, two numbers and what hangs on their hook", () => {
    const t = setup();
    const star = t.kid("star", [50, 38]);
    expect(Object.keys(star).sort()).toEqual(["code", "doneAt", "filledBy", "flatWidth", "hook", "id", "key", "pieceId", "read", "readyUntil", "show", "since", "size", "sleeveReach", "status", "tried"]);
    expect(star.hook).toEqual({ card: "star", wears: null, own: true, old: null, seen: t.clock.now });
  });

  it("reads a closet from before there was a pool", () => {
    const t = setup();
    const child = t.store.askForSize({ size: "", ...t.need([59, 40]), show: true, up: true })!;
    t.store.hang({ ...t.coat("Camel", [84, 56]), no: "7", asks: true });
    t.store.handOver("7");
    t.bring("Yellow puffer", [62, 41], "7");
    t.fits(child);
    // As it was written then: nobody counted how many kids a coat had.
    for (const piece of t.saved()!.pieces) for (const late of ["kids", "moved", "first"] as const) delete piece[late];
    const again = t.open();
    expect(again.counts()).toMatchObject({ smallIn: 1, smallOut: 1 });
    expect(again.movedBy(again.tagByNo("7")!.small!.pieceId)).toBe(1);
  });

  it("stops at its size limit, and a kid who has a coat takes nobody's place", () => {
    const t = setup({ maxHangers: 2 });
    const join = (card: Card) => t.store.join({ key: null, card, ...t.need([50, 38]), has: false, show: true, up: true });
    const [star, moon] = [t.kid("star", [50, 38]), t.kid("moon", [60, 42])];
    expect(join("boat")).toEqual({ ok: false, reason: "full" });
    t.bring("Blue fleece", [52, 40]);
    t.fits(star);
    expect(join("boat")).toMatchObject({ ok: true });
    expect(join("leaf")).toEqual({ ok: false, reason: "full" });
    // But not without an end: five times as many as can wait.
    for (let more = 3; more < 10; more += 1) {
      t.store.filledElsewhere(t.store.hangers().find(({ id }) => id !== moon.id)!.id);
      expect(join("boat")).toMatchObject({ ok: true });
    }
    t.store.filledElsewhere(moon.id);
    expect(join("sun")).toEqual({ ok: false, reason: "full" });
  });
});
