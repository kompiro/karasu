---
"@karasu-tools/core": patch
"karasu": patch
---

The CRUD matrix gives every usecase a row of its own. Two usecases with one id in different domains, services or systems (`usecase Create` in both `Orders` and `Users`) used to share a row, which kept one of the labels and carried the operations of both. In `@karasu-tools/core`, a `CrudMatrixRow` has a new `rowKey`, and `cells` (through `cellKey`) and `rowTotals` are keyed by it instead of `usecaseId` (#4300).
