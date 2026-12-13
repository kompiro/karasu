---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

An edge whose target exists is now either drawn or reported, whichever block declares it and however the target is spelled (#3655, #4036, #4038). One edge is not covered: from a `system` block to a top-level `domain`, which only the draw.io export draws.

- An edge between domains may spell its target as a whole path (`Ordering -> Shop.Billing.Invoicing`) and draws the same arrow as the bare id.
- A whole path into the system that declares the edge is drawn on that system's view: `Ordering -> Shop.Billing` like the bare id, and `Ordering -> Shop.Billing.Invoicing` as an edge to `Billing`. In a model with one system it used to show only after drilling into the source.
- A dotted target that names nothing warns `cross-system-ref-unresolved` in `service`, `domain` and `entity` blocks too, not only at `system` scope. Its message now says that the edge is not drawn.
- `edge-endpoint-not-at-scope` also covers edges that used to vanish without a word, such as a `domain` edge into another `system`, and its hint names a change that gets the edge drawn.
- An edge to the id of a `system` is no longer also reported as a reference to an unknown node.
- `edge[async]` and facet rules now reach an `entity` relation whose target is spelled as a path.
- With both services expanded in place, an `edge#` rule now reaches the edge between their domains.
- A two-way arrow (`A <-> B`, `A <--> B`) is now the error `two-way-edge`. It used to be read as `A -> B`, and `karasu fmt` wrote that back to the file.
- When two services hold a domain with the same id, a bare id on a domain edge names the sibling domain.
- A path keeps a quoted segment that holds a dot (`-> Shop."a.b".Core`) as one segment: the edge is drawn, and a hint quotes it the same way. A lone quoted id with a dot (`-> "a.b"`) is reported when no view draws the edge. Merging files keeps both `-> S.B` and `-> "S.B"`, which can name two nodes.
- A named import reads a whole path (`Ordering -> Shop.Billing`) like the bare id: `import { Billing }` brings that edge along, and a top-level `service Billing` joins the system that has it.
