import { describe, expect, it } from "vitest";

import { filling, FREE, GATE, landing, moment, remains, type Way } from "@/components/passage/flight";
import { FIELD, holeDistances, MIDDLE } from "@/lib/tag/distance";
import { COAT_CUFF, COAT_SIZE, coatEdge } from "@/lib/tag/shape";

const field = holeDistances();
/** Millimetres from the middle line and from the top of the hood. */
const at = (x: number, y: number) => field[Math.round((y - FIELD.top) / FIELD.cell) * FIELD.cols + Math.round(Math.abs(x) / FIELD.cell)]!;

describe("the shape of the hole", () => {
  it("is the coat that is printed on the tag", () => {
    const edge = coatEdge();
    expect(edge[0]).toEqual([0, 0]);
    expect(edge.at(-1)).toEqual([0, COAT_SIZE.height]);
    expect(Math.max(...edge.map(([x]) => x)) * 2).toBeCloseTo(COAT_SIZE.width, 0);
  });

  it("knows inside, outside and how far the edge is", () => {
    expect(at(0, MIDDLE)).toBeLessThan(-20);
    expect(at(COAT_CUFF.x, COAT_CUFF.y - 6)).toBeLessThan(0);
    // Between sleeve and side there is card.
    expect(at(34, 85)).toBeGreaterThan(0);
    expect(at(0, -9)).toBeCloseTo(9, 0);
    expect(at(60, 100)).toBeGreaterThan(20);
    for (const [x, y] of coatEdge()) expect(Math.abs(at(x, y))).toBeLessThan(FIELD.cell);
  });

  it("has room for a whole screen in its middle", () => {
    for (const x of [-FREE.side, 0, FREE.side]) for (const y of [-FREE.up, 0, FREE.down]) expect(at(x, MIDDLE + y)).toBeLessThan(0);
  });
});

const ways: Way[] = [
  [390, 844], [390, 664], [320, 568], [844, 390], [768, 1024], [1280, 720], [1440, 900], [2560, 1080],
].map(([W, H]) => ({ W: W!, H: H!, from: { x: W! * 0.62, y: H! * 0.4, k: 0.9, turn: 0.02, open: true }, cloths: 5 }));

describe("the way through the hole", () => {
  it("starts with the page as it is", () => {
    for (const way of ways) {
      const { near, far, sheets, first, at: middle } = moment(way, 0);
      expect(first).toBe(0);
      expect(near).toMatchObject({ s: 1 });
      for (const view of [near!, far]) for (const value of [view.x, view.y]) expect(value).toBeCloseTo(0, 6);
      expect(middle).toEqual({ x: way.from.x, y: way.from.y });
      expect(sheets[0]).toMatchObject({ k: way.from.k, open: 1 });
      // The other holes are still closed, so the first picture is the one that was there.
      expect(sheets.slice(1).every(({ open }) => open === 0)).toBe(true);
    }
  });

  it("ends with the next page where it belongs, and nothing in front of it", () => {
    for (const way of ways) {
      const { next, first, sheets, near } = moment(way, 1);
      expect(next.s).toBeCloseTo(1, 9);
      expect(next.x).toBeCloseTo(0, 6);
      expect(next.y).toBeCloseTo(0, 6);
      expect(first).toBe(sheets.length);
      expect(near).toBeNull();
    }
  });

  it("goes through one sheet after the other and never back", () => {
    for (const way of ways) {
      let before = moment(way, 0);
      const firsts = new Set([before.first]);
      for (let t = 0.002; t <= 1; t += 0.002) {
        const now = moment(way, t);
        now.sheets.forEach((sheet, i) => expect(sheet.away).toBeLessThan(before.sheets[i]!.away));
        for (let i = 1; i < now.sheets.length; i += 1) expect(now.sheets[i]!.k).toBeLessThanOrEqual(now.sheets[i - 1]!.k);
        expect(now.first).toBeGreaterThanOrEqual(before.first);
        firsts.add(now.first);
        before = now;
      }
      // Every one of them is the nearest for a while.
      expect([...firsts]).toEqual(Array.from({ length: way.cloths + 2 }, (_, i) => i));
    }
  });

  it("leaves the old page only when nothing of it is on the screen, and early", () => {
    for (const way of ways) {
      let t = 0;
      while (moment(way, t).near) t += 0.001;
      const { sheets, at: middle } = moment(way, t);
      expect(sheets[0]!.k).toBeGreaterThanOrEqual(filling(way, middle) * 0.999);
      expect(t).toBeLessThan(0.4);
    }
  });

  it("waits, if it has to, with the last card still around the hole", () => {
    for (const way of ways) {
      const { first, sheets, at: middle } = moment(way, GATE);
      expect(first).toBe(sheets.length - 1);
      const { k, open } = sheets.at(-1)!;
      expect(k * open).toBeLessThan(filling(way, middle) * 0.75);
    }
  });

  it("lets the last card go little by little, and not before the next page is there", () => {
    expect(remains(0)).toBe(1);
    expect(remains(GATE)).toBe(1);
    expect(remains(1)).toBe(0);
    // One picture of a slow screen is a fiftieth of the way.
    for (let t = 0; t <= 1; t += 0.01) expect(remains(t) - remains(t + 0.02)).toBeLessThan(0.16);
  });

  it("cuts a hole first where there was none", () => {
    const way = { ...ways[0]!, from: { ...ways[0]!.from, open: false } };
    expect(moment(way, 0).sheets[0]!.open).toBe(0);
    expect(moment(way, 0.17).sheets[0]!.open).toBe(1);
  });

  it("lands inside every screen", () => {
    for (const way of ways) {
      const { x, y } = landing(way);
      expect(x).toBe(way.W / 2);
      expect(y).toBeGreaterThan(way.H * 0.25);
      expect(y).toBeLessThan(way.H * 0.5);
    }
  });
});
