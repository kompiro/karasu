---
"@karasu-tools/core": patch
"karasu": patch
---

A service expanded in place on the system view may now hold a domain whose id is taken by the service itself, by a user, by a service beside it, or by a domain of another expanded service (#4383). Every card is drawn, where one of the two used to be missing, and each line ends on the element the model names: a line to the service ends on its frame, not on the domain. Relations, the detail panel and the facet overlay tell the two apart as well, and compare mode names such a domain by its own path. In the SVG, such a card has a `data-node-key` attribute beside its `data-node-id`, and its lines have `data-edge-from-key` or `data-edge-to-key`; any other diagram is unchanged.
