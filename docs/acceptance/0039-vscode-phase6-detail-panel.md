# Acceptance Test: VSCode Extension Phase 6 — Detail Panel in SVG Preview (#235)

## Coverage policy

**Partial automation** — TC-01..TC-04, TC-06 are automated in
[`packages/vscode-e2e/tests/webview/at-0039-detail-panel.test.ts`](../../packages/vscode-e2e/tests/webview/at-0039-detail-panel.test.ts)
under the WebView E2E harness
([`docs/adr/1014-vscode-webview-e2e-automated.md`](../adr/1014-vscode-webview-e2e-automated.md)
/ [AT-0071](./0071-vscode-webview-e2e-phase2.md) (TC-01),
[AT-0075](./0075-vscode-webview-e2e-phase3-at-0039-rest.md) (the rest)).

TC-05 (Cmd/Ctrl+Click → editor jump, no panel) is covered by
[AT-0038 TC-03 / TC-04](./0038-vscode-phase4-5-cmd-click-hint.md). TC-09
(toolbar hint text) is covered by AT-0038 TC-01.

TC-07 (clicking a Links link opens the URL in the external browser)
stays manual. From inside the WebView frame we can verify that the
page posts an `openExternal` message to the extension, but cannot
observe `vscode.env.openExternal` actually being called by the host
without test-only seams in production code (see
[ADR-926](../adr/926-vscode-webview-manual-tests.md)
"no extension-host stubs" rule).

The harness job runs on pull requests that touch the extension or core / i18n /
lsp, not on a change to the app alone (path filter, ADR-1742), skips draft PRs, runs on `main` once a week, and is **not** a required check.

Issue #2068 (icon-mapping and section parity with the app's
`NodeDetailPanel`) added three more cases to the same test file: a `store`
deploy unit's detail-panel icon, and a `client` node's Storage
resources/Capabilities sections and a deprecated node's Migration intent
section. These are not separately numbered TCs — see the file's top-of-file
comment for what each covers.

Issue #2074 (webview label i18n) makes the panel's section titles / buttons
locale-driven: the extension host resolves them from the shared
`@karasu-tools/i18n` `nodeDetail.*` keys per `vscode.env.language`, matching
the app. The automated cases above run under the harness's default **en**
display language, so their `Storage resources` / `Capabilities` /
`Migration intent` / `Jump to editor` assertions are the en labels. Japanese
parity is covered by **TC-10 (manual)** below.

## Summary

Verify that the VSCode Webview displays a detail panel when a leaf node is
clicked, showing full node information (Markdown description, links,
properties) and providing a "Jump to editor" button. Parent nodes open their
detail panel via the [ⓘ] info button.

---

## Prerequisites

- The extension is loaded in VSCode Extension Development Host (F5 from `packages/vscode`)
- A `.krs` file with descriptions, links, teams, and a multi-level hierarchy is open:

```krs
system ECommerce {
  service OrderService {
    description """
      Handles **order processing** and payment.

      ## Responsibilities
      - Accept new orders
      - Process payments
    """
    link "Design Wiki" "https://wiki.example.com/order"
    link "API Docs" "https://api.example.com/order"

    domain OrderManagement {}
    domain Inventory {}
  }
  service UserService {
    description """
      User authentication and profile management.
    """
    domain Auth {}
  }
  user Customer {
    role "A customer who purchases products"
  }
  OrderService -> UserService
  Customer -> OrderService
}
organization Corp {
  team orderTeam {
    label "Order Team"
    owns OrderService
  }
  team userTeam {
    label "User Team"
    owns UserService
  }
}
```

---

## Test Cases

### TC-01: Clicking a leaf node opens the detail panel

1. Open the Webview (`karasu: Open Preview`)
2. Drill down into **OrderService** (click it to enter the drill-down view)
3. Click **OrderManagement** (a leaf node) with a plain click (no modifier key)
4. **Expected**:
   - A detail panel appears near the clicked node
   - The editor does **not** jump to the node definition
   - The preview does **not** change view depth

---

### TC-02: Detail panel shows description, links, and properties

1. Navigate back to root and click **Customer** (a leaf user node)
2. **Expected**: The detail panel shows:
   - Header with kind icon and label "Customer"
   - A properties section with `📌 A customer who purchases products` (role)
   - A "Jump to editor" button at the bottom

