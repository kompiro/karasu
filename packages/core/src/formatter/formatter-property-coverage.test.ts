import { describe, it, expect } from "vitest";
import { format } from "./formatter.js";
import {
  bareOnlyWords,
  HOSTILE_RESPELLINGS,
  withHostileIds,
  type HostileRespelling,
} from "../testing/hostile-ids.js";
import { Parser } from "../parser/parser.js";
import type {
  BoundaryBlock,
  DeployBlock,
  DeployNode,
  FacetBlock,
  KrsEdge,
  KrsFile,
  KrsNode,
  LegendBlock,
  MemberNode,
  OrganizationBlock,
  OrgNode,
  TeamNode,
} from "../types/ast.js";

// Exhaustiveness guard for the properties the formatter prints on a node (#3101).
//
// The node-level twin of `formatter-top-level-coverage.test.ts` (ADR-2076).
// `Printer.renderProperties` lists node properties by hand, and a property it
// leaves out is parsed and then silently discarded: `karasu fmt` and
// format-on-save destroy source the parser accepted. That happened to
// `handles` (#2549) and to a client's `resource` / `capability` lines (#3101).
//
// Rather than pin down only those, the expected key set is derived from the
// `properties` type of every `KrsNode` kind: each key must have a fixture
// here, and each fixture must survive a format round trip. Adding a property
// to a node type without wiring it into the formatter fails to compile here.
//
// See TPL-1101 (round-trip guarantee).

/** Every key any `KrsNode` kind carries in `properties` (distributes over the union). */
type PropertyKeys<N> = N extends { properties: infer P } ? keyof P : never;

/**
 * One `.krs` sample per property key. Each sample must populate the keyed
 * property on some node when parsed, which is asserted below, so a fixture
 * that silently stopped exercising its property is caught too.
 *
 * `satisfies` (not a type annotation) keeps the check exact: a missing key or
 * a key no node type has fails to compile.
 */
const FIXTURES = {
  description: `system S {\n  service A {\n    description "What A does"\n  }\n}\n`,
  links: `system S {\n  service A {\n    link "https://example.com/a" "Runbook"\n    link "https://example.com/b"\n  }\n}\n`,
  role: `system S {\n  user U [human] {\n    role "Operator"\n  }\n}\n`,
  handles: `system S {\n  service A {\n    domain D {}\n  }\n  service B {\n    handles D\n  }\n  B -> A "calls"\n}\n`,
  delivers: `system S {\n  client C [web] {}\n  service Web {\n    delivers C\n  }\n}\n`,
  operations: `system S {\n  service A {\n    domain D {\n      usecase U {\n        resource DB.T {\n          operations read, list:read\n        }\n      }\n    }\n  }\n  database DB {\n    table T {}\n  }\n}\n`,
  resources: `system S {\n  client C [web] {\n    resource localStorage "prefs"\n    resource indexedDB Outbox "outbox"\n  }\n}\n`,
  capabilities: `system S {\n  client C [web] {\n    capability camera\n    capability p2p-2\n    capability geolocation {\n      label "Delivery tracking"\n      description "Continuous tracking during delivery"\n    }\n    capability bluetooth {\n      description "Pairs with the scanner"\n    }\n  }\n}\n`,
} satisfies Record<PropertyKeys<KrsNode>, string>;

// The fields outside a node's `properties` (#4014): the ones every node shares
// (`facets`, `annotationParams`, `boundaries`), an entity's `tableRef`, and the
// fields of an edge and of each block. Their ids are printed by other emit
// paths than the properties above, so they get the same treatment: the key set
// comes from the AST type, and a field without an entry fails to compile.

/** Every field of `T`, over a union. `loc` is where it was read, never printed. */
type FieldKeys<T> = T extends unknown ? Exclude<keyof T, "loc" | "properties"> : never;

/** `FieldKeys` and the keys of the owner's `properties`. */
type AllKeys<T> = FieldKeys<T> | PropertyKeys<T>;

/**
 * What a field asks of the formatter:
 *
 * - `"printed"`: the owner's `source` sets it, and it has to survive.
 * - `notWritten`: no `.krs` source sets it, with the reason.
 * - `lost`: the formatter drops it today, a bug. The sample pins that it does,
 *   so this test goes red once the formatter prints the field.
 */
type FieldState = "printed" | { notWritten: string } | { lost: string };

interface OwnerFixture<T, Keys extends PropertyKey> {
  source: string;
  /** Every `T` in a parsed file. */
  pick: (file: KrsFile) => T[];
  fields: Record<Keys, FieldState>;
}

