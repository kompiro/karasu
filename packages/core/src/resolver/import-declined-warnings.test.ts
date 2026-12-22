import { describe, it, expect } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider";
import { ImportResolver } from "../fs/import-resolver";
import { Parser } from "../parser/parser";
import type { WarningKind } from "../types/warnings";
import { analyze } from "./warnings";

// #3726: a kind that reports a reference whose target may be declared in an
// imported file does not decide it while the file still has imports. The
// merged model the App and the CLI analyze has none, so there every reference
// is decided: an imported target is found, and a target declared nowhere is
// still reported.
//
// unresolved-handles and facet-not-declared are import-coupled too, but they
// keep firing in a file with imports: ADR-2173 keeps a typo's squiggle in the
// editor and accepts the false positive, and #3726 kept that decision.

interface Case {
  /** The entry file. Its first line imports `other.krs`. */
  entry: string;
  /** `other.krs` when it declares the target. */
  declares: string;
}

const OTHER_WITHOUT_TARGET = `system Elsewhere { service Unrelated {} }`;

const CASES: Record<string, Case> = {
  "unresolved-realizes": {
    entry: `import "other.krs"\ndeploy P {\n  oci app {\n    runtime "k8s"\n    realizes Billing\n  }\n}`,
    declares: `system S { service Billing {} }`,
  },
  "unassigned-resource": {
    entry: `import "other.krs"\nsystem S {\n  service A {\n    domain D {\n      usecase U {\n        resource Orders { operations read }\n      }\n    }\n  }\n}`,
    declares: `system T { service B { domain E { entity Orders {} } } }`,
  },
  "delivers-target-not-client": {
    entry: `import "other.krs"\nsystem S {\n  service Bff {\n    delivers App\n  }\n}`,
    declares: `system S { client App [web] {} }`,
  },
  "legend-ref-unresolved": {
    entry: `import "other.krs"\nlegend "L" {\n  ref [mobile] "Mobile"\n}`,
    declares: `system S { client App [mobile] {} }`,
  },
};

const KEPT_BY_ADR_2173: Record<string, Case> = {
  "unresolved-handles": {
    entry: `import "other.krs"\nsystem S {\n  client App [web] {\n    handles Order\n  }\n  service Api {}\n  App -> Api\n}`,
    declares: `system S { service Api { domain Order {} } }`,
  },
  "facet-not-declared": {
    entry: `import "other.krs"\nsystem S {\n  service A {\n    facets pii\n  }\n}`,
    declares: `facet pii { label "PII" }`,
  },
};

async function mergedKinds(entry: string, other: string): Promise<WarningKind[]> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/p/index.krs", entry);
  await fs.writeFile("/p/other.krs", other);
  const resolved = await new ImportResolver(fs).resolve("/p/index.krs");
  expect(resolved.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return analyze(resolved.krsFile, []).map((w) => w.kind);
}

function singleKinds(src: string): WarningKind[] {
  const parsed = Parser.parse(src);
  expect(parsed.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return analyze(parsed.value, []).map((w) => w.kind);
}

describe("reference kinds a file with imports does not decide (#3726)", () => {
  describe.each(Object.entries(CASES))("%s", (kind, { entry, declares }) => {
    it("is silent in the file alone while it has imports", () => {
      expect(singleKinds(entry)).not.toContain(kind);
    });

    it("fires in a file with no imports when the target is declared nowhere", () => {
      expect(singleKinds(entry.replace(/^import "other\.krs"\n/, ""))).toContain(kind);
    });

    it("finds a target the imported file declares in the merged model", async () => {
      expect(await mergedKinds(entry, declares)).not.toContain(kind);
    });

    it("still fires in the merged model when no file declares the target", async () => {
      expect(await mergedKinds(entry, OTHER_WITHOUT_TARGET)).toContain(kind);
    });
  });

  describe.each(Object.entries(KEPT_BY_ADR_2173))(
    "%s (kept firing by ADR-2173)",
    (kind, { entry, declares }) => {
      it("fires in the file alone even while it has imports", () => {
        expect(singleKinds(entry)).toContain(kind);
      });

      it("finds a target the imported file declares in the merged model", async () => {
        expect(await mergedKinds(entry, declares)).not.toContain(kind);
      });

      it("still fires in the merged model when no file declares the target", async () => {
        expect(await mergedKinds(entry, OTHER_WITHOUT_TARGET)).toContain(kind);
      });
    },
  );

  it("leaves unassigned-* alone: an owns line in an imported organization does not place the node", async () => {
    const entry = `import "other.krs"\nservice Billing { label "Billing" }`;
    const org = `organization O { team T { owns Billing } }`;
    expect(singleKinds(entry)).toContain("unassigned-service");
    expect(await mergedKinds(entry, org)).toContain("unassigned-service");
  });
});
