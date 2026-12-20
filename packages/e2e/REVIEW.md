# Review rules for packages/e2e

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

- When a diff adds or changes a spec that clicks, navigates or fills and then asserts on a
  re-rendered element, check that it first waits for a stable reached state (`waitForURL`, a named
  role, a key element) and asserts a stable state rather than a transient class. (TPL-1171)
- When a diff asserts that a highlight or selection is applied or cleared, check that it also
  asserts the URL hash or other state carrier. (TPL-2789)
- When a diff locates by `data-node-id` in a model where the id appears twice, check that it names
  the landing (`first()`, `nth()`, `data-node-path`). (TPL-2920)
