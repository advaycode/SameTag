import { defineConfig } from "@playwright/test";

import own from "./playwright.config";

const PORT = 3221;
/** Where the copy lies, as on GitHub Pages. */
const FOLDER = "/SameTag";
process.env.SITE_FOLDER = FOLDER;

/**
 * The copy without a server, as `npm run site:build` left it in site/out:
 *
 *   npm run test:site
 *
 * It goes through the same tests as the practice closet on the server, except
 * those that need one, and through a few of its own in tests/site.
 */
export default defineConfig({
  ...own,
  testDir: "tests",
  outputDir: `test-results/${PORT}`,
  testMatch: ["e2e/*.spec.ts", "site/*.spec.ts"],
  grepInvert: /@server/,
  // Every visitor of the copy has a closet of their own in their own browser, so nobody is in anybody's way.
  fullyParallel: true,
  workers: 4,
  use: { baseURL: `http://localhost:${PORT}` },
  projects: own.projects!.filter(({ name }) => name !== "volunteers").map((project) => ({ ...project, dependencies: [] })),
  webServer: {
    command: "npm run site:serve",
    url: `http://localhost:${PORT}${FOLDER}/`,
    timeout: 30_000,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
