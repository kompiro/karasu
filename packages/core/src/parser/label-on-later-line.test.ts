import { describe, it, expect } from "vitest";
import { Parser } from "./parser.js";

// A label sits on the line its edge's target, or its link's URL, ends on. A
// string on a later line that opens no edge there is the error
// `label-on-later-line`, and stays the label (#3766).

interface Label {
  owner: string;
  label: string | undefined;
}

/** Every edge and link of a parsed file, wherever it is declared, in document order. */
function labelsOf(value: unknown, out: Label[] = []): Label[] {
  if (value instanceof Map || typeof value !== "object" || value === null) return out;
  if (Array.isArray(value)) {
    for (const item of value) labelsOf(item, out);
    return out;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.url === "string") {
    out.push({ owner: record.url, label: record.label as string | undefined });
  } else if (typeof record.from === "string" && typeof record.to === "string") {
    const arrow = record.kind === "async" ? "-->" : "->";
    out.push({
      owner: `${record.from} ${arrow} ${record.to}`,
      label: record.label as string | undefined,
    });
  }
  for (const child of Object.values(record)) labelsOf(child, out);
  return out;
}

function parse(src: string) {
  const { value, diagnostics } = Parser.parse(src);
  const lines = src.split("\n");
  return {
    labels: labelsOf(value),
    errors: diagnostics.filter((d) => d.severity === "error"),
    /** The source text a diagnostic covers. */
    textAt(loc: (typeof diagnostics)[number]["loc"]): string {
      if (!loc) throw new Error("no loc");
      const { start, end } = loc;
      if (start.line === end.line) {
        return lines[start.line - 1].slice(start.column - 1, end.column - 1);
      }
      return [
        lines[start.line - 1].slice(start.column - 1),
        ...lines.slice(start.line, end.line - 1),
        lines[end.line - 1].slice(0, end.column - 1),
      ].join("\n");
    },
  };
}

const IN_SYSTEM = (body: string) =>
  `system S {\n  service a {}\n  service b {}\n  service c {}\n${body}\n}\n`;
const IN_NODE = (body: string) =>
  `system S {\n  service a {\n${body}\n  }\n  service b {}\n  service c {}\n}\n`;

describe("a label on a later line than its edge's target or its link's URL (#3766)", () => {
  it.each<[string, string, string, Label, "edge" | "link"]>([
    [
      "a sync edge in a system",
      IN_SYSTEM(`  a -> b\n    "calls"`),
      '"calls"',
      { owner: "a -> b", label: "calls" },
      "edge",
    ],
    [
      "an async edge in a system",
      IN_SYSTEM(`  a --> b\n    "calls"`),
      '"calls"',
      { owner: "a --> b", label: "calls" },
      "edge",
    ],
    [
      "an implicit-source edge in a node",
      IN_NODE(`    -> b\n    "calls"`),
      '"calls"',
      { owner: "a -> b", label: "calls" },
      "edge",
    ],
    [
      "an async implicit-source edge in a node",
      IN_NODE(`    --> b\n    "calls"`),
      '"calls"',
      { owner: "a --> b", label: "calls" },
      "edge",
    ],
    [
      "a target written as a path",
      IN_SYSTEM(`  a -> S.b\n    "calls"`),
      '"calls"',
      { owner: "a -> S.b", label: "calls" },
      "edge",
    ],
    [
      "a target that spans lines",
      `system S {\n  service a {}\n  service "b\nc" {}\n  a -> "b\nc"\n    "x"\n}\n`,
      '"x"',
      { owner: "a -> b\nc", label: "x" },
      "edge",
    ],
    [
      "a label that spans lines",
      IN_SYSTEM(`  a -> b\n    "calls\nit"`),
      '"calls\nit"',
      { owner: "a -> b", label: "calls\nit" },
      "edge",
    ],
    [
      "blank and comment lines before the label",
      IN_SYSTEM(`  a -> b\n\n  // why\n    "calls"`),
      '"calls"',
      { owner: "a -> b", label: "calls" },
      "edge",
    ],
    [
      "an edge in an infra block",
      `system S {\n  database a {\n    a -> b\n      "calls"\n  }\n  service b {}\n}\n`,
      '"calls"',
      { owner: "a -> b", label: "calls" },
      "edge",
    ],
    [
      "a link in a node",
      IN_NODE(`    link "https://e.com"\n      "Docs"`),
      '"Docs"',
      { owner: "https://e.com", label: "Docs" },
      "link",
    ],
    [
      "a link in an edge's property block",
      IN_SYSTEM(`  a -> b {\n    link "https://e.com"\n      "Docs"\n  }`),
      '"Docs"',
      { owner: "https://e.com", label: "Docs" },
      "link",
    ],
    [
      "a link in an infra block",
      `system S {\n  database DB {\n    link "https://e.com"\n      "Docs"\n  }\n}\n`,
      '"Docs"',
      { owner: "https://e.com", label: "Docs" },
      "link",
    ],
    [
      "a link in an organization",
      `organization O {\n  link "https://e.com"\n    "Docs"\n}\n`,
      '"Docs"',
      { owner: "https://e.com", label: "Docs" },
      "link",
    ],
    [
      "a link in a team",
      `organization O {\n  team T {\n    link "https://e.com"\n      "Docs"\n  }\n}\n`,
      '"Docs"',
      { owner: "https://e.com", label: "Docs" },
      "link",
    ],
  ])("reports %s once, on the string, and keeps it", (_name, src, text, kept, construct) => {
    const { labels, errors, textAt } = parse(src);
    expect(errors.map((d) => [d.code, d.params])).toEqual([["label-on-later-line", { construct }]]);
    expect(textAt(errors[0].loc)).toBe(text);
    expect(labels).toContainEqual(kept);
  });

  it("reads the implicit-source edge after the string as its own edge", () => {
    const { labels, errors } = parse(IN_NODE(`    -> b\n    "calls"\n    -> c`));
    expect(errors.map((d) => d.code)).toEqual(["label-on-later-line"]);
    expect(labels).toEqual([
      { owner: "a -> b", label: "calls" },
      { owner: "a -> c", label: undefined },
    ]);
  });

  // A team takes no edges: the edge is rejected whole, and its label is
  // still on the wrong line once the edge is moved.
  it("reports the label of an edge a block rejects", () => {
    const { errors } = parse(`organization O {\n  team T {\n    a -> b\n      "calls"\n  }\n}\n`);
    expect(errors.map((d) => d.code).sort()).toEqual([
      "label-on-later-line",
      "unexpected-token-in-block",
    ]);
  });

  it("reads the tags, the id and the block after the string", () => {
    const src = IN_SYSTEM(`  a -> b\n    "calls" [async] #e1 { description "d" }`);
    const { value, diagnostics } = Parser.parse(src);
    expect(diagnostics.map((d) => d.code)).toEqual(["label-on-later-line"]);
    expect(value.systems[0].edges[0]).toMatchObject({
      label: "calls",
      tags: ["async"],
      authorId: "e1",
      description: "d",
    });
  });
});

