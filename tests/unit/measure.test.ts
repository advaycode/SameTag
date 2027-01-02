import { describe, expect, it } from "vitest";

import { LIMITS, askLine, backLines, beforeLine, bestLine, clock, count, day, lengthProblem, listOf, movesLine, reachLine, rewriteLines, seconds, sizeLine, spanLine, takesLine } from "@/lib/closet/words";
import { reach } from "@/lib/closet/match";
import type { ProviderCall } from "@/lib/shared/contract";
import { UM_PER_CM, UM_PER_IN, formatForInput, formatLength, formatNumber, isValidLengthUm, parseLength } from "@/lib/measure/units";

import { cm } from "../helpers/harness";

describe("units", () => {
  it("parses centimetres exactly from the typed digits", () => {
    expect(parseLength("91", "cm")).toEqual({ ok: true, um: 910_000 });
    expect(parseLength("86.1", "cm")).toEqual({ ok: true, um: 861_000 });
    expect(parseLength(" 57,25 ", "cm")).toEqual({ ok: true, um: 572_500 });
    expect(parseLength("0.001", "cm")).toEqual({ ok: true, um: 10 });
  });

  it("parses inches at 2.54 cm per inch", () => {
    expect(parseLength("1", "in")).toEqual({ ok: true, um: UM_PER_IN });
    expect(parseLength("35.5", "in")).toEqual({ ok: true, um: 901_700 });
    expect(parseLength("0.125", "in")).toEqual({ ok: true, um: 3175 });
  });

  it("reads inches the way they are marked on a tape", () => {
    for (const half of ["24 1/2", "24-1/2", "24½", " 24 ½ ", "24.5"]) expect(parseLength(half, "in"), half).toEqual({ ok: true, um: 622_300 });
    expect(parseLength("24 3/8", "in")).toEqual({ ok: true, um: 619_125 });
    expect(parseLength("24⅜", "in")).toEqual({ ok: true, um: 619_125 });
    expect(parseLength("24 11/16", "in")).toEqual({ ok: true, um: 627_063 });
    expect(parseLength("62 1/2", "cm")).toEqual({ ok: true, um: 625_000 });
    for (const bad of ["1/2", "½", "24 0/2", "24 2/2", "24 3/2", "24 1/3", "24 1/2 1/2", "24½½"]) expect(parseLength(bad, "in"), bad).toEqual({ ok: false, reason: "not-a-number" });
    expect(parseLength("999 1/2", "in")).toEqual({ ok: false, reason: "too-large" });
  });

  it("rejects values that are not finite positive lengths", () => {
    expect(parseLength("", "cm")).toEqual({ ok: false, reason: "empty" });
    expect(parseLength("   ", "cm")).toEqual({ ok: false, reason: "empty" });
    for (const bad of ["abc", "-5", "+5", "1e3", "Infinity", "NaN", "5 cm", "5..2", ".5", "5.", "0x10"]) {
      expect(parseLength(bad, "cm"), bad).toEqual({ ok: false, reason: "not-a-number" });
    }
    expect(parseLength("0", "cm")).toEqual({ ok: false, reason: "not-positive" });
    expect(parseLength("0.000", "in")).toEqual({ ok: false, reason: "not-positive" });
    expect(parseLength("500.001", "cm")).toEqual({ ok: false, reason: "too-large" });
    expect(parseLength("99999", "cm")).toEqual({ ok: false, reason: "too-large" });
    expect(parseLength("91.0001", "cm")).toEqual({ ok: false, reason: "too-precise" });
    expect(parseLength("500", "cm")).toEqual({ ok: true, um: 5_000_000 });
  });

  it("only accepts whole positive micrometres as stored values", () => {
    expect(isValidLengthUm(910_000)).toBe(true);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 5_000_001, "91", null, undefined]) {
      expect(isValidLengthUm(bad)).toBe(false);
    }
  });

  it("rounds for display only", () => {
    expect(formatLength(910_000, "cm")).toBe("91\u00a0cm");
    expect(formatLength(861_000, "cm")).toBe("86.1\u00a0cm");
    expect(formatLength(912_500, "cm")).toBe("91.3\u00a0cm");
    expect(formatLength(910_000, "in")).toBe("35.83\u00a0in");
    expect(formatLength(50_000, "in")).toBe("1.97\u00a0in");
    expect(formatNumber(0, "cm")).toBe("0");
  });

  it("round trips every sample value through both units without drift", () => {
    for (let tenths = 1; tenths <= 2000; tenths += 7) {
      const um = tenths * 1000;
      const viaCm = parseLength(formatForInput(um, "cm"), "cm");
      expect(viaCm).toEqual({ ok: true, um });
    }
    // Typed in inches, shown in cm, shown in inches again: same text, same value.
    for (const text of ["35.5", "36", "22.25", "30.125", "24.375"]) {
      const first = parseLength(text, "in");
      expect(first.ok).toBe(true);
      if (!first.ok) continue;
      expect(formatForInput(first.um, "in")).toBe(text);
      // A stored value never changes because of formatting.
      formatLength(first.um, "cm");
      formatLength(first.um, "in");
      expect(parseLength(formatForInput(first.um, "in"), "in")).toEqual(first);
    }
  });

  it("keeps a centimetre value exact when viewed in inches and back", () => {
    const stored = 91 * UM_PER_CM;
    expect(formatForInput(stored, "in")).toBe("35.827");
    expect(formatForInput(stored, "cm")).toBe("91");
  });
});

