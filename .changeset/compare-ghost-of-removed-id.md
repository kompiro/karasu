---
"@karasu-tools/core": patch
"karasu": patch
---

Compare mode no longer draws one card for two nodes in the view of a service. A domain removed from the service and a domain of another service with the same id, as after moving a domain to another service, are now two cards, each with its own label, state and edges. The same goes for a user and a card of the other side that share an id (#4346).
