---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

Formatting keeps two spellings it used to break: `import { store }` stays bare instead of becoming `import { "store" }`, which does not parse, and a tag with a space, such as `["my tag"]`, keeps its quotes instead of being read back as two tags (#4014).
