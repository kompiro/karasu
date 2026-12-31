---
"@karasu-tools/core": patch
"karasu": patch
---

The deploy view draws each edge between two services as a line of its own, with its own label and style, as the system view does. Before, it drew one line per pair, with the label of the first edge and the style of the last, so a sync edge could appear dashed and the other edges were missing. An edge from a service to itself is drawn as a loop beside its frame, not as a line across it. An `edge#<id>` rule now works in the deploy view, and the red of a cycle no longer moves to a line between other services with the same ids. A compile of the deploy view now warns `ambiguous-edge-base` where two of its lines share an id. In a compare of the deploy view, of two edges with one label that differ in a tag, the one that was removed is the one drawn as removed (#4497)
