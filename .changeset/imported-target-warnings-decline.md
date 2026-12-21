---
"@karasu-tools/core": patch
"karasu": patch
"karasu-skills": patch
---

The editor no longer warns on a reference whose target an imported file declares (#3726). `unresolved-realizes`, `unresolved-handles`, `unassigned-resource`, `delivers-target-not-client`, `facet-not-declared` and `legend-ref-unresolved` are not decided in a file that still has imports to resolve; the app and the CLI decide them on the merged model, and a file with no imports reports them as before. The diagnostics reference bundled with the skills says so, and now describes `unassigned-service` / `-client` / `-database` / `-queue` / `-storage` as a node in no system, which is what they report.
