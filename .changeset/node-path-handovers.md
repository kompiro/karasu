---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
---

Where two nodes share an id (`Shop.Api` and `Admin.Api`), these now reach the one you point at, not the first of the id (#2935):

- **The Outline**: a row highlights its own node, is the only row marked, and a double click opens its own node.
- **The jump to the definition**: _Jump to editor_ and Cmd/Ctrl+click open the file and the line of the card's own node. The children of a top-level node, and a top-level `domain`, `database`, `queue` or `storage` with what is in it, now open the imported file that declares them.
- **The cursor in VS Code**: the preview highlights the node the cursor is in, by its file and its place in it.
- **A deploy container**: a click on one that realizes `Admin.Api` highlights that node. It used to highlight nothing. The container carries the node's path in the new SVG attribute `data-realized-node-path`.
- **`owns` in the org view**: `owns Admin.Api` opens that node, also when the bare id `Api` stands for another one.
- **A ghost card** (a service of another system, a domain of another service): it highlights and jumps as the node it shows, whose path it carries in the new SVG attribute `data-source-node-path`. A click on one without children opens the details of that node.
- **A user beside an opened service** that shares its id with a domain of the service: _Jump to editor_ and Cmd/Ctrl+click open the user's own line, and in a compare that removes the domain a click still opens the details of the user.
- **A card removed in a compare**: a click on it no longer opens the details of another node that has its id.

A highlight with no card on the level on screen now highlights nothing, instead of another node of the same id.
