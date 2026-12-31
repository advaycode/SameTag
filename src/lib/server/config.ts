import "server-only";

import { randomBytes } from "node:crypto";

import type { AppMode } from "@/lib/shared/contract";

export interface ServerConfig {
  mode: AppMode;
  production: boolean;
  /** Server-side only. Never logged, never sent to a browser. */
  apiKey: string | null;
  judgeCode: string | null;
  sessionSecret: string;
  sessionGenerationCap: number;
  globalGenerationCap: number;
  creditFloor: number;
  resultHosts: string[];
  publicOrigin: string | null;
  simulationDelayMs: number;
  /** Private code that unlocks the counter. */
  volunteerCode: string | null;
  closetName: string;
  /** Where and when a coat can be picked up, in the closet's own words. */
  closetPickup: string | null;
  /** Where the closet is kept on disk. null keeps it in memory only. */
  dataDir: string | null;
  /** How long a coat is kept for somebody before it goes back on the rail. */
  holdHours: number;
  /** Refuse a finished picture that does not carry Clothsy's AI label. */
  requireLabel: boolean;
  /** Settings that should be a whole number and are not. Only their names: what is in them may be anything. */
  unreadable: string[];
}

type Env = Record<string, string | undefined>;

function text(env: Env, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

const MOST_CREDITS = 100_000;

let processSecret: string | null = null;

export function readConfig(env: Env = process.env): ServerConfig {
  const production = env.NODE_ENV === "production";
  const requested = text(env, "SAMETAG_MODE")?.toLowerCase();
  // Simulation is opt-in in production. A production server with no mode set
  // is live, and if the key is missing it shows "unavailable", never a mock.
  const mode: AppMode = requested === "simulation" || requested === "live" ? requested : production ? "live" : "simulation";

  let sessionSecret = text(env, "SAMETAG_SESSION_SECRET");
  if (!sessionSecret) {
    processSecret ??= randomBytes(32).toString("hex");
    sessionSecret = processSecret;
  }

  const unreadable: string[] = [];
  /** `wrong`: what holds when something else than a whole number is written there, such as "50 credits". */
  const wholeNumber = (name: string, fallback: number, min: number, max: number, wrong = fallback): number => {
    const raw = text(env, name);
    if (raw === null) return fallback;
    if (/^\d+$/.test(raw)) return Math.min(max, Math.max(min, Number(raw)));
    unreadable.push(name);
    return wrong;
  };

  return {
    mode,
    production,
    apiKey: text(env, "CLOTHSY_API_KEY"),
    judgeCode: text(env, "SAMETAG_JUDGE_CODE"),
    sessionSecret,
    // Somebody meant to guard the credits. A guard that cannot be read spends none, instead of all.
    sessionGenerationCap: wholeNumber("SAMETAG_SESSION_GENERATION_CAP", 6, 0, 100, 0),
    globalGenerationCap: wholeNumber("SAMETAG_GLOBAL_GENERATION_CAP", 40, 0, 10_000, 0),
    creditFloor: wholeNumber("SAMETAG_CREDIT_FLOOR", 0, 0, MOST_CREDITS, MOST_CREDITS),
    // Clothsy's own hosts always count. The setting adds to them.
    resultHosts: ["*.fabricvton.com", ...(text(env, "SAMETAG_RESULT_HOSTS") ?? "").split(",")].map((host) => host.trim().toLowerCase()).filter(Boolean),
    publicOrigin: text(env, "SAMETAG_PUBLIC_ORIGIN"),
    simulationDelayMs: wholeNumber("SAMETAG_SIM_DELAY_MS", 3500, 0, 600_000),
    volunteerCode: text(env, "SAMETAG_VOLUNTEER_CODE"),
    closetName: (text(env, "SAMETAG_CLOSET_NAME") ?? "The coat closet").slice(0, 60),
    closetPickup: text(env, "SAMETAG_CLOSET_PICKUP")?.slice(0, 200) ?? null,
    dataDir: dataDir(env),
    holdHours: wholeNumber("SAMETAG_HOLD_HOURS", 48, 1, 24 * 14),
    requireLabel: text(env, "SAMETAG_REQUIRE_LABEL")?.toLowerCase() !== "off",
    unreadable,
  };
}

function dataDir(env: Env): string | null {
  const raw = text(env, "SAMETAG_DATA_DIR");
  if (raw?.toLowerCase() === "memory" || env.NODE_ENV === "test") return null;
  return raw ?? ".data";
}

export interface VolunteerState {
  available: boolean;
  /** True when the volunteer code must be entered first. */
  gated: boolean;
}

/**
 * The counter changes what everyone sees on the rail, and can spend credits,
 * so on a public server it stays shut until a volunteer code is configured.
 */
export function volunteerState(config: ServerConfig): VolunteerState {
  if (config.volunteerCode) return { available: true, gated: true };
  return config.production ? { available: false, gated: false } : { available: true, gated: false };
}

export interface LiveState {
  available: boolean;
  reason: "missing-key" | "missing-judge-code" | null;
  /** True when visitors must enter the judge code before generating. */
  gated: boolean;
}

/**
 * Whether generation may run at all. In production, live mode stays off
 * unless a judge code is configured, so a public URL can never be an open
 * tap on the key's credits.
 */
export function liveState(config: ServerConfig): LiveState {
  if (config.mode === "simulation") return { available: true, reason: null, gated: false };
  if (!config.apiKey) return { available: false, reason: "missing-key", gated: false };
  if (config.production && !config.judgeCode) return { available: false, reason: "missing-judge-code", gated: false };
  return { available: true, reason: null, gated: config.judgeCode !== null };
}

/** Does a result image host match the allow list? Supports a leading "*." */
export function isAllowedResultHost(hostname: string, allowed: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return allowed.some((pattern) => (pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) && host.length > pattern.length - 1 : host === pattern));
}
