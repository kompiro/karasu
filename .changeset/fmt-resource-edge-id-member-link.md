---
"@karasu-tools/core": patch
"karasu": patch
---

Formatting no longer deletes the `#<id>` of a `resource` row (`resource OrderDB.OrderTable #placeOrderWrite`) or the `link` lines of an organization `member`. Both were dropped without a word by `karasu fmt`, by formatting in the app and in VS Code, and by `karasu subtree`; losing the id also stopped an `edge#<id>` style rule from matching (#4248).
