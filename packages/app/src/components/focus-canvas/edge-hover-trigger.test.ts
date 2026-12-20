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
 * Every stylesheet under `src/` is read. A rule whose selector, together with
 * the selectors it is nested in, names an edge by `krs-edge` or `data-edge` may
 * use `:hover` anywhere in that combined selector only as
 * `<EDGE_HOVER_TRIGGER>:hover` or `<EDGE_HOVER_TRIGGER>:not(:hover)`. Any other
 * `:hover` there fails the test,
 * whether it keys on another class or is written in a form this reader does not
 * resolve (`:is(…):hover`, `&:hover`, `g:hover.x`): unreadable is a failure, not
 * a pass (TPL-2804).
 *
 * Not read: a hover rule on an element whose selector names no edge class or
 * attribute, the CSS that core embeds in the SVG itself (`canvas-controls.ts`,
 * a category frame's `:hover`), and the JS call sites: only the constant is
 * read, not where `node-focus.ts` passes it to `closest()` / `matches()`.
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
 * Every rule of a stylesheet: the selector as written (`own`), the same with
 * the selectors of the blocks it is nested in (`full`), and its declarations.
 * At-rule headers (`@media …`) are kept in `full` but are not rules.
 */
function rulesOf(css: string): { own: string; full: string; body: string }[] {
  const out: { own: string; full: string; body: string }[] = [];
  const stack: { own: string; full: string; start: number }[] = [];
  let from = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      // The header is what follows the last `;` or brace: a nested rule can
      // come after declarations of its parent.
      const own = css.slice(from, i).split(";").pop()!.trim();
      const parent = stack.at(-1)?.full ?? "";
      stack.push({ own, full: `${parent} ${own}`.trim(), start: i + 1 });
      from = i + 1;
    } else if (css[i] === "}") {
      const block = stack.pop();
      if (block && !block.own.startsWith("@")) {
        out.push({ own: block.own, full: block.full, body: css.slice(block.start, i) });
      }
      from = i + 1;
    }
  }
  return out;
}

const NAMES_AN_EDGE = /krs-edge|data-edge/;

/**
 * The `:hover`s of a selector this reader resolves: a class and attribute chain
 * standing as a whole compound (nothing glued in front of it) followed by
 * `:hover` or `:not(:hover)`. Returns each chain; `.krs-edge:hover` gives
 * `.krs-edge`.
 */
function resolvedHovers(selector: string): string[] {
  return [
    ...selector.matchAll(/(?<![\w\-)\]&*:])((?:\.[\w-]+|\[[^\]]*\])+)(?::not\(\s*)?:hover/g),
  ].map((m) => m[1]);
}

describe("edge hover fires on one trigger in CSS and JS (#3090, TPL-2632)", () => {
  const edgeHoverRules = sheets.flatMap(({ name, css }) =>
    rulesOf(css)
      .filter((r) => r.full.includes(":hover") && NAMES_AN_EDGE.test(r.full))
      .map((r) => ({ name, ...r })),
  );

  it("every edge rule's :hover keys on EDGE_HOVER_TRIGGER, in a form this test reads", () => {
    // The highlight, the peer dim and the ghost-group lift are all edge hover rules.
    expect(edgeHoverRules.length).toBeGreaterThanOrEqual(3);
    const offenders = edgeHoverRules
      .filter(({ full }) => {
        // Read with the selectors it is nested in: `.x:hover { .krs-edge {…} }`
        // keys an edge rule on `.x`.
        const hovers = full.match(/:hover/g)?.length ?? 0;
        const onTrigger = resolvedHovers(full).filter((chain) => chain === EDGE_HOVER_TRIGGER);
        return onTrigger.length !== hovers;
      })
      .map(({ name, full }) => `${name}: ${full}`);
    expect(offenders).toEqual([]);
  });

  it("every rule that dims the peer edges dims them to EDGE_HOVER_DIM, as the JS dims their marks", () => {
    const peer = `${EDGE_HOVER_TRIGGER}:not(:hover)`;
    const dims = edgeHoverRules
      // A rule whose selector ends on the edges that are not hovered...
      .filter((r) => r.full.split(",").some((sel) => sel.trim().endsWith(peer)))
      .map((r) => ({
        ...r,
        // ...and that sets their `opacity` itself, not the tail of
        // `stroke-opacity` or `fill-opacity`. Nested rules are left out of the body.
        opacity: /(?:^|[;\s{])opacity\s*:\s*([\d.]+)/.exec(
          r.body.replace(/[^;{}]*\{[^{}]*\}/g, ""),
        )?.[1],
      }))
      .filter((r) => r.opacity !== undefined);
    expect(dims.length).toBeGreaterThanOrEqual(1);
    expect(
      dims.filter((r) => Number(r.opacity) !== EDGE_HOVER_DIM).map((r) => `${r.name}: ${r.full}`),
    ).toEqual([]);
  });
});
