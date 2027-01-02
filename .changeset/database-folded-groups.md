---
"@karasu-tools/core": minor
"karasu": minor
---

On a `database` canvas grouped by boundary, folded groups now share rows with the tables of no group instead of standing in one tall column, and no relation is lost in the fold (#4539). A line to or from a folded card says how many relations it stands for, or the label when it is a single labelled one, and has the colour of a confirmed relation only when all of them are. In the web app, pressing the line lists every relation with its label and its mark, and pressing a folded card opens it. The label of such a line, and of an aggregated `N domain edges` line, is a button that the arrow keys reach. On any grouped canvas, a line between two ungrouped cards of one row now goes round a card that stands between them instead of through it, which can also shift the lines beside it a little.
