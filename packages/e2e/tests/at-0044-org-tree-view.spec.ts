import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootMemoryApp } from "../fixtures/boot.js";
import { replaceEditorContent } from "../fixtures/editor.js";
import { openViewTab } from "../fixtures/tabs.js";
import { orgTreeViewToggle, toggleOrgTreeView } from "../fixtures/org.js";
import { clickAndDownload, readDownloadText } from "../fixtures/download.js";

/**
 * AT-0044: Org Tree View.
 *
 * Covers the deterministic DOM-observable parts of the AT:
 *  - Tree View toggle visibility per tab
 *  - Tree View renders top-level teams as roots (org block label suppressed)
 *  - Sub-teams render as children
 *  - Click-to-expand/collapse members (single and multiple teams)
 *  - Breadcrumb hidden while Tree View is active
 *  - SVG export in tree mode uses `-tree.svg` filename and embeds all members
 *  - Multiple organization blocks stack their top-level teams as roots
 *
 * Out of scope (handled by AI visual review):
 *  - Bezier connector geometry and spacing
 *  - Precise card positioning
 */

const ORG_KRS = `organization Acme {
  team Engineering {
    team Backend {
      member alice { label "Alice" }
      member bob   { label "Bob" }
    }
    team Frontend {
      member carol { label "Carol" }
    }
  }
  team Product {
    member dave { label "Dave" }
  }
}
`;

const TWO_ORGS_KRS = `organization Acme {
  team Engineering {
    member alice { label "Alice" }
  }
}

organization Globex {
  team Operations {
    member eve { label "Eve" }
  }
}
`;

async function openOrgTab(page: Page) {
  await page.getByRole("tab", { name: /Org/ }).click();
}