describe("wording", () => {
  const child = { sleeveReach: 62 * UM_PER_CM, flatWidth: 40 * UM_PER_CM };

  it("says a size in the unit that is on, and never fills a gap", () => {
    expect(sizeLine(cm(84, 56, 108), "cm")).toBe("Sleeve 84\u00a0cm, width 56\u00a0cm");
    expect(sizeLine(cm(84, null, 108), "cm")).toBe("Sleeve 84\u00a0cm, width not measured yet");
    expect(sizeLine(cm(84, 56, 108), "in")).toBe("Sleeve 33.07\u00a0in, width 22.05\u00a0in");
    // Its tag names another sleeve, so the page says whose this one is.
    expect(sizeLine(cm(84, 56, 108), "cm", "This coat")).toBe("This coat: sleeve 84\u00a0cm, width 56\u00a0cm");
  });

  it("asks for the same coat in inches, never for a shorter sleeve", () => {
    expect(askLine({ from: 62, to: 68 }, "cm")).toBe("Sleeve 62 to 68\u00a0cm.");
    expect(askLine({ from: 62, to: 68 }, "in")).toBe("Sleeve 24.5 to 26.75\u00a0in.");
    for (let from = 30; from <= 80; from += 1) {
      const [low, high] = askLine({ from, to: from + 6 }, "in").match(/[\d.]+/g)!.map(Number) as [number, number];
      expect(low * 2.54).toBeGreaterThanOrEqual(from);
      expect(high * 2.54).toBeLessThanOrEqual(from + 6);
    }
  });

  it("names the one coat that would help the most kids, and never one that is too small for the first of them", () => {
    const most = { sleeveReach: 62 * UM_PER_CM, flatWidth: 41 * UM_PER_CM, helps: 4 };
    expect(bestLine(most, "cm")).toBe("One coat could help up to 4 kids: sleeve 62 to 68\u00a0cm, width 41 to 53\u00a0cm.");
    expect(bestLine(most, "in")).toBe("One coat could help up to 4 kids: sleeve 24.5 to 26.75\u00a0in, width 16.25 to 20.75\u00a0in.");
    expect(spanLine(62.3 * UM_PER_CM, "sleeveReach", "cm")).toBe("63 to 68\u00a0cm");
  });

  it("says by which day somebody has to come, and the hour only on that day", () => {
    const last = new Date(2027, 0, 8, 13, 51);
    expect(beforeLine(last.toISOString(), new Date(2027, 0, 1, 13, 51).getTime())).toBe("before Fri, Jan\u00a08");
    expect(beforeLine(last.toISOString(), new Date(2027, 0, 7, 23, 59).getTime())).toBe("before Fri, Jan\u00a08");
    expect(beforeLine(last.toISOString(), new Date(2027, 0, 8, 0, 1).getTime())).toMatch(/^today before 1:51\s?pm$/i);
  });

  it("says what one small coat sets off, unless that is one kid and no more", () => {
    expect([0, 1].map(movesLine)).toEqual([null, null]);
    expect(movesLine(3)).toBe("Because of it, up to 3 kids can get one that fits, one after the other.");
  });

  it("says how a coat reaches a child in a few words", () => {
    const line = (sleeve: number | null, width: number | null) => reachLine(reach(cm(sleeve, width, null), child), "cm");
    expect(line(64, 44)).toBe("Fits, 2\u00a0cm to grow");
    expect(line(62, 40)).toBe("Just fits");
    expect(line(56, 44)).toBe("6\u00a0cm too short");
    expect(line(64, 38)).toBe("2\u00a0cm too narrow");
    // One that nearly fits may be kept all the same, so both are said. Of any other one, the bigger.
    expect(line(61, 38)).toBe("1\u00a0cm too short and 2\u00a0cm too narrow");
    expect(line(61.96, 38)).toBe("Just too short and 2\u00a0cm too narrow");
    expect(line(61, 39.96)).toBe("1\u00a0cm too short and just too narrow");
    expect(line(61, 37)).toBe("3\u00a0cm too narrow");
    expect(line(50, 30)).toBe("12\u00a0cm too short");
    expect(line(75, 44)).toBe("13\u00a0cm too long");
    expect(line(64, 60)).toBe("20\u00a0cm too wide");
    expect(line(null, 44)).toBe("Sleeve not measured yet");
    expect(line(64, null)).toBe("Width not measured yet");
  });

  it("says it in whole centimetres or half inches, never with more room than there is", () => {
    const line = (sleeve: number, width: number, unit: "cm" | "in" = "cm") => reachLine(reach(cm(sleeve, width, null), child), unit);
    // The rule is exact. A tape is not.
    expect(line(61.96, 44)).toBe("Just too short");
    expect(line(61.4, 44)).toBe("1\u00a0cm too short");
    expect(line(64, 39.96)).toBe("Just too narrow");
    expect(line(62.04, 44)).toBe("Just fits");
    expect(line(64.9, 44)).toBe("Fits, 2\u00a0cm to grow");
    // 6 cm to grow is still fine, so what is too long must not say 6.
    expect(line(68, 44)).toBe("Fits, 6\u00a0cm to grow");
    expect(line(68.04, 44)).toBe("7\u00a0cm too long");
    expect(line(64, 52.04)).toBe("13\u00a0cm too wide");
    expect(line(64, 44, "in")).toBe("Fits, 0.5\u00a0in to grow");
    expect(line(56, 44, "in")).toBe("2.5\u00a0in too short");
    expect(line(75, 44, "in")).toBe("5.5\u00a0in too long");
    for (let sleeve = 50; sleeve <= 80; sleeve += 0.25) {
      for (const unit of ["cm", "in"] as const) {
        const said = line(sleeve, 44, unit);
        const by = Number(/(\d+(?:\.5)?)\s(?:cm|in)/.exec(said)?.[1] ?? Number.NaN) * (unit === "cm" ? 1 : 2.54);
        expect(said, `${sleeve} ${unit}`).not.toMatch(/(^|\s)0\s(cm|in)/);
        if (said.includes("to grow")) expect(by, said).toBeLessThanOrEqual(sleeve - 62 + 1e-9);
        if (said.includes("too long")) expect(by, said).toBeGreaterThanOrEqual(sleeve - 62 - 1e-9);
      }
    }
  });

  it("lists what to write on paper again, one line for each size", () => {
    const size = { from: 59, to: 65 };
    expect(rewriteLines([], "cm")).toEqual([]);
    expect(rewriteLines([{ no: "24", ask: null }], "cm")).toEqual(["Write the paper tag of 24 again: This one is free. Just take it."]);
    expect(rewriteLines([{ no: "24", ask: size }, { no: "26", ask: null }, { no: "27", ask: size }, { no: null, ask: size }, { no: "30", ask: size }], "cm")).toEqual([
      "Write the paper tags of 24, 27 and 30 again: Sleeve 59 to 65\u00a0cm.",
      "Write the paper tag of 26 again: This one is free. Just take it.",
    ]);
    expect([listOf([]), listOf(["a"]), listOf(["a", "b"]), listOf(["a", "b", "c"])]).toEqual(["", "a", "a and b", "a, b and c"]);
  });

  it("explains a number that cannot be right", () => {
    expect(lengthProblem("empty", "cm", "sleeveReach")).toBe("Type a number.");
    expect(lengthProblem("not-a-number", "cm", "sleeveReach")).toBe("Digits only, like 62 or 62.5.");
    expect(lengthProblem("not-a-number", "in", "sleeveReach")).toBe("Digits only, like 24 or 24.5.");
    expect(lengthProblem("too-precise", "cm", "sleeveReach")).toContain("One or two digits");
    expect(lengthProblem("out-of-range", "cm", "sleeveReach")).toBe("That has to be between 25 and 120 cm.");
    expect(lengthProblem("out-of-range", "cm", "flatWidth")).toBe("That has to be between 20 and 100 cm.");
    expect(lengthProblem("too-large", "in", "sleeveReach")).toBe("That has to be between 10 and 47 in.");
  });

  it("has limits that notice a tape read in the other unit", () => {
    const [least, most] = LIMITS.sleeveReach.map((limit) => limit * UM_PER_CM) as [number, number];
    const fits = (um: number) => um >= least && um <= most;
    // A sleeve of 24 in is a child's, one of 24 cm is nobody's. With 62 it is the other way round.
    expect([fits(24 * UM_PER_IN), fits(24 * UM_PER_CM), fits(62 * UM_PER_CM), fits(62 * UM_PER_IN)]).toEqual([true, false, true, false]);
  });

  it("lists on the back of the tag only what was really sent and asked", () => {
    const call = (endpoint: ProviderCall["endpoint"], what: ProviderCall["what"], ms: number, reused = false): ProviderCall => ({ endpoint, what, ms, reused });
    const checks = Array.from({ length: 5 }, () => call("GET /tryons/{id}", "check", 90));
    expect(backLines([call("POST /images", "photo", 800), call("POST /images", "piece", 700), call("POST /tryons", "start", 612), ...checks], 21_040)).toEqual([
      { text: "Person photo, sent once.", call: "POST /images" },
      { text: "Coat photo, sent once.", call: "POST /images" },
      { text: "Try-on started in 0.6\u00a0s.", call: "POST /tryons" },
      { text: "Asked 5 times, ready within 21.0\u00a0s.", call: "GET /tryons/{id}" },
    ]);
    expect(backLines([call("POST /images", "photo", 0, true)], null)).toEqual([{ text: "Person photo, sent earlier.", call: "POST /images" }]);
    expect(backLines([], null)).toEqual([]);
  });

  it("never shows only the best wait", () => {
    expect(takesLine(null)).toBeNull();
    expect(takesLine({ count: 1, middleMs: 19_200, slowestMs: 19_200, missed: 0 })).toBe("The first wait so far.");
    expect(takesLine({ count: 5, middleMs: 21_000, slowestMs: 31_400, missed: 1 })).toBe("All 5 waits so far: middle 21.0\u00a0s, slowest 31.4\u00a0s. 1 more gave no picture.");
  });

  it("tells time the way a person would, and never breaks a line before the unit", () => {
    expect(seconds(19_240)).toBe("19.2\u00a0s");
    expect(seconds(19_960)).toBe("20.0\u00a0s");
    expect(seconds(19_960, 0)).toBe("19\u00a0s");
    expect(seconds(91_400)).toBe("91.4\u00a0s");
    expect(seconds(151_000)).toBe("2\u00a0min 31\u00a0s");
    expect(clock(47_900)).toBe("0:47");
    expect(clock(91_000)).toBe("1:31");
    expect(day("2026-12-26T18:05:00")).toBe("Sat, Dec\u00a026");
    expect(day("2026-12-26T18:05:00", { time: true })).toBe("Sat, Dec\u00a026, 6:05\u00a0pm");
    expect(day("2027-01-31T00:00:00", { year: true })).toBe("Jan\u00a031, 2027");
    expect(count(1, "coat")).toBe("1 coat");
    expect(count(3, "person", "people")).toBe("3 people");
  });
});
