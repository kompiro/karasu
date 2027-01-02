// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, act, cleanup, waitFor } from "@testing-library/react";
import { useOrgView } from "./useOrgView.js";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import * as core from "@karasu-tools/core";

afterEach(cleanup);

const ENTRY_PATH = "/test/index.krs";

// Source with org structure that renders visible team nodes
const ORG_SOURCE_A = `organization OrgA {
  team TeamA {
    label "Alpha"
  }
  team TeamB {
    label "Beta"
  }
}`;
// Structurally different: three teams instead of two produces different SVG
const ORG_SOURCE_B = `organization OrgB {
  team TeamC {
    label "Gamma"
  }
  team TeamD {
    label "Delta"
  }
  team TeamE {
    label "Epsilon"
  }
}`;
const INVALID_SOURCE = "!!! invalid krs !!!";
// Valid org structure with a team syntax error (label without value inside team block)
const TEAM_ERROR_SOURCE = `organization OrgA {
  team TeamA {
    label
  }
  team TeamB {
    label "Beta"
  }
}`;

async function makeFs(initialContent: string): Promise<InMemoryFileSystemProvider> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(ENTRY_PATH, initialContent);
  return fs;
}

describe("useOrgView", () => {
  it("renders org SVG from filesystem", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));

    await waitFor(() => expect(result.current.orgSvg).toBeTruthy(), { timeout: 1000 });
    expect(result.current.orgSvg).toContain("TeamA");
  });

  it("updates SVG when recompile is triggered after file change", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));

    await waitFor(() => expect(result.current.orgSvg).toBeTruthy(), { timeout: 1000 });
    const initialSvg = result.current.orgSvg;

    await act(async () => {
      await fs.writeFile(ENTRY_PATH, ORG_SOURCE_B);
      result.current.recompile();
    });

    await waitFor(() => expect(result.current.orgSvg).not.toBe(initialSvg), { timeout: 1000 });
  });

  it("accepts displayMode: icon and produces SVG without errors", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, [], "icon"));

    await waitFor(() => expect(result.current.orgSvg).toBeTruthy(), { timeout: 1000 });
    expect(result.current.orgDiagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
  });

  it("clears diagnostics when team syntax error is fixed and SVG reverts to same last-valid content", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));

    await waitFor(() => expect(result.current.orgSvg).toBeTruthy(), { timeout: 1000 });
    expect(result.current.orgDiagnostics.some((d) => d.severity === "error")).toBe(false);

    // Introduce a team-specific syntax error (label without value inside team block)
    await act(async () => {
      await fs.writeFile(ENTRY_PATH, TEAM_ERROR_SOURCE);
      result.current.recompile();
    });
    await waitFor(
      () => expect(result.current.orgDiagnostics.some((d) => d.severity === "error")).toBe(true),
      { timeout: 1000 },
    );

    // Fix the error by reverting to the exact same source — SVG will be identical to lastValidSvg
    await act(async () => {
      await fs.writeFile(ENTRY_PATH, ORG_SOURCE_A);
      result.current.recompile();
    });
    await waitFor(
      () => expect(result.current.orgDiagnostics.some((d) => d.severity === "error")).toBe(false),
      { timeout: 1000 },
    );
    expect(result.current.orgSvg).toContain("TeamA");
  });

  it("clears diagnostics when compile exception is resolved", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));

    await waitFor(() => expect(result.current.orgSvg).toBeTruthy(), { timeout: 1000 });

    // Simulate a compile-time exception (e.g. renderer crash) via the .catch() path
    const spy = vi.spyOn(core, "compileProject").mockRejectedValueOnce(new Error("render crash"));
    await act(async () => {
      result.current.recompile();
    });
    await waitFor(
      () => expect(result.current.orgDiagnostics.some((d) => d.severity === "error")).toBe(true),
      { timeout: 1000 },
    );
    spy.mockRestore();

    // Fix: next compile succeeds — diagnostics must clear even though SVG is identical to lastValidSvg
    await act(async () => {
      result.current.recompile();
    });
    await waitFor(
      () => expect(result.current.orgDiagnostics.some((d) => d.severity === "error")).toBe(false),
      { timeout: 1000 },
    );
    expect(result.current.orgSvg).toContain("TeamA");
  });

  it("retains previous valid orgSvg when updated source has errors", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));

    await waitFor(() => expect(result.current.orgSvg).toBeTruthy(), { timeout: 1000 });
    const validSvg = result.current.orgSvg;

    await act(async () => {
      await fs.writeFile(ENTRY_PATH, INVALID_SOURCE);
      result.current.recompile();
    });

    await waitFor(
      () => expect(result.current.orgDiagnostics.some((d) => d.severity === "error")).toBe(true),
      { timeout: 1000 },
    );
    expect(result.current.orgSvg).toBe(validSvg);
  });
});

