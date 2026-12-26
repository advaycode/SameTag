/**
 * Summarises a hand-kept log of real try-on trials. Pure functions: the CLI
 * in scripts/trials-summary.ts only reads the file and prints the result.
 *
 * The log holds a pseudonymous case id, never a name, a face, a link or a
 * file path. Rows that look like they contain one are refused.
 */

export const TRIAL_COLUMNS = [
  "case_id",
  "date",
  "mode",
  "garment",
  "outcome",
  "click_to_visible_s",
  "color_pattern",
  "collar_cuffs",
  "person_pose",
  "no_artifacts",
  "notes",
] as const;

export const CHECKS = ["color_pattern", "collar_cuffs", "person_pose", "no_artifacts"] as const;
export type CheckName = (typeof CHECKS)[number];

export const CHECK_LABEL: Record<CheckName, string> = {
  color_pattern: "Colour and pattern match the coat",
  collar_cuffs: "Collar and cuffs look right",
  person_pose: "Person and pose preserved",
  no_artifacts: "No visible artifacts",
};

export interface Trial {
  caseId: string;
  date: string;
  mode: "fresh" | "replay";
  garment: string;
  outcome: "success" | "failure";
  seconds: number | null;
  checks: Record<CheckName, "pass" | "fail" | null>;
  notes: string;
}

export interface ParsedLog {
  trials: Trial[];
  problems: string[];
}

/** Minimal CSV reader: commas, double quotes, doubled quotes inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
}

const PRIVATE_PATTERN = /(https?:\/\/|www\.|[a-z]:\\|\\\\|\/users\/|\/home\/|\.(jpe?g|png|heic|webp)\b|@[a-z0-9-]+\.[a-z]{2,})/i;

export function parseTrials(text: string): ParsedLog {
  const rows = parseCsv(text);
  const problems: string[] = [];
  const trials: Trial[] = [];
  if (rows.length === 0) return { trials, problems };

  const header = rows[0]!.map((cell) => cell.trim().toLowerCase());
  const missing = TRIAL_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    problems.push(`The header row is missing: ${missing.join(", ")}.`);
    return { trials, problems };
  }
  const at = (cells: string[], column: string) => (cells[header.indexOf(column)] ?? "").trim();

  rows.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    if (at(cells, "case_id").startsWith("#")) return; // comment row
    if (cells.some((cell) => PRIVATE_PATTERN.test(cell))) {
      problems.push(`Row ${line} looks like it holds a link, an address or a file path. Remove it: the log must not point at anyone's photo.`);
      return;
    }
    const mode = at(cells, "mode").toLowerCase();
    const outcome = at(cells, "outcome").toLowerCase();
    if (mode !== "fresh" && mode !== "replay") {
      problems.push(`Row ${line}: mode must be "fresh" or "replay".`);
      return;
    }
    if (outcome !== "success" && outcome !== "failure") {
      problems.push(`Row ${line}: outcome must be "success" or "failure".`);
      return;
    }
    const rawSeconds = at(cells, "click_to_visible_s");
    let seconds: number | null = null;
    if (rawSeconds !== "") {
      const value = Number(rawSeconds);
      if (!Number.isFinite(value) || value <= 0 || value > 3600) {
        problems.push(`Row ${line}: click_to_visible_s must be a number of seconds.`);
        return;
      }
      seconds = value;
    }
    if (mode === "fresh" && outcome === "success" && seconds === null) {
      problems.push(`Row ${line}: a successful fresh trial needs its measured seconds.`);
      return;
    }
    const checks = {} as Trial["checks"];
    for (const check of CHECKS) {
      const value = at(cells, check).toLowerCase();
      if (value !== "" && value !== "pass" && value !== "fail") {
        problems.push(`Row ${line}: ${check} must be "pass", "fail" or empty.`);
        return;
      }
      checks[check] = value === "" ? null : (value as "pass" | "fail");
    }
    trials.push({ caseId: at(cells, "case_id"), date: at(cells, "date"), mode, garment: at(cells, "garment"), outcome, seconds, checks, notes: at(cells, "notes") });
  });
  return { trials, problems };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** 90th percentile by the nearest-rank method. */
