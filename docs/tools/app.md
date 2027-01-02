# Using the karasu App

> **English**（this file） · [日本語](app.ja.md)

karasu ships a graphical app that turns your `.krs` files into live, navigable
diagrams. There are two ways to reach it:

- **`karasu serve`** — a local, **preview-only** server that watches the `.krs`
  files in a directory and re-renders them in your browser every time you save.
  You keep editing in your own editor; the preview follows along.
- **The in-browser playground** at **<https://karasu.kompiro.dev/>** — the full
  experience with a built-in editor, file tree, and live preview, running
  entirely in your browser. Nothing is installed and nothing leaves your machine.

Both share the same **preview pane**, so the [Preview pane](#the-preview-pane)
section below applies to either way of working.

## `karasu serve` — preview your real files

Run `serve` from a directory that contains one or more `.krs` files:

```bash
# from a directory with .krs files
npx --yes karasu@latest serve

# or point it at a directory and pick a port
npx --yes karasu@latest serve ./architecture --port 4000
```

```
karasu serve
  Directory : /path/to/architecture
  Preview   : http://localhost:3000

Watching for changes of .krs and .krs.style files, and the .md and .svg files they name...
```

Open the printed URL (default **http://localhost:3000**). The page resolves which
file to show from the URL path:

| URL               | File shown                                                 |
| ----------------- | ---------------------------------------------------------- |
| `/`               | `index.krs` (or the only `.krs` file if there is just one) |
| `/payment`        | `payment.krs`                                              |
| `/services/order` | `services/order.krs`                                       |

`serve` is **preview-only** — it does not embed an editor. The workflow is a tight
loop:

1. Edit a `.krs` file in your usual editor (or the [VS Code extension](../guide/02-onboarding.md)):
   the open file, any file it imports, or a `.krs.style` sheet it `@import`s.
2. Save.
3. The server detects the change and pushes it to the browser, which re-renders
   the diagram automatically. No manual refresh.

If a file has syntax errors the last good diagram stays on screen with an
**"outdated"** banner until you fix them — see [Diagnostics](#diagnostics).

> The app's supported entry file is `index.krs`. Keep your top-level model there
> so `/` resolves to it.

## The in-browser playground

If you just want to try karasu, open **<https://karasu.kompiro.dev/>**. It is the
same app with the editor enabled:

- A **Monaco** editor with `.krs` syntax highlighting (light and dark themes).
- A **file tree** for creating, renaming, and deleting `.krs` and `.krs.style`
  files — all stored locally in your browser (OPFS), so your work persists
  between visits and never touches a server. A Markdown file of an imported ZIP is
  listed too, and opens beside the diagram. So is an SVG file, which a style sheet can use as
  [the icon of a node](../spec/style.md#an-svg-file-of-your-own-experimental); to add one, make a file whose
  name ends in `.svg` and paste its text.
- The same live **preview pane** described below, updating as you type.

You can open the playground in two browser tabs, for example to edit in one window
and watch the whole diagram in another. Each tab follows what the other does: the
file tree, the diagram, the project list, the open file and the document beside the
diagram change without a reload.
A file renamed in the other tab stays open under its new name, and one deleted there
is closed. When both tabs changed the same file, karasu shows the difference and asks
which content to keep.

The playground opens `index.krs` by default. See
[The editor](#the-editor-playground) for the editing features.

### First visit: Welcome and the guided tour

On your first visit the playground opens with a **Welcome** dialog that offers
three places to start:

- **Design a service split**: opens the `service-split` sample as a new
  project and starts a five-step guided tour: the current architecture, the
  teams that own it (Org view), the planned architecture compared with the
  current one (diff mode), the state in between (`@migration_target`,
  `@planned`), and how to share the result. The tour is a small panel at the
  bottom left; **Skip tour** ends it at any step, and **Continue to editor**
  ends it on the last one.
  A step that asks you to do something (drill in, turn on the team
  dependencies, share or export) shows a ✓ once you have done it; you still
  move on with **Next** when you are ready.
  If an online shop is far from your work, step 1 offers to walk the same guide
  on a payroll system (the `payroll-split` sample), and the way back. Switching
  uses a copy that still matches the sample, and otherwise opens a new one.
- **Understand an existing system**: starts a four-step guided tour of the
  Getting Started project: the whole system, how it runs (Deploy view), who owns
  what (Org view), and how to share what you found. It uses a Getting Started
  that still matches the sample, and otherwise opens a new copy, so your edits
  stay as they are.
- **Track architecture evolution**: opens the `service-split` sample as a new
  project and starts a four-step guided tour: the migration compared with today
  (diff mode), the migration marks in the model (`@migration_target`, `@planned`,
  `@deprecated`), the target compared with the migration (what is left), and how
  to share where it stands.

All three tours work the same way. Samples from Welcome never touch anything you
already have.
Welcome does not appear when you open the app through a link to a specific
place (a gallery example or a `#krs-…` permalink), or once you have chosen
something. Run **Show Welcome…** from the command palette (`Ctrl/Cmd+Shift+P`)
to open it again. **Restart Guided Tour…** in the same palette walks the last
guide you started again from step 1, in the project it used before, with any
edits you made there. If that project is gone, the guide opens the way its
Welcome entry does (or the way switching does, for the payroll guide); if you
never took a tour, it starts Design a service split.

Reloading the page during the tour, or opening the app again from its address
bar, comes back to the step you were on in the tour's project. A link that
opens a specific place (a gallery example, a permalink, another project) does
not bring the tour back; Restart Guided Tour… does.

## The preview pane

The preview pane is the heart of the app and is identical in `serve` and the
playground.

### Diagram views

A model is shown through four views, selectable from the view tab bar or with a
keyboard shortcut:

| View       | Shortcut     | Shows                                      |
| ---------- | ------------ | ------------------------------------------ |
| **System** | `Ctrl/Cmd+1` | Service and system architecture            |
| **Deploy** | `Ctrl/Cmd+2` | Deployment topology (physical structure)   |
| **Org**    | `Ctrl/Cmd+3` | Teams and roles (organizational structure) |
| **CRUD**   | `Ctrl/Cmd+4` | Usecase × resource read/write matrix       |

The three dimensions behind System / Deploy / Org are explained in
[Core Concepts](../concepts.md).

### Navigating a diagram

- **Whole diagram first** — a diagram opens with all of it inside the pane. One
  smaller than the pane is drawn at its natural size.
- **Zoom** — scroll the mouse wheel over the diagram. The point under the cursor
  stays where it is. You can zoom in up to five times the natural size.
- **Pan** — click and drag.
- **Fit** — press **⤢ Fit** in the toolbar, or `Shift+1`, to see the whole
  diagram again after zooming or panning.
- **Drill down** — click a node that has children to descend into it; a
  breadcrumb tracks your depth.
- **Go to a neighbour** — inside a service, and in the entity view of a domain, the
  nodes outside it that it connects to are drawn faded. Click one to move to the level it is on, where it is
  highlighted. The entity view stays open when you click a faded entity. The
  browser's Back returns.
- **Folded domains in an entity view** — when 20 or more entities of other domains
  connect to a domain, its entity view opens with each frame of another domain folded
  to one card that says how many entities it stands for. A domain with two entities
  or more on both sides has a card above and one below. The only entity of a domain on its
  side stays as it is. Press a card to open that frame alone, and ⊖ to fold it again; **Expand all**
  opens every one. A line to a folded card works as on a `database` canvas: it says how
  many relations it stands for, and a press lists them. A frame you open stays open until
  you open another file or reload the page, or an edit turns its relations round so that
  it stands on the other side. Reaching 20 while you edit does not fold
  the view you have seen. An id in a project document, a shared link or the cursor in VS Code opens the
  frame that holds the entity. While the source has errors, the last picture stays and the
  cards do not open.
- **Node details** — click a leaf node (or its info button) to open a side panel
  with the node's id, description, tags, and related connections.
  In the entity view of a domain, the panel of an entity also names the table it maps to
  and lists what that table links to, such as its definition.
- **Jump to the definition** — Cmd/Ctrl+click a node to move the editor to the
  line that defines it, opening the file it is defined in if that is another
  one. Drillable nodes jump too instead of drilling. The detail panel's
  **↗ Jump to editor** does the same.
- **Documents** — a node, an edge or a facet whose `link` names a Markdown file of the
  project ([syntax](../spec/syntax.md#documents-of-the-project)) opens it beside the
  diagram: press 📖 on the card, or its button in the detail panel, where several are
  listed. The 📖 of an entity also stands for the documents of its table. In the document, a link to another `.md` file opens in the same place, with
  **← Back**, and an id written as code (`` `Orders` ``) that names one node of the model
  highlights its card, moving to the level that has it when it is not on screen. Drag
  the pane's left edge, or focus it and press ← / →, to change its width. ×, or **Esc**
  while the focus is in the document, closes it. It stays open while you move between levels, and closes when you open another
  file or project. Opening a document loads nothing from the web: an image reads as its
  alternative text. `karasu serve` serves only the documents that a model links to, so a
  link from one document to another that no model names is not found there. The VS Code
  preview opens the documents of the workspace folder that holds the `.krs` file, and
  shows an edit of one before it is saved. On Windows it opens no document: a relative
  path, of an import too, does not resolve there.
- **Edge in focus** — click an edge to open a second canvas over the preview with
  its two nodes and every edge between them, labels in full. A dense diagram
  shortens long labels and leaves off the ones that would overlap; this is where
  they are read. An edge with a description or links, or the label of an aggregated
  one, opens a detail panel instead, and **⇄ Relations** in that panel opens this canvas.
  On the canvas, such an edge has an **ⓘ** in front of its label that opens the same details.
- **Node in focus** — hover a node to fade the edges it does not touch, then press
  **⇄ Relations** on its corner (zoom in first if the node is drawn too small for
  it to appear) to open it with every node it connects to: what
  depends on it on one side, what it depends on on the other. Click a node or an
  edge inside to move there, or drag to move the view (a press on text selects it instead); **← Back** returns,
  **Esc** closes. The **ⓘ** on a node or an edge there opens its details over the canvas, which
  stays as it is: **Esc**, or a click on the drawing or beside it, closes the details first,
  and the next one acts on the canvas. This canvas, like an edge's, opens as large as the panel's width
  allows, down to three quarters of full size, and scrolls to the rest. **− Smaller**,
  **＋ Larger** and `Ctrl/Cmd` + wheel change its size until you move to another. A node
  that has children carries **↓ Drill down** on its lower
  border: it closes this canvas and descends into the node, as a click on it in the
  diagram does. Without a mouse: on a touch screen, tap a node's ⓘ and press
  **⇄ Relations** in its panel; from the keyboard, select the node in the
  **Outline** and run **Show Relations of Highlighted Node** from the command
  palette (`Ctrl/Cmd+Shift+P`). Inside, **Tab** goes to the drawing, and
  the arrow keys move in it as in the diagram (below): **↑** and **↓** between the nodes and edges, **←** and
  **→** to their ⓘ and **↓ Drill down**. **Enter** or **Space** presses the one in focus.
- **Buttons in the diagram** — **ⓘ**, **D**, the document button, the link count, the team
  name, ⊕/⊖ and the label of a line that stands for several edges work without a mouse too. **Tab** goes to the diagram and, pressed again, past it. In it,
  **←** and **→** move along the buttons of a node, **↑** and **↓** to the previous and next node, and
  **Home** and **End** to the first and last button. The ⊕/⊖ of a team, and the ⊖ of the
  infrastructure and of the external systems, come after the nodes, and then the labels of the lines that stand for
  several edges, which open their list. **Enter** or **Space** presses the button in focus, and
  the diagram moves when that button is out of sight. A screen reader reads what each does and to what.
- **Cross-view navigation** — jump between related views, e.g. from a service in
  **System** to where it runs in **Deploy**, or to the team that owns it in
  **Org**.

### Edge colours on a database canvas

Clicking a `database` in the **System** view drills into a simple ER view: the
store's `table` leaves and the relations between them. The colour of a relation
says who vouches for it. The line style keeps its usual meaning: solid is sync,
dashed is async. The colours below are those of the built-in style; a `.krs.style`
sheet can change them.

| Colour (dark / light theme)                                 | Tag           | Meaning                                                                                                                                                                              |
| ----------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Slate grey, the default edge colour (`#94A3B8` / `#64748B`) | none          | Recorded in the `.krs` as a `table` → `table` edge, written by hand or emitted by `translate --from db` from a declared foreign key. Confirmed.                                      |
| Sky blue (`#38BDF8` / `#0369A1`)                            | `[projected]` | Not in the `.krs`. Drawn from an `entity` relation whose two entities both map to tables in this store. The entity layer asserts it; nothing recorded it against the store.          |
| Warm grey (`#A8A29E` / `#78716C`)                           | `[inferred]`  | Written by `translate --from db` from a naming convention (a `<stem>_id` or `<stem>_code` column with no declared foreign key). Delete the tag once you have confirmed the relation. |

- When a recorded edge and a projected one join the same two tables, only the
  recorded one is drawn.
- **A canvas with many lines opens folded**: when a `database` canvas would draw more
  than 60 lines, its tables open as one card per boundary. With three boundaries or
  fewer, they open as one card per domain: the domain of the entity that the table
  belongs to. When that gives fewer than two groups, the other way is used, and a canvas
  that neither can split into two groups opens with every table.
  **Group by** shows which one is in use, and you can choose the other, or **None**
  for every table. What you choose and open here stays for this canvas until you open
  another file or reload the page, and is not carried to other levels. Going over 60
  lines while you edit does not fold the canvas you have open.
- **Going to a folded table**: an Outline entry, a shared link, an id in a project
  document or the cursor in VS Code opens only the group that holds the table.
- **Folded groups**: with **Group by: Boundary** or **Domain**, each ⊖ folds a frame to one card and
  **Collapse all** folds every frame. A line to or from a folded card stands for all the relations between the two
  cards and shows how many they are, or the label of the relation when it stands for a single one that has a label. Press it, or its label, to list them; the label takes **Enter** and **Space** too. It has the
  default colour only when all of them are confirmed: one `[projected]` or
  `[inferred]` relation among them gives the line its colour. Press a folded card to
  open it. Its tooltip tells how many relations are between its own tables. The card of the
  folded external tables works the same way, without grouping too.
- The diagram legend does not list these colours: they come from the built-in
  style, not from a `legend` block in your model.
- The view is not a complete ER diagram of the store. Recorded edges always
  appear, but an `entity` relation is projected only when both of its entities
  map to a table in this store. See
  [Store-scoped ER view](../spec/syntax.md#store-scoped-er-view-entity-relations-projected-onto-a-database-canvas)
  for what is left out, and
  [Automatic tags on edges](../spec/tags-annotations.md#automatic-tags-on-edges)
  for every tag the renderer assigns.

### Diagnostics

Parse errors, warnings, and informational messages share one list under the
diagram, so none of them covers it. The list's header counts each severity; press
it to open or close the list. When there is nothing to report, neither the header
nor the list is shown.

When you open a model, the list starts open if there is an error or a warning,
and closed if there are only informational messages. After that it opens and
closes only when you press the header, and an open list keeps its height, so the
diagram keeps its size as findings come and go. It changes only when the first
one appears or the last one is fixed. An error that appears meanwhile shows up as
a count in the header. Opening another `.krs` file, renaming the open one, and
swapping the two sides of a comparison each count as opening a model.

While errors exist, the diagram keeps showing the last successfully parsed
version with an **"⚠ Diagram is outdated — fix errors to update"** notice, so a
typo never blanks your screen.

Each row shows the diagnostic's ID (`KRS041`) right after the severity icon. The
ID links to the [diagnostics catalog](../spec/diagnostics.md), which says when it
fires, and is the one the CLI and VS Code show for the same diagnostic.

### The preview's two control surfaces

The preview's controls sit on two surfaces, split by what they do: a control
that **changes the drawn diagram** sits in the **drill-path row** directly above
the diagram; a control that **takes the diagram elsewhere**, or changes only how
you look at it, lives in the **toolbar** along the top. Keeping both families in
the toolbar made it wrap to a second row at ordinary window widths.

#### Drill-path row — what changes the diagram

- **Group by** (System view, when the model has an `organization` block) —
  choose **Team** to wrap each owning team's services in a collapsible boundary
  frame. Each frame has a ⊖/⊕ toggle. On a `database` canvas it also offers **Domain**
  (see [above](#edge-colours-on-a-database-canvas)).
- **Facets** (System view, when the model declares or references a `facet`) —
  pick one or more facets to highlight. Members get a coloured ring, everything
  else dims, and the legend gains a colour key. The menu stays open so you can
  pick several. An element in more than one selected facet gets one ring per
  facet, always in the same order, so two cards can be compared at a glance.
  The overlay is **orthogonal to Group by** — team or boundary banding stays
  readable at the same time — and it survives drill-down, collapse and export.
  The selection lives in the viewer: nothing is written to your `.krs`, and
  clearing it returns the diagram to exactly its unmodified appearance.
  At the bottom of the same menu, **Membership overview** answers the other
  question — _which elements are in facet X_ — in one panel, with each facet's
  description, policy links and member list. That list is derived from the
  `facets` properties on every compile, so it is never something you maintain.
  Clicking a facet's name there toggles its highlight, the same as the menu.
- **Collapse all / Expand all** (System view) — whenever the view has anything
  collapsible — team boundary frames **or** the external / infra layer bands —
  this button folds or unfolds all of them at once, reaching the compact overview
  ("collapse by default, open what you need"). It appears even when you are not
  grouping, as long as there are external / infra bands to fold. Without
  grouping, its **Expand all** direction also expands every service of every
  system in place at once (each service's domains shown in a boundary frame) — the bulk
  complement to Collapse all. Because the toggle is all-or-nothing, a model that
  has external / infra bands (they start open) reads "Collapse all" first, so you
  reach the fully-expanded state with Collapse all → Expand all; a model with no
  bands expands in one click. Opening many services deliberately trips the
  overload hint; Collapse all is the one-click way back to the overview.
- **Entities** (System view, while drilled into a domain that has entities) —
  swap the usecase view for the domain's entity view. While it is on, **Collapse all /
  Expand all** folds and opens the other domains in it, and is there only when one has
  a frame.
- **📖 documents** (System view, while the level's node has documents to open) — opens
  one beside the diagram. Inside a node its own card is not drawn, so its documents are here;
  at the top level, those of the systems. A document of a system that cannot be opened is
  a name and a path.
- **Tree View** (Org view) — swap the org grid for its tree rendering.
- **Dependencies** (Org view, when the model declares an `organization`) — swap
  the org grid for the **derived** team-dependency graph: which teams depend on
  which, joined from `owns` and the logical edges. Nothing in `.krs` declares
  these; `karasu team-dependencies` prints the same derivation as a table. Two
  teams that share an id and a name are written with their organization (`A.T`). A
  solid arrow is a `sync` dependency and a dashed one `async`; a muted arrow is
  a pair where one team sits inside the other in the org tree. The footer says
  how many endpoints resolved to no team, so a sparse graph reads as an
  incomplete `owns` rather than as a loosely-coupled org. A second footer line
  counts nodes owned across a containment boundary — a node one team owns
  living inside a node another owns. That is a containment fact rather than a
  call, so it is not drawn as an arrow here (a logical edge may cross the same
  boundary, independently); `karasu team-dependencies` lists them in full.
- **Show All Layers** — render every drill-down level stacked together.

On a narrow window these wrap below the drill path rather than squeezing it.

#### Toolbar — what takes the diagram elsewhere, and how you look at it

- **Export** — save the current view as **SVG**. On a `database` canvas the file has
  every table, and in an entity view every entity of other domains, also when they
  are folded on screen. The split-button menu also
  exports the drill-down tree, a single SVG bundling **all** views, **draw.io**
  (mxGraph XML) for further manual editing, and **Open All Views**, which opens
  that same all-views bundle in a new tab instead of downloading it.
- **Share** — copy a link that carries the model in the URL. In `karasu serve`
  the link points at the public app (https://karasu.kompiro.dev) instead of your
  local server, so whoever you send it to can open it without running karasu.
- **Docs** — the built-in tag/annotation **Reference**, in a pop-out window you
  can keep beside the diagram, and the published documentation site. The
  Reference answers _what you can write_; every tab links on to the guides and
  the notation cookbook (_when_ you would reach for a form) and the Examples
  gallery (_how it renders_), including inside the pop-out.
- **Fit** (`Shift+1`) — bring the whole diagram back into the pane. Not available
  while the **Show All Layers** view or the **⇄ Relations** canvas covers the diagram.
- **Focus** (`Ctrl/Cmd+Shift+F`) — expand the preview to full width.

## The editor (playground)

When the editor is available (the playground, not `serve`), authoring `.krs` is
assisted by:

- **Syntax highlighting** for `.krs` and `.krs.style`, in light and dark themes
  that follow your system preference.
- **Format** (`Shift+Alt+F`, or the **⌥ Format** button) to tidy a `.krs` file.
  For `.krs.style` files a **✨ Tidy** button merges duplicate rules instead.
- A **live preview** that re-renders as you type — no save required.
- A collapsible **sidebar** (`Ctrl/Cmd+B`) that switches between a **Files** tree
  (`Ctrl/Cmd+Shift+E`) and an **Outline** of the current model (`Ctrl/Cmd+Shift+O`).
  Selecting an outline node highlights it in the diagram, and a double click opens
  its level. From the keyboard, **Space** highlights the focused node and **Enter**
  opens its level. A node with no level of its own opens its parent's.
  **Drill Into Highlighted Node** in the command palette does the same for the node
  that is highlighted. **Shift+Enter** opens the node's detail panel (its description,
  its links, the jump to its definition) and moves focus into it, and **Esc** closes it
  and gives focus back. **Show Details of Highlighted Node** in the command palette opens
  the same panel. On an entity the key opens the entity view of its domain first. Only the
  System view's diagrams open it this way: on a system, in Deploy and Org, or while **Show
  All Layers** covers the diagram, the key only highlights the node. So it does on a node
  that is not an entity while the entity view is on.

The edit pane also has a **Settings** tab. It holds the preferences that
outlive a single diagram: **Language**, **Theme**, and **Display**.

To have an AI write or update `.krs`, give your coding agent the karasu skills
(`karasu-author` for your own system, `reverse-architecture` for an existing
repository); see [`karasu skill`](cli.md#karasu-skill-install-the-agent-skills).
The app used to have a **Chat** tab for this, and it was removed. When you open
the app, it deletes the Chat API key it had saved in your browser. Browsers keep
that storage per address, so this reaches only the address you open. If you also
used Chat at `https://karasu.pages.dev/`, open the app there once. The deletion
can fail, for example when the browser blocks access to that storage, and the
app does not tell you when it does. To delete the key by hand, remove
`karasu.ai.anthropic.apiKey` from the site's Local Storage in your browser's
developer tools. Clearing all of the site's data also removes the key, but it
removes the project files saved in your browser too. A tab still open from a
Chat session keeps its key until you reload it, so reload such tabs once.

**Display → Node display** picks how nodes are drawn:

- **Shape cards (default)** — variable-width cards sized to their content.
- **Icon cards (deprecated)** — every node drawn at a fixed size with its
  kind's icon, so the layout stays dense and stable however long the labels
  are. **This mode is deprecated and will be removed in a future major
  version; which release removes it is not decided yet.** Move to shape cards with an external SVG icon
  (`shape: url()`): in shape mode such an icon now paints the card frame you
  declare and keeps its aspect ratio, so switching costs you neither the
  frame nor the drawing (see `docs/spec/style.md` § shape property).

Because Display lives in the edit pane, it is not available under
`karasu serve`, which renders the preview on its own. Language and Theme are
reached the same way and share that limitation.

## Keyboard shortcuts

| Shortcut                    | Action                                                |
| --------------------------- | ----------------------------------------------------- |
| `Ctrl/Cmd+Shift+P`          | Open the command palette — search and run any command |
| `Ctrl/Cmd+1` … `Ctrl/Cmd+4` | Switch to System / Deploy / Org / CRUD view           |
| `Ctrl/Cmd+Shift+F`          | Toggle preview focus (full width)                     |
| `Shift+1`                   | Fit the whole diagram in the pane                     |
| `Ctrl/Cmd+B`                | Toggle the sidebar (playground)                       |
| `Ctrl/Cmd+Shift+E`          | Show the Files tree (playground)                      |
| `Ctrl/Cmd+Shift+O`          | Show the Outline (playground)                         |
| `Space` / `Enter`           | Outline: highlight / open the level (playground)      |
| `Shift+Enter`               | Outline: open the node's details (playground)         |
| `Shift+Alt+F`               | Format the current `.krs` file (playground)           |

## See also

- [Core Concepts](../concepts.md) — the logical / physical / organizational
  dimensions the views render.
- [Guides](../guide/README.md) — task-oriented walkthroughs of designing,
  reading, and evolving a model.
- [Syntax reference](../spec/syntax.md) and
  [Tags & annotations](../spec/tags-annotations.md) — the `.krs` language the app
  renders.
