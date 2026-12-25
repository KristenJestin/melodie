import { defineConfig } from "@playwright/test"

// The built pages, with the headers of vite.config.ts: what the server sends. Vite allows one preview per project
// unless it is told otherwise, and there are two here.
const served = (mode: string, port: number) => ({ command: `npx vite preview --outDir ${mode} --port ${port} --bypass-lock`, url: `http://localhost:${port}/theme.js` })

export default defineConfig({
  forbidOnly: true,
  reporter: "list",
  use: { browserName: "chromium", locale: "fr-FR", viewport: { width: 1280, height: 900 } },
  projects: [
    { name: "components", testDir: "tests", testIgnore: "app/**", use: { baseURL: "http://localhost:4173" } },
    // The application, whose server is invented by the tests.
    { name: "app", testDir: "tests/app", use: { baseURL: "http://localhost:4174" } },
  ],
  webServer: [served("dist-components", 4173), served("dist", 4174)],
})
