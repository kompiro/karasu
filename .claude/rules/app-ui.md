---
paths:
  - "packages/app/**/*.tsx"
  - "packages/app/src/components/focus-canvas/*.ts"
  - "packages/app/src/test-guards/button-label.ts"
  - "packages/core/src/renderer/canvas-controls.ts"
  - "packages/core/src/renderer/card-control.ts"
  - "packages/core/src/renderer/corner-buttons.ts"
  - "packages/core/src/renderer/node-card.ts"
  - "packages/core/src/renderer/node-text.ts"
  - "packages/app/**/*.css"
---

# App UI Rules — Buttons

karasu adopted shadcn/ui in [ADR-1368](../../docs/adr/1368-adopt-shadcn-ui.md).
**All buttons use the shadcn `Button` primitive** (`@/components/ui/button`).
The legacy `toolbar-btn` / `toolbar-btn--actionable` / `toolbar-btn--<name>`
class system is deprecated — no new code should add those classes.

The `Button` rule above does not apply to a control drawn inside the diagram's
SVG (`packages/core/src/renderer/`, `components/focus-canvas/*.ts`). Draw a new
one as an SVG element with `role="button"`, `tabindex="0"` and an `aria-label`,
and only where the viewer answers it: a static SVG has no buttons. SVG has no
Enter and Space of its own: `useControlKeys` presses the controls of the diagram,
and `FocusCanvas` those of its canvas. Each of the two is one Tab stop with the
arrow keys inside (`useArrowKeys`, ADR-4523), so a new control joins a row in
`packages/app/src/keyboard/control-rows.ts`. Of the sections below, only the Label rule
applies to it.

## The two tiers map to Button variants

The tier model from ADR-307 is preserved, now expressed as
`Button` variants instead of CSS classes:

| Tier | Old class | `Button` variant |
| --- | --- | --- |
| Tier 1 — Actionable (persistent, should be noticed) | `toolbar-btn toolbar-btn--actionable` | `variant="actionable"` |
| Tier 2 — Ghost / contextual (low-priority) | `toolbar-btn` | `variant="ghost"` (the default) |

```tsx
import { Button } from "@/components/ui/button";

// Tier 1 — actionable
<Button variant="actionable" onClick={onFormat} disabled={hasParseErrors}>
  ⌥ Format
</Button>

// Tier 2 — ghost / contextual (variant defaults to "ghost")
<Button onClick={onCancel}>Cancel</Button>
```

## Sizes

`size="sm"` (default) matches the old toolbar button metrics
(`3px 9px`, 11px text). `size="md"` (`6px 14px`, 12px text) is for the
slightly larger call-to-action buttons (e.g. the welcome dialog's
Open the editor).

## Label rule (ADR-20260328)

Every button still needs an **icon + text label** — icon-only buttons
are not allowed. This is a caller responsibility; `Button` does not
enforce it.

```tsx
// Good
<Button variant="actionable">↗ Focus</Button>

// Bad — icon only
<Button variant="actionable">↗</Button>
```

A caller may use these two exceptions without asking. Both still need an
`aria-label`.