// #3598: a deep link's restoration waits for the path index of the entry now
// open, and goes ahead without it once that entry's compile has failed.
// #4138: the path index and the ids an anchor can name come off the org
// compile, and an edit outside the org view changes them without changing
// its SVG. They must still be published.
describe("useOrgView path index and anchor ids", () => {
  it("publishes a new service or usecase that leaves the org SVG as it was", async () => {
    const fs = await makeFs(`${ORG_SOURCE_A}\nsystem S { service order_svc {} }`);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));
    await waitFor(() => expect(result.current.anchorIds.system).toContain("order_svc"), {
      timeout: 1000,
    });
    const svg = result.current.orgSvg;

    await act(async () => {
      await fs.writeFile(
        ENTRY_PATH,
        `${ORG_SOURCE_A}\nsystem S { service order_svc {} service Shop { domain D { usecase "order/svc" {} } } }`,
      );
      result.current.recompile();
    });

    await waitFor(() => expect(result.current.anchorIds.system).toContain("order/svc"), {
      timeout: 1000,
    });
    expect(result.current.nodePathIndex.get("Shop")).toEqual(["S", "Shop"]);
    expect(result.current.orgSvg).toBe(svg);
  });
});

describe("useOrgView entry tracking (#3598)", () => {
  const OTHER = "/test/other.krs";

  it("reports the new entry even when it draws the same org view as the previous one", async () => {
    const fs = await makeFs("system S {\n  service A {}\n}\n");
    await fs.writeFile(OTHER, "system S {\n  service B {}\n}\n");
    const { result, rerender } = renderHook(({ entry }) => useOrgView(entry, fs, []), {
      initialProps: { entry: ENTRY_PATH },
    });
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });

    rerender({ entry: OTHER });
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(OTHER), { timeout: 1000 });
    expect(result.current.settledEntryPath).toBe(OTHER);
    expect([...result.current.nodePathIndex.keys()]).toContain("B");
  });

  it("settles an entry with errors while keeping the previous entry's index", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    await fs.writeFile(OTHER, TEAM_ERROR_SOURCE);
    const { result, rerender } = renderHook(({ entry }) => useOrgView(entry, fs, []), {
      initialProps: { entry: ENTRY_PATH },
    });
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });

    rerender({ entry: OTHER });
    await waitFor(() => expect(result.current.settledEntryPath).toBe(OTHER), { timeout: 1000 });
    expect(result.current.compiledEntryPath).toBe(ENTRY_PATH);
  });

  it("does not list the previous entry's warnings for an entry with errors", async () => {
    const fs = await makeFs("service Standalone {}\n");
    await fs.writeFile(OTHER, TEAM_ERROR_SOURCE);
    const { result, rerender } = renderHook(({ entry }) => useOrgView(entry, fs, []), {
      initialProps: { entry: ENTRY_PATH },
    });
    const kinds = () => result.current.orgWarnings.map((w) => w.kind);
    await waitFor(() => expect(kinds()).toContain("unassigned-service"), { timeout: 1000 });

    rerender({ entry: OTHER });
    await waitFor(() => expect(result.current.settledEntryPath).toBe(OTHER), { timeout: 1000 });
    expect(kinds()).not.toContain("unassigned-service");
  });
});

