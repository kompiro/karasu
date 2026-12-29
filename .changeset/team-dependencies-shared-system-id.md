---
"@karasu-tools/core": patch
"karasu": patch
---

Team dependencies no longer mix a `system` with a node declared outside any `system` that has its id (`service Web` beside `system Web`) (#4441). A team that owns the service used to count as the owner of the system's children too, so an unowned child was left out of the list, and a dependency between two teams could appear that the model does not have. An unowned service outside, or a child of it, could be missing from the list in the same way. Where the ids are shared, the report writes the path of the outside node and of what is inside it with the prefix `__unassigned__.`, as the cards do.
