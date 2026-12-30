import { defineConfig, devices } from "@playwright/test";

const app = (port: number, env: Record<string, string>) => ({
  command: `npx next start --port ${port}`,
  url: `http://localhost:${port}/privacy`,
  env: { QUOTA_MEMORY_OK: "1", LLM_BASE_URL: "http://127.0.0.1:3157/v1", LLM_API_KEY: "test", LLM_MODEL: "test", LIMIT_PER_VISITOR: "2", ...env },
});

/** Run `npm run build` first. The AI service is a local stand-in, so no key is needed. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  use: { baseURL: "http://localhost:3153", locale: "en-GB", timezoneId: "Europe/Berlin", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 850 } } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, hasTouch: true, colorScheme: "dark" } },
  ],
  webServer: [
    { command: "node e2e/fake.ts", env: { FAKE_PORT: "3157", FAKE_DELAY_MS: "400" }, port: 3157 },
    app(3153, {}),
    app(3154, { LLM_API_KEY: "" }),
  ],
});
