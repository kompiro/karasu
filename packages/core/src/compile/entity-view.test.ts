import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import {
  compile,
  compileProject,
  renderEntityView,
  type CompileOptions,
  type SystemCompileResult,
} from "./compile.js";

const ENTRY = "/project/index.krs";

async function compileFiles(
  files: Record<string, string>,
  options: CompileOptions,
): Promise<SystemCompileResult> {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, text] of Object.entries(files)) await fs.writeFile(`/project/${name}`, text);
  const result = await compileProject(ENTRY, fs, options);
  if (result.diagramType !== "system") throw new Error("expected the system result");
  return result;
}

function compileText(source: string, options: CompileOptions): SystemCompileResult {
  const result = compile(source, options);
  if (result.diagramType !== "system") throw new Error("expected the system result");
  return result;
}

const codes = (diagnostics: readonly { code: string }[]) => diagnostics.map((d) => d.code);

/** One file per service, as `reverse-architecture` writes a large model. */
const PROJECT = {
  "index.krs": `import "./crm.krs"
system Shop {
  service Web {
    domain Local {
      entity Cart { Cart -> Customers.Customer "owned by" }
    }
  }
}`,
  "crm.krs": `system Shop {
  service Crm {
    domain Customers {
      usecase Register {}
      entity Customer { description "Who buys" }
    }
  }
}`,
};

describe("entityView of a project (#4533)", () => {
  it("draws the entities of a domain that an imported file declares", async () => {
    const { entityView, svg } = await compileFiles(PROJECT, {
      viewPath: ["Shop", "Crm", "Customers"],
    });
    expect(entityView?.svg).toContain('data-node-id="Customer"');
    expect(entityView?.svg).not.toContain('data-node-id="Register"');
    expect(svg).toContain('data-node-id="Register"');
  });

  it("draws a ghost card for a relation to an entity of another file, both ways", async () => {
    const from = await compileFiles(PROJECT, { viewPath: ["Shop", "Web", "Local"] });
    expect(from.entityView?.svg).toContain('data-source-node-path="Shop.Crm.Customers.Customer"');
    const to = await compileFiles(PROJECT, { viewPath: ["Shop", "Crm", "Customers"] });
    expect(to.entityView?.svg).toContain('data-source-node-path="Shop.Web.Local.Cart"');
  });

  it("gives the metadata of the entities by id and by path", async () => {
    const { entityView, nodeMetadataByPath } = await compileFiles(PROJECT, {
      viewPath: ["Shop", "Crm", "Customers"],
    });
    const path = "Shop.Crm.Customers.Customer";
    expect(entityView?.nodeMetadataByPath.get(path)?.description).toBe("Who buys");
    expect(entityView?.nodeMetadata.get("Customer")?.kind).toBe("entity");
    expect(nodeMetadataByPath.has(path)).toBe(false);
  });

  it("keeps a resource and an entity of one path apart (TPL-2818)", () => {
    const { entityView, nodeMetadataByPath } = compileText(
      `system S { service A { domain D {
  usecase Place { resource Order }
  entity Order { description "The entity" }
} } }`,
      { viewPath: ["S", "A", "D"] },
    );
    expect(entityView?.nodeMetadataByPath.get("S.A.D.Order")?.kind).toBe("entity");
    expect(nodeMetadataByPath.get("S.A.D.Order")?.kind).not.toBe("entity");
  });

  it("is absent where the path names no domain that owns entities", async () => {
    for (const viewPath of [undefined, [], ["Shop"], ["Shop", "Crm"], ["Shop", "Crm", "Gone"]]) {
      expect((await compileFiles(PROJECT, { viewPath })).entityView).toBeUndefined();
    }
    const source = "system S { service A { domain D { usecase U {} } } }";
    expect(compileText(source, { viewPath: ["S", "A", "D"] }).entityView).toBeUndefined();
  });
});

describe("entityView of one file (#4533)", () => {
  const SOURCE = `facet pii { label "Personal data" }
system Shop {
  service Orders {
    domain Sales {
      usecase Place {}
      entity Order { Order -> Line "has"  Order -> Stock.Item "reserves"  facets pii }
      entity Line {}
    }
    domain Stock { entity Item {} }
  }
}
domain Alone { entity Solo {} }
boundary core { label "Core" contains Order }`;
  const STYLE = "entity { background-color: #123456; }";

  // The entity view must not change for a model the text alone describes, whatever
  // the reader picked in the toolbar (TPL-219).
  const appearances: Record<string, CompileOptions> = {
    default: {},
    light: { theme: "light" },
    icon: { displayMode: "icon" },
    boundary: { groupBy: "boundary" },
    team: { groupBy: "team" },
    facet: { selectedFacets: ["pii"] },
  };
  for (const [name, options] of Object.entries(appearances)) {
    it.each([[["Shop", "Orders", "Sales"]], [["Shop", "Orders", "Stock"]], [["Alone"]]])(
      `draws %j as renderEntityView does (${name})`,
      (viewPath) => {
        const { displayMode, theme, groupBy, selectedFacets } = options;
        const alone = renderEntityView(
          SOURCE,
          viewPath,
          STYLE,
          displayMode,
          undefined,
          theme,
          undefined,
          groupBy,
          selectedFacets,
        );
        const { entityView } = compileText(SOURCE, { ...options, viewPath, styleSource: STYLE });
        expect(alone.hasContent).toBe(true);
        expect(entityView?.svg).toBe(alone.svg);
      },
    );
  }

  it("does not take the folds and the buttons of the usecase view", () => {
    const viewPath = ["Shop", "Orders", "Sales"];
    const grouped = compileText(SOURCE, { viewPath, groupBy: "boundary" });
    const folded = compileText(SOURCE, {
      viewPath,
      groupBy: "boundary",
      collapsedGroups: new Set(["core"]),
      interactive: true,
      nodeControls: true,
    });
    expect(folded.entityView?.svg).toBe(grouped.entityView?.svg);
  });
});

describe("the findings of entityView (#4533)", () => {
  it("has the project's findings and its own, and none of the usecase view", async () => {
    const files = {
      "index.krs": `import "./missing.krs"
system S {
  service A {
    domain D {
      usecase U1 { U1 -> U2 "a"  U1 -> U2 "b" }
      usecase U2 {}
      entity E1 { E1 -> E2 "c"  E1 -> E2 "d" }
      entity E2 {}
    }
  }
}`,
    };
    const { entityView, diagnostics } = await compileFiles(files, { viewPath: ["S", "A", "D"] });
    const targets = (list: readonly { code: string; params?: unknown }[]) =>
      list
        .filter((d) => d.code === "ambiguous-edge-base")
        .map((d) => (d.params as { toId: string }).toId);
    expect(targets(diagnostics)).toEqual(["U2", "U2"]);
    expect(targets(entityView!.diagnostics)).toEqual(["E2", "E2"]);
    const errors = (list: readonly { code: string; severity: string }[]) =>
      codes(list.filter((d) => d.severity === "error") as { code: string }[]);
    expect(errors(diagnostics)).toHaveLength(1);
    expect(errors(entityView!.diagnostics)).toEqual(errors(diagnostics));
  });
});
