---
"@karasu-tools/core": minor
"karasu": minor
---

The CRUD matrix gives every usecase a row of its own and names its service and domain. Two usecases with one id in different domains, services or systems (`usecase Create` in both `Orders` and `Users`) used to share a row, which kept one of the labels and carried the operations of both. Every output now starts with the columns `service`, `domain` and the usecase, in that order, so usecases with the same label can be told apart when the label of their service or domain differs. In markdown, SVG and the app the first two are new; CSV had `usecase,service` and gains `domain`. A script that reads the output by column position has to change: the usecase is now the third column, and the resources start at the fourth. The `ΣC`–`ΣD` labels of the total rows are in the usecase column. In `@karasu-tools/core`, a `CrudMatrixRow` has a new `rowKey`, `domainId` and `domainLabel`, and `cells` (through `cellKey`) and `rowTotals` are keyed by `rowKey` instead of `usecaseId` (#4300). In markdown, a `|` in a label is escaped and no longer adds a cell to its row, and a line break in a label becomes a space and no longer splits the row.
