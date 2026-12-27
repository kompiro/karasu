# karasu-vscode

## 0.7.0

### Minor Changes

- 27296b7: Where `import { Api }` puts its node no longer depends on the order of the `import` lines (#4047, ADR-4047). An id without a path is now placed after all the other imports of the file.

  Look at your diagram again if a file writes `import { Api }` above a line that brings the `system` that `Api` goes into, or that adds `service Api {}`, an edge from or to `Api`, or a part of it (`import { S.Api.Order }`) to a `system`, also to one the file declares itself:

  - `import { Api } from "lib.krs"`, where `Api` is inside `system S`, above a line that brings `system S`: `Api` used to be missing from the diagram, and is now drawn in `S`.
  - `import { Api } from "api.krs"`, where `Api` is a top-level `service`, above a line that brings `service Api {}`, an edge from or to `Api`, or, where no other `system` asks for `Api`, a part of it in a `system S`: the definition used to stand outside `S`, and is now in it. A `node-id-multiple-locations` warning about the two goes away.
  - Either import above a line that brings another `Api` with content of its own in `system S` (for a top-level `Api`, only where no other `system` asks for it): this is now the `duplicate-node-in-system` error, and the diagram does not draw. It already was with the two lines the other way round. Remove one of the imports, rename one `Api`, or write the one in `S` as `service Api {}` to have it filled.

  Where a node named by its id collides with one that another import form brings, the error now points at the one named by its id, and the other one stays, whatever the order. Of two that are both named by their ids, the one from inside a `system` stays. The order of the nodes, and with it their place in the diagram, can change where a file mixes `import { Api }` with other imports, or names both a node inside a `system` and a top-level `service`. A `database`, `queue` or `storage` in a `system` is put together instead of colliding: where two files at the same distance from the entry both give it a `label` or `description`, the one you import by its id now gives way to the one another import form brings, even where its line is first. `import { S }` of a whole `system` and `import { unit }` of a deploy unit are placed at their line, as before.

- d889a15: When two files give a `system`, `deploy` or `organization` block different `label` / `description` values, the warning (`KRS013`) now also says where the value in use is declared. The CLI prints it on an indented line under the warning, and the list under the diagram shows it under the message. `karasu check --format json` has a new `related` array on every diagnostic, `[]` when there is nothing to point at; `schemaVersion` stays `1` (#3762).
- 4d1ec61: Diagnostics show their ID (`KRS012`) in the editor and the app, the same one the CLI prints (#3712).

  - VS Code's Problems panel shows `karasu(KRS012)`, and the ID links to the diagnostics catalog on the documentation site.
  - In the app, the one `karasu serve` opens and the preview in VS Code included, each row of the diagnostics list shows the ID right after the severity icon, linking to the same page.
  - The link follows the locale; the ID does not.

- 91d04bc: Diagnostics no longer cover the diagram in the app (#3179).

  - Parse errors, warnings, and informational messages share one list under the diagram, with a count per severity in its header. This applies to the app `karasu serve` opens and to the preview in VS Code too.
  - The list starts closed when a model has only informational messages, and open when it has an error or a warning. After that it opens and closes only when you press the header, and an open list keeps its height, so the diagram keeps its size while you type.
  - A model with nothing to report shows no list, and the diagram takes the whole height. The header appears with the first finding.
  - The `diagnostics` topic of `karasu reference` describes the new list.

- 55ed845: The preview (`karasu serve`, and the diagram in VS Code) opens a diagram with all of it inside the pane (#3883). A diagram taller than the pane used to be fitted to its width only, with the top and bottom cut off. **⤢ Fit** in the toolbar, or `Shift+1` outside VS Code, goes back to the whole diagram after zooming or panning. The wheel now zooms around the cursor, up to five times the natural size, and a redraw of the same diagram (a collapse, a group by, an edit) keeps the size it was zoomed to. **⇄ Relations** no longer covers a card drawn smaller than itself, and stays inside the pane on a card larger than it.
- 1f771db: A link to a team names its organization, so two teams of one id each have their own (#4241).

  - A team's link is `#krs-org-<organization>.<team>` in the app, in shared links and in the exported SVG. With a team `T` in `A` and in `B`, reloading on `B`'s `T` stays there, and its card in the exported SVG opens its own contents.
  - **Links made before keep working.** `#krs-org-<team>` opens the team it always has, in the app and in the SVG.
  - In an exported SVG the `id` of a team's level is the new form. A script or stylesheet that looks up `krs-org-<team>` now finds the group inside that level that holds its drawing.
  - A team whose id is `tree` or `root` reopens on a reload. The app opened Tree View or the top level instead.
  - A link into a file that has no system opens the team, tab and highlight it names. The app could replace them with the top level of the tab it chooses for such a file, as it did for a link shared on a team of a model that has only organizations.
  - `drill-anchor-shared` (KRS119) is reported in the org view only when both the organization and the team id agree once symbols are replaced.
  - `@karasu-tools/core` exports `orgAnchorId`, `anchorPathIndex` and `buildOrgAnchorIndex`, and `ShareTarget` has an optional `organization`.

- 3c53bc1: Raise the minimum VS Code version to 1.150. `engines.vscode` keeps tracking
  `@types/vscode`, so the extension is typechecked against exactly the API level it
  advertises. VS Code auto-updates, so hosts at or above 1.150 are the norm; installs
  on 1.140 through 1.149 stay on the previously published version.

### Patch Changes

- 9e82e35: Edges and ghost cards now look the same wherever they are drawn (#4019, #4023, #4055, #3495, #3660), and the ⊕/⊖ controls on a diagram have names for a screen reader (#4027).

  - An edge to a system drawn on the left of its source now leaves and arrives on the sides that face each other. It used to run through both cards, which hid the arrowhead.
  - On a root of several systems, a path into another card of the same system (`Api -> Shop.Web.Catalog`) is placed with that system's other edges, as in a model with one system. The draw.io export of that root has the edge too.
  - The cards of a ghost system and the ghost entities of the entity view take the colours of the node they show, the author's style rules included. They used to be grey.
  - An arrow into another system ends on the outline of a `queue` or `storage`, not on the box around it.
  - Where one `->` and one `-->` join a card and a ghost, or two cards of two systems on the root, the sync edge is solid and the async one dashed. Both used to be drawn alike.
  - An edge that arrives from a ghost follows the style rules that name its source (`edge[from=Web]`), and an edge from a service to a user points at the user on the service's page.
  - The description, links and facets of an edge between two systems are in the SVG of the root, as on the other pages.
  - An arrowhead keeps its size when its line widens, such as under the pointer in the app.
  - `compile()` with the `viewPath` of a system draws the edges that its domains imply, as the root view does.
  - The ids of the arrowheads in an SVG now name the colour and the width of the line (`arrow-_23666666-1_2e5`). `arrow-default` is gone.

- 0018dae: `edge-endpoint-not-at-scope` agrees with the diagram in more places, and its hint can be followed as written.

  - An edge between two children of the block that declares it, such as `lines -> orders` in a `database`, is drawn on that block's view and no longer reported. A target spelled as part of a path (`DB.orders`) is now only reported, like everywhere else (#4050).
  - The hint to move an edge to its source block names the block and the whole edge to write there, with the arrow of the edge (`->` or `-->`). It used to suggest `App { -> Orders }`, which a `client`, `user` or store block does not accept, or a target that was reported again after the move. An entity's domain is quoted where it has to be (#4052).
  - A source written as a quoted path (`"Shop.Api" -> Web`) is reported. It used to be dropped without a word (#4062). So are two other edges that vanished: one from an `entity` written in a `usecase` beside it, and one in a top-level `client` that shares its id with another top-level block.
  - A bare `resource` that names an entity of an imported definition resolves when several systems use the definition. It used to warn `unassigned-resource` once per system, and the diagram lacked the edge to the entity's store (#4127).

- cc607cd: Picking a direction for an edge in the preview (right-click an edge) now takes effect when a later rule in the style sheet also sets that edge's direction, and no longer changes text inside a quoted name, a string value or a comment that happens to look like the rule. In VS Code, which writes the sheet to disk, a second pick for an edge whose endpoint id contains `{` or `}` updates the rule instead of adding another one (#3524).
- a1eaf3d: An edge whose target exists is now either drawn or reported, whichever block declares it and however the target is spelled (#3655, #4036, #4038). One edge is not covered: from a `system` block to a top-level `domain`, which only the draw.io export draws.

  - An edge between domains may spell its target as a whole path (`Ordering -> Shop.Billing.Invoicing`) and draws the same arrow as the bare id.
  - A whole path into the system that declares the edge is drawn on that system's view, on the root and on the system's own page: `Ordering -> Shop.Billing` like the bare id, and `Ordering -> Shop.Billing.Invoicing` as an edge to `Billing`. In a model with one system it used to show only after drilling into the source.
  - `Ordering -> Shop.Billing` also counts like the bare id where it did not: the deploy view draws its arrow, a cycle through it warns `cyclic-dependency` (#4054), and a client that `handles` a domain of `Billing` no longer warns `unresolved-handles`.
  - Style rules name a target that stands beside the source by its own id, whichever way the model writes it: use `edge[to=Billing]` and `edge#Ordering->Billing`. In a model with several systems `edge[to="Shop.Billing"]` used to match such an edge and no longer does.
  - A dotted target that names nothing warns `cross-system-ref-unresolved` in `service`, `domain` and `entity` blocks too, not only at `system` scope. Its message now says that the edge is not drawn.
  - `edge-endpoint-not-at-scope` also covers edges that used to vanish without a word, such as a `domain` edge into another `system`, and its hint names a change that gets the edge drawn.
  - An edge to the id of a `system` is no longer also reported as a reference to an unknown node.
  - `edge[async]` and facet rules now reach an `entity` relation whose target is spelled as a path.
  - With both services expanded in place, an `edge#` rule now reaches the edge between their domains.
  - A two-way arrow (`A <-> B`, `A <--> B`) is now the error `two-way-edge`. It used to be read as `A -> B`, and `karasu fmt` wrote that back to the file.
  - When two services hold a domain with the same id, a bare id on a domain edge names the sibling domain.
  - A path keeps a quoted segment that holds a dot (`-> Shop."a.b".Core`) as one segment: the edge is drawn, and a hint quotes it the same way. A lone quoted id with a dot (`-> "a.b"`) is reported when no view draws the edge. Merging files keeps both `-> S.B` and `-> "S.B"`, which can name two nodes.
  - A named import reads a whole path (`Ordering -> Shop.Billing`) like the bare id: `import { Billing }` brings that edge along, and a top-level `service Billing` joins the system that has it. An edge that names the child in a way no view draws (`Ordering -> Billing.Invoicing`) comes along too, so it is reported in the importing file.
  - Two edges between the same two blocks that have different labels are both drawn when a `service` or a `domain` declares them. They already were when the `system` declares them. The second one used to disappear without a report.
  - The same edge written as `A -> B` in one file and `A -> S.B` in another is one arrow after an import.
  - Two `system` blocks with one id in one file keep their own edges on the root, and the nodes of the second one have pages of their own. The edges of the last block used to replace those of the others, and compare mode paired the first block of one side with the last of the other.
  - In the SVG files that hold all pages, two edges between the same two ids on two pages no longer take each other's colour.
  - In the same files, an `edge#` rule now reaches its edge, as it does in the app (#4097). `karasu render` and `karasu check` warn `ambiguous-edge-base` when two edges on a page of the file share the id that such a rule would name. The app already did.
  - A style rule for some edges (`edge#main`, `edge[to=Billing]`, `edge[facets=pii]`) no longer also colours edges without a style of their own, such as the derived arrows of the deploy view (#4095).
  - draw.io export: each edge of a page has a cell id of its own. Where several edges join the same two cards (a sync and an async one, or two paths into one service), the first keeps its id and the later ones end in `_2`, `_3`, and so on. They used to share one id.

- 9a954ba: Formatting keeps two spellings it used to break: `import { store }` stays bare instead of becoming `import { "store" }`, which does not parse, and a tag with a space, such as `["my tag"]`, keeps its quotes instead of being read back as two tags. `constructor`, `toString` and the other names of JavaScript object members can now be written without quotes as an id, a tag or an import name; they used to be a parse error, and formatting `service "constructor"` removed the quotes and left a file that did not parse (#4014).
- 1d9e4e7: Importing a part of a block and the block itself now gives one complete block, in either order (#3846). `import { Shop.Api.Order } from "lib.krs"` followed by `import "lib.krs"` used to report `duplicate-node-in-system` and drop the rest of `Api`; followed by `import { Shop.Api }` it dropped the rest without a diagnostic. A part and the whole of one `database` / `queue` / `storage` no longer report `infra-redeclared-across-files`, and a `table` / `queue-item` / `bucket` another file declares again is reported once (`infra-leaf-redeclared-silently`), also when a file imports it twice. Naming a top-level `service` twice, or after another file already brought it, draws it once (#4030).

  Some things can look different in an existing model. When two files bring parts of one `service` or `domain` and a child of each has the same id, that child is now a `duplicate-node-id-parent` error and the rest is merged; where a path import was followed by a named import, the child used to disappear without a word. A path import into a top-level `service` / `domain` no longer adds to a same-id block another file declares: the two stand side by side, with a `node-id-multiple-locations` warning for a `service`. Put the block in a `system` to keep collecting its parts into one. A `service` named by a path import and then imported from a file that declares it shows the `label`, tags and annotations of that file, where it used to keep those of the file the path named. A file that imports a part of a `service` from one file and then the `service` itself from another now brings the second one as a declaration: where the first file's `service` is imported as well, that is a `duplicate-node-in-system` error in either order, where one order used to pass. A `service` without content no longer empties one that a system already completed from another file.

- 6a36f9e: `import { Api } from "lib.krs"`, where `lib.krs` has `Api` inside `system S` and the importing file has no `system S`, neither its own nor from another `import` line, brings nothing in. It used to do so without a word; it is now the warning `import-target-not-placed` (KRS118), which gives the entry to write instead, `{ S.Api }` (#4047). The diagram stays as it was.
- 7b4c8a2: An import that names a node whose id another declaration already has is now reported when the two cannot be one node, as an import of the whole file always was (#4044). A `service` without content is filled by a `service` that has some, and is no error. A `system` with two that cannot be one used to draw without a word, with one of the two missing or with both side by side. It is now an error, and the diagram does not draw until one of them is renamed or no longer imported:

  - `import { S.Api }`, or `import { Api }` of an `Api` inside `system S`, where `system S` has another `Api`: `duplicate-node-in-system`, unless both are `service`s and at least one of them has no content. Two declarations of any other kind except `database` / `queue` / `storage` (see the end), such as `client Web {}` in two files, collide even when both are empty. The second one used to be left out. Below a `system`'s own children, such as `import { S.Api.Order }`, it is `duplicate-node-id-parent`.
  - Two kinds at one id, such as `client Api` and `service Api` in one `system`: the same errors. The two used to be drawn side by side, and `import { S.Api.Order }` used to put `Order` into the `client`. These collide whether they have content or not.
  - `import { Api }` of a top-level `service` where the only `system` for it has an `Api` with content of its own: `duplicate-node-in-system`. The definition used to replace that content. To let an import fill the service, declare it without content (`service Api {}`).

  In a migration, where `system New` declares `service Api {}` and `system Legacy` has an `Api` with content, `import { Api }` now fills the one in `New` and leaves `Legacy` as it is; it used to replace both. Write an annotation such as `@deprecated` on the `Api` of `Legacy` that has the content: a second `service Api @deprecated {}` in `Legacy`, without content, asks for the definition too, and the two collide. `import { S.DB }` of a `database` / `queue` / `storage` that another file declares too now merges the two, with an `infra-redeclared-across-files` info, where the second one used to be left out.

  The `duplicate-node-in-system` error now has the file and line of the declaration that is left out, as `duplicate-node-id-parent` has. It had no location, whichever import form brought the second declaration.

- cd13f32: A link to a node with a Japanese or other non-ASCII id opens that node (#4138).

  - In the SVG with all views, two nodes whose ids have the same number of characters (`編集`, `公開`) shared one link, so one card opened the other's contents. The link now keeps the letters and digits of every script: `#krs-system-編集`.
  - In the app, reloading the page, going Back or Forward, or opening a shared link while inside such a node returned to the top level. It now opens the node.
  - Links to ASCII ids are written as before and open the same node, except in the shared case below. An old link in which a non-ASCII id had become underscores (`#krs-system-__`) opens the top level, unless exactly one id of the model has that anchor.
  - Symbols and spaces still become underscores, so ids that differ only in them (`a/b`, `a.b`) share a link. The SVG now links only the first of the two cards, instead of opening the wrong contents from the second, and the new warning `drill-anchor-shared` (KRS119) names the node left without a level of its own. A node whose id is `root` gets the same warning. In the app, a link to such an id (`#krs-system-a_b` for `a/b`) opens its node, as long as no other id of the model shares the link; when one does, the link opens the top level rather than the other node. This holds for an ASCII id too: with both `a_b` and `a/b` in the model, `#krs-system-a_b` opens the top level.
  - `@karasu-tools/core` exports `modelAnchorIds` (every id of a model a link can name, by view) and `anchorIdIndex` (the id each link names), and the org compile result carries `anchorIds`.

- ec9fcf9: Editing a team or member that sits inside another team now updates the Org tab's Tree View right away, in the app `karasu serve` opens and in the VS Code preview (#4322). A changed label or color stayed as it was until another edit changed the org diagram. The deploy block selector also lists an empty `deploy` block as soon as it is added.
- cb511e6: Dragging the diagram from a card no longer selects the card's text (#4060). The node's detail panel and the Relations canvas keep their text selectable. On the Relations canvas, a long label now wraps before it reaches the next card, in Japanese as in English (#4087). `estimateTextWidth` takes an optional width for a CJK character.
- 2c7d78f: Pasting an organization-only model into a cleared editor now opens the Org tab instead of staying on an empty System tab in the app `karasu serve` opens, and the VS Code preview follows the same edit (#4314). Edits that change the model but not the drawn level now reach the rest of the app too: the Group by menu, the facet controls, the outline and the CRUD matrix no longer keep the previous model until something redraws.
- 4a3fa53: An edge that names another block as its source is an error in a `service` or `domain`, and no longer counts as a team dependency. One in a `domain` no longer gives an arrow between two services or a ghost domain either. It used to, when its target was a domain of another service, and the app's draw.io export showed both (#4142).
- d426a59: Remove the in-app Chat panel from the karasu app (#3978). The app that `karasu serve` and the VS Code preview bundle no longer depends on the Anthropic SDK, so its entry is gone from the bundled third-party notices. The team contact convention in the `tags-annotations` topic of `karasu reference` no longer describes Chat queries; to have an AI write `.krs`, use the `karasu-author` or `reverse-architecture` skill.
- 85608b2: Jumping from a team or member card to its definition now opens the clicked one when another organization has a team of the same id, instead of the first team of that id (#4237).
- a85ef73: A `service` without content, such as `service Api {}` in a `system`, is now also filled by its definition in the same `system` of another file (#4045), and not only by `import { Api }` of a top-level `service`. `import "lib.krs"`, `import { S }`, `import { S.Api }` and `import { Api }` all fill it, where they used to report `duplicate-node-in-system` or leave `Api` empty without a diagnostic. A part added by a path import (`import { S.Api.Stock }`) stays when the definition arrives, where it used to disappear without a diagnostic. A top-level `service Api {}` is filled by a top-level definition instead of being drawn beside it.

  The tags and annotations written on the service without content still win over the definition's, in whichever order the two arrive, and its facets are now added to the definition's instead of being dropped. An annotation keeps the parameters it was written with. The `label` and the other properties are the definition's; a `label` or `description` that the definition does not write is taken from the service without content (#3720).

  Some things can look different in an existing model. Two files that both declare `service Api {}` in one `system` no longer report `duplicate-node-in-system`: they are one `Api`, with the tags and annotations of the first that has some, and the `label` and the other properties of the first. The same holds when one definition completes both. A definition that arrives after a part and brings a different child with the same id reports `duplicate-node-id-parent` for that child. A definition named by its id (`import { Api }`) goes to the systems that ask for it: those that declare the service without content, and those that have an edge of their own from or to it and neither an `Api` with content of their own nor one of another kind. Only where none asks does it go to the systems where a path import put the service or parts of it, unless that brought content written inside a `system`.

  A `service` that two systems only point at by their edges is one declaration, also when its definition, a declaration without content and parts from path imports arrive separately. It no longer gets a `node-id-multiple-locations` warning then, in whichever order they arrive. A system that declares the service itself still counts as a second declaration, and so do two systems that hold different parts of it while no definition has arrived. Where one definition completes a `service` that one system marks `@deprecated` and another `@migration_target`, a link to one of its domains by id alone now opens the one under `@migration_target`, as it does when one file declares both.

- a7b88ba: The app no longer lands on an empty tab when it opens a file (#4289). A file with a `system` opens on the System tab even right after an organization-only or deploy-only file, and an organization-only or deploy-only file opens on its own tab every time it is opened, not only the first time. Going Back from such a file no longer stops at its empty System tab.
- 54a54e4: Move the bundled language client to `vscode-languageclient` 12, which uses `minimatch` 11 and so drops the `minimatch` 10 code that GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 affect. The client's API and the language server protocol are unchanged.
- ef29d40: Bundle `minimatch` 11.0.10 with the language client, out of the range that GHSA-3924-r96c-gp9w affects (11.0.6 to 11.0.9).
- e4d165e: When a file the extension loads from its own folder is missing (the language server, or the preview bundle that used to leave a blank preview), the extension now logs every path it tried, in the extension host log and the "karasu Language Server" output channel.
- Updated dependencies:
  - @karasu-tools/core@0.6.0
  - @karasu-tools/i18n@0.0.1
  - @karasu-tools/lsp@0.1.0

## 0.6.0

### Minor Changes

- e2c474a: A usecase can reference the local storage a client declares (#3794, experimental). Give the storage line an id, `resource opfs Projects "/meta/projects.json"`, and a usecase's `resource WebApp.Projects` resolves to it instead of raising `unresolved-resource-ref` (KRS048). The domain view labels it `<name> (<storageKind>)`, the CRUD matrix gets a column per identified storage, `karasu coverage` reports a `clientStores` section, the detail panel lists each storage's id and the usecases that reference it, and the language server completes and jumps to storage ids. New diagnostics: `resource-target-ambiguous` (KRS115) and `client-resource-duplicate-id` (KRS116). `extractCrudMatrix` / `extractCoverage` take an optional model-wide `physicalTargets` index, which the compile result now carries. A promoted resource card is now sized for the label it draws, so a long infra or client storage label no longer overflows its box. The language version stays 2.0.

### Patch Changes

- 2a77c5f: The bundled language client and server move to `vscode-languageclient` / `vscode-languageserver` 11.0.0 together (LSP protocol 3.18.5 on both sides). This picks up upstream fixes for startup and shutdown races, for a server process that exits before connecting, and for line offsets when an incremental edit forms CRLF across edit boundaries.
- 753d9b3: When the extension cannot find its language server, the "karasu Language Server" output channel now says so, in the editor's language, and lists every path it tried, instead of the server silently never answering (TPL-1024).
- 8f3d4e7: The extension now has a pre-release channel on the Marketplace, built from `main` every Wednesday and published when what the extension ships changed. The README explains how to switch to it (#2940).
- Updated dependencies:
  - @karasu-tools/core@0.5.0
  - @karasu-tools/i18n@0.0.1
  - @karasu-tools/lsp@0.1.0

## 0.5.0

### Minor Changes

- b2bfd66: Right-click an edge in the preview to set its direction, as in the web app (#3313). The rule is written into the style sheet's editor, adding the `@import` and the sheet when there is none; nothing is saved, so the editor's undo takes it back, and a write never overwrites what you typed in the meantime.
- 45e217d: The preview is now the same preview as the web app (#3312, slice B of #2996): pan and zoom, the CRUD view, facets, collapsing, the edge detail panel, and hovering an edge to trace it all work in VS Code. Unsaved edits show up as you type, in the open file and in the files it imports. Cmd/Ctrl+click jumps to a node's definition even when it lives in an imported file, and a drill or a view switch is kept while you edit. The preview follows VS Code's theme and display language; the Icon Mode toggle stays on its toolbar.

### Patch Changes

- Updated dependencies:
  - @karasu-tools/core@0.4.1
  - @karasu-tools/i18n@0.0.1
  - @karasu-tools/lsp@0.1.0

## 0.4.0

### Minor Changes

- 02de903: **`.krs language v1.0` → `.krs language v2.0`.** This release implements language v2.0, the first breaking language major after the v1.0 freeze. `karasu --version` reports it on its second line. (#2677, #2924)

  - **The tag and annotation vocabularies are closed to the tool's own.** A non-builtin tag or annotation still parses but has no effect, and is warned (`tag-not-builtin` / `annotation-not-builtin`). A `.krs.style` rule whose selector names one **matches nothing** (`style-tag-selector-not-builtin` / `style-annotation-selector-not-builtin` say so). Migrate such a rule to a facet: declare `facet <id> { … }`, write `facets <id>` on the elements, and select `[facets=<id>]`. Specificity is unchanged.
  - **`facet` and `boundary` are core notation**, no longer experimental. `facet` is the only user extension point of the vocabulary; `boundary` (the declaration, `contains`, the scoped declaration and the `boundary` / `boundary#<id>` style selectors) now carries a backward-compatibility promise too. (#2678)
  - **Two forms v1.x only warned about are rejected as errors.** A logical node nested where its parent cannot contain it (for example a `usecase` directly in a `service`) is a `node-not-in-context` error and is left out of the model; `unassigned-usecase` is retired, because its only case is now that error. A misspelling of a builtin annotation (`@depracated`) is an `annotation-possible-typo` error. To migrate, clear these two diagnostics while still on v1.x, before upgrading.
  - **An error means syntax karasu does not accept, and nothing new is drawn while one stands.** The VS Code preview now keeps the last valid diagram for the same view, as the app already did; `karasu render` / `karasu subtree` write nothing and exit 1.
  - `karasu translate --from openapi` and `--from db --emit-bindings` put their usecases in a provisional domain so their output stays valid.

- 58cc8c5: Raise the minimum VS Code version to 1.140. `engines.vscode` keeps tracking
  `@types/vscode`, so the extension is typechecked against exactly the API level it
  advertises. VS Code auto-updates, so hosts at or above 1.140 are the norm; installs
  on 1.137 through 1.139 stay on the previously published version.

### Patch Changes

- cd2f48c: `THIRD_PARTY_NOTICES.md` now lists the dependencies of the karasu packages each bundle carries, so the license texts of `smol-toml`, `yaml` and `vscode-languageserver` ship with the code that uses them (#3137). The CLI's notices no longer list `@resvg/resvg-wasm`, which the CLI does not ship.
- Updated dependencies:
  - @karasu-tools/core@0.4.0
  - @karasu-tools/i18n@0.0.1
  - @karasu-tools/lsp@0.1.0

## 0.3.0

### Minor Changes

- afb3f03: Raise the minimum VS Code version to 1.137. `engines.vscode` keeps tracking
  `@types/vscode`, so the extension is typechecked against exactly the API level it
  advertises. VS Code ships weekly and auto-updates, so hosts at or above 1.137 are
  the norm; installs on 1.125 through 1.136 stay on the previously published version.

### Patch Changes

- 612aa45: Preview drill-down and the detail panel resolve the clicked card by its
  `data-node-path` (#2917): with two same-named services in different systems,
  clicking the card inside `Admin` now drills into `Admin` and shows `Admin`'s
  metadata, instead of the bare-id winner. Cards without a path behave as before.
- Updated dependencies:
  - @karasu-tools/core@0.3.1
  - @karasu-tools/i18n@0.0.1
  - @karasu-tools/lsp@0.1.0

## 0.2.0

### Minor Changes

- 840d44e: Register the built-in icon set inside core, so `shape: url("<name>")` and icon display mode draw the icons on every surface — `karasu render` / `karasu diff` / `karasu serve`, the VS Code preview, and any embedder of `@karasu-tools/core` — not only in the browser app.

  A `url()` that names no registered icon is now reported as a new `style-unknown-icon` warning at the declaration (app warning panel, VS Code Problems via the LSP, `karasu lint-style`, `karasu render`) instead of silently drawing a `box`. `karasu render` now prints the position of any warning that carries one, the way it already prints a diagnostic's.

  Core gains `registerBuiltinIcons()` and `resetRegistryToBuiltins()` for embedders and tests that clear the shape registry (#2802).

- 4613295: Export a `NODE_DETAIL_KIND_ICON_NAMES` kind→icon-name map from `@karasu-tools/core`, the single source of truth for the node detail panel's header pictogram (each surface maps the icon name to its own form — an SVG pictogram in the app, an emoji glyph in the VS Code webview). This resolves the panel's kind→icon divergence in the VS Code preview (#2068): a `usecase` node no longer shares `domain`'s icon, and `store` nodes now get a distinct icon instead of the generic `■` fallback. The two renderers can no longer silently drift because they consume the same exported map.
- 4613295: The VS Code preview's node detail panel now also renders the Storage resources and Capabilities sections (for `client` nodes) and the Migration intent section (`@deprecated`/`@experimental`/`@migration_target`), matching the app's `NodeDetailPanel` layout and section order — previously the webview panel omitted all three entirely (#2068). The app-only `annotationDiff` section (used by the diff viewer) is intentionally not added: the VS Code extension has no diff-view surface to feed it.
- 36cf3a6: Raise the minimum VS Code version to 1.125. `engines.vscode` now tracks
  `@types/vscode`, so the extension is typechecked against exactly the API level it
  advertises. VS Code ships weekly and auto-updates, so hosts at or above 1.125 are
  the norm; installs on 1.111 through 1.124 stay on the previously published version.
- 73e93a0: The preview WebView's node detail panel now localizes its labels to VS Code's
  display language, matching the app's detail panel. Section titles (Links,
  Storage resources, Capabilities, Migration intent), the close button, and the
  "Jump to editor" / "View in Deploy diagram" buttons are resolved from the
  shared i18n catalog per `vscode.env.language` instead of being hardcoded
  English. This also fixes two pre-existing parity glitches under English: the
  Deploy-nav button previously showed Japanese text and "Jump to editor" was
  missing its ↗ icon. (#2074)

### Patch Changes

- 8722698: Update the in-browser playground link in the README to the new custom domain `https://karasu.kompiro.dev/` (migrated from `karasu.pages.dev`, #1809).
- 62571e1: A `client` owned by a team now shows the `👥` owner chip on its system-view card and the team row in the detail panel, and a `client` a deploy unit `realizes` now gets the deploy-view jump button — both were silently dropped even though `owns` / `realizes` resolved (Issue #2157, following ADR-1720). The chip and the detail panel now show the team's declared `label` (falling back to its id), matching how `Group by: team` frames title themselves; navigation still resolves by team id.
- 2c83d44: Draw an unpainted container frame in the theme's chrome instead of the cascade's card default (#2662). A group frame and a ghost ancestor container took their title and outline from `DEFAULT_NODE_STYLE`, which is hard-coded to the dark palette, so on the light theme the title was near-white (`#F9FAFB`) on a white canvas. Both now fall back to the chrome palette's `textPrimary` / `mutedBorder`, the roles `org-tree-renderer.ts` already names for the same two jobs. A colour any rule names is unaffected: the fallback is chosen from which properties the cascade applied, so naming the base hex on purpose is honoured rather than read as silence.
- f86dbce: Code completion now offers the missing broadly-usable declaration keywords (`entity`, `capability`, `boundary`, `database`, `queue`, `storage`, `import`, `legend`) and keeps the deploy-block keyword `store`. Block-scoped keywords (`from`, `contains`, `swatch`, …) remain excluded from the flat suggestion list pending context-aware completion.
- 35e3515: Move the language client and server to the 10.x line together, so both sides of the extension speak LSP protocol 3.18.2. They were on 9.x, and the two packages pin the protocol exactly — taking either side alone leaves the client and server disagreeing about the protocol version, which makes editor ↔ preview cursor sync land on the wrong line rather than not move at all (#2337). Nothing user-facing changes on its own, but the pair now moves as a unit, and Dependabot groups the three packages so a future update cannot split them again.
- 2b4b7bb: Resolve the display language by the whole primary subtag instead of a `ja` prefix, so a user whose environment reports Javanese (`jav`, `jav-ID`) or Jamaican Creole (`jam`, `jam-JM`) gets the English fallback rather than a Japanese UI. Japanese keeps resolving from every form the surfaces report, including the POSIX modifier (`ja@cjknarrow`) and Windows' `Japanese_Japan.932`.
- 166a983: The detail panel's "Open deploy view" now highlights the container that
  realizes the service. The preview's highlight message names the attribute it
  matches on (`data-realized-node-id` for a jump into the deploy view,
  `data-node-id` otherwise), so the container is found from the node's id
  regardless of how the container's own id is spelled (#2818).
- Updated dependencies:
  - @karasu-tools/core@0.3.0
  - @karasu-tools/i18n@0.0.1
  - @karasu-tools/lsp@0.1.0

## 0.1.3

### Patch Changes

- 7b8ca40: Fix broken screenshot links in the VS Code Marketplace README. The README used relative image paths (`images/screenshots/…`), which `vsce` rewrote to repository-root URLs (`…/raw/HEAD/images/…`), ignoring the `packages/vscode` monorepo directory — so they 404'd on the Marketplace. Use absolute `raw.githubusercontent.com` URLs that resolve to `packages/vscode/images/…`.

## 0.1.2

### Patch Changes

- Updated dependencies:
  - @karasu-tools/core@0.2.0
