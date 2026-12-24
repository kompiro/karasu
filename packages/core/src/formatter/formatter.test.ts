import { describe, it, expect } from "vitest";
import { format, FormatError } from "./formatter.js";
import { Parser } from "../parser/parser.js";

// Helper: assert format is idempotent at the text level
function expectIdempotent(src: string): void {
  const once = format(src);
  const twice = format(once);
  expect(twice).toBe(once);
}

// Strip every `loc` field from an AST so structural equality is independent
// of positional metadata (which legitimately changes after formatting).
function stripLocations<T>(node: T): T {
  if (Array.isArray(node)) {
    return node.map((item) => stripLocations(item)) as unknown as T;
  }
  if (node !== null && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === "loc") continue;
      out[key] = stripLocations(value);
    }
    return out as T;
  }
  return node;
}

// Helper: assert format() preserves the AST structurally — parse(src) and
// parse(format(src)) must produce the same AST modulo source locations.
// This is the round-trip guarantee from TPL-1101 and is strictly
// stronger than text-level idempotence: it would catch a future regression
// where formatter output still re-formats cleanly but the AST has shifted
// (the failure mode behind #1101 and #1058).
function expectAstRoundTrip(src: string): void {
  const before = Parser.parse(src);
  if (before.diagnostics.some((d) => d.severity === "error")) {
    throw new Error("expectAstRoundTrip: input failed to parse");
  }
  const formatted = format(src);
  const after = Parser.parse(formatted);
  if (after.diagnostics.some((d) => d.severity === "error")) {
    throw new Error("expectAstRoundTrip: formatted output failed to parse");
  }
  expect(stripLocations(after.value)).toEqual(stripLocations(before.value));
}

// Helper: format and strip the trailing newline for compact assertions
function fmt(src: string): string {
  return format(src).trimEnd();
}

