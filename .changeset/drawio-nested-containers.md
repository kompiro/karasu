---
"@karasu-tools/core": patch
"karasu": patch
---

The draw.io export places a nested container inside its parent: it is stored relative to the parent's origin, where it used to open shifted right and down together with its cards (#3884). Every page and every cell also has an id of its own now. Two Japanese ids of the same length, such as `編集` and `公開`, or a service named after its system, used to share one, so an edge could attach to the wrong card. Edges that end on a container, which is every edge of the deploy page and the callers of a drill-down, are exported too, and so are edges between two systems (#4139); they used to be left out.

A service's drill-down frame now reaches down to its last caller, so a caller's arrow ends on the frame instead of in empty space below it (#4141). Two edges each way between services of two systems are drawn as one line, as they are inside one system; they used to lie on top of each other. With a facet selected, such an edge now reads its own cards to decide whether it is dimmed, not a card of the same name in another system. The deploy view joins two realized services when the edge between them is written inside a service block, as it does for the edge written at system scope (#4140). An edge from a service to one of its own domains no longer joins another system's service of the same name on the deploy view.
