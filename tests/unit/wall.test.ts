import { describe, expect, it } from "vitest";

import { behindInk, contrast, INK, onWall } from "@/lib/client/wall";

/** WCAG AA for ordinary words. */
const CLEAR = 4.5;

const steps = [0, 51, 102, 153, 204, 255];
const hex = (...parts: number[]) => `#${parts.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
/** With every grey: in the middle of them neither ink nor white is enough. */
const colours = [...steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => hex(r, g, b)))), ...Array.from({ length: 256 }, (_, grey) => hex(grey, grey, grey))];

describe("words on the wall of any room", () => {
  it("have an ink that can be read on it", () => {
    for (const wall of colours) expect(contrast(onWall(wall), wall), wall).toBeGreaterThanOrEqual(CLEAR);
    expect(onWall("#8fc0dc")).toBe(INK);
  });

  it("can still be read where the wall ends and the floor begins, whatever colour that has", () => {
    let worst = { by: 21, where: "" };
    for (const wall of colours) {
      const ink = onWall(wall);
      for (const floor of colours) {
        const by = contrast(ink, behindInk(floor, wall));
        if (by < worst.by) worst = { by, where: `${floor} below ${wall}` };
      }
    }
    expect(worst.by, worst.where).toBeGreaterThanOrEqual(CLEAR);
  });

  it("leave a floor as it is when they can be read on it, and only take from it what they have to", () => {
    expect(behindInk("#c9b28a", "#e4e0d8")).toBe("#c9b28a");
    // Dark boards below a white wall: still a floor, but one that ink can be read on.
    const boards = behindInk("#422e22", "#e4e0d8");
    expect(contrast(INK, boards)).toBeLessThan(4.7);
    expect(contrast(boards, "#e4e0d8")).toBeGreaterThan(2);
  });
});