const nodesOf = (file: KrsFile): KrsNode[] => {
  const withChildren = (node: KrsNode): KrsNode[] => [node, ...node.children.flatMap(withChildren)];
  return file.systems.flatMap(withChildren);
};
const orgNodesOf = (file: KrsFile): OrgNode[] => {
  const withChildren = (node: OrgNode): OrgNode[] => [
    node,
    ...(node.children as OrgNode[]).flatMap(withChildren),
  ];
  return file.organizations.flatMap((org) => org.teams).flatMap(withChildren);
};

const OWNER_FIXTURES = {
  node: {
    source: `system S {
  service A [external, core] @deprecated(until: "2027-01") @migration_target(from: Legacy) {
    label "Service A"
    facets pii, pci
    domain D {
      entity E {
        table DB.T
      }
      usecase U {
        resource DB.T {
          operations read
        }
      }
      boundary Inner {
        contains U
      }
    }
  }
  database DB {
    table T {}
  }
  A -> DB "reads"
}
`,
    pick: nodesOf,
    fields: {
      kind: "printed",
      id: "printed",
      label: "printed",
      tags: "printed",
      annotations: "printed",
      annotationParams: "printed",
      children: "printed",
      edges: "printed",
      boundaries: "printed",
      facets: "printed",
      tableRef: "printed",
      ref: "printed",
      // `resource DB.T #<id>` (ADR-1096) comes back without its `#<id>` (#4248).
      authorId: {
        lost: `system S {\n  service A {\n    domain D {\n      usecase U {\n        resource DB.T #write {}\n      }\n    }\n  }\n  database DB {\n    table T {}\n  }\n}\n`,
      },
    },
  } satisfies OwnerFixture<KrsNode, FieldKeys<KrsNode>>,
  edge: {
    source: `system S {
  service A {}
  service B {
    domain D {}
  }
  A -> B "calls" [critical] #plain
  A --> S.B.D #qualified {
    label "Sends"
    description "What it sends"
    facets pii, pci
    link "https://example.com/edge" "Runbook"
  }
}
`,
    pick: (file) => nodesOf(file).flatMap((node) => node.edges),
    fields: {
      from: "printed",
      to: "printed",
      toPath: "printed",
      label: "printed",
      kind: "printed",
      tags: "printed",
      description: "printed",
      links: "printed",
      facets: "printed",
      authorId: "printed",
      target: { notWritten: "resolved from `to` when the model is settled" },
      cyclic: { notWritten: "computed from the other edges" },
      canonicalId: { notWritten: "derived after view extraction (ADR-1096)" },
      syntheticLabel: { notWritten: "marks a label the view generated" },
    },
  } satisfies OwnerFixture<KrsEdge, AllKeys<KrsEdge>>,
  deploy: {
    source: `deploy P {
  label "Production"
  oci api {
    runtime "Node.js 20"
  }
}
`,
    pick: (file) => file.deploys,
    fields: { id: "printed", label: "printed", nodes: "printed" },
  } satisfies OwnerFixture<DeployBlock, AllKeys<DeployBlock>>,
  deployUnit: {
    source: `system S {
  service A {}
  service B {}
}
deploy P {
  job nightly {
    label "Nightly"
    runtime "Node.js 20"
    image "example/nightly"
    type "batch"
    schedule "0 3 * * *"
    realizes S.A
    realizes B
  }
}
`,
    pick: (file) => file.deploys.flatMap((block) => block.nodes),
    fields: {
      kind: "printed",
      id: "printed",
      label: "printed",
      runtime: "printed",
      image: "printed",
      type: "printed",
      schedule: "printed",
      realizes: "printed",
    },
  } satisfies OwnerFixture<DeployNode, AllKeys<DeployNode>>,
  organization: {
    source: `organization O {
  label "Org"
  description "Who"
  link "https://example.com/org"
  team T {
  }
}
`,
    pick: (file) => file.organizations,
    fields: {
      id: "printed",
      label: "printed",
      description: "printed",
      links: "printed",
      teams: "printed",
    },
  } satisfies OwnerFixture<OrganizationBlock, AllKeys<OrganizationBlock>>,
  team: {
    source: `system S {
  service A {}
  service B {}
}
organization O {
  team T @migration_target(from: Legacy) {
    label "Team"
    description "What it does"
    link "https://example.com/team"
    owns S.A
    owns B
    team Nested {
    }
  }
}
`,
    pick: (file) => orgNodesOf(file).filter((node) => node.kind === "team"),
    fields: {
      kind: "printed",
      id: "printed",
      label: "printed",
      annotations: "printed",
      annotationParams: "printed",
      description: "printed",
      links: "printed",
      owns: "printed",
      children: "printed",
    },
  } satisfies OwnerFixture<TeamNode, AllKeys<TeamNode>>,
  member: {
    source: `organization O {
  team T {
    member M {
      label "Member"
      description "Who"
      slack "@m"
      github "m"
    }
  }
}
`,
    pick: (file) => orgNodesOf(file).filter((node) => node.kind === "member"),
    fields: {
      kind: "printed",
      id: "printed",
      label: "printed",
      description: "printed",
      // The parser accepts a member's `link`; `renderMember` does not print it (#4248).
      links: {
        lost: `organization O {\n  team T {\n    member M {\n      link "https://example.com/m"\n    }\n  }\n}\n`,
      },
      slack: "printed",
      github: "printed",
      children: { notWritten: "a member holds no children; the type is `[]`" },
    },
  } satisfies OwnerFixture<MemberNode, AllKeys<MemberNode>>,
  boundary: {
    source: `system S {
  service A {}
  service B {}
}
boundary G {
  label "Group"
  description "Why"
  link "https://example.com/g"
  contains S.A
  contains B
}
`,
    pick: (file) => file.boundaries,
    fields: {
      kind: "printed",
      id: "printed",
      label: "printed",
      description: "printed",
      links: "printed",
      contains: "printed",
    },
  } satisfies OwnerFixture<BoundaryBlock, AllKeys<BoundaryBlock>>,
  facet: {
    source: `facet pii {
  label "PII"
  description "Handled with care"
  link "https://example.com/pii"
}
`,
    pick: (file) => file.facets,
    fields: {
      kind: "printed",
      id: "printed",
      label: "printed",
      description: "printed",
      links: "printed",
    },
  } satisfies OwnerFixture<FacetBlock, AllKeys<FacetBlock>>,
  legend: {
    source: `system S {}
legend system "Colors" {
  swatch #ff0000 "hot"
  ref @deprecated "going away"
}
`,
    pick: (file) => file.legends,
    fields: { scope: "printed", title: "printed", entries: "printed" },
  } satisfies OwnerFixture<LegendBlock, AllKeys<LegendBlock>>,
};

