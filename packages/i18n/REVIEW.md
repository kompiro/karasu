# Review rules for packages/i18n

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

- When a diff adds or rewords a diagnostic or warning message (`src/diagnostics/*.ts`), check that it
  states the observed model fact first, does not prescribe ("You should …") or use terms such as
  "smell" or "anti-pattern", and that a deprecation names the concrete rewrite.
  (TPL-1386, TPL-1385, TPL-2175)