test.describe("AT-0044 Org Tree View", () => {
  test("Tree View toggle appears on Org tab only (Case 1)", async ({ page, opfs }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);

    // ORG_KRS has no system block, so the org auto-switch (`useAutoSwitchView`, #817) fires and
    // lands the user on the Org tab automatically. Explicitly navigate back
    // to System to verify the toggle is not rendered there.
    await openViewTab(page, "System");
    await expect(orgTreeViewToggle(page)).toHaveCount(0);

    await openOrgTab(page);
    await expect(orgTreeViewToggle(page)).toBeVisible();
  });

  test("Activating Tree View renders top-level teams as roots and hides breadcrumb (Cases 2 & 3)", async ({
    page,
    opfs,
  }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);
    await openOrgTab(page);

    const breadcrumb = page.locator(".breadcrumb");
    await expect(breadcrumb).toBeVisible();

    await toggleOrgTreeView(page);

    // Button becomes pressed (shadcn Button migration: aria-pressed, not a class)
    await expect(orgTreeViewToggle(page)).toHaveAttribute("aria-pressed", "true");

    // Breadcrumb bar is hidden
    await expect(breadcrumb).toHaveCount(0);

    // Top-level teams appear as roots; organization block label ("Acme") is NOT shown
    const treePane = page.locator(".preview-pane--org-tree");
    await expect(treePane.locator('[data-team-id="Engineering"]')).toBeVisible();
    await expect(treePane.locator('[data-team-id="Product"]')).toBeVisible();
    await expect(treePane.locator('[data-team-id="Acme"]')).toHaveCount(0);

    // Team cards show member-count indicator in collapsed state
    await expect(treePane.getByText("1 member ▾").first()).toBeVisible();
  });

  test("Sub-teams render to the right of their parent (Case 4, DOM only)", async ({
    page,
    opfs,
  }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);
    await openOrgTab(page);
    await toggleOrgTreeView(page);

    const treePane = page.locator(".preview-pane--org-tree");
    await expect(treePane.locator('[data-team-id="Backend"]')).toBeVisible();
    await expect(treePane.locator('[data-team-id="Frontend"]')).toBeVisible();
  });

  test("Click to expand members; click again to collapse (Cases 5 & 7)", async ({ page, opfs }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);
    await openOrgTab(page);
    await toggleOrgTreeView(page);

    const treePane = page.locator(".preview-pane--org-tree");

    // Initially no member leaf nodes for Backend's children
    await expect(treePane.locator('[data-node-id="alice"]')).toHaveCount(0);
    await expect(treePane.locator('[data-node-id="bob"]')).toHaveCount(0);

    await treePane.locator('[data-team-id="Backend"]').click();

    await expect(treePane.locator('[data-node-id="alice"]')).toBeVisible();
    await expect(treePane.locator('[data-node-id="bob"]')).toBeVisible();

    // Indicator flipped to expanded state — the "2 members ▴" label appears
    await expect(treePane.getByText("2 members ▴")).toBeVisible();

    // Collapse
    await treePane.locator('[data-team-id="Backend"]').click();
    await expect(treePane.locator('[data-node-id="alice"]')).toHaveCount(0);
    await expect(treePane.locator('[data-node-id="bob"]')).toHaveCount(0);
    await expect(treePane.getByText("2 members ▾")).toBeVisible();
  });

  test("Multiple teams can be expanded simultaneously (Case 6)", async ({ page, opfs }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);
    await openOrgTab(page);
    await toggleOrgTreeView(page);

    const treePane = page.locator(".preview-pane--org-tree");
    await treePane.locator('[data-team-id="Backend"]').click();
    await treePane.locator('[data-team-id="Frontend"]').click();

    await expect(treePane.locator('[data-node-id="alice"]')).toBeVisible();
    await expect(treePane.locator('[data-node-id="bob"]')).toBeVisible();
    await expect(treePane.locator('[data-node-id="carol"]')).toBeVisible();
  });

  test("Deactivating Tree View restores breadcrumb bar (Case 8)", async ({ page, opfs }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);
    await openOrgTab(page);
    await toggleOrgTreeView(page);

    await expect(page.locator(".breadcrumb")).toHaveCount(0);
    await expect(page.locator(".preview-pane--org-tree")).toBeVisible();

    await toggleOrgTreeView(page);

    await expect(page.locator(".breadcrumb")).toBeVisible();
    await expect(page.locator(".preview-pane--org-tree")).toHaveCount(0);
  });

  test("Export SVG in Tree View produces `-tree.svg` with all members embedded (Case 9)", async ({
    page,
    opfs,
  }) => {
    await bootMemoryApp(page, opfs, ORG_KRS);
    await openOrgTab(page);
    // Wait for the new ORG_KRS content to be reflected in the rendered SVG
    // before exporting — otherwise the export can capture the seed's org
    // SVG. `Engineering` is a top-level team unique to ORG_KRS, so its
    // presence proves the seed has been replaced. (Members like `dave` are
    // not visible until the team is expanded, so we cannot wait on them.)
    await expect(page.locator("svg").first()).toContainText("Engineering");
    await toggleOrgTreeView(page);

    const download = await clickAndDownload(page.getByRole("button", { name: "Export SVG" }));

    expect(download.suggestedFilename()).toMatch(/-tree\.svg$/);

    const content = await readDownloadText(download);

    expect(content).toContain("<svg");
    expect(content).toContain("</svg>");
    // All members are embedded regardless of the app's expand state
    for (const memberId of ["alice", "bob", "carol", "dave"]) {
      expect(content).toContain(`data-node-id="${memberId}"`);
    }
  });

  test("Multiple organizations — top-level teams from each org appear as roots (Case 10)", async ({
    page,
    opfs,
  }) => {
    await bootMemoryApp(page, opfs, TWO_ORGS_KRS);
    await openOrgTab(page);
    await toggleOrgTreeView(page);

    const treePane = page.locator(".preview-pane--org-tree");
    await expect(treePane.locator('[data-team-id="Engineering"]')).toBeVisible();
    await expect(treePane.locator('[data-team-id="Operations"]')).toBeVisible();
    await expect(treePane.locator('[data-team-id="Acme"]')).toHaveCount(0);
    await expect(treePane.locator('[data-team-id="Globex"]')).toHaveCount(0);
  });

  // The org diagram draws only the open level, so this edit leaves it as it was (#4322).
  test("Editing a nested team's label updates the open tree (Case 11)", async ({ page, opfs }) => {
    const labeled = (label: string) =>
      `organization A { team T { team U { label "${label}" member y {} } } }\n`;
    await bootMemoryApp(page, opfs, labeled("Before"));
    await openOrgTab(page);
    await toggleOrgTreeView(page);

    const nested = page.locator('.preview-pane--org-tree [data-team-id="U"]');
    await expect(nested).toContainText("Before");

    for (const label of ["After", "Before"]) {
      await replaceEditorContent(page, labeled(label));
      await expect(nested).toContainText(label);
    }
  });
});