describe("useOrgView team dependencies stay lazy", () => {
  it("does not derive team dependencies on a compile while the mode is closed", async () => {
    const fs = await makeFs(ORG_SOURCE_A);
    const original = core.compileProject;
    let reads = 0;
    const spy = vi.spyOn(core, "compileProject").mockImplementation(async (...args) => {
      const result = await original(...args);
      // Count reads of the lazy accessor the org result carries.
      const descriptor = Object.getOwnPropertyDescriptor(result, "teamDependencies");
      if (descriptor?.get) {
        const get = descriptor.get;
        Object.defineProperty(result, "teamDependencies", {
          get: () => {
            reads++;
            return get();
          },
          enumerable: true,
          configurable: true,
        });
      }
      return result;
    });
    const { result, rerender } = renderHook(
      ({ open }) => useOrgView(ENTRY_PATH, fs, [], undefined, null, null, undefined, open),
      {
        initialProps: { open: false },
      },
    );

    await waitFor(() => expect(result.current.orgSvg).toContain("TeamA"), { timeout: 1000 });
    expect(result.current.teamDependencySvg).toBe("");
    expect(reads).toBe(0);

    rerender({ open: true });
    await waitFor(() => expect(result.current.teamDependencySvg).not.toBe(""));
    expect(reads).toBeGreaterThan(0);
    spy.mockRestore();
  });
});

describe("useOrgView path indexes follow an edit the org view does not show (#4189)", () => {
  it("publishes a new usecase's anchor path and a new domain's index entry", async () => {
    const fs = await makeFs("system S {\n  service A {}\n}\n");
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });
    const svgBefore = result.current.orgSvg;

    await fs.writeFile(
      ENTRY_PATH,
      "system S {\n  database DB { table T {} }\n  service A {\n    domain D {\n      usecase U { resource DB.T }\n    }\n  }\n}\n",
    );
    act(() => result.current.recompile());

    await waitFor(() => expect(result.current.systemAnchorPaths.get("U")).toBeDefined(), {
      timeout: 1000,
    });
    expect(result.current.systemAnchorPaths.get("U")).toEqual(["S", "A", "D", "U"]);
    expect(result.current.nodePathIndex.get("D")).toEqual(["S", "A", "D"]);
    // The edit leaves the org view as it was: the indexes are what changed.
    expect(result.current.orgSvg).toBe(svgBefore);
  });
});

/** The rendered dependency edge from T1 to T2, whichever order the attributes come in. */
const EDGE_T1_T2 = /data-team-from="T1"[^>]*data-team-to="T2"/;

describe("useOrgView team dependencies follow an edge edit", () => {
  const OWNED = (edge: string) => `organization O {
  team T1 { owns S.A }
  team T2 { owns S.B }
}
system S {
  service A {}
  service B {}
${edge}}
`;

  it("redraws the open dependency graph when an edge between owned services is added", async () => {
    const fs = await makeFs(OWNED(""));
    const { result } = renderHook(() =>
      useOrgView(ENTRY_PATH, fs, [], undefined, null, null, undefined, true),
    );
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });
    await waitFor(() => expect(result.current.teamDependencySvg).toContain("T1"));
    expect(result.current.teamDependencySvg).not.toMatch(EDGE_T1_T2);

    await fs.writeFile(ENTRY_PATH, OWNED("  A -> B\n"));
    act(() => result.current.recompile());

    await waitFor(() => expect(result.current.teamDependencySvg).toMatch(EDGE_T1_T2), {
      timeout: 1000,
    });
  });

  it("shows edges added while the mode was closed once it opens", async () => {
    const fs = await makeFs(OWNED(""));
    const { result, rerender } = renderHook(
      ({ open }) => useOrgView(ENTRY_PATH, fs, [], undefined, null, null, undefined, open),
      { initialProps: { open: true } },
    );
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });
    await waitFor(() => expect(result.current.teamDependencySvg).toContain("T1"));
    expect(result.current.teamDependencySvg).not.toMatch(EDGE_T1_T2);

    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 1000)));
    // A compile while the graph is closed publishes once (the report leaves the
    // fingerprint); the edit's compile after it matches, so it does not publish.
    rerender({ open: false });
    act(() => result.current.recompile());
    await settle();
    await fs.writeFile(ENTRY_PATH, OWNED("  A -> B\n"));
    act(() => result.current.recompile());
    await settle();
    rerender({ open: true });

    await waitFor(() => expect(result.current.teamDependencySvg).toMatch(EDGE_T1_T2), {
      timeout: 1000,
    });
  });
});

