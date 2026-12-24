import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "tests",
  forbidOnly: true,
  reporter: "list",
  use: { baseURL: "http://localhost:4173", browserName: "chromium", locale: "fr-FR", viewport: { width: 1280, height: 900 } },
  // The built page, with the headers of vite.config.ts: what the server will send.
  webServer: { command: "npx vite preview --mode components --outDir dist-components", url: "http://localhost:4173/components.html" },
})
