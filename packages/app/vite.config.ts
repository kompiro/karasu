import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { engineSwitch } from "../../scripts/wasm-parity/render/engine-switch.ts";

/** Set by the spike preview (#4257). */
const hasEngineSwitch = process.env.KARASU_ENGINE_SWITCH === "1";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    fs: {
      strict: false,
    },
  },
  plugins: [hasEngineSwitch && engineSwitch(), react(), tailwindcss()],
  build: {
    minify: false,
    // With the wasm in it the map is over the 25 MiB Cloudflare Pages takes per file.
    sourcemap: !hasEngineSwitch,
  },
  resolve: {
    alias: [
      {
        find: "@karasu-tools/core",
        replacement: path.resolve(__dirname, "../core/src/index.ts"),
      },
      {
        find: "@karasu-tools/i18n",
        replacement: path.resolve(__dirname, "../i18n/src/index.ts"),
      },
      {
        find: /^@\/(.*)/,
        replacement: path.resolve(__dirname, "src") + "/$1",
      },
    ],
  },
});
