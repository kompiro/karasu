---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu translate` no longer prints a `YAMLWarning` with a line of your file when its YAML has a custom tag such as `!vault` or `!reset` (#4331).
