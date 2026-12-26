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
    // Real picture files are read and cut out in here. A computer that is busy takes its time for that.
    testTimeout: 30_000,
  },
});
