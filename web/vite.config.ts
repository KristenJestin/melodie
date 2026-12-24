import solid from "@solidjs/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

// What the server will send with these pages. The tests run under it.
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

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
