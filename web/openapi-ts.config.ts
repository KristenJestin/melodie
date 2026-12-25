import { defineConfig } from "@hey-api/openapi-ts"

// `npm run client` writes src/client from what the server says of itself. Never edit it by hand.
export default defineConfig({
  input: "../server/openapi.json",
  output: "src/client",
  plugins: ["@hey-api/client-fetch", "@hey-api/typescript", "@hey-api/sdk"],
})