/** Every sample above by name, for the checks that need no key. */
const SOURCES: [string, string][] = [
  ...Object.entries(FIXTURES),
  ...Object.entries(OWNER_FIXTURES).map(([owner, { source }]): [string, string] => [
    `${owner} fields`,
    source,
  ]),
];

function expectRoundTrip(src: string): void {
  const before = Parser.parse(src);
  expect(before.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const formatted = format(src);
  const after = Parser.parse(formatted);
  expect(after.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  expect(stripLocations(after.value)).toEqual(stripLocations(before.value));
  expect(format(formatted)).toBe(formatted);
}

/** Whether some owner sets the field: present, and not an empty list. */
function isSet(owners: readonly object[], key: string): boolean {
  return owners.some((owner) => {
    const properties = "properties" in owner ? (owner.properties as object) : {};
    const value = ({ ...owner, ...properties } as Record<string, unknown>)[key];
    return value !== undefined && !(Array.isArray(value) && value.length === 0);
  });
}

describe("formatter field coverage outside node properties", () => {
  for (const [owner, fixture] of Object.entries(OWNER_FIXTURES)) {
    const { source, pick }: { source: string; pick: (file: KrsFile) => object[] } = fixture;
    const fields = Object.entries<FieldState>(fixture.fields);

    it(`round-trips every ${owner} field through format()`, () => {
      // The sample must actually set each field it claims to.
      const owners = pick(Parser.parse(source).value);
      const unset = fields.filter(([key, state]) => state === "printed" && !isSet(owners, key));
      expect(unset).toEqual([]);
      expectRoundTrip(source);
    });

    for (const [key, state] of fields) {
      if (state === "printed" || !("lost" in state)) continue;
      it(`still drops ${owner} ${key}; once this fails, mark the field printed`, () => {
        const before = Parser.parse(state.lost);
        expect(before.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
        expect(isSet(pick(before.value), key)).toBe(true);
        // An output that does not parse would drop the field too, for another reason.
        const after = Parser.parse(format(state.lost));
        expect(after.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
        expect(isSet(pick(after.value), key)).toBe(false);
      });
    }
  }
});

describe("formatter node-property coverage", () => {
  for (const [key, src] of Object.entries(FIXTURES)) {
    it(`round-trips the ${key} property through format()`, () => {
      const before = Parser.parse(src);
      expect(before.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      // The fixture must actually exercise the property it is named for.
      const beforeCount = populated(before.value, key);
      expect(beforeCount).toBeGreaterThan(0);

      const formatted = format(src);
      const after = Parser.parse(formatted);
      expect(after.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

      // The property survived: this is the assertion #3101 was failing.
      expect(populated(after.value, key)).toBe(beforeCount);

      // And it survived intact, not merely in count (TPL-1101).
      expect(stripLocations(after.value)).toEqual(stripLocations(before.value));

      // Idempotent at the text level.
      expect(format(formatted)).toBe(formatted);
    });
  }
});

// Comments are not in the AST, so the round trip above cannot see them
// (#3263): a comment on a property line went to the end of the file. Each
// fixture is run again with a comment above and beside every line, and every
// comment has to come back next to the same statement.
describe("formatter node-property comment placement", () => {
  for (const [key, src] of SOURCES) {
    it(`keeps comments next to the ${key} property lines`, () => {
      const lines = src.trimEnd().split("\n");
      const annotated = lines
        .flatMap((line, i) => {
          const indent = line.match(/^\s*/)?.[0] ?? "";
          return [`${indent}// above ${i}`, `${line} // beside ${i}`];
        })
        .join("\n");
      const out = format(annotated).trimEnd().split("\n");
      const outIdentity = identities(out);
      const srcIdentity = identities(lines);

      lines.forEach((_line, i) => {
        const expected = srcIdentity[i];
        const beside = out.flatMap((l, at) => (l.endsWith(`// beside ${i}`) ? [at] : []));
        expect(beside, `beside ${i}`).toHaveLength(1);
        expect(outIdentity[beside[0]], `beside ${i}`).toBe(expected);

        const above = out.findIndex((l) => l.trim() === `// above ${i}`);
        expect(above, `above ${i}`).toBeGreaterThanOrEqual(0);
        const next = out.findIndex((l, at) => at > above && !isCommentLine(l));
        expect(outIdentity[next], `above ${i}`).toBe(expected);
      });

      expect(format(format(annotated))).toBe(format(annotated));
    });
  }
});

// TPL-2707: the same fixtures again, with every id in them respelled so it
// needs quotes (`withHostileIds`). The formatter has to quote an id wherever it
// prints one; an emit path that prints an id bare without asking `quoteId`
// writes a spelling the parser reads back differently. The tables above make a
// new field bring a fixture, so it joins this check too.
describe("formatter node-property coverage with ids that need quotes", () => {
  // The words that are not ids, so the respelling leaves them alone: tags,
  // annotation names, CRUD decorations, storage kinds, capability names,
  // `#<id>` suffixes, and what a legend entry shows.
  it("respells every bare word but the closed vocabulary", () => {
    const left = SOURCES.map(([key, src]) => [key, bareOnlyWords(src)] as const);
    expect(Object.fromEntries(left.filter(([, words]) => words.length > 0))).toEqual({
      role: ["human"],
      delivers: ["web"],
      operations: ["read"], // the decoration of `list:read`, not the verb `read`
      resources: ["web", "localStorage", "indexedDB"],
      capabilities: ["web", "camera", "p2p", "-", "geolocation", "bluetooth"],
      "node fields": ["external", "core", "deprecated", "until", "migration_target"],
      "edge fields": ["critical", "#plain", "#qualified"],
      "team fields": ["migration_target"],
      "legend fields": ["#ff0000", "deprecated"],
    });
  });

  const respellings = Object.keys(HOSTILE_RESPELLINGS) as HostileRespelling[];
  for (const [key, src] of SOURCES) {
    it.each(respellings)(
      `round-trips the ${key} fixture with every id respelled: %s`,
      (respelling) => {
        for (const hostile of withHostileIds(src, respelling)) {
          expect(hostile).not.toBe(src);
          expectRoundTrip(hostile);
        }
      },
    );
  }
});

/**
 * Which statement each line is: its keyword and first argument (without the
 * `// beside i` marker), numbered among the lines that share them. The number
 * tells two `}` apart, and the second `link` from the first, so a comment that
 * moved to a sibling does not pass. Lines that share a head keep their order
 * through formatting, so the numbering is the same on both sides.
 */
function identities(lines: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    if (isCommentLine(line)) return "";
    const head = line
      .replace(/\s*\/\/ beside \d+$/, "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .join(" ");
    const nth = seen.get(head) ?? 0;
    seen.set(head, nth + 1);
    return `${head} #${nth}`;
  });
}

function isCommentLine(line: string): boolean {
  return line.trim().startsWith("//");
}

/**
 * How many entries `key` holds across every node with a `properties` object:
 * the array length for list-valued keys, 1 for a set scalar.
 */
function populated(root: unknown, key: string): number {
  let count = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value === null || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    const props = record.properties as Record<string, unknown> | undefined;
    if (props && typeof props === "object" && "kind" in record) {
      const v = props[key];
      if (Array.isArray(v)) count += v.length;
      else if (v !== undefined) count += 1;
    }
    for (const [k, v] of Object.entries(record)) {
      if (k !== "loc") visit(v);
    }
  };
  visit(root);
  return count;
}

// Local copy of the location-stripping helper used by formatter.test.ts, kept
// here so this guard file stands alone.
function stripLocations<T>(node: T): T {
  if (Array.isArray(node)) {
    return node.map((item) => stripLocations(item)) as unknown as T;
  }
  if (node instanceof Map) {
    return new Map([...node.entries()].map(([k, v]) => [k, stripLocations(v)])) as unknown as T;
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