describe("what may still continue on a later line (#3766)", () => {
  it.each<[string, string, Label[]]>([
    [
      "a label on the target's line",
      IN_SYSTEM(`  a -> b "calls"`),
      [{ owner: "a -> b", label: "calls" }],
    ],
    [
      "a label on the line a target that spans lines ends on",
      `system S {\n  service a {}\n  service "b\nc" {}\n  a -> "b\nc" "calls"\n}\n`,
      [{ owner: "a -> b\nc", label: "calls" }],
    ],
    [
      "a label on the line of a target's last segment",
      IN_SYSTEM(`  a -> S\n    .b "calls"`),
      [{ owner: "a -> S.b", label: "calls" }],
    ],
    [
      "the arrow and the target",
      IN_SYSTEM(`  a\n    ->\n    b "calls"`),
      [{ owner: "a -> b", label: "calls" }],
    ],
    [
      "the tags, the id and the block",
      IN_SYSTEM(`  a -> b "calls"\n    [async]\n    #e1\n    { description "d" }`),
      [{ owner: "a -> b", label: "calls" }],
    ],
    [
      "a label property in the block",
      IN_SYSTEM(`  a -> b\n  {\n    label\n      "calls"\n  }`),
      [{ owner: "a -> b", label: "calls" }],
    ],
    [
      "a link's URL",
      IN_NODE(`    link\n      "https://e.com" "Docs"`),
      [{ owner: "https://e.com", label: "Docs" }],
    ],
    [
      "an edge with a quoted source",
      IN_SYSTEM(`  a -> b\n  "c" -> b`),
      [
        { owner: "a -> b", label: undefined },
        { owner: "c -> b", label: undefined },
      ],
    ],
  ])("accepts %s", (_name, src, expected) => {
    const { labels, errors } = parse(src);
    expect(errors).toEqual([]);
    expect(labels).toEqual(expected);
  });
});

// The rule the spec states beside the label's: a line that opens an edge begins
// the next statement, also where the one before it lacks a value (TPL-3752).
describe("a value missing before the next line's edge (#3766)", () => {
  const CLIENT = (line: string, source = "W") =>
    `system S {\n  client W [web] {\n    ${line}\n    ${source} -> a\n  }\n  service a {}\n}\n`;

  it("does not read the edge's source as a capability's name", () => {
    const { labels, errors, textAt } = parse(CLIENT("capability"));
    expect(labels).toEqual([{ owner: "W -> a", label: undefined }]);
    expect(errors.map((d) => [d.code, d.params])).toEqual([
      ["expected-id-after", { property: "capability" }],
    ]);
    expect(textAt(errors[0].loc)).toBe("capability");
  });

  it("keeps a capability without a name out of the model, and reads its block", () => {
    const { value, diagnostics } = Parser.parse(
      `system S {\n  client W [web] {\n    capability { label "x" }\n    capability\n  }\n}\n`,
    );
    expect(diagnostics.map((d) => d.code)).toEqual(["expected-id-after", "expected-id-after"]);
    expect(JSON.stringify(value.systems[0])).toContain('"capabilities":[]');
  });

  // A client whose id is a storage kind.
  it("does not read the edge's source as a storage kind", () => {
    const { labels, errors } = parse(
      `system S {\n  client opfs [web] {\n    resource\n    opfs -> a\n  }\n  service a {}\n}\n`,
    );
    expect(labels).toEqual([{ owner: "opfs -> a", label: undefined }]);
    expect(errors.map((d) => d.code)).toEqual(["expected-node-id", "node-not-in-context"]);
  });

  it("still reads a CRUD word on a later line that opens no edge", () => {
    const { value } = Parser.parse(
      `system S {\n  service A { domain D { usecase U {\n    resource DB.T {\n      operations change:read,\n        update\n    }\n  } } }\n  database DB { table T {} }\n}\n`,
    );
    expect(JSON.stringify(value.systems[0])).toContain('["read","update"]');
  });

  it.each([
    ["operations read:", "W"],
    ["operations read:", '"W"'],
    ["operations list:read,", "W"],
    ["operations list:read,", '"W"'],
  ])("does not read the edge's source as a CRUD word after `%s` (%s -> a)", (line, source) => {
    const { labels, errors } = parse(CLIENT(line, source));
    expect(labels).toEqual([{ owner: "W -> a", label: undefined }]);
    expect(errors.map((d) => d.code)).toEqual(["property-not-for-node-kind"]);
  });
});