export function p90(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.9 * sorted.length) - 1]!;
}

export const SMALL_SAMPLE = 10;

export interface TrialSummary {
  empty: boolean;
  freshAttempted: number;
  freshCompleted: number;
  replays: number;
  /** Successful fresh results only. Replays and failures are excluded. */
  timedCount: number;
  medianSeconds: number | null;
  p90Seconds: number | null;
  smallSample: boolean;
  checks: Record<CheckName, { passed: number; reviewed: number }>;
  allFour: { passed: number; reviewed: number };
  failures: Array<{ caseId: string; garment: string; notes: string }>;
}

export function summarise(trials: readonly Trial[]): TrialSummary {
  const fresh = trials.filter((trial) => trial.mode === "fresh");
  const completed = fresh.filter((trial) => trial.outcome === "success");
  const times = completed.map((trial) => trial.seconds).filter((value): value is number => value !== null);

  const checks = {} as TrialSummary["checks"];
  for (const check of CHECKS) {
    const reviewed = completed.filter((trial) => trial.checks[check] !== null);
    checks[check] = { passed: reviewed.filter((trial) => trial.checks[check] === "pass").length, reviewed: reviewed.length };
  }
  const fullyReviewed = completed.filter((trial) => CHECKS.every((check) => trial.checks[check] !== null));

  return {
    empty: fresh.length === 0,
    freshAttempted: fresh.length,
    freshCompleted: completed.length,
    replays: trials.length - fresh.length,
    timedCount: times.length,
    medianSeconds: median(times),
    p90Seconds: p90(times),
    smallSample: times.length < SMALL_SAMPLE,
    checks,
    allFour: { passed: fullyReviewed.filter((trial) => CHECKS.every((check) => trial.checks[check] === "pass")).length, reviewed: fullyReviewed.length },
    failures: fresh.filter((trial) => trial.outcome === "failure").map((trial) => ({ caseId: trial.caseId, garment: trial.garment, notes: trial.notes })),
  };
}

const seconds = (value: number | null) => (value === null ? "n/a" : `${value.toFixed(1)} s`);

export function formatSummary(summary: TrialSummary, problems: readonly string[] = []): string {
  const lines: string[] = ["SameTag live trial summary", ""];
  if (summary.empty) {
    lines.push("No live trials yet.");
    if (summary.replays > 0) lines.push(`(${summary.replays} replay row${summary.replays === 1 ? "" : "s"} found. Replays are never counted as live results.)`);
  } else {
    lines.push(`Completed / attempted (fresh only): ${summary.freshCompleted} / ${summary.freshAttempted}`);
    lines.push(`Click to visible, successful fresh results only (n = ${summary.timedCount}):`);
    lines.push(`  median ${seconds(summary.medianSeconds)}, p90 ${seconds(summary.p90Seconds)}`);
    if (summary.smallSample) lines.push(`  Small sample: fewer than ${SMALL_SAMPLE} timed results. Quote the n with any number.`);
    lines.push("");
    lines.push("Manual checks, passed / reviewed:");
    for (const check of CHECKS) lines.push(`  ${CHECK_LABEL[check]}: ${summary.checks[check].passed} / ${summary.checks[check].reviewed}`);
    lines.push(`  All four passed: ${summary.allFour.passed} / ${summary.allFour.reviewed}`);
    lines.push("");
    if (summary.failures.length === 0) lines.push("Failures: none recorded.");
    else {
      lines.push(`Failures (${summary.failures.length}), kept in the count above:`);
      for (const failure of summary.failures) {
        lines.push(`  ${failure.caseId || "(no id)"}: ${failure.garment || "(no garment)"}${failure.notes ? `. ${failure.notes}` : ""}`);
      }
    }
    lines.push("");
    lines.push(`Replays excluded from every figure: ${summary.replays}`);
  }
  if (problems.length > 0) {
    lines.push("", "Rows skipped:");
    for (const problem of problems) lines.push(`  ${problem}`);
  }
  return lines.join("\n");
}
