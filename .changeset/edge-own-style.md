---
"@karasu-tools/core": patch
"karasu": patch
---

A style rule for one of two lines between the same two ids now styles only that line. A rule such as `edge#main` colored both lines or neither, depending on which was written last, when the two lines were in one system or when two systems had services with the same ids. A `direction` hint no longer moves the cards of another system, and one on either of two lines between the same two cards now works whatever the order of the lines. In a compare, a removed line keeps its own style too, and on the page of a service a line that ends on a collapsed team keeps the rules of the line (#4493)
