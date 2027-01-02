// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { InMemoryFileSystemProvider, type SystemNode } from "@karasu-tools/core";
import * as core from "@karasu-tools/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHasEntityView, useIsEntityViewDrawn } from "./useEntityView.js";
import { useSystemView } from "./useSystemView.js";

vi.mock("@karasu-tools/core", async (importOriginal) => {
  const actual = await importOriginal<typeof core>();
  return { ...actual, compileProject: vi.fn<typeof core.compileProject>(actual.compileProject) };
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ENTRY = "/p/index.krs";
const BEFORE = "/p/before.krs";
const SALES = ["Shop", "Orders", "Sales"];

/** A model whose usecase view alone has an `ambiguous-edge-base` warning. */
const shop = (entities: string, more = "") => `system Shop {
  service Orders {
    domain Sales {
      usecase Place { Place -> Ship "a"  Place -> Ship "b" }
      usecase Ship {}
      ${entities}
    }
    domain Empty { usecase Nothing {} }
  }
}
${more}`;
const ONE = shop("entity Order {}");
const TWO = shop("entity Order {}\n entity Invoice {}");
const MISSING = 'import "./missing.krs"\n';

const settle = () => act(() => vi.advanceTimersByTimeAsync(300));
const codes = (view: { diagnostics: readonly { code: string }[] } | undefined) =>
  view?.diagnostics.map((d) => d.code);

interface Props {
  path: string[];
  before?: string | null;
}

async function open(files: Record<string, string>, initial: Props) {
  const fs = new InMemoryFileSystemProvider();
  for (const [path, text] of Object.entries(files)) await fs.writeFile(path, text);
  const hook = renderHook(
    ({ path, before = null }: Props) =>
      useSystemView(ENTRY, fs, path, "shape", before, before ? fs : null),
    { initialProps: initial },
  );
  await settle();
  const edit = async (text: string, path = ENTRY) => {
    await fs.writeFile(path, text);
    act(() => hook.result.current.recompile());
    await settle();
  };
  return { ...hook, edit };
}

describe("the entity view of useSystemView (#4533)", () => {
  it("draws a domain of an imported file", async () => {
    const files = {
      [ENTRY]: 'import "./crm.krs"\nsystem Shop { service Web { domain Local {} } }',
      "/p/crm.krs": "system Shop { service Crm { domain Customers { entity Customer {} } } }",
    };
    const { result } = await open(files, { path: ["Shop", "Crm", "Customers"] });
    expect(result.current.entityView?.svg).toContain('data-node-id="Customer"');
  });

  it("follows the Group-by axis and the facets picked", async () => {
    const more = 'boundary core { label "Core" contains Order }\nfacet pii { label "Personal" }';
    const source = shop("entity Order { facets pii }", more);
    const { result } = await open({ [ENTRY]: source }, { path: SALES });
    expect(result.current.entityView?.svg).not.toContain('data-group="true"');
    act(() => result.current.setGroupBy("boundary"));
    await settle();
    expect(result.current.entityView?.svg).toContain('data-container-id="__group_core__"');
    act(() => result.current.toggleFacet("pii"));
    await settle();
    expect(result.current.entityView?.svg).toContain('data-facet-ring="pii"');
  });

  it("publishes an edit that changes the entity view alone", async () => {
    const { result, edit } = await open({ [ENTRY]: ONE }, { path: SALES });
    const before = result.current;
    await edit(TWO);
    expect(result.current.svg).toBe(before.svg);
    expect(result.current.entityView?.svg).toContain('data-node-id="Invoice"');

    // What a panel reads, with the drawing the same (#1032).
    await edit(shop('entity Order {}\n entity Invoice { link "https://example.com/a" }'));
    const byPath = () =>
      result.current.entityView?.nodeMetadataByPath.get("Shop.Orders.Sales.Invoice")?.links[0].url;
    expect(byPath()).toBe("https://example.com/a");
    await edit(shop('entity Order {}\n entity Invoice { link "https://example.com/b" }'));
    expect(byPath()).toBe("https://example.com/b");
  });

  it("stays with the drawing of the level before until the next one compiles", async () => {
    const { result, rerender } = await open({ [ENTRY]: ONE }, { path: SALES });
    rerender({ path: ["Shop", "Orders"] });
    expect(result.current.svgViewPath).toEqual(SALES);
    expect(result.current.entityView).toBeDefined();
    await settle();
    expect(result.current.svgViewPath).toEqual(["Shop", "Orders"]);
    expect(result.current.entityView).toBeUndefined();
  });

  describe("with an error in the project", () => {
    it("keeps the last drawing, under its own findings of now", async () => {
      const { result, edit } = await open({ [ENTRY]: ONE }, { path: SALES });
      const drawn = result.current.entityView;
      expect(codes(result.current)).toContain("ambiguous-edge-base");
      await edit(MISSING + TWO);
      expect(result.current.entityView?.svg).toBe(drawn?.svg);
      expect(codes(result.current.entityView)).toEqual(["file-not-found"]);

      await edit(TWO);
      expect(result.current.entityView?.svg).toContain('data-node-id="Invoice"');
      expect(codes(result.current.entityView)).toEqual([]);
    });

    it("does the same for a syntax error", async () => {
      const { result, edit } = await open({ [ENTRY]: ONE }, { path: SALES });
      const drawn = result.current.entityView;
      await edit(shop("entity Order {}\n entity Invoice {}\n entity {"));
      expect(result.current.entityView?.svg).toBe(drawn?.svg);
      const errors = result.current.entityView?.diagnostics.filter((d) => d.severity === "error");
      expect(errors).not.toEqual([]);
    });

    it("keeps it also when the error takes the entities out of the model", async () => {
      const { result, edit } = await open({ [ENTRY]: ONE }, { path: SALES });
      const drawn = result.current.entityView;
      await edit(`${MISSING}system Shop { service Orders {} }`);
      expect(result.current.entityView?.svg).toBe(drawn?.svg);
      expect(codes(result.current.entityView)).toEqual(codes(result.current));
      expect(codes(result.current)).toContain("file-not-found");
    });

    it("leaves a level empty that it has not drawn, and finds the other again", async () => {
      const source = (error: string) =>
        `${error}system S { service A { domain D { entity One {} } domain E { entity Two {} } } }`;
      const { result, rerender, edit } = await open(
        { [ENTRY]: source("") },
        { path: ["S", "A", "D"] },
      );
      const drawn = result.current.entityView;
      await edit(source(MISSING));
      rerender({ path: ["S", "A", "E"] });
      await settle();
      expect(result.current.entityView?.svg).toBe("");
      expect(codes(result.current.entityView)).toEqual(["file-not-found"]);
      rerender({ path: ["S", "A", "D"] });
      await settle();
      expect(result.current.entityView?.svg).toBe(drawn?.svg);
    });

    it("has none for a domain whose last drawing had no entities", async () => {
      const { result, edit } = await open({ [ENTRY]: shop("") }, { path: SALES });
      await edit(MISSING + ONE);
      expect(result.current.entityView).toBeUndefined();
      expect(result.current.svg).not.toBe("");
    });

    it("lists the failure over the drawing when the project cannot be compiled at all", async () => {
      const { result, edit } = await open({ [ENTRY]: ONE }, { path: SALES });
      const drawn = result.current.entityView;
      vi.mocked(core.compileProject).mockRejectedValueOnce(new Error("no"));
      await edit(ONE);
      expect(result.current.entityView?.svg).toBe(drawn?.svg);
      expect(codes(result.current.entityView)).toEqual(["app-project-compile-error"]);
      await edit(ONE);
      expect(codes(result.current.entityView)).toEqual([]);
    });
  });

  describe("in a compare", () => {
    it("draws the after side, without the marks of the compare", async () => {
      const files = { [ENTRY]: TWO, [BEFORE]: ONE };
      const { result, rerender } = await open(files, { path: SALES });
      const alone = result.current.entityView?.svg;
      rerender({ path: SALES, before: BEFORE });
      await settle();
      expect(result.current.nodeDiff).toBeDefined();
      expect(result.current.entityView?.svg).toBe(alone);
    });

    it("is not held back by an error of the before side, and remembers what it drew", async () => {
      const files = { [ENTRY]: ONE, [BEFORE]: `${MISSING}${ONE}` };
      const { result, edit } = await open(files, { path: SALES, before: BEFORE });
      expect(codes(result.current)).toContain("file-not-found");
      await edit(TWO);
      const drawn = result.current.entityView;
      expect(drawn?.svg).toContain('data-node-id="Invoice"');
      await edit(MISSING + ONE);
      expect(result.current.entityView?.svg).toBe(drawn?.svg);
    });
  });
});

describe("useHasEntityView (#4533)", () => {
  const modelOf = (source: string): SystemNode[] => {
    const result = core.compile(source);
    if (result.diagramType !== "system") throw new Error("expected the system result");
    return result.systems;
  };
  const view = { svg: "", diagnostics: [], nodeMetadata: new Map(), nodeMetadataByPath: new Map() };
  const has = (...args: Parameters<typeof useHasEntityView>) =>
    renderHook(() => useHasEntityView(...args)).result.current;
  const model = modelOf(`${ONE}\ndomain Alone { entity Solo {} }`);

  it("asks the model about a level that is not drawn yet", () => {
    expect(has(model, SALES, ["Shop"], undefined)).toBe(true);
    expect(has(model, SALES, null, undefined)).toBe(true);
    expect(has(model, ["Alone"], [], undefined)).toBe(true);
    for (const path of [[], ["Shop"], ["Shop", "Orders"], ["Shop", "Orders", "Empty"], ["Gone"]]) {
      expect(has(model, path, ["Other"], undefined)).toBe(false);
    }
  });

  it("does not take the drawing of the level before, or of another file, for this level's", () => {
    const up = ["Shop", "Orders"];
    expect(has(model, up, SALES, view)).toBe(false);
    expect(has([], SALES, null, view)).toBe(false);
  });

  it("holds while the last drawing of this level is shown for a model that lost it", () => {
    expect(has([], SALES, SALES, view)).toBe(true);
  });

  it("does not hold for entities added along with an error, which are not drawn", () => {
    expect(has(model, SALES, SALES, undefined)).toBe(false);
  });
});

describe("useIsEntityViewDrawn (#4533)", () => {
  const D = ["S", "D"];
  const E = ["S", "E"];
  const start = (isOpen: boolean) => {
    const hook = renderHook(
      (p: { isOpen: boolean; viewPath: string[]; svgViewPath?: string[] | null }) =>
        useIsEntityViewDrawn(p.isOpen, p),
      { initialProps: { isOpen, viewPath: D, svgViewPath: D } },
    );
    return (isOpenNow: boolean, viewPath: string[], svgViewPath?: string[] | null) => {
      hook.rerender({ isOpen: isOpenNow, viewPath, svgViewPath: svgViewPath as string[] });
      return hook.result.current;
    };
  };

  it("follows the toggle at once on a level that is drawn", () => {
    const to = start(false);
    expect(to(true, D, D)).toBe(true);
    expect(to(false, D, D)).toBe(false);
    expect(to(true, D, undefined)).toBe(true);
  });

  it.each([true, false])("keeps the pane until the next level is drawn (on: %s)", (on) => {
    const to = start(!on);
    expect(to(on, E, D)).toBe(!on);
    expect(to(on, E, D)).toBe(!on);
    expect(to(on, E, E)).toBe(on);
    // The next move starts from what is on screen now.
    expect(to(!on, D, E)).toBe(on);
    expect(to(!on, D, D)).toBe(!on);
  });

  it("gives way to a press of the toggle while the next level is not drawn", () => {
    const to = start(true);
    expect(to(true, E, D)).toBe(true);
    expect(to(false, E, D)).toBe(false);
  });
});
