---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu translate` no longer writes two siblings with the same id, which `karasu check` rejects. With `--from db --system`, the provisional domain is named `<Database>Domain`; without `--system` its name is unchanged. `--from k8s` writes one `deploy` per namespace instead of putting every workload in the first one, and renames a workload, with a warning, when another one in its namespace has the same name. `--from wrangler` keeps a store apart from a Worker named like it (#4432).
