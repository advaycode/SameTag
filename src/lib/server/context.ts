import "server-only";

import { PracticeClosets, openCloset, type Closet, type OwnShelf } from "./closet/closet";
import { practiceLook } from "./closet/practice";
import { readConfig, type ServerConfig } from "./config";
import { ClothsyProvider } from "./providers/clothsy";
import { SimulationProvider } from "./providers/simulation";
import type { TryOnProvider } from "./providers/types";
import { RateLimiter } from "./rate-limit";
import { SessionStore } from "./session-store";

/** Everything the backend holds. One per process; tests build their own. */
export interface AppContext {
  config: ServerConfig;
  sessions: SessionStore;
  /** The closet people really come to. */
  closet: Closet;
  /** A private copy to try everything out in, one for each visitor. */
  practice: PracticeClosets;
  limiter: RateLimiter;
  /** How long a page waits for a try-on to start before it is told "in line". */
  startWaitMs: number;
  /**
   * How long "is it ready?" is held open. The answer leaves the moment there
   * is news, so nobody waits for a browser's next poll.
   */
  holdMs: number;
  now: () => number;
  /** Operational notes only: codes and counts, never photos, links or keys. */
  log: (event: string, data?: Record<string, string | number | boolean | null>) => void;
}

export interface ContextOverrides {
  config?: ServerConfig;
  provider?: TryOnProvider | null;
  now?: () => number;
  log?: AppContext["log"];
  /** Tests turn the desk by hand and pass false. */
  deskTimers?: boolean;
  startWaitMs?: number;
  holdMs?: number;
  /** For the copy that runs in a browser. */
  shelf?: OwnShelf;
}

export function createAppContext(overrides: ContextOverrides = {}): AppContext {
  const config = overrides.config ?? readConfig();
  const now = overrides.now ?? Date.now;
  const log: AppContext["log"] = overrides.log ?? ((event, data) => console.warn(`[sametag] ${event}`, data ?? {}));
  for (const name of config.unreadable) log("setting-not-a-whole-number", { name });
  let provider: TryOnProvider | null = null;
  /** Whose photo it is: the volunteer's, or a visitor's. The closet knows, once it is open. */
  let volunteer: () => string | undefined = () => undefined;
  if (overrides.provider !== undefined) provider = overrides.provider;
  // It answers with the same AI-made people as in the practice closet, each in the coat that was asked for.
  else if (config.mode === "simulation") provider = new SimulationProvider({ now, delayMs: config.simulationDelayMs, spread: 0.45, look: (title, person) => practiceLook(title, person === volunteer()) });
  else if (config.apiKey) provider = new ClothsyProvider({ apiKey: config.apiKey, resultHosts: config.resultHosts });

  const env = { config, now, log, deskTimers: overrides.deskTimers };
  const closet = openCloset({ ...env, provider });
  volunteer = () => closet.store.model?.photo.sha;
  const practice = new PracticeClosets(env, undefined, overrides.shelf);
  const sessions = new SessionStore({
    now,
    // With a visit goes all there is of it: Clothsy's id for their photo, the
    // links to their pictures, and a practice closet with what was photographed for it.
    onGone: ({ id, jobs }) => {
      closet.desk.forget(jobs.keys());
      practice.forget(id);
    },
  });
  // Also when nobody comes any more: a day at most is what the page promises.
  if (overrides.deskTimers !== false) setInterval(() => sessions.sweep(), 60 * 60 * 1000).unref();
  return {
    config,
    sessions,
    closet,
    practice,
    limiter: new RateLimiter({ now }),
    startWaitMs: overrides.startWaitMs ?? 8000,
    holdMs: overrides.holdMs ?? 8000,
    now,
    log,
  };
}

const globalSlot = globalThis as typeof globalThis & { __sametagContext?: AppContext };

/** One context per process, kept across hot reloads in development. */
export function getAppContext(): AppContext {
  globalSlot.__sametagContext ??= createAppContext();
  return globalSlot.__sametagContext;
}
