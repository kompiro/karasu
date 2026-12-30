---
"@karasu-tools/core": patch
"karasu": patch
---

On the system view, adding a second system or a top-level node no longer removes a service that is expanded in place, and every line of the diagram with it. While the diagram has several system frames, the service is drawn closed, as its card with its lines, and it is open again when one frame is left. A compare whose two sides have different systems does the same. In the library, `expandedContainers` has no effect on such a diagram; before, the first system was expanded without its frame and lines (#4096)
