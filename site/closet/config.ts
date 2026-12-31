import type { ServerConfig } from "@/lib/server/config";

/** The practice closet and nothing else: no key, no code, no folder, and nobody to ask. */
export const CONFIG: ServerConfig = {
  mode: "simulation",
  production: true,
  apiKey: null,
  judgeCode: null,
  sessionSecret: "there-is-no-cookie-to-sign-here-so-this-guards-nothing",
  sessionGenerationCap: 0,
  globalGenerationCap: 0,
  creditFloor: 0,
  resultHosts: [],
  publicOrigin: null,
  simulationDelayMs: 3500,
  volunteerCode: null,
  closetName: "Practice closet",
  closetPickup: null,
  dataDir: null,
  holdHours: 48,
  requireLabel: true,
  unreadable: [],
};
