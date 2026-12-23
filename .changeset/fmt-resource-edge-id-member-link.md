---
"@karasu-tools/core": patch
"karasu": patch
---

Formatting no longer deletes the `#<id>` of a `resource` row (`resource OrderDB.OrderTable #placeOrderWrite`) or the `link` lines of an organization `member`. `karasu fmt` and formatting in the app and in VS Code dropped both without a word, and `karasu subtree` dropped the id. Without the id, an `edge#<id>` style rule for that row stopped matching (#4248).
