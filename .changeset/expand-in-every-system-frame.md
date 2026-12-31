---
"@karasu-tools/core": minor
"karasu": minor
---

A service can now be expanded in place on a system view that draws several system frames, as on one with a single system: each service has a ⊕, and an expanded one has its frame, its lines and its ⊖, in every system frame and in the "Unassigned" one. Before, adding a second system or a top-level node beside an expanded service removed the service and every line that ended on it, with no button to close it again. A compare does the same, so a renamed system no longer loses the lines of its expanded services. In the library, `expandedContainers` expands the services of its ids in every system, where it took the first system only. With `groupBy` it is now ignored: every service stays a card with its lines, where an expanded one lost both. A system page no longer has a ⊕ that did nothing (#4096)
