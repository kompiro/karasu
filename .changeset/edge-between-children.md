---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

`edge-endpoint-not-at-scope` agrees with the diagram in more places, and its hint can be followed as written.

- An edge between two children of the block that declares it, such as `lines -> orders` in a `database`, is drawn on that block's view and no longer reported. A target spelled as part of a path (`DB.orders`) is now only reported, like everywhere else (#4050).
- The hint to move an edge to its source block names the block and the whole edge to write there, with the arrow of the edge (`->` or `-->`). It used to suggest `App { -> Orders }`, which a `client`, `user` or store block does not accept, or a target that was reported again after the move. An entity's domain is quoted where it has to be (#4052).
- A source written as a quoted path (`"Shop.Api" -> Web`) is reported. It used to be dropped without a word (#4062). So are two other edges that vanished: one from an `entity` written in a `usecase` beside it, and one in a top-level `client` that shares its id with another top-level block.
- A bare `resource` that names an entity of an imported definition resolves when several systems use the definition. It used to warn `unassigned-resource` once per system, and the diagram lacked the edge to the entity's store (#4127).
