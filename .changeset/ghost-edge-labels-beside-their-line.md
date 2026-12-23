---
"@karasu-tools/core": patch
"karasu": patch
---

When a service has two labelled edges to the same card of another system, each label is now drawn on or right beside its own line on the service's page. Before, one label could lie across both lines and the other stand away from both (#4135). On a page crowded with such edges, a label that finds no position clear of the other faded lines is now left off the canvas and shown on hover, as `label-display: auto` already does for other labels, instead of being drawn across them.