// Each edit leaves the org diagram and the findings as they were, so only the
// published model can tell the two apart (#4322).
describe("useOrgView publishes what the org diagram does not draw (#4322)", () => {
  const nested = (inner: string) =>
    `organization A { team T { team U { ${inner} member y {} } } }\n`;

  it.each([
    ["a nested team's label", nested('label "Before"'), nested('label "After"')],
    ["a nested team's description", nested(""), nested('description "Runs it"')],
    [
      "a nested member's description",
      nested("member z {}"),
      nested('member z { description "Runs it" }'),
    ],
  ])("publishes %s when it changes and when it changes back", async (_name, before, after) => {
    const freshModel = async (source: string) => {
      const freshFs = await makeFs(source);
      const { result, unmount } = renderHook(() => useOrgView(ENTRY_PATH, freshFs, []));
      await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
        timeout: 1000,
      });
      const { organizations, orgTreeExportSvg } = result.current;
      unmount();
      return { organizations, orgTreeExportSvg };
    };
    const fs = await makeFs(before);
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });
    const drawn = result.current.orgSvg;
    for (const source of [after, before]) {
      const expected = await freshModel(source);
      expect(result.current.organizations).not.toEqual(expected.organizations);
      await act(async () => {
        await fs.writeFile(ENTRY_PATH, source);
        result.current.recompile();
      });
      await waitFor(() => expect(result.current.organizations).toEqual(expected.organizations), {
        timeout: 1000,
      });
      expect(result.current.orgTreeExportSvg).toBe(expected.orgTreeExportSvg);
      expect(result.current.orgSvg).toBe(drawn);
    }
  });

  it("redraws the tree when a stylesheet edit recolors only a nested team", async () => {
    const style = (color: string) => `#U { background-color: ${color}; }\n`;
    const fs = await makeFs(`@import "index.krs.style"\n${nested("")}`);
    await fs.writeFile("/test/index.krs.style", style("#112233"));
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));
    await waitFor(() => expect(result.current.orgTreeExportSvg).toContain("#112233"), {
      timeout: 1000,
    });
    const drawn = result.current.orgSvg;

    await act(async () => {
      await fs.writeFile("/test/index.krs.style", style("#445566"));
      result.current.recompile();
    });

    await waitFor(() => expect(result.current.orgTreeExportSvg).toContain("#445566"), {
      timeout: 1000,
    });
    expect(result.current.orgSvg).toBe(drawn);
  });

  it("keeps the published model when an edit only moves it down a line", async () => {
    const fs = await makeFs(nested(""));
    const { result } = renderHook(() => useOrgView(ENTRY_PATH, fs, []));
    await waitFor(() => expect(result.current.compiledEntryPath).toBe(ENTRY_PATH), {
      timeout: 1000,
    });
    const { organizations } = result.current;
    const compiled = vi.spyOn(core, "compileProject");
    await act(async () => {
      await fs.writeFile(ENTRY_PATH, `\n${nested("")}`);
      result.current.recompile();
    });
    await waitFor(() => expect(compiled).toHaveBeenCalled(), { timeout: 1000 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    compiled.mockRestore();
    expect(result.current.organizations).toBe(organizations);
  });
});
