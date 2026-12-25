import { defineConfig } from "@hey-api/openapi-ts"

// `npm run client` writes src/client from what the server says of itself. Never edit it by hand.
// It needs the interface of TypeScript 6, which 7 no longer has: in package.json `typescript` is 6, for it alone, and
// `npm run types` calls 7, `@typescript/native`, by its path: both bring a `tsc`.
export default defineConfig({
  input: "../server/openapi.json",
  output: "src/client",
  plugins: ["@hey-api/client-fetch", "@hey-api/typescript", "@hey-api/sdk"],
})