- **The `×` in the corner of a panel** that closes it (kompiro's decision,
  [#3833](https://github.com/kompiro/karasu/pull/3833#issuecomment-6919618256)).
- **An icon on a card or a line of the diagram that has no room for text**
  ([ADR-4495](../../docs/adr/4495-assist-icon-without-label.md)): with a label it
  would take room from the node's title, description or badge, or from the line's
  label. ⓘ, `D` and 📖 share the row of the card's title, ⊕/⊖ sit on its corner, and
  the ⓘ of a line stands before the label.

Being on a card is not enough. To tell the sides apart, picture the control with
its label on the narrowest card and the shortest line label. If the node's or the
line's text is covered, cut or pushed, or the card has to grow, the icon stands
alone. If not, it has the label, as **↓ Drill down** across the lower edge of a
card and the `⇄ Relations` pill do. Outside the drawing (toolbars, panels, menus,
dialogs) a control always has the label, but for the corner `×`.

The app tests fail on any other icon-only button they render. They do not see a
button no test renders, a `<button>` with another role (`tab`, `option`), or a
label that CSS hides (only `aria-hidden`, `hidden` and `sr-only` count as
hidden). The exceptions they let through, the split button's caret half (a menu
trigger) included, are the selectors in
`packages/app/src/test-guards/button-label.ts` (`BUTTON_LABEL_EXEMPTIONS`).
A new button of either kind reuses one of the classes listed there or adds its
own selector with the reason, which names the text that a label would take room
from.

## Toggle buttons use `aria-pressed`

For buttons that toggle a state (Icon Mode, Focus, Show All Layers, …)
set `aria-pressed`. `Button` styles the pressed state automatically via
its `aria-pressed:` variant — do **not** add an `active` CSS class.

```tsx
<Button variant="actionable" aria-pressed={isFocusMode} onClick={toggle}>
  {isFocusMode ? "↙ Exit Focus" : "↗ Focus"}
</Button>
```

In tests, assert toggle state with `getAttribute("aria-pressed")`, not
a class check.

## Split buttons

For a split button (e.g. the SVG export control), keep the layout
wrapper `div.toolbar-btn-group` and override the inner buttons' border
radius with Tailwind utilities:

```tsx
<div className="toolbar-btn-group">
  <Button variant="actionable" className="rounded-r-none border-r-0" onClick={onExport}>
    ↓ Export
  </Button>
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="actionable" className="rounded-l-none px-1.5" aria-label={...} ...>
        ▾
      </Button>
    </DropdownMenuTrigger>
    ...
  </DropdownMenu>
</div>
```

## Adding a new button — checklist

1. Import `Button` from `@/components/ui/button`.
2. Pick the variant: persistent action → `actionable`; contextual → omit
   (defaults to `ghost`).
3. Include an icon + text label (the exceptions are in the Label rule).
4. If it toggles state, drive the look with `aria-pressed`, not a class.
5. Per-button tweaks (border radius, extra width) go through `className`
   — `cn()` inside `Button` merges them.

## Keyboard shortcuts — keep `docs/tools` in sync

Adding or changing a `keybinding` chord in `packages/app` is gated by a
mechanical check (Issue #1715). `scripts/lint/app-shortcut-docs-sync.ts`
collects every chord and verifies its `Ctrl/Cmd+...` display form appears
in **both** `docs/tools/app.md` and `docs/tools/app.ja.md`. The check runs
in the lefthook `app-shortcut-docs-sync` hook (glob covers
`packages/app/src/**` + `docs/tools/**`) and in the `scripts` vitest, so a
missing doc entry **fails the push / CI**.

- When you add a new shortcut, document it in **both** `docs/tools/app.md`
  and `docs/tools/app.ja.md` in the same PR.
- Deliberately undocumented chords go in that script's `DOC_EXEMPT` list
  with a reason (currently `mod+shift+1`, the Show Editor edit-tab switch).
- When you add or change a diagram view tab or a preview toolbar control,
  document it in both `docs/tools/app.md` and `app.ja.md` (Diagram views
  table / Toolbar section); `packages/app/src/components/preview-surface-docs.test.tsx`
  fails until you do.
- When you add or change a control on the drill-path row
  (`PreviewViewControls`), document it in the "Drill-path row" section of both
  `docs/tools/app.md` and `app.ja.md` in the same PR. No test checks this row,
  so it is on you (proactive TPL `TPL-1716-user-facing-surface-docs-sync`).

## Legacy `toolbar-btn` CSS (deprecated)

The `.toolbar-btn*` rules remain in `app.css` as dead-but-harmless CSS
pending removal in a cleanup pass. `.toolbar-btn-group` is still live —
it is the split-button layout wrapper. Do not write new code that
depends on any `.toolbar-btn` class.
