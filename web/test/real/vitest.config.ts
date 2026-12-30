import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { root: new URL("../..", import.meta.url).pathname, include: ["test/real/*.real.ts"], alias: { "server-only": new URL("../empty.ts", import.meta.url).pathname } },
});
