# Review rules for docs

Adds to the root `REVIEW.md` and to the docs rules in `.coderabbit.yaml`. Only rules a program
cannot decide. Rules end with their source TPLs (`docs/test-perspectives/`).

- When a diff to `docs/spec/**` promises a warning or error, check that a dedicated diagnostic code
  implements it (kind type, emit site, i18n message), searching the repository before concluding
  it is missing; a promise the PR does not implement is marked so with a link to an Issue.
  (TPL-2171)
- When a diff edits prose in a doc with an en/ja twin (`docs/concepts*.md`, `docs/spec/*.md`,
  `docs/tools/*.md`), check that the twin says the same thing; the lint compares headings only.
  (TPL-1625)
- When a diff changes a claim about where an element is or is not drawn, check that the sentence
  names the view level it applies to, and that every copy of the claim in `docs/spec`,
  `docs/guide` and `docs/acceptance` (en and ja) changed. (TPL-2200)
- When a diff claims in prose that a `.krs` form is or is not accepted, check that the form also
  appears in a ```` ```krs ```` or ```` ```krs invalid ```` fence so the fence lint verifies the
  claim. (TPL-2047)
- When a diff removes a mechanism, workflow or tool, check that the living docs describing it
  (`docs/process*`, `docs/release.md`, `CLAUDE.md`, `.claude/rules`) are updated and accepted ADR
  bodies are left as they are. (TPL-2253)
