---
"@karasu-tools/core": patch
"karasu": patch
---

The deploy view draws each edge between two services as a line of its own, with its own label and style, as the system view does. Before, it drew one line per pair, with the label of the first edge and the style of the last, so a sync edge could appear dashed and the other edges were missing. An edge from a service to itself is drawn as a loop beside its frame, not as a line across it. An `edge#<id>` rule now works in the deploy view, and the red of a cycle no longer moves to a line between other services with the same ids (#4497)
