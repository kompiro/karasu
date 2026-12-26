// What `cf` hands to Wrangler, which it calls to bundle the Worker. Everything
// about the deployed service itself is in `cloudflare.config.ts`.

import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  // Staged by `pnpm run build:viewer`. Which paths are served from it without
  // running the Worker is `assets.runWorkerFirst` in `cloudflare.config.ts`.
  assetsDirectory: "./viewer-assets",

  // `src/env.ts` declares the bindings structurally, so no types are generated.
  types: { generate: false },
});
