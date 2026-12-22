// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import { useBreadcrumbs } from "./useBreadcrumbs.js";
import { Parser } from "@karasu-tools/core";
import type { SystemNode, OrganizationBlock, TeamNode } from "@karasu-tools/core";
import { compile } from "@karasu-tools/core";

afterEach(cleanup);

function makeLoc() {
  return { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 1, offset: 0 } };
}

function makeSystem(id: string, label: string, children: SystemNode["children"] = []): SystemNode {
  return {
    kind: "system",
    id,
    label,
    children,
    annotations: [],
    tags: [],
    loc: makeLoc(),
  } as unknown as SystemNode;
}

function makeTeam(id: string, label: string, children: TeamNode["children"] = []): TeamNode {
  return {
    kind: "team",
    id,
    label,
    children,
    annotations: [],
    tags: [],
    loc: makeLoc(),
  } as unknown as TeamNode;
}

describe("useBreadcrumbs", () => {
  describe("system breadcrumbs", () => {
    it("returns a single non-clickable item at root", () => {
      const system = makeSystem("Web", "Web");
      const { result } = renderHook(() =>
        useBreadcrumbs({
          resolvedSystems: [system],
          organizations: [],
          viewPath: [],
        }),
      );
      expect(result.current.breadcrumbItems).toEqual([{ id: "Web", label: "Web" }]);
    });

    it("builds clickable items with explicit navigatePath when drilled in", () => {
      const child = makeSystem("Inner", "Inner");
      const system = makeSystem("Web", "Web", [child]);
      const { result } = renderHook(() =>
        useBreadcrumbs({
          resolvedSystems: [system],
          organizations: [],
          viewPath: ["Web", "Inner"],
        }),
      );
      expect(result.current.breadcrumbItems).toEqual([
        { id: "Web", label: "Web", navigatePath: [] },
        { id: "Inner", label: "Inner", navigatePath: ["Web", "Inner"] },
      ]);
    });

    it("returns [] when no systems", () => {
      const { result } = renderHook(() =>
        useBreadcrumbs({
          resolvedSystems: [],
          organizations: [],
          viewPath: [],
        }),
      );
      expect(result.current.breadcrumbItems).toEqual([]);
    });
  });

  describe("a top-level node sharing its id with a system's child (#3113)", () => {
    // `compile` wraps the top-level `Api` in the "Unassigned" pseudo-system,
    // as the app's `resolvedSystems` does.
    const compiled = compile(
      `system Shop {
        service Api { domain Orders { usecase Place {} } }
      }
      service Api { domain Parked { usecase P {} } }`,
      { diagramType: "system" },
    );
    if (compiled.diagramType !== "system") throw new Error("expected the system view");
    const { systems } = compiled;
    const crumbs = (viewPath: string[]) =>
      renderHook(() =>
        useBreadcrumbs({
          resolvedSystems: systems,
          organizations: [],
          viewPath,
        }),
      ).result.current.breadcrumbItems;

    it("labels a permalink path with no system segment under Unassigned", () => {
      expect(crumbs(["Api", "Parked"])).toEqual([
        { id: "__unassigned__", label: "Unassigned", navigatePath: [] },
        { id: "Api", label: "Api", navigatePath: ["Api"] },
        { id: "Parked", label: "Parked", navigatePath: ["Api", "Parked"] },
      ]);
    });

    it("labels the same node alike whichever path form reached it", () => {
      const labels = (viewPath: string[]) => crumbs(viewPath).map((item) => item.label);
      expect(labels(["Api"])).toEqual(["Unassigned", "Api"]);
      expect(labels(["__unassigned__", "Api", "Parked"])).toEqual(labels(["Api", "Parked"]));
    });

    it("leaves a system's path unchanged", () => {
      expect(crumbs(["Shop", "Api"])).toEqual([
        { id: "Shop", label: "Shop", navigatePath: [] },
        { id: "Api", label: "Api", navigatePath: ["Shop", "Api"] },
      ]);
    });

    it("shows the live part of a path the model has outgrown", () => {
      expect(crumbs(["Shop", "Api", "Gone"]).map((item) => item.id)).toEqual(["Shop", "Api"]);
      expect(crumbs(["Gone"]).map((item) => item.id)).toEqual(["Shop"]);
    });
  });

  describe("org breadcrumbs", () => {
    it("returns org root + drilled teams", () => {
      const team = makeTeam("platform", "Platform");
      const org = {
        id: "Co",
        label: "Co",
        teams: [team],
        annotations: [],
        tags: [],
        loc: makeLoc(),
      } as unknown as OrganizationBlock;
      const { result } = renderHook(() =>
        useBreadcrumbs({
          resolvedSystems: [],
          organizations: [org],
          viewPath: ["platform"],
        }),
      );
      expect(result.current.orgBreadcrumbItems).toEqual([
        { id: "__org__", label: "Co", navigatePath: [] },
        { id: "platform", label: "Platform", navigatePath: ["Co", "platform"] },
      ]);
    });

    // Two organizations each have a team `T` (#4149).
    it("names the drilled team's own organization", () => {
      const { organizations } = Parser.parse(
        `organization A { team T {} }
         organization B { label "Beta" team T { label "Second" team U {} } team B {} }`,
      ).value;
      const items = (viewPath: string[]) =>
        renderHook(() => useBreadcrumbs({ resolvedSystems: [], organizations, viewPath })).result
          .current.orgBreadcrumbItems;
      const drilled = [
        { id: "__org__", label: "Beta", navigatePath: [] },
        { id: "T", label: "Second", navigatePath: ["B", "T"] },
        { id: "U", label: "U", navigatePath: ["B", "T", "U"] },
      ];
      expect(items(["B", "T", "U"])).toEqual(drilled);
      // A path the model has outgrown shows the part that still resolves.
      expect(items(["B", "T", "Gone"])).toEqual(drilled.slice(0, 2));
      const root = [{ id: "__org__", label: "A", navigatePath: [] }];
      expect(items([])).toEqual(root);
      // `B` is the organization here, not the team that shares its id.
      expect(items(["B", "Gone"])).toEqual(root);
    });
  });
});
