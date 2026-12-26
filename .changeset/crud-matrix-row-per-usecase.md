---
"@karasu-tools/core": minor
"karasu": minor
---

The CRUD matrix gives every usecase a row of its own and names its domain. Two usecases with one id in different domains, services or systems (`usecase Create` in both `Orders` and `Users`) used to share a row, which kept one of the labels and carried the operations of both. A new `domain` column follows the usecase in markdown, SVG and the app, and follows `service` in CSV, so usecases with the same label in differently labelled domains can be told apart; a script that reads the output by column position has to move by one. In `@karasu-tools/core`, a `CrudMatrixRow` has a new `rowKey`, `domainId` and `domainLabel`, and `cells` (through `cellKey`) and `rowTotals` are keyed by `rowKey` instead of `usecaseId` (#4300). In markdown, a `|` in a label is escaped and no longer adds a cell to its row, and a line break in a label becomes a space and no longer splits the row.
