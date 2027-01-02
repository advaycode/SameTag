import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { firstInFront } from "@/components/home/useHome";
import { reach } from "@/lib/closet/match";
import { UM_PER_CM } from "@/lib/measure/units";
import practice from "@/lib/practice/garments.json";
import pool from "@/lib/practice/pool.json";
import { shaOf } from "@/lib/server/closet/disk";
import { EXAMPLES, practiceExample, practiceExamples, practiceLook, practiceStart } from "@/lib/server/closet/practice";
import { ClosetStore } from "@/lib/server/closet/store";
import { railCoats } from "@/lib/server/closet/view";
import { WRONG_PARTS } from "@/lib/shared/contract";

import { Clock, makeHarness } from "../helpers/harness";

/** What every judge tries first. If this data is wrong, the app looks broken. */
describe("the practice closet", () => {
  const clock = new Clock();
  const start = practiceStart(clock.now);
  const open = () => new ClosetStore({ now: clock.read, start });

  it("has every picture it names, unchanged", () => {
    const pictures = [practice.bare, practice.you, practice.wrong.picture, ...practice.garments.flatMap((garment) => [garment.hung, garment.worn, garment.you])].filter((picture) => picture !== null);
    for (const picture of pictures) {
      const file = path.join(process.cwd(), "public", picture.file);
      expect(existsSync(file), picture.file).toBe(true);
      expect(shaOf(readFileSync(file)), picture.file).toBe(picture.sha);
    }
  });

  it("shows the volunteer in every coat on the rail, and whoever stands in for the visitor too", () => {
    const store = open();
    const coats = store.pieces("adult");
    expect(coats.length).toBeGreaterThanOrEqual(5);
    expect(coats.every((coat) => coat.worn?.verdict === true && coat.worn.by === "simulation")).toBe(true);
    expect(coats.every((coat) => practiceLook(coat.title, true) === coat.worn!.picture.file)).toBe(true);
    expect(new Set(coats.map((coat) => coat.no)).size).toBe(coats.length);
  });

  it("has one picture that is wrong on purpose: the same person and wall, another coat, and only where checking is practised", () => {
    const [garment, ...more] = practice.garments.filter((one) => one.id === practice.wrong.id);
    expect(more).toEqual([]);
    expect(open().pieces("adult").some((coat) => coat.title === garment!.title)).toBe(true);
    expect(WRONG_PARTS).toContain(practice.wrong.part);
    expect(practice.wrong.picture.sha).not.toBe(garment!.worn!.sha);
    expect(practice.wrong.picture).toMatchObject({ width: garment!.worn!.width, height: garment!.worn!.height, wall: garment!.worn!.wall });
    expect(practiceLook(garment!.title, true, { mayBeWrong: true })).toBe(practice.wrong.picture.file);
    // Never the visitor's own, and never one that nobody was asked to check.
    expect(practiceLook(garment!.title, false, { mayBeWrong: true })).toBe(garment!.you!.file);
    expect(practiceLook(garment!.title, true)).toBe(garment!.worn!.file);
    for (const one of practice.garments) if (one.worn && one.id !== practice.wrong.id) expect(practiceLook(one.title, true, { mayBeWrong: true }), one.title).toBe(one.worn.file);
  });

  it("puts every coat a visitor can press on somebody else, in another room", () => {
    const [volunteer, visitor] = [practice.bare, practice.you];
    expect(visitor.sha).not.toBe(volunteer.sha);
    // The page takes the colour of its wall from the picture, so the whole screen changes with it.
    expect(visitor.wall).not.toEqual(volunteer.wall);
    for (const garment of practice.garments) if (garment.worn) expect(garment.you?.sha, garment.title).not.toBe(garment.worn.sha);
    for (const coat of [...open().pieces("adult"), ...practiceExamples().filter((one) => one.audience === "adult")]) {
      const file = practiceLook(coat.title, false);
      expect(file, coat.title).not.toBe(practiceLook(coat.title, true));
      expect(file, coat.title).not.toBe(visitor.file);
    }
  });

  it("opens with number 27 in front, which is the one on the printed example, and coats on both sides", () => {
    const rail = railCoats(makeHarness().ctx.practice.untouched, null);
    const at = firstInFront(rail) - 1;
    expect(rail[at]).toMatchObject({ no: "27", title: "Camel wool overcoat", ask: { from: 62, to: 68 } });
    expect(at).toBeGreaterThanOrEqual(2);
    expect(rail.length - 1 - at).toBeGreaterThanOrEqual(2);
  });

  it("starts with every count at zero, because nothing has happened", () => {
    expect(open().counts()).toEqual({ smallIn: 0, smallOut: 0, waiting: 3, coatsOut: 0, extra: 0, checked: open().pieces("adult").length, true: open().pieces("adult").length });
    expect(open().takes()).toBeNull();
  });

  it("has an example coat that reaches the size on the first tag, so the swap can be finished", () => {
    const store = open();
    const child = store.hanger(store.pieces("adult").find((coat) => coat.no === "27")!.askFor)!;
    const small = practiceExamples().filter((one) => one.audience === "child" && (EXAMPLES as readonly string[]).includes(one.id));
    expect(small.length).toBeGreaterThanOrEqual(1);
    for (const example of small) expect(reach(example.lengths, child).answer, example.title).toBe("reaches");
    // And nothing on the rail already does, or the size would not be missing.
    for (const hanger of store.hangers()) {
      for (const coat of store.pieces("child")) expect(reach(coat.lengths, hanger).answer, `${coat.title} for ${hanger.size}`).not.toBe("reaches");
    }
  });

  it("has an example coat for every smaller kid, too, so a hook in the pool can get one", () => {
    const small = practiceExamples().filter((one) => one.audience === "child");
    for (const sleeve of [34, 38, 42, 46, 50, 54, 60, 64]) {
      // Somebody with arms this long, as broad as most of them are.
      const kid = { sleeveReach: sleeve * UM_PER_CM, flatWidth: Math.round(sleeve * 0.68 * UM_PER_CM) };
      expect(small.filter((one) => reach(one.lengths, kid).answer === "reaches").length, `${sleeve} cm`).toBeGreaterThanOrEqual(1);
    }
    for (const { id, sha, hung } of pool) expect(shaOf(readFileSync(path.join(process.cwd(), "public", hung.url))), id).toBe(sha);
  });

  it("keeps the examples off the rail until somebody hangs them", () => {
    const titles = open().pieces().map((piece) => piece.title);
    for (const example of practiceExamples()) expect(titles).not.toContain(example.title);
    expect(practiceExamples().some((example) => example.audience === "adult")).toBe(true);
    expect(practiceExample(EXAMPLES[0], "child")).toBeNull();
    expect(practiceExample("not-a-coat", "adult")).toBeNull();
  });

  it("says in the data itself that no child is behind a size", () => {
    for (const hanger of start.hangers) {
      expect(hanger.key).toContain("no-child");
      expect(hanger.code).toMatch(/^EXA-/);
      expect(hanger.example).toBe(true);
    }
  });

  it("keeps a coat for whoever has put up a hook, before any made-up size", () => {
    const store = open();
    const joined = store.join({ key: null, card: "star", sleeveReach: 62 * UM_PER_CM, flatWidth: 41 * UM_PER_CM, has: true, show: true, up: true });
    if (!joined.ok) throw new Error(joined.reason);
    const bring = (id: string) => store.handIn({ ...practiceExample(id, "child")!, no: null, already: null })!;
    // The same size has hung there for longer, and has no coat at all.
    expect(start.hangers[0]).toMatchObject({ sleeveReach: joined.hanger.sleeveReach, flatWidth: joined.hanger.flatWidth });
    expect(bring("sunny-puffer").hanger).toBe(joined.hanger);
    // And what nobody has asked for is for an example.
    const next = bring("navy-parka");
    expect(next.hanger?.code).toBe("EXA-101");
    expect([store.hangerFor(next.piece.id), store.hangers().filter(({ status }) => status === "waiting").map(({ code }) => code)]).toEqual([next.hanger, ["EXA-201", "EXA-301"]]);
  });
});
