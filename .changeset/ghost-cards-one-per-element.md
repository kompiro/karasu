---
"@karasu-tools/core": patch
"karasu": patch
---

Two faded cards of another service or system are no longer drawn as one. In the entity view of a domain, two services that each have a `domain D` with an `entity c` shared one card, and the relations to both ended at it. In a service view, `X."y.z"` and `"X.y".z` shared one card. Each now has its own card and its own lines. The `data-node-id` of such a card quotes a segment that contains a dot; every other id is unchanged (#3490).
