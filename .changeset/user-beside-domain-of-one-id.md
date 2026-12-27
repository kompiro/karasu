---
"@karasu-tools/core": patch
"karasu": patch
---

The view of a service no longer loses a user whose id is also the id of a domain in the service: both cards are drawn, and the user's lines end on the user. The `data-node-id` of that user is then longer than before (`Shop.Order`); every other user keeps its id. A line to or from the service itself now ends on the service's frame, where it used to end on a domain with the service's id, and a facet of that domain no longer lights it (#4345).
