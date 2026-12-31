---
paths:
  - "packages/app/**/*.ts"
  - "packages/app/**/*.tsx"
  - "packages/app/**/*.css"
---

# App UI Rules — Layers

**Outcome**: every surface that opens over the diagram has a row in the table
below, and opening, closing and Esc behave as its row says. When a change adds
a surface, or makes one open or close another, update the table in the same PR.

This command checks what Esc and a click close, that a detail panel is above the
focus canvas, and that each `z-index` comes from a token. It knows only the
surfaces its specs open, and not the order of the other rows: give a new surface
a case of its own there. `CI=1` and a free port keep it off a dev server of
another worktree.

```
CI=1 PLAYWRIGHT_PORT=5199 pnpm --filter @karasu-tools/e2e exec playwright test at-3932 at-4479 z-index-scale
```

From the bottom up. The `z-index` comes from the `--z-*` token named here
(`packages/app/src/styles/tokens.css`, TPL-1468).

| Surface | Token | What closes it | With the others |
| --- | --- | --- | --- |
| Facet overview, first-run tour | `--z-floating-panel` | Its own buttons only | Stay open while the reader uses the diagram |
| Detail panel opened from the diagram | `--z-floating-panel` | ×, Esc, a click on the diagram's background, leaving the diagram | One detail panel at a time (ADR-607). Opening the focus canvas closes it |
| `⇄ Relations` pill on a hovered card | `--z-panel` | A press on the diagram, leaving the diagram, opening the focus canvas | Not shown while the focus canvas is open |
| Focus canvas | `--z-panel` | Close, Esc, a click on its backdrop, its subject gone from the diagram, leaving the diagram, an id pressed in a project document | One at a time. A detail panel the keyboard opens at a card of the diagram closes it. The diagram under it is `inert`, so Tab skips its controls |
| Detail panel opened from the focus canvas | `--z-canvas-panel` | ×, Esc, a click on the canvas's drawing or backdrop, a move of the canvas, the canvas closing | The same single detail panel, above the canvas it came from |
| Project document (`DocumentPane`) | `--z-canvas-panel`, only where it covers a narrow preview | ×, Esc while the focus is in it, opening a file or another project | Beside the diagram: opening it closes nothing, and its own Esc closes nothing else. The facet overview moves to stand beside it. Where it covers the preview, everything over the diagram is under it |
| Context menus | `--z-context-menu` | Esc, a click or right-click outside | One at a time |
| Dialogs, menus, tooltips | `--z-dialog`, `--z-menu`, `--z-tooltip` | Radix (`dialog.md`) | Above everything in the preview |

## Esc closes the top surface only

- **In the preview pane, `PreviewPane` owns Esc.** One listener closes the top
  open surface of the pane. A new surface there joins that listener's order; it
  does not add a `keydown` listener of its own.
- **The listener does nothing when `event.defaultPrevented` is true.** Radix
  surfaces and fields that handle Esc themselves call `preventDefault()`, so one
  press never closes two surfaces. A component with its own Esc does the same.
- It also leaves Esc to an input or the editor that has focus.
- A click outside a surface follows its row above. With a detail panel over the
  focus canvas, a click on the canvas's drawing or backdrop closes the panel and
  does not press what is under it. The canvas's bar acts at the first press: Back
  and Close close the panel too, the zoom buttons leave it open. A click outside
  the preview pane does its own thing and leaves the panel open. A drag that pans
  and a text selection are not clicks.

## Adding a surface

Before writing it, look for the nearest existing one by behaviour, not by name:
what already sits over the diagram, what Esc closes, what clears the selection.
Write in the Design Doc or the PR description its path, what stays open and what
closes it, and whether the new surface reuses it, changes it, or stays separate
because of a reason you name.