3. Close the panel and drill into **OrderService**, then use ⓘ button on
   **OrderService** at the parent level (or navigate so OrderService itself is
   a clickable leaf in the breadcrumb context)
4. At root level, click the ⓘ info button on **OrderService**
5. **Expected**: The detail panel shows:
   - Markdown description rendered as HTML (bold text for **order processing**,
     heading "Responsibilities", bullet list)
   - Links section with "Design Wiki ↗" and "API Docs ↗"
   - Properties section with `👥 Order Team`
   - "Jump to editor" button

---

### TC-03: "Jump to editor" button works

1. Open the detail panel for any node (e.g., click **Customer**)
2. Click the **"Jump to editor"** button in the panel
3. **Expected**:
   - The editor cursor moves to the `Customer` definition in the `.krs` file
   - The detail panel remains open

---

### TC-04: Close button and click-outside dismiss the panel

1. Open the detail panel for any node
2. Click the **×** close button in the panel header
3. **Expected**: The panel closes

4. Open the detail panel again
5. Click on an empty area of the SVG preview (not on any node)
6. **Expected**: The panel closes

---

### TC-05: Cmd/Ctrl+Click still triggers editor jump directly

1. Hold **Cmd** (macOS) or **Ctrl** (Windows/Linux) and click any node
2. **Expected**:
   - The editor cursor moves to the node's definition
   - No detail panel opens
   - The preview does not drill down

---

### TC-06: Parent nodes drill down on click; ⓘ button opens detail panel

1. At root level, click **OrderService** (a parent node) with a plain click
2. **Expected**: The preview drills down into OrderService (breadcrumb shows
   `Root › OrderService`)

3. Navigate back to root
4. Click the **ⓘ** info button on **OrderService** (small button in the
   node's top-right area)
5. **Expected**: The detail panel opens showing OrderService's information
   (description, links, team) — no drill-down occurs

---

### TC-07: Links in detail panel open in external browser

1. Open the detail panel for **OrderService** (via ⓘ button at root level)
2. Click the "Design Wiki ↗" link in the Links section
3. **Expected**: The URL `https://wiki.example.com/order` opens in the default
   external browser (not inside the webview)

---

### TC-08 (retired): Tooltip is suppressed while detail panel is open

> Retired by #3312. The preview is the app's viewer since then, which shows a
> node's description in the detail panel only, with no hover tooltip to
> suppress. Whether the app should show one is #3325; if it does, this case
> comes back for both surfaces.

1. Open the detail panel for a node that has a description
2. Hover over another node that also has a description
3. **Expected**: No tooltip appears while the detail panel is visible

4. Close the detail panel
5. Hover over the same node again
6. **Expected**: The tooltip now appears normally

---

### TC-09: Toolbar hint text is updated

1. Open the Webview
2. Look at the right end of the toolbar
3. **Expected**: The text reads `ⓘ for details · Cmd/Ctrl+Click to jump`
   (updated from the previous Phase 4.5 hint)

---

### TC-10: Detail-panel labels follow the VS Code display language (#2074) — manual

Verifies label parity with the app's `NodeDetailPanel` under Japanese.
Stays manual: swapping the ExTester harness's display language mid-run is
not worth the flake budget for a non-required check (see the test file's
top-of-file comment).

1. Set VS Code's display language to Japanese: run **"Configure Display
   Language"** → select **日本語** (installs the Japanese Language Pack if
   needed) → reload.
2. Open the Webview for a `.krs` file containing a `client` node with
   `resource` / `capability` declarations and a node with an
   `@deprecated(until: …)` annotation.
3. Click the client node, then the deprecated node.
4. **Expected**: the panel shows the Japanese section titles / buttons,
   byte-identical to the app's `NodeDetailPanel` under `ja`:
   - `🔗 リンク` (Links)
   - `📦 ストレージリソース` (Storage resources)
   - `🔐 ケイパビリティ` (Capabilities)
   - `🕒 移行 intent` (Migration intent)
   - `🚀 Deploy 図で確認 →` (deploy-nav button)
   - `↗ エディタへジャンプ` (Jump to editor)
5. Switch the display language back to English and reload.
6. **Expected**: the same panels now show the English labels
   (`🔗 Links`, `📦 Storage resources`, …, `↗ Jump to editor`).
