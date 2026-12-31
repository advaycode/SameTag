import { describe, expect, it } from "vitest";

import { nearly, reach, whatReaches, whoItReaches, type Need } from "@/lib/closet/match";
import { UM_PER_CM } from "@/lib/measure/units";

import { cm } from "../helpers/harness";

const need = (sleeve: number, width: number): Need => ({ sleeveReach: sleeve * UM_PER_CM, flatWidth: width * UM_PER_CM });
const child = need(62, 40);

describe("which coat reaches which child", () => {
  it("accepts the same size and up to 6 cm of sleeve and 12 cm of width, ends included", () => {
    expect(reach(cm(62, 40, 50), child).answer).toBe("reaches");
    expect(reach(cm(68, 52, 50), child).answer).toBe("reaches");
    expect(reach(cm(68.1, 52, 50), child)).toMatchObject({ answer: "big", because: "sleeveReach" });
    expect(reach(cm(68, 52.1, 50), child)).toMatchObject({ answer: "big", because: "flatWidth" });
  });

  it("never accepts a sleeve or a width that is smaller", () => {
    expect(reach(cm(61.9, 45, 55), child)).toMatchObject({ answer: "short", because: "sleeveReach" });
    expect(reach(cm(64, 39.9, 55), child)).toMatchObject({ answer: "short", because: "flatWidth" });
  });

  it("never asks about a child's back, and never refuses a coat for its own", () => {
    expect(reach(cm(64, 44, 20), child)).toMatchObject({ answer: "reaches", delta: { sleeveReach: 2 * UM_PER_CM, flatWidth: 4 * UM_PER_CM } });
    expect(reach(cm(64, 44, null), child).answer).toBe("reaches");
  });

  it("says unknown when the tape is missing, unless another length already rules it out", () => {
    expect(reach(cm(null, 44, 50), child).answer).toBe("unknown");
    expect(reach(cm(null, 30, 50), child).answer).toBe("short");
  });

  it("calls a coat nearly right when it is short by no more than 2 cm, and wrong in no other way", () => {
    for (const [sleeve, width] of [[61, 45], [60, 38], [64, 39]] as const) expect(nearly(reach(cm(sleeve, width, null), child)), `${sleeve} by ${width}`).toBe(true);
    // Too short, too narrow, far too wide, something nobody has measured, and one that fits.
    for (const [sleeve, width] of [[59.9, 45], [64, 37.9], [61, 52.1], [61, null], [null, 39], [64, 44]] as const) expect(nearly(reach(cm(sleeve, width, null), child)), `${sleeve} by ${width}`).toBe(false);
  });

  it("puts the longest wait first and the closest coat first", () => {
    const line = [
      { id: "new", lengths: child, since: 20 },
      { id: "old", lengths: child, since: 10 },
      { id: "taller", lengths: need(75, 48), since: 1 },
    ];
    expect(whoItReaches(cm(64, 44, 52), line).map((one) => one.id)).toEqual(["old", "new"]);
    const coats = [
      { id: "roomy", lengths: cm(67, 50, null) },
      { id: "close", lengths: cm(63, 42, 52) },
      { id: "short", lengths: cm(58, 42, 52) },
    ];
    expect(whatReaches(child, coats).map((coat) => coat.id)).toEqual(["close", "roomy"]);
  });
});
