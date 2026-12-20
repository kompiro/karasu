# Review rules for docs/test-perspectives

Adds to the root `REVIEW.md`, `docs/REVIEW.md` and the TPL rules in `.coderabbit.yaml`.
Only rules a program cannot decide. Rules end with their source TPLs.

- When a diff adds `[guard: …]` to a TPL checklist item, open the named guard and check that a new
  site violating the item turns it red. A test that pins only the original site, or a corpus test
  whose corpus does not contain the shape, is not a guard (`README.md`, "チェックリスト項目の印").
  _(Important)_ (TPL-2804, TPL-2598)
