import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EDGE_HOVER_DIM, EDGE_HOVER_TRIGGER } from "./node-focus.js";

/**
 * Edge hover has two halves (#1186, #3090): the app's CSS lights the hovered
 * edge and dims its peers with `:hover`, and `node-focus.ts` dims the peers'
 * crossing marks in JS, which `:hover` cannot reach. Both halves must fire on
 * the same edges, or the lines and their marks disagree (TPL-2632, TPL-3090).
 *
 * Read from every stylesheet under `src/`, so an edge hover rule added in any
 * of them, on any other selector, goes red here until the JS trigger moves
 * with it.
 */

const SRC = fileURLToPath(new URL("../..", import.meta.url));

function stylesheets(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) stylesheets(path, out);
    else if (entry.name.endsWith(".css")) out.push(path);
  }
  return out;
}

/** Each stylesheet's text without comments, which quote selectors in prose. */
const sheets = stylesheets(SRC)
  .sort()
  .map((path) => ({
    name: relative(SRC, path),
    css: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
  }));

/**
 * The class and attribute chain each `:hover` (or `:not(:hover)`) is attached
 * to, where that chain names an edge: `.krs-edge:hover` gives `.krs-edge`.
 */
function edgeHoverTriggers(css: string): string[] {
  return [...css.matchAll(/((?:\.[\w-]+|\[[^\]]*\])+)(?::not\(\s*)?:hover/g)]
    .map((m) => m[1])
    .filter((chain) => /krs-edge|data-edge/.test(chain));
}

describe("edge hover fires on one trigger in CSS and JS (#3090, TPL-2632)", () => {
  it("every edge hover rule in the stylesheets keys on EDGE_HOVER_TRIGGER", () => {
    const found = sheets.flatMap(({ name, css }) =>
      edgeHoverTriggers(css).map((trigger) => ({ name, trigger })),
    );
    // The highlight, the peer dim and the ghost-group lift are all edge hover rules.
    expect(found.length).toBeGreaterThanOrEqual(3);
    expect(found.filter((f) => f.trigger !== EDGE_HOVER_TRIGGER)).toEqual([]);
  });

  it("the CSS dims the peer edges to EDGE_HOVER_DIM, as the JS dims their marks", () => {
    const peerDim = `:has(${EDGE_HOVER_TRIGGER}:hover) ${EDGE_HOVER_TRIGGER}:not(:hover)`;
    const bodies = sheets.flatMap(({ css }) =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter((rule) => rule[1].includes(peerDim))
        .map((rule) => rule[2]),
    );
    expect(bodies).toHaveLength(1);
    expect(Number(/opacity:\s*([\d.]+)/.exec(bodies[0])?.[1])).toBe(EDGE_HOVER_DIM);
  });
});
