// The viewer as one HTML file with a place for a model (#4569). The sandbox
// skill (`packages/sandbox-skill`) ships the built page, and its `handover.mjs`
// puts the model in. `src/viewer/standalone/build-config.test.ts` guards this file.
import { createHash } from "node:crypto";
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";
import { oneDocument, singleHtml } from "./vite.mcp.config";
import {
  PROJECT_SLOT,
  RAW_CHARACTERS,
  unicodeEscape,
} from "./src/viewer/standalone/embedded-project";

/** Without a host that sizes the frame, the diagram takes the height there is. */
const PAGE_CSS = `html,body{margin:0}
#root{height:100vh;min-height:560px}`;

/**
 * The escape means the same as the character inside a string, a template and a
 * regular expression, which is where a bundle has one. After a backslash it does not.
 */
export function escapeRawCharacters(js: string): string {
  return js.replace(RAW_CHARACTERS, (character, at: number) => {
    let backslashes = 0;
    while (js[at - 1 - backslashes] === "\\") backslashes++;
    if (backslashes % 2 === 1) {
      throw new Error(`a backslash before a raw ${unicodeEscape(character)} cannot be escaped`);
    }
    return unicodeEscape(character);
  });
}

/**
 * The page may load nothing, and runs only the scripts it was built with: text
 * that became markup still could not run. Styles are inline, because the drawing
 * sets `style` attributes.
 */
export function contentSecurityPolicy(scripts: readonly string[]): string {
  const hashes = scripts.map(
    (script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`,
  );
  return [
    "default-src 'none'",
    `script-src ${hashes.join(" ")}`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
  ].join("; ");
}

export default mergeConfig(
  base,
  mergeConfig(
    defineConfig(oneDocument("dist-standalone", "src/viewer/standalone/main.tsx")),
    defineConfig({
      plugins: [
        singleHtml({
          pageCss: PAGE_CSS,
          script: escapeRawCharacters,
          head: (scripts) =>
            `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(scripts)}">`,
          // Before the script that reads it.
          body: PROJECT_SLOT,
        }),
      ],
    }),
  ),
);
