---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

An edge whose target exists is now either drawn or reported, whichever block declares it and however the target is spelled (#3655, #4036, #4038). One edge is not covered: from a `system` block to a top-level `domain`, which only the draw.io export draws.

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