describe("format()", () => {
  // ── Basic structure ─────────────────────────────────────────────────────

  it("formats empty input", () => {
    expect(format("")).toBe("\n");
  });

  it("formats a minimal system", () => {
    const src = `system S {}`;
    expect(fmt(src)).toBe(`system S {}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats @import statements", () => {
    const src = `@import "default.krs.style"\nsystem S {}`;
    expect(fmt(src)).toContain(`@import "default.krs.style"`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats node import", () => {
    const src = `import { A, B } from "other.krs"\nsystem S {}`;
    expect(fmt(src)).toContain(`import { A, B } from "other.krs"`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats wildcard import", () => {
    const src = `import "other.krs"\nsystem S {}`;
    expect(fmt(src)).toContain(`import "other.krs"`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  // ── Indentation ─────────────────────────────────────────────────────────

  it("indents properties with 2 spaces", () => {
    const src = `system S {\nlabel "My System"\n}`;
    expect(fmt(src)).toBe(`system S {\n  label "My System"\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("indents nested nodes", () => {
    const src = `system S { service A { label "A" } }`;
    const result = fmt(src);
    expect(result).toContain(`  service A {`);
    expect(result).toContain(`    label "A"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  // ── Blank lines ─────────────────────────────────────────────────────────

  it("inserts blank line between top-level blocks", () => {
    const src = `system A {}\nsystem B {}`;
    expect(fmt(src)).toBe(`system A {}\n\nsystem B {}`);
    expectIdempotent(fmt(src));
  });

  it("inserts blank line between sibling services", () => {
    const src = `system S {\n  service A {}\n  service B {}\n}`;
    const result = fmt(src);
    expect(result).toContain(`  service A {}\n\n  service B {}`);
    expectIdempotent(result);
  });

  it("inserts blank line between label and first child", () => {
    const src = `system S {\n  label "S"\n  service A {}\n}`;
    const result = fmt(src);
    expect(result).toContain(`  label "S"\n\n  service A {}`);
    expectIdempotent(result);
  });

  it("does not insert blank line before first child when no properties", () => {
    const src = `system S {\n  service A {}\n}`;
    const result = fmt(src);
    expect(result).toBe(`system S {\n  service A {}\n}`);
    expectIdempotent(result);
  });

  it("inserts blank line between last child and first edge", () => {
    const src = `system S {\n  service A {}\n  A -> B\n}`;
    const result = fmt(src);
    expect(result).toContain(`  service A {}\n\n  A -> B`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("does not insert blank line between consecutive edges", () => {
    const src = `system S {\n  A -> B\n  B -> C\n}`;
    const result = fmt(src);
    expect(result).toBe(`system S {\n  A -> B\n  B -> C\n}`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  // ── Properties ──────────────────────────────────────────────────────────

  it("formats label property", () => {
    const src = `system S { label "Hello" }`;
    expect(fmt(src)).toBe(`system S {\n  label "Hello"\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats description property (single-line)", () => {
    const src = `service A { description "Handles payments" }`;
    expect(fmt(src)).toBe(`service A {\n  description "Handles payments"\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats description property (multi-line)", () => {
    const src = `service A { description """\nLine 1\nLine 2\n""" }`;
    const result = fmt(src);
    expect(result).toContain(`description """`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats role property for user node", () => {
    const src = `system S { user U { role "Buyer" } }`;
    expect(fmt(src)).toContain(`  role "Buyer"`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats link property with label", () => {
    const src = `system S { link "https://example.com" "Docs" }`;
    expect(fmt(src)).toContain(`  link "https://example.com" "Docs"`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats link property without label", () => {
    const src = `system S { link "https://example.com" }`;
    expect(fmt(src)).toContain(`  link "https://example.com"`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  // #1525 review: scheme validation warns but must NOT delete the user's link
  // on Format. A disallowed-scheme / relative link round-trips unchanged.
  it("preserves a disallowed-scheme link across formatting (does not delete it)", () => {
    const src = `system S { link "./architecture.md" "diagram" }`;
    expect(fmt(src)).toContain(`  link "./architecture.md" "diagram"`);
    expectIdempotent(fmt(src));
  });

  it("formats service node with delivers property", () => {
    const src = `system S { service BFF { delivers WebApp, Admin } client WebApp [web] client Admin [desktop] }`;
    const out = fmt(src);
    expect(out).toContain(`    delivers WebApp, Admin`);
    expectIdempotent(out);
    expectAstRoundTrip(src);
  });

  // ── Tags and annotations ─────────────────────────────────────────────────

  it("formats tags", () => {
    const src = `service A [external] {}`;
    expect(fmt(src)).toBe(`service A [external] {}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats annotations", () => {
    const src = `service A @deprecated {}`;
    expect(fmt(src)).toBe(`service A @deprecated {}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats tags and annotations together", () => {
    const src = `service A [external] @deprecated {}`;
    expect(fmt(src)).toBe(`service A [external] @deprecated {}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  // The parameters these carry used to be dropped here, and on `team` the
  // annotation was dropped whole (#2571). Coverage across every recognized
  // parameter key and both hosts lives in
  // `annotation-params-round-trip.test.ts`; these two keep the basic contract
  // visible in the section that states it.
  it("formats an annotation with a parameter", () => {
    const src = `service A @deprecated(until: "2026-Q3") {}`;
    expect(fmt(src)).toBe(`service A @deprecated(until: "2026-Q3") {}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats an annotation on a team", () => {
    const src = `organization Org {\n  team Backend @migration_target(from: Legacy) {\n    owns ECommerce\n  }\n}`;
    expect(fmt(src)).toContain(`  team Backend @migration_target(from: Legacy) {`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  // ── Edges ────────────────────────────────────────────────────────────────

  it("formats sync edge", () => {
    const src = `system S { A -> B }`;
    expect(fmt(src)).toBe(`system S {\n  A -> B\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats async edge", () => {
    const src = `system S { A --> B }`;
    expect(fmt(src)).toBe(`system S {\n  A --> B\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats edge with label", () => {
    const src = `system S { A -> B "calls" }`;
    expect(fmt(src)).toBe(`system S {\n  A -> B "calls"\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  it("formats edge with tags", () => {
    const src = `system S { A -> B [critical] }`;
    expect(fmt(src)).toBe(`system S {\n  A -> B [critical]\n}`);
    expectIdempotent(fmt(src));
    expectAstRoundTrip(src);
  });

  // ── Deploy block ─────────────────────────────────────────────────────────

  it("formats deploy block", () => {
    const src = `deploy Prod {\n  oci MyApp {\n    runtime "node"\n    realizes MyService\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`deploy Prod {`);
    expect(result).toContain(`  oci MyApp {`);
    expect(result).toContain(`    runtime "node"`);
    expect(result).toContain(`    realizes MyService`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("normalizes a comma-separated realizes list to one target per line", () => {
    // #2167 — the comma form is input sugar; repeated lines stay canonical, so
    // formatting rewrites it and the two forms converge on identical output.
    const commas = `deploy Prod {\n  oci monolith {\n    realizes OrderService, InventoryService\n  }\n}`;
    const repeated = `deploy Prod {\n  oci monolith {\n    realizes OrderService\n    realizes InventoryService\n  }\n}`;
    const result = fmt(commas);
    expect(result).toContain(`    realizes OrderService\n    realizes InventoryService`);
    expect(result).not.toContain(`realizes OrderService,`);
    expect(result).toBe(fmt(repeated));
    expectIdempotent(result);
    expectAstRoundTrip(commas);
  });

  it("collapses a target named twice to a single realizes line", () => {
    // #2552 — the repeat declares no second relation, so the canonical form
    // has one line, and the two spellings of the mistake converge on it.
    const lines = `deploy Prod {\n  oci monolith {\n    realizes OrderService\n    realizes OrderService\n  }\n}`;
    const commas = `deploy Prod {\n  oci monolith {\n    realizes OrderService, OrderService\n  }\n}`;
    const result = fmt(lines);
    expect(result).toContain(`    realizes OrderService\n`);
    expect(result).toBe(fmt(commas));
    expect(result).toBe(fmt(`deploy Prod {\n  oci monolith {\n    realizes OrderService\n  }\n}`));
    expectIdempotent(result);
    expectAstRoundTrip(lines);
  });

  it("formats deploy node with schedule property", () => {
    const src = `deploy Prod {\n  job Cron {\n    schedule "0 * * * *"\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`    schedule "0 * * * *"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  // ── Organization block ────────────────────────────────────────────────────

  it("formats organization block", () => {
    const src = `organization Org {\n  team Backend {\n    owns ECommerce\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`organization Org {`);
    expect(result).toContain(`  team Backend {`);
    expect(result).toContain(`    owns ECommerce`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("preserves owns and contains path references as written", () => {
    // TPL-1101: fmt keeps the author's path length — no normalization to the
    // full path and no shortening to the bare id (#2548).
    const src = `system Shop {\n  service Payment {}\n  service Checkout {\n    domain Payment {}\n  }\n}\n\nboundary pci {\n  contains Shop.Checkout.Payment\n}\n\norganization Org {\n  team Platform {\n    owns Shop.Payment\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`    owns Shop.Payment`);
    expect(result).toContain(`  contains Shop.Checkout.Payment`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("keeps handles, path refs included (#2549)", () => {
    // fmt used to print no `handles` line at all, so formatting a file deleted
    // the only source of the one-hop expose model. Repeated lines canonicalize
    // to one comma list, and each path prints as the author wrote it
    // (TPL-1101).
    const src = `system Shop {\n  client Web [web] {\n    handles Backend.Order\n    handles Catalog\n  }\n  service Backend {\n    domain Order {}\n    domain Catalog {}\n  }\n  Web -> Backend "calls"\n}`;
    const result = fmt(src);
    expect(result).toContain(`    handles Backend.Order, Catalog`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("round-trips a deep edge endpoint path (#2577)", () => {
    // The three-segment form only became writable when slice E lifted
    // `parseEdge`'s cap, so fmt has to carry every segment through (TPL-1101)
    // — it must not truncate back to the two the parser used to read.
    const src = `system Portal {\n  service Web {\n    -> Shop.Checkout.Payment "settle"\n  }\n}`;
    const result = fmt(src);
    // Bare, segment by segment, like every other reference site: the parser
    // keeps the target's segments beside the joined `to`, so the formatter can
    // tell a path from a quoted id containing dots (#2650, pinned across the
    // forms in `edge-endpoint-path-round-trip.test.ts`).
    expect(result).toContain(`    -> Shop.Checkout.Payment "settle"`);
    expect(Parser.parse(result).value.systems[0].children[0].edges[0].to).toBe(
      "Shop.Checkout.Payment",
    );
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats organization with description and link", () => {
    const src = `organization Org {\n  description "Our org"\n  link "https://example.com" "Site"\n  team Backend {\n    owns ECommerce\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`  description "Our org"`);
    expect(result).toContain(`  link "https://example.com" "Site"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats team with description", () => {
    const src = `organization Org {\n  team Backend {\n    description "Backend team"\n    owns ECommerce\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`    description "Backend team"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats member block", () => {
    const src = `organization Org {\n  team Backend {\n    member Alice {\n      github "alice"\n    }\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`    member Alice {`);
    expect(result).toContain(`      github "alice"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats team with link property", () => {
    const src = `organization Org {\n  team Backend {\n    link "https://slack.com/backend" "Slack"\n    owns ECommerce\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`    link "https://slack.com/backend" "Slack"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats nested team inside team", () => {
    const src = `organization Org {\n  team Engineering {\n    team Backend {\n      owns ECommerce\n    }\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`  team Engineering {`);
    expect(result).toContain(`    team Backend {`);
    expect(result).toContain(`      owns ECommerce`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats member with description and slack", () => {
    const src = `organization Org {\n  team Backend {\n    member Alice {\n      description "Lead"\n      slack "@alice"\n      github "alice"\n    }\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`      description "Lead"`);
    expect(result).toContain(`      slack "@alice"`);
    expect(result).toContain(`      github "alice"`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  // ── Comment preservation ─────────────────────────────────────────────────

  it("preserves trailing comment at end of file (footer comment)", () => {
    const src = `system S {}\n// footer`;
    const result = fmt(src);
    expect(result).toContain(`system S {}\n\n// footer`);
    expectIdempotent(result);
  });

  it("preserves leading line comment before top-level block", () => {
    const src = `// This is the system\nsystem S {}`;
    const result = fmt(src);
    expect(result).toBe(`// This is the system\nsystem S {}`);
    expectIdempotent(result);
  });

  it("preserves trailing line comment on declaration line (empty body collapses to {})", () => {
    // Empty body is collapsed to {}, so trailing comment moves to after {}
    const src = `system S { // trailing\n}`;
    const result = fmt(src);
    expect(result).toContain(`system S {} // trailing`);
    expectIdempotent(result);
  });

  it("preserves trailing line comment on non-empty block declaration line", () => {
    const src = `system S { // trailing\n  service A {}\n}`;
    const result = fmt(src);
    expect(result).toContain(`system S { // trailing`);
    expectIdempotent(result);
  });

  it("preserves block comment", () => {
    const src = `/* header */\nsystem S {}`;
    const result = fmt(src);
    expect(result).toContain(`/* header */`);
    expectIdempotent(result);
  });

  it("preserves leading comment before child node", () => {
    const src = `system S {\n  // about A\n  service A {}\n}`;
    const result = fmt(src);
    expect(result).toContain(`  // about A\n  service A {}`);
    expectIdempotent(result);
  });

  it("preserves multiple leading comments", () => {
    const src = `// line 1\n// line 2\nsystem S {}`;
    const result = fmt(src);
    expect(result).toContain(`// line 1\n// line 2\nsystem S {}`);
    expectIdempotent(result);
  });

  it("preserves trailing comment on service declaration", () => {
    const src = `system S {\n  service A {} // note\n}`;
    const result = fmt(src);
    expect(result).toContain(`service A {} // note`);
    expectIdempotent(result);
  });

  // #3263: property lines are printed without a position from the AST, so
  // their comments used to fall through to the end of the file.
  it("keeps comments on and above property lines in place (#3263)", () => {
    const src = [
      `system S {`,
      `  client C [web] {`,
      `    // about the label`,
      `    label "C" // trailing on label`,
      `    capability camera // trailing on camera`,
      `  }`,
      `  service A {`,
      `    // about the link`,
      `    link "https://e.com" // trailing on link`,
      `  }`,
      `}`,
    ].join("\n");
    expect(fmt(src)).toBe(
      [
        `system S {`,
        `  client C [web] {`,
        `    // about the label`,
        `    label "C" // trailing on label`,
        `    capability camera // trailing on camera`,
        `  }`,
        ``,
        `  service A {`,
        `    // about the link`,
        `    link "https://e.com" // trailing on link`,
        `  }`,
        `}`,
      ].join("\n"),
    );
    expectIdempotent(src);
  });

  it("moves a property's comments with it when the canonical order reorders it", () => {
    // `link` prints before the edge and `description` before `link`, whatever
    // order the source used.
    const src = [
      `system S {`,
      `  service A {`,
      `    -> B`,
      `    // about the link`,
      `    link "https://e.com" // trailing on link`,
      `    // about the description`,
      `    description "d" // trailing on description`,
      `  }`,
      `  service B {}`,
      `}`,
    ].join("\n");
    const result = fmt(src);
    expect(result).toContain(
      [
        `    // about the description`,
        `    description "d" // trailing on description`,
        `    // about the link`,
        `    link "https://e.com" // trailing on link`,
        ``,
        `    -> B`,
      ].join("\n"),
    );
    expectIdempotent(src);
    expectAstRoundTrip(src);
  });

  it("keeps a comment after a multi-line description after its closing quotes", () => {
    const src = `system S {\n  service A {\n    description """\n      one\n      two\n      """ // after\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`      """ // after\n  }`);
    expectIdempotent(src);
  });

  it("gives a merged property the comments of every line it came from", () => {
    const src = [
      `facet pci {}`,
      `facet gdpr {}`,
      `system S {`,
      `  service A {`,
      `    // first`,
      `    facets pci // one`,
      `    facets gdpr // two`,
      `  }`,
      `}`,
    ].join("\n");
    const result = fmt(src);
    expect(result).toContain(`    // first\n    // two\n    facets pci, gdpr // one\n  }`);
    expectIdempotent(src);
  });

  it("keeps comments at the end of a block body and after its closing brace", () => {
    const src = `system S {\n  service A {\n    label "A"\n    // end of A\n  } // closes A\n}`;
    const result = fmt(src);
    expect(result).toBe(
      `system S {\n  service A {\n    label "A"\n    // end of A\n  } // closes A\n}`,
    );
    expectIdempotent(src);
  });

  it("keeps a comment after the closing brace of an empty body", () => {
    const src = `system S {\n  service A {\n  } // closes A\n}`;
    expect(fmt(src)).toBe(src);
    expectIdempotent(src);
  });

  it("keeps each realizes line's comment when an earlier line is a comma list", () => {
    // `realizes S.A, S.B` prints as two lines; the next statement's comment
    // still belongs to its own target, not to the second line of the split.
    const src = [
      `system S {`,
      `  service A {}`,
      `  service B {}`,
      `  service C {}`,
      `}`,
      `deploy D {`,
      `  oci X {`,
      `    realizes S.A, S.B // ab`,
      `    // about C`,
      `    realizes S.C // c`,
      `  }`,
      `}`,
    ].join("\n");
    expect(fmt(src)).toContain(
      `    realizes S.A // ab\n    realizes S.B\n    // about C\n    realizes S.C // c\n  }`,
    );
    expectIdempotent(src);
  });

  it.each([
    ["after the dot", "realizes S.\n      A // target"],
    ["before the dot", "realizes S\n      .A // target"],
  ])("keeps the comment of a reference path continued %s on the next line", (_where, line) => {
    // The parser reads the two lines as one path, so they are one statement.
    const src = `system S {\n  service A {}\n}\ndeploy D {\n  oci X {\n    ${line}\n  }\n}`;
    expect(fmt(src)).toContain(`    realizes S.A // target\n  }`);
    expectIdempotent(src);
  });

  it("keeps an empty body open when a comment is written inside it", () => {
    const src = `system S {\n  service A {\n    // todo\n  }\n}`;
    expect(fmt(src)).toBe(src);
    expectIdempotent(src);
  });

  it("keeps comments inside an edge block, and above a block that folds to the shorthand", () => {
    const src = [
      `system S {`,
      `  service A {`,
      `    -> B {`,
      `      // why`,
      `      description "d" // what`,
      `    }`,
      `    -> C {`,
      `      // folds`,
      `      label "x"`,
      `    }`,
      `  }`,
      `  service B {}`,
      `  service C {}`,
      `}`,
    ].join("\n");
    const result = fmt(src);
    expect(result).toContain(`    -> B {\n      // why\n      description "d" // what\n    }`);
    expect(result).toContain(`    // folds\n    -> C "x"`);
    expectIdempotent(src);
  });

  it("keeps property comments in deploy, organization, boundary, facet and legend blocks", () => {
    const src = [
      `system S {`,
      `  service A {}`,
      `}`,
      `deploy D {`,
      `  // env`,
      `  label "Prod" // prod`,
      `  oci X {`,
      `    // rt`,
      `    runtime "node" // node`,
      `    realizes S.A // realizes`,
      `  }`,
      `}`,
      `organization O {`,
      `  label "O" // org`,
      `  team T {`,
      `    owns S.A // owns`,
      `    member M {`,
      `      github "m" // gh`,
      `    }`,
      `  }`,
      `}`,
      `boundary G {`,
      `  contains S.A // contains`,
      `}`,
      `facet F {`,
      `  description "f" // facet`,
      `}`,
      `legend {`,
      `  swatch #ff0000 "Red" // red`,
      `}`,
    ].join("\n");
    const result = fmt(src);
    for (const line of [
      `  // env\n  label "Prod" // prod`,
      `    // rt\n    runtime "node" // node`,
      `    realizes S.A // realizes`,
      `  label "O" // org`,
      `    owns S.A // owns`,
      `      github "m" // gh`,
      `  contains S.A // contains`,
      `  description "f" // facet`,
      `  swatch #ff0000 "Red" // red`,
    ]) {
      expect(result).toContain(line);
    }
    // Nothing fell through to the end of the file.
    expect(result.endsWith(`  swatch #ff0000 "Red" // red\n}`)).toBe(true);
    expectIdempotent(src);
  });

  // ── Normalisation ────────────────────────────────────────────────────────

  it("normalises extra blank lines between top-level blocks to exactly one", () => {
    const src = `system A {}\n\n\n\nsystem B {}`;
    expect(fmt(src)).toBe(`system A {}\n\nsystem B {}`);
    expectIdempotent(fmt(src));
  });

  it("normalises crowded formatting (no spaces)", () => {
    const src = `system S{label "S" service A{}}`;
    // Parser should handle this; formatter should normalise
    const result = fmt(src);
    expect(result).toContain(`system S {`);
    expect(result).toContain(`  label "S"`);
    expect(result).toContain(`  service A {}`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  // ── Infra nodes ──────────────────────────────────────────────────────────

  it("formats database block with table children", () => {
    const src = `system S {\n  database DB {\n    table Users {}\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`  database DB {`);
    expect(result).toContain(`    table Users {}`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  it("formats queue block with queue-item children using 'queue' keyword", () => {
    const src = `system S {\n  queue Q {\n    queue Item {}\n  }\n}`;
    const result = fmt(src);
    expect(result).toContain(`  queue Q {`);
    expect(result).toContain(`    queue Item {}`);
    expectIdempotent(result);
    expectAstRoundTrip(src);
  });

  // ── Error handling ───────────────────────────────────────────────────────

  it("throws FormatError on parse error", () => {
    expect(() => format("system {")).toThrow(FormatError);
  });

  it("FormatError has correct name", () => {
    expect(() => format("system {")).toThrow(expect.objectContaining({ name: "FormatError" }));
  });

  // ── Entity node (#1870) ─────────────────────────────────────────────────

  describe("entity nodes", () => {
    it("round-trips an entity with a table mapping and relations", () => {
      const src = `system EC {
  service OrderService {
    domain Ordering {
      entity Order {
        label "Order"
        table OrderDB.orders

        Order -> Customer "placed by"
      }

      entity Customer {}
    }
  }
}`;
      expectAstRoundTrip(src);
      expect(fmt(src)).toContain("table OrderDB.orders");
    });

    it("quotes a node id equal to the reserved word entity", () => {
      const src = `system EC {\n  service "entity" {}\n}`;
      const out = fmt(src);
      expect(out).toContain(`service "entity"`);
      expectAstRoundTrip(src);
    });
  });

  // ── Quoting of IDs that cannot be emitted bare (Issue #1058) ────────────

  describe("preserves quotes around IDs that need them", () => {
    it("keeps quotes on system / service IDs containing spaces", () => {
      const src = `system "My System" {\n  service "Order Service" {}\n}`;
      const out = fmt(src);
      expect(out).toContain(`system "My System"`);
      expect(out).toContain(`service "Order Service"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on hyphenated IDs (hyphen is not a bare ident char)", () => {
      const src = `system "my-system" {\n  service "order-svc" {}\n}`;
      const out = fmt(src);
      expect(out).toContain(`system "my-system"`);
      expect(out).toContain(`service "order-svc"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on IDs starting with a digit", () => {
      const src = `system "1stSystem" {}`;
      const out = fmt(src);
      expect(out).toContain(`system "1stSystem"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on IDs that collide with reserved keywords", () => {
      const src = `system "system" {\n  service "service" {}\n}`;
      const out = fmt(src);
      expect(out).toContain(`system "system"`);
      expect(out).toContain(`service "service"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on deploy block / unit IDs", () => {
      const src = `system EC { service Api {} }\ndeploy "prod-east" {\n  oci "api-svc" { realizes Api }\n}`;
      const out = fmt(src);
      expect(out).toContain(`deploy "prod-east"`);
      expect(out).toContain(`oci "api-svc"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on organization / team / member IDs", () => {
      const src = `organization "Acme Corp" {\n  team "Platform Team" {\n    member "alice smith" {}\n  }\n}`;
      const out = fmt(src);
      expect(out).toContain(`organization "Acme Corp"`);
      expect(out).toContain(`team "Platform Team"`);
      expect(out).toContain(`member "alice smith"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on edge from / to references", () => {
      const src = `system EC {\n  service "Order Service" {}\n  service "Billing Service" {}\n  "Order Service" -> "Billing Service" "charges"\n}`;
      const out = fmt(src);
      expect(out).toContain(`"Order Service" -> "Billing Service"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("keeps quotes on realizes / owns / delivers references", () => {
      const src = `system EC { service "Order Service" {} }
deploy Prod {
  oci api { realizes "Order Service" }
}
organization Acme {
  team Platform {
    owns "Order Service"
  }
}`;
      const out = fmt(src);
      expect(out).toContain(`realizes "Order Service"`);
      expect(out).toContain(`owns "Order Service"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("escapes embedded double quotes and backslashes in IDs", () => {
      const src = `system "with \\" quote" {}`;
      const out = fmt(src);
      // Round-trip must parse cleanly.
      expectIdempotent(out);
      expect(out).toContain(`"with \\" quote"`);
    });

    it("preserves dot-notation resource refs without quoting the joined id", () => {
      const src = `system EC {
  database ProductDB { table T { label "T" } }
  service ECommerce {
    domain D {
      usecase U { resource ProductDB.T }
    }
  }
}`;
      const out = fmt(src);
      expect(out).toContain(`resource ProductDB.T`);
      expect(out).not.toContain(`"ProductDB.T"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("quotes dot-notation resource segments individually when needed", () => {
      const src = `system EC {
  database "Product DB" { table "T 1" { label "T" } }
  service ECommerce {
    domain D {
      usecase U { resource "Product DB"."T 1" }
    }
  }
}`;
      const out = fmt(src);
      expect(out).toContain(`resource "Product DB"."T 1"`);
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("strips unnecessary quotes from bare-safe IDs", () => {
      // Inverse direction: round-trip should be canonical, not preserve
      // gratuitous quotes. `Foo` is a valid bare identifier, so the
      // formatter is free to drop the quotes.
      const src = `system "Foo" {}`;
      const out = fmt(src);
      expect(out).toBe(`system Foo {}`);
    });
  });

  describe("resource operations", () => {
    it("emits bare verbs comma-separated", () => {
      const src = `system S {
  service A {
    domain D {
      usecase U {
        resource R [external] {
          operations create, read
        }
      }
    }
  }
}`;
      const out = fmt(src);
      expect(out).toContain("operations create, read");
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });

    it("emits decorated verbs without spaces around `:` or in CRUD list", () => {
      const src = `system S {
  service A {
    domain D {
      usecase U {
        resource R [external] {
          operations list:read, replace:create,delete
        }
      }
    }
  }
}`;
      const out = fmt(src);
      expect(out).toContain("operations list:read, replace:create,delete");
      expectIdempotent(out);
      expectAstRoundTrip(src);
    });
  });

  describe("resource edge id (#4248)", () => {
    const inUsecase = (row: string) => `system S {
  service A {
    domain D {
      usecase U {
        ${row}
      }
    }
  }
  database DB {
    table T {}
  }
}`;

    it.each([
      ["on an empty row", "resource DB.T #res1", "resource DB.T #res1 {}"],
      ["on a bare resource", "resource R #res1", "resource R #res1 {}"],
      [
        "after tags and annotations",
        "resource DB.T [external] @deprecated #res1",
        "resource DB.T [external] @deprecated #res1 {}",
      ],
      [
        "before a block",
        "resource DB.T #res1 { operations create, read }",
        "resource DB.T #res1 {\n          operations create, read\n        }",
      ],
      ["beside a trailing comment", "resource DB.T #res1 // why", "resource DB.T #res1 {} // why"],
    ])("keeps the id %s", (_where, row, printed) => {
      const src = inUsecase(row);
      expect(fmt(src)).toContain(printed);
      expectIdempotent(src);
      expectAstRoundTrip(src);
    });
  });

  describe("member links (#4248)", () => {
    it("keeps every link, with its label and comments", () => {
      const src = `organization O {
  team T {
    member m1 {
      github "octocat"
      // profile page
      link "https://example.com" "Profile" // public
      link "https://example.com/b"
      label "M"
    }
  }
}`;
      expect(fmt(src)).toBe(`organization O {
  team T {
    member m1 {
      label "M"
      // profile page
      link "https://example.com" "Profile" // public
      link "https://example.com/b"
      github "octocat"
    }
  }
}`);
      expectIdempotent(src);
      expectAstRoundTrip(src);
    });
  });
});
