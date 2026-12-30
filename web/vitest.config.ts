import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    alias: { "server-only": new URL("./test/empty.ts", import.meta.url).pathname, "@": new URL(".", import.meta.url).pathname },
    testTimeout: 30_000,
  },
});
