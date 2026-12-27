---
"@karasu-tools/core": patch
"karasu": patch
---

In a model with one system, a service expanded in place on the system view may now hold a domain whose id is taken by the service itself, by a user, by a service beside it, or by a domain of another expanded service (#4383). Every card is drawn, where one of the two used to be missing, and each line ends on the element the model names: a line to the service ends on its frame, not on the domain. Relations, the detail panel and the facet overlay tell the two apart as well, and compare mode names such a domain by its own path. In the SVG, a domain card that cannot use its id as its key on the canvas has a `data-node-key` attribute beside its `data-node-id`, and its lines have `data-edge-from-key` or `data-edge-to-key`. So has a card whose id a card of an earlier system has. A line whose end is written as a path, such as one to another system, has a `data-edge-to-key` too, as its `data-edge-to` reads `Shop.Api`. Every other card and line has none of them, and its id is its key.

Six more fixes:

- In a model without a `system` block, expanding a service draws its frame, the lines to it and the ⊖ button. Before, the lines disappeared and the service could not be collapsed from the diagram.
- In compare mode, where the two sides have the same one system, a removed domain is drawn in the frame of its service, not loose beside it. A service that lost or gained all its domains is drawn as its frame, and no longer as an added or removed service as well.
- On the system view, a card no longer takes the annotation of a service, such as `@deprecated`, because a domain of that service has its id.
- With two systems that each have a service of one id, Relations and hovering a card take only the lines of that card. Before, they took the lines of both (#4411).
- When one edit removes the node that Relations or the detail panel is open on and adds one with its id in another system, both now close. Before, Relations moved to the new node (#4414).
- A line between two systems now belongs to both of its cards. Before, Relations left it out at both, hovering lit it only from the card it starts from, and pressing the line opened nothing.
