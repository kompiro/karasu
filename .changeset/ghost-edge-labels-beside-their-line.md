---
"@karasu-tools/core": patch
"karasu": patch
---

When a service has two labelled edges to the same card of another system, each label is now drawn on or right beside its own line on the service's page. Before, one label could lie across both lines and the other stand away from both (#4135). Some labels of such edges that were left off the canvas for lack of room are now drawn, across the border of a frame their line crosses.
