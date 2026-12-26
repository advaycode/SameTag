/**
 * Operator-only: prints how many Clothsy credits the server key has left.
 *   npm run balance
 * Reads CLOTHSY_API_KEY from the environment or from .env.local. It calls
 * GET /account, which costs nothing. The key itself is never printed.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

const BASE = "https://api.clothsyai.fabricvton.com/api/v1";

async function keyFromEnvFile(): Promise<string | null> {
  for (const name of [".env.local", ".env"]) {
    try {
      const text = await readFile(path.join(process.cwd(), name), "utf8");
      const match = /^\s*CLOTHSY_API_KEY\s*=\s*"?([^"\r\n#]+)"?\s*$/m.exec(text);
      if (match?.[1]?.trim()) return match[1].trim();
    } catch {
      /* file not there */
    }
  }
  return null;
}

async function main(): Promise<void> {
  const key = process.env.CLOTHSY_API_KEY?.trim() || (await keyFromEnvFile());
  if (!key) {
    console.error("No CLOTHSY_API_KEY found. Put it in .env.local (never in chat, never in Git).");
    process.exitCode = 1;
    return;
  }
  const response = await fetch(`${BASE}/account`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
  const body = (await response.json().catch(() => ({}))) as { credits?: number; scope?: string; code?: string };
  if (!response.ok) {
    console.error(`Clothsy answered ${response.status}${body.code ? ` (${body.code})` : ""}. Check the key in .env.local.`);
    process.exitCode = 1;
    return;
  }
  console.log(`Credits left: ${body.credits}`);
  console.log(`Scope: ${body.scope} (${body.scope === "key" ? "this key has its own allowance" : "shared with the account and Playground"})`);
  const floor = Number(process.env.SAMETAG_CREDIT_FLOOR ?? "");
  if (Number.isFinite(floor) && floor > 0) console.log(`Reserve floor in this shell: ${floor}. New previews stop at or below it.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Balance check failed.");
  process.exitCode = 1;
});
