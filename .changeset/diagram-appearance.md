---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

Edges and ghost cards now look the same wherever they are drawn (#4019, #4023, #4055, #3495, #3660), and the ⊕/⊖ controls on a diagram have names for a screen reader (#4027).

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
