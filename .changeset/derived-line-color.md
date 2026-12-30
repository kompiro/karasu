---
"@karasu-tools/core": patch
"karasu": patch
---

A line that karasu derives keeps its own style when the model also writes a line between two other nodes with the same two ids. The amber line between two services was drawn grey when two domains with the ids of the services had a line, when another system had the same two services with a written line, and beside a line to a sibling domain in a service expanded in place. The blue line between two tables turned grey in the same way (#4413)
