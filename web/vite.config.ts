import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The browser itself then blocks this page from sending an uploaded file to another server.
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; " +
  "img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    {
      name: "content-security-policy",
      apply: "build",
      transformIndexHtml: () => [
        { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" },
      ],
    },
  ],
  // Model names, channel rules and evaluation results are read from the Python project.
  server: { fs: { allow: [".."] } },
  test: { environment: "jsdom", testTimeout: 20_000 },
});
