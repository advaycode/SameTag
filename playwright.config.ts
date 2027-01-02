import { defineConfig } from "@playwright/test";

/** PW_PORT=<number> and --shard: several parts of the suite at the same time, each with a server and a closet of its own. */
const PORT = Number(process.env.PW_PORT) || 3210;

/**
 * Which browser to drive. By default Playwright's own Chromium, installed
 * once with `npx playwright install chromium`. To skip that download, set
 * PW_CHANNEL=chrome or PW_CHANNEL=msedge to use a browser already on the
 * machine. It runs headless with a throwaway profile, not your own.
 */
const channel = process.env.PW_CHANNEL || undefined;

/** Where and when the closet that the tests visit is open. Longer than a phone is wide. */
export const PICKUP = "12 Main Street, side door. Tuesdays and Saturdays, 10 am to 2 pm.";

/** PW_BUILT=1: `npm run build` was just run, so only start it. */
const start = `npm run start -- --port ${PORT}`;

/**
 * Browser tests run against a production build in SIMULATION mode.
 * No Clothsy request is ever made and no credit can be spent here.
 */
export default defineConfig({
  testDir: "tests/e2e",
  // Each run clears its own folder first, and nobody else's.
  outputDir: `test-results/${PORT}`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      // Volunteers fill the real closet first, through the counter. Everybody else visits it.
      name: "volunteers",
      testMatch: "fill-the-closet.ts",
      use: { browserName: "chromium", channel, viewport: { width: 1440, height: 900 } },
    },
    {
      name: "desktop",
      dependencies: ["volunteers"],
      use: { browserName: "chromium", channel, viewport: { width: 1440, height: 900 } },
    },
    {
      name: "phone",
      dependencies: ["volunteers"],
      use: {
        browserName: "chromium",
        channel,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: process.env.PW_BUILT ? start : `npm run build && ${start}`,
    url: `http://localhost:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: {
      SAMETAG_MODE: "simulation",
      SAMETAG_SIM_DELAY_MS: "600",
      CLOTHSY_API_KEY: "",
      SAMETAG_JUDGE_CODE: "",
      // The counter is locked behind this throwaway code, and the closet lives
      // in memory, so a test run never touches a real closet on disk.
      SAMETAG_VOLUNTEER_CODE: "counter-test-code",
      SAMETAG_DATA_DIR: "memory",
      SAMETAG_CLOSET_NAME: "",
      SAMETAG_CLOSET_PICKUP: PICKUP,
      SAMETAG_SESSION_GENERATION_CAP: "",
      SAMETAG_GLOBAL_GENERATION_CAP: "400",
      SAMETAG_CREDIT_FLOOR: "",
    },
  },
});
