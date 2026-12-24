---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

Formatting keeps two spellings it used to break: `import { store }` stays bare instead of becoming `import { "store" }`, which does not parse, and a tag with a space, such as `["my tag"]`, keeps its quotes instead of being read back as two tags. `constructor`, `toString` and the other names of JavaScript object members can now be written without quotes as an id, a tag or an import name; they used to be a parse error, and formatting `service "constructor"` removed the quotes and left a file that did not parse (#4014).
