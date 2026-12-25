import { readFileSync } from "node:fs"

import solid from "@solidjs/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

// What the server sends with these pages: it reads the same file. The tests run under it.
const policy = readFileSync(new URL("policy.txt", import.meta.url), "utf8").trim()

// `vite build` makes the application. The page of the components is another build, never served with it.
export default defineConfig(({ mode }) => ({
  plugins: [solid(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  build: {
    outDir: mode === "components" ? "dist-components" : "dist",
    // A file kept inside another one is a `data:` address, which the policy refuses.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rolldownOptions: { input: mode === "components" ? "components.html" : "index.html" },
  },
  preview: { port: 4173, strictPort: true, headers: { "Content-Security-Policy": policy } },
}))
