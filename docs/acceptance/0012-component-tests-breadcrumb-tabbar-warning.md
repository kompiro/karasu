---
id: "0012"
title: Component tests for Breadcrumb, DiagramTabBar, and DiagnosticsPanel
type: tool
---

# Component tests for Breadcrumb, DiagramTabBar, and DiagnosticsPanel

## Background

Following the introduction of `@testing-library/react` in #40, this AT covers
the high-priority components identified in [ADR-9012](../adr/9012-app-testing-strategy.md).

## Acceptance Criteria

### Breadcrumb

| # | Criterion | How to verify | Manual? |
|---|-----------|---------------|:-------:|
| 1 | Renders nothing when items list is empty | `Breadcrumb.test.tsx` | |
| 2 | Clicking the first item calls `onNavigate([])` | `Breadcrumb.test.tsx` | |
| 3 | Clicking a middle item calls `onNavigate` with the correct path (items from index 1 up to clicked index) | `Breadcrumb.test.tsx` | |
| 4 | The last item is non-interactive (not a button; clicking it does not call `onNavigate`) | `Breadcrumb.test.tsx` | |

### DiagramTabBar

| # | Criterion | How to verify | Manual? |
|---|-----------|---------------|:-------:|
| 5 | Clicking the System tab calls `onChange("system")` | `DiagramTabBar.test.tsx` | |
| 6 | Clicking the Deploy tab calls `onChange("deploy")` when `hasDeployDiagram` is true | `DiagramTabBar.test.tsx` | |
| 7 | Clicking the Org tab calls `onViewKindChange("org")` | `DiagramTabBar.test.tsx` | |
| 8 | The Deploy tab has `aria-disabled=true` when `hasDeployDiagram` is false | `DiagramTabBar.test.tsx` | |
| 9 | The active tab has `aria-selected=true`; inactive tabs have `aria-selected=false` | `DiagramTabBar.test.tsx` | |

### DiagnosticsPanel

| # | Criterion | How to verify | Manual? |
|---|-----------|---------------|:-------:|
| 10 | Is hidden for a model without findings, and a model that opened without findings shows a closed header when its first one appears | `DiagnosticsPanel.test.tsx` | |
| 11 | Clicking the header closes the list | `DiagnosticsPanel.test.tsx` | |
| 12 | Clicking the header again opens the list | `DiagnosticsPanel.test.tsx` | |
| 13 | A warning-severity kind (e.g. `style-conflict`, `invalid-owns`) shows the ⚠ icon (U+26A0) | `DiagnosticsPanel.test.tsx` | |
| 14 | An info-severity kind (`domain-dispersal`, `missing-runtime`, `missing-realizes`) shows the ℹ icon (U+2139) and the row carries `diagnostics-panel__item--info` | `DiagnosticsPanel.test.tsx` | |
| 15 | A warning with an unknown kind falls back to the ⚠ icon (default warning severity) | `DiagnosticsPanel.test.tsx` | |
