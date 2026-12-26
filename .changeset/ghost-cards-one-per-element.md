---
"@karasu-tools/core": patch
"karasu": patch
---

Two faded cards of another service or system are no longer drawn as one. In the entity view of a domain, two services that each have a `domain D` with an `entity c` shared one card, and the relations to both ended at it. In a service view, the same happened to the services `X."y.z"` and `"X.y".z`, and to a service of another system and a domain of another service whose ids join to one string. Each now has its own card and its own lines. In the entity view, where another domain on the canvas has the same label in a service with another label, the line under the card names the service too (`(Web › Account)`), and so does the title of the frame around several cards of one domain. The `data-node-id` of a card that shared its id is longer than before (`Y.D.c`), which `edge[to=…]` matches as it does the target as written, and that of a service of another system quotes a segment that contains a dot (#3490).
