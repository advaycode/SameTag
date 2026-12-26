import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": `${root}src`,
      // `server-only` throws outside a React server build. Tests run the
      // server modules directly, so they get an empty stand-in.
      "server-only": `${root}tests/stubs/server-only.ts`,
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    setupFiles: ["tests/helpers/no-network.ts"],
    restoreMocks: true,
    // Real picture files are read and cut out in here. That takes a second, or half a minute on a computer
    // that is busy with something else. Only a test that hangs should run into this.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
