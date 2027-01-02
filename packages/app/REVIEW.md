# Review rules for packages/app

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

## Async state and links

- When a diff adds an effect or handler that awaits and then sets state or publishes a result,
  check that a cancelled flag or sequence token is checked after each await (success and catch),
  that view compile/render goes through `useDebouncedCompile`, and that a test resolves a slow
  earlier run after a fast later one. _(Important)_ (TPL-1534, TPL-1535)
- When a diff adds an effect that acts once on a compiled result (switches a tab, resolves a drill,
  opens a list), check that it waits until the result names the entry now open, and that a test
  covers the moment the previous entry's result is still held. _(Important)_ (TPL-1534)
- When a diff restores state from a URL hash or share payload outside `parseHash`, check that the
  value is re-applied after the later seed reset, not only dispatched on mount. When a Back or
  Forward entry names another file, check that its tab, highlight and drill wait for that file's
  reset and index, and that nothing is written over the entry until then. _(Important)_ (TPL-1842)
- When a diff builds a link for other people from `window.location`, check that the origin is one
  the recipient can open (supplied by the host), that the current pathname is not carried over,
  and that the destination serves the path. _(Important)_ (TPL-3162)
- When a diff adds a size, length or count limit (share payloads and the like), check that it is
  exported as a predicate and enforced at every place that builds the value, not only where it is
  received, and that a value over the limit tells the user the cause. _(Important)_ (TPL-2259)
- When a diff adds an entry point that turns a shared model into an image on the server (PNG, PDF,
  thumbnail), check that the model goes through `withoutPictures`, as `sharePngSource` does, before
  it is drawn. _(Important)_ (TPL-4501)

## Files and persistence

- When a diff changes how a view hook fills the file system passed to `compileProject`, check that
  every file reachable by imports (including `.krs.style`) is written at its real relative path,
  rewritten when it changes and removed when it is deleted. _(Important)_ (TPL-3258)
- When a diff adds a read-modify-write of a persisted index or file, check that it runs as one
  serialized step; when it adds a catch around a read, check that only "does not exist" becomes
  empty, that corrupt data throws, and that failures reach the user. _(Important)_ (TPL-1530)
- When a diff writes a file it also watches, or re-reads the file open in the editor, check that
  its own writes are recognized by a write set or generation token and that the editor buffer is
  kept. _(Important)_ (TPL-1535)
- When a diff adds a create or rename to a user-typed name, check that the normalized name is
  tested for an existing file or folder before writing, inside the same serialized step.
  _(Important)_ (TPL-4058)

## Events, accessibility and display

- When a diff adds an Enter or Escape handler that swaps the focused element, check that the event
  is contained and focus moved explicitly, so one key press cannot also activate the new control.
  _(Important)_ (TPL-948)
- When a diff migrates a control to another element or primitive, compare old and new markup and
  check that every `aria-*`, `role` and `type` carries over; a toggle button sets `aria-pressed`.
  _(Important)_ (TPL-1399)
- When a diff registers a wheel/touch handler that calls `preventDefault` through a React prop
  passed by spread, `createElement` or `cloneElement`, check that it is a native listener with
  `{ passive: false }`, and that scrollable children opt out through the DOM attribute the native
  handler checks. _(Important)_ (TPL-1537)
- When a diff adds information or an action reachable only by hover or pointer, or a pressable
  element whose click is delegated to an ancestor, check that keyboard and touch reach it too.
  Hover and dimming key on the drawn element (`.krs-edge`), not on author identity.
  _(Important)_ (TPL-3022, TPL-3437, TPL-2632)
- When a diff shows a label or description in a tooltip, detail panel or context menu, check that
  it shows the full authored text instead of reusing the canvas truncation helper.
  _(Important)_ (TPL-3022)
- When a diff adds a diagram pane or sub-mode, check that it renders through `PreviewPane` with
  diagnostics shown and a distinct React key. _(Important)_ (TPL-2800)
- When a diff adds a surface that pans by drag, or puts a panel inside one, check that text
  selection is turned off for the dragged drawing only, and that text meant to be read and copied
  (detail panels, focus canvas labels) stays selectable. _(Important)_ (TPL-4060)
- When a diff publishes a measured size (CSS custom property, context, prop) or positions a
  surface from one, check that it publishes the offset the consumer needs under a name that says
  so (`--x-bottom`, not `--x-h`), never both height and offset for one quantity. _(Important)_
  (TPL-2492)
- When a diff places text on an opaque colour token, check that the foreground is a per-theme ink
  token rather than a generic text token. (TPL-2193)

## Tests for app surfaces

- When a diff adds a user-facing surface that does not go through `useCommand`, or a flow that
  crosses persistence, URL/reload, a popup, a download or real focus, check that an e2e spec is
  added or the AT says why it stays manual. (TPL-3039)
