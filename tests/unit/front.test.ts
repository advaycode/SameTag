import { describe, expect, it } from "vitest";

import { firstInFront } from "@/components/home/useHome";
import type { CoatDTO, PictureDTO, WornDTO } from "@/lib/shared/contract";

const picture: PictureDTO = { url: "/worn", width: 3, height: 4, wall: ["#8fc0dc", "#8fc0dc"] };
const worn: WornDTO = { picture, ai: true, checked: true, wrong: null, ms: 20_000, calls: [] };
const coat = (id: string, over: Partial<CoatDTO> = {}): CoatDTO => ({
  id, no: id, title: `Coat ${id}`, color: "#000000", hung: null, worn, ask: null, state: "rail",
  lengths: { sleeveReach: null, flatWidth: null, backLength: null },
  ...over,
});
/** Its place on the rail, where 0 is the empty hanger. */
const front = (...coats: CoatDTO[]) => firstInFront(coats);

describe("the coat somebody sees first", () => {
  it("asks for a small one, is worn and can still be taken", () => {
    const ask = { from: 62, to: 68 };
    expect(front(coat("1"), coat("2"), coat("3"), coat("4"), coat("5", { ask }))).toBe(5);
    expect(front(coat("1", { ask, state: "aside" }), coat("2"), coat("3", { ask }))).toBe(3);
    expect(front(coat("1", { ask, worn: null }), coat("2"))).toBe(2);
  });

  it("has coats on both sides if none stands out", () => {
    expect(front(coat("1"), coat("2"), coat("3"), coat("4"), coat("5"))).toBe(3);
  });

  it("is the empty hanger when nothing hangs there", () => {
    expect(front()).toBe(0);
  });
});
