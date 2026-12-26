import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ERROR_CODES, refusesPhoto, sameAgain, toUiError } from "@/lib/shared/errors";
import { assessPhoto, formatBytes, type PhotoFacts } from "@/lib/shared/photo-notes";
import { CHECKS, formatSummary, median, p90, parseCsv, parseTrials, summarise } from "@/lib/trials/summary";

describe("what the app says when something goes wrong", () => {
  /** Every code the server can send, read from its own source. */
  const sent = () => {
    const found = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(file);
        else for (const [, code] of readFileSync(file, "utf8").matchAll(/(?:failure|refuse|fail|missing)\([^"]{0,60}"([A-Z][A-Z_]+)"/g)) found.add(code!);
      }
    };
    walk(path.join(process.cwd(), "src", "lib", "server"));
    return [...found];
  };

  it("has words for everything the server can answer", () => {
    const codes = sent();
    expect(codes.length).toBeGreaterThan(40);
    expect(codes.filter((code) => !(ERROR_CODES as string[]).includes(code))).toEqual([]);
  });

  it("gives every problem one thing to do about it", () => {
    const cases: Array<[number, string, string]> = [
      [400, "INVALID_IMAGE_ID", "agree"],
      [401, "JUDGE_CODE_REQUIRED", "code"],
      [402, "INSUFFICIENT_CREDITS", "none"],
      [403, "CONSENT_REQUIRED", "agree"],
      [404, "NOT_FOUND", "again"],
      [404, "COAT_GONE", "other-coat"],
      [409, "TERMS_CHANGED", "reload"],
      [413, "IMAGE_TOO_LARGE", "new-photo"],
      [422, "PERSON_PHOTO_REJECTED", "new-photo"],
      [422, "GARMENT_REJECTED", "other-coat"],
      [429, "RATE_LIMITED", "wait"],
      [500, "INTERNAL_ERROR", "retry"],
      [502, "START_FAILED", "retry"],
      [502, "PROVIDER_AUTH", "none"],
      [503, "UNAVAILABLE", "retry"],
      [504, "TIMEOUT", "retry"],
    ];
    for (const [status, code, action] of cases) expect(toUiError({ status, code }), code).toMatchObject({ code, action });
  });

  it("falls back on the status when the code is not one of ours", () => {
    expect(toUiError({ status: 402, code: "SOMETHING_NEW" }).code).toBe("INSUFFICIENT_CREDITS");
    // Nothing between this page and this server is Clothsy's doing. A family's page has nothing to do with it at all.
    for (const status of [502, 503, 504]) {
      const { title, detail } = toUiError({ status, code: "" });
      expect(`${title} ${detail}`, String(status)).not.toContain("Clothsy");
    }
    expect(toUiError({ status: 418 }).code).toBe("UNKNOWN");
    expect(toUiError({}).code).toBe("UNKNOWN");
    expect(toUiError({ code: "constructor" }).code).toBe("UNKNOWN");
  });

  it("states the wait, and passes on why a picture failed", () => {
    expect(toUiError({ status: 429, code: "RATE_LIMITED", retryAfterSeconds: 7 }).detail).toBe("Try again in 7 seconds.");
    expect(toUiError({ status: 429, code: "RATE_LIMITED", retryAfterSeconds: 1 }).detail).toBe("Try again in 1 second.");
    expect(toUiError({ code: "TRYON_FAILED", message: "That try-on did not finish. Your credit has been returned." }).detail).toContain("credit has been returned");
    expect(toUiError({ code: "TRYON_FAILED", message: "  " }).detail).toContain("credit");
  });

  it("never sends a refused picture again", () => {
    expect(refusesPhoto("PERSON_PHOTO_REJECTED")).toBe(true);
    expect(refusesPhoto("GARMENT_REJECTED")).toBe(false);
    // One of the two photos, and nobody knows which: with another coat this one may work.
    expect(refusesPhoto("IMAGE_REJECTED")).toBe(false);
    for (const code of ["PERSON_PHOTO_REJECTED", "IMAGE_REJECTED", "GARMENT_REJECTED", "INSUFFICIENT_CREDITS", "CONSENT_REQUIRED", "INVALID_IMAGE_ID", "IMAGE_TOO_LARGE", "PROVIDER_AUTH"]) {
      expect(sameAgain(toUiError({ code }).action), code).toBe(false);
    }
    expect(sameAgain(toUiError({ code: "NETWORK" }).action)).toBe(true);
    // Paid for already, wherever it is: asked about again, never ordered again.
    expect(sameAgain(toUiError({ code: "RESULT_BLOCKED" }).action)).toBe(true);
    expect(sameAgain(toUiError({ code: "TIMEOUT" }).action)).toBe(true);
  });

  it("is short, whole sentences, and free of dashes and exclamation marks", () => {
    for (const code of ERROR_CODES) {
      const { title, detail } = toUiError({ code });
      expect(title.length, code).toBeLessThan(52);
      expect(detail.length, code).toBeLessThan(120);
      expect(detail, code).toMatch(/[.]$/);
      expect(title, code).not.toMatch(/[.]$/);
      expect(`${title} ${detail}`, code).not.toMatch(/[\u2013\u2014!]|oops|sorry/i);
    }
  });
});

describe("advice about a photo", () => {
  const good = { kind: "person" as const, bytes: 1_300_000, width: 1200, height: 1600, meanLuma: 130 };

  it("has nothing to say about a good one", () => {
    expect(assessPhoto(good)).toEqual([]);
  });

  it("is about size, shape and light, and nothing else", () => {
    const say = (change: Partial<PhotoFacts>) => assessPhoto({ ...good, ...change });
    expect(say({ width: 200, height: 300 })).toEqual([{ level: "problem", text: "Too small: 200 pixels on its shorter side. It needs 256." }]);
    expect(say({ width: 500, height: 800 })).toMatchObject([{ level: "tip" }]);
    expect(say({ width: 1600, height: 1200 })[0]?.text).toContain("taller than wide");
    expect(say({ kind: "garment", width: 1600, height: 1200 })).toEqual([]);
    expect(say({ meanLuma: 30 })[0]?.text).toContain("dark");
    expect(say({ meanLuma: 250 })[0]?.text).toContain("bright");
  });

  it("writes sizes in plain units", () => {
    expect([formatBytes(512), formatBytes(38_868), formatBytes(4_000_000)]).toEqual(["512 B", "39 KB", "4.0 MB"]);
  });
});

describe("live trial log", () => {
  const header = "case_id,date,mode,garment,outcome,click_to_visible_s,color_pattern,collar_cuffs,person_pose,no_artifacts,notes";

  it('says "No live trials yet" for an empty or missing log', () => {
    expect(formatSummary(summarise([]))).toContain("No live trials yet.");
    expect(formatSummary(summarise(parseTrials("").trials))).toContain("No live trials yet.");
    expect(formatSummary(summarise(parseTrials(`${header}\n# only a comment,,,,,,,,,,\n`).trials))).toContain("No live trials yet.");
  });

  it("never counts a replay as a live result", () => {
    const { trials } = parseTrials(`${header}\nP1-A,2026-12-24,replay,blue oxford,success,0.4,pass,pass,pass,pass,\n`);
    const summary = summarise(trials);
    expect(summary.empty).toBe(true);
    expect(summary.replays).toBe(1);
    expect(summary.medianSeconds).toBeNull();
    expect(formatSummary(summary)).toContain("No live trials yet.");
  });

  it("reports completed over attempted, median and p90 for successful fresh results only", () => {
    const rows = [
      "P1-A,2026-12-24,fresh,blue oxford,success,22.4,pass,pass,pass,pass,",
      "P1-B,2026-12-24,fresh,ecru oxford,success,31.0,pass,fail,pass,pass,cuff buttons merged",
      "P2-A,2026-12-25,fresh,blue oxford,failure,,,,,,rejected photo",
      "P2-B,2026-12-25,fresh,moss check,success,18.2,fail,pass,pass,,",
      "P2-B,2026-12-25,replay,moss check,success,0.3,,,,,cached",
      "P3-A,2026-12-26,fresh,blue oxford,success,27.5,pass,pass,pass,pass,",
    ];
    const { trials, problems } = parseTrials(`${header}\n${rows.join("\n")}\n`);
    expect(problems).toEqual([]);
    const summary = summarise(trials);
    expect(summary).toMatchObject({ empty: false, freshAttempted: 5, freshCompleted: 4, replays: 1, timedCount: 4, smallSample: true });
    expect(summary.medianSeconds).toBeCloseTo((22.4 + 27.5) / 2);
    expect(summary.p90Seconds).toBe(31.0);
    expect(summary.checks.color_pattern).toEqual({ passed: 3, reviewed: 4 });
    expect(summary.checks.no_artifacts).toEqual({ passed: 3, reviewed: 3 }); // an empty check is not a pass
    expect(summary.allFour).toEqual({ passed: 2, reviewed: 3 });
    expect(summary.failures).toEqual([{ caseId: "P2-A", garment: "blue oxford", notes: "rejected photo" }]);

    const text = formatSummary(summary, problems);
    expect(text).toContain("Completed / attempted (fresh only): 4 / 5");
    expect(text).toContain("(n = 4)");
    expect(text).toContain("median 24.9 s, p90 31.0 s");
    expect(text).toContain("Small sample");
    expect(text).toContain("All four passed: 2 / 3");
    expect(text).toContain("P2-A: blue oxford. rejected photo");
    expect(text).toContain("Replays excluded from every figure: 1");
  });

  it("refuses rows that point at a photo, a link or a person's address", () => {
    const rows = [
      "P1-A,2026-12-24,fresh,https://shop.example/item/1,success,20,pass,pass,pass,pass,",
      "P1-B,2026-12-24,fresh,blue oxford,success,20,pass,pass,pass,pass,see C:\\Users\\me\\photo",
      "P1-C,2026-12-24,fresh,blue oxford,success,20,pass,pass,pass,pass,IMG_2041.JPG",
      "P1-D,2026-12-24,fresh,blue oxford,success,20,pass,pass,pass,pass,ask sam@example.com",
      "P1-E,2026-12-24,fresh,blue oxford,success,20,pass,pass,pass,pass,fine",
    ];
    const { trials, problems } = parseTrials(`${header}\n${rows.join("\n")}\n`);
    expect(trials.map((trial) => trial.caseId)).toEqual(["P1-E"]);
    expect(problems).toHaveLength(4);
    expect(problems[0]).toContain("Row 2");
  });

  it("rejects malformed rows instead of guessing", () => {
    const rows = [
      "P1,2026-12-24,live,x,success,20,,,,,",
      "P2,2026-12-24,fresh,x,maybe,20,,,,,",
      "P3,2026-12-24,fresh,x,success,fast,,,,,",
      "P4,2026-12-24,fresh,x,success,,,,,,",
      "P5,2026-12-24,fresh,x,success,20,yes,,,,",
    ];
    const { trials, problems } = parseTrials(`${header}\n${rows.join("\n")}\n`);
    expect(trials).toEqual([]);
    expect(problems).toHaveLength(5);
    expect(parseTrials("case_id,mode\nP1,fresh\n").problems[0]).toContain("missing");
  });

  it("computes median and p90 by the stated methods", () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(p90([])).toBeNull();
    expect(p90([7])).toBe(7);
    expect(p90([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe(9);
    expect(p90([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 11])).toBe(10);
    expect(summarise(parseTrials(`${header}\n${Array.from({ length: 10 }, (_, i) => `P${i},2026-12-24,fresh,x,success,${20 + i},,,,,`).join("\n")}`).trials).smallSample).toBe(false);
  });

  it("reads quoted cells and both line endings", () => {
    expect(parseCsv('a,"b, with comma","say ""hi"""\r\nc,d,e\n')).toEqual([
      ["a", "b, with comma", 'say "hi"'],
      ["c", "d", "e"],
    ]);
    expect(CHECKS).toHaveLength(4);
  });
});
