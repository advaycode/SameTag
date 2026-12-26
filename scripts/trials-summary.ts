/**
 * Prints a summary of the hand-kept live trial log.
 *   npm run trials:summary              reads trials/trials.csv
 *   npm run trials:summary -- my.csv    reads another file
 * No network, no images. It only reads the CSV you point it at.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { formatSummary, parseTrials, summarise } from "../src/lib/trials/summary";

async function main(): Promise<void> {
  const file = path.resolve(process.argv[2] ?? path.join("trials", "trials.csv"));
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch {
    console.log("SameTag live trial summary\n\nNo live trials yet.");
    console.log(`\n(No log found at ${file}. Copy trials/trials.template.csv to trials/trials.csv to start one.)`);
    return;
  }
  const { trials, problems } = parseTrials(text);
  console.log(formatSummary(summarise(trials), problems));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
