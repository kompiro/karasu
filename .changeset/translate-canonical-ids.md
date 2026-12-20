---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu translate` (and the App's translate dialog) no longer writes `.krs` that does not parse when a name in the input has `}`, `{`, spaces or a leading digit. Ids built from an OpenAPI title, path or operationId, a SQL table name, a wrangler binding or a `karasu/realizes` label all go through one canonicalization, so `Orders }` becomes `Orders` and `2fa_codes` becomes `_2faCodes`; ids that parsed before are unchanged. Two names that give the same id get a numeric suffix and a warning (two OpenAPI resources that give the same id still share one usecase), and a realizes target that had to change is reported. An explicit `--service` or `--database` that is not an id is refused instead of being written as it is (#3790).
