# Review rules for karasu

These rules are distilled from the Test Perspective Library (`docs/test-perspectives/`, "TPL"):
each one is a failure that already shipped here at least once. Every rule ends with the TPLs it
comes from. When a rule fires, open the cited TPL (`docs/test-perspectives/TPL-<n>-*.md`) for the
failure mode and the fixes that worked before.

This file holds only rules that cross package boundaries and that a program cannot decide.
Rules for one package live in that package's `REVIEW.md` (`packages/core`, `packages/app`,
`packages/nest`, `packages/cli`, `packages/vscode`, `packages/lsp`, `packages/i18n`,
`packages/e2e`, `.github`, `docs`, `docs/test-perspectives`). What a program can decide belongs in
a test, a lint or a CI check, not here.

## Severity

- **Important**: a user-visible wrong result (wrong or missing drawing, lost data, a link that
  opens the wrong thing), something dropped without a diagnostic, a security or privacy hole, or a
  CI gate that can pass without running its check.
- **Nit**: docs and spec wording, test hygiene that does not hide a defect, naming. Report at most
  five Nits per review.
- A rule below marked _(Important)_ is Important when it fires; the rest are Nit unless the
  finding shows a user-visible effect.
- When the same problem occurs in several places in this PR, report every place in one finding.

## Do not report

- What CI already checks: TypeScript errors, `oxlint`, `format:check`, `lint:krs-fences`,
  en/ja heading structure (`spec-structure-sync`), diagnostics catalog completeness, the skill
  reference bundle and CLI command names, `adr validate`, `tpl validate`.
  A TPL checklist item marked `[guard: …]` is held by the named test; do not re-check it.
- Generated files and regions: `docs/adr/effective.md`, `docs/adr/graph.md`,
  `docs/test-perspectives/index.md`, `<!-- gen:reference:* -->` regions in `docs/spec/`,
  `docs/guide/diagrams/**`, `pnpm-lock.yaml`.
- Old names inside the body of an accepted ADR (`docs/adr/*.md`): ADR bodies are records at their
  date and are superseded, not rewritten.
- The wording of `docs/design/**` drafts, and unchecked `- [ ]` manual items in
  `docs/acceptance/**`, which are the normal state.

## Closed sets and their consumers

- When a diff adds a member to a literal union, enum-like constant or kind list, grep every
  consumer (by the type name and by representative literals) and check that each one handles the
  new member instead of falling into an `else`/`default` that maps it to a known member.
  _(Important)_ (TPL-1094, TPL-2157)
- When a diff adds a second representation of an existing mapping (a `Record` keyed by
  kind/tag/annotation, a CSS string, a `switch`, a local kind array, a range check), check that it
  is derived from the existing source of truth (`types/ast.ts` sets, `PROPERTY_SCHEMAS`,
  `migrationPriority()`) or that a parity test compares both over the union of their keys.
  _(Important)_ (TPL-1415, TPL-1720, TPL-1583, TPL-3141)
- When a diff adds an option, a validation step or a scope gate to one member of a parallel family
  (per-view vs all-views compile, diff compile, the SVG builders, app view hooks, CLI subcommands,
  the VS Code viewer, single- vs multi-system layout), grep the siblings and check that each one
  receives and uses it, or that a comment says why it differs. _(Important)_
  (TPL-219, TPL-1001, TPL-1983, TPL-2157, TPL-3282)

## Identity across surfaces

- When a diff hands an id from one view or surface to another (highlight, drill, URL hash,
  `postMessage`) or reads a node path to find a node, check that the value is in the id space the
  receiver looks up and that the reader goes through core's `resolveContainerChain`.
  _(Important)_ (TPL-2818, TPL-3113)
- When a diff reads, compares or passes on a `#krs-…` anchor from a URL, check that a test feeds
  it both the raw form and the percent-encoded form of a non-ASCII id (`編集`), and that it splits
  the `:` and `?` separators before decoding. _(Important)_ (TPL-1827)
- When a diff writes a generated id into `.krs` or `.krs.style` text, check that it uses the shared
  literal helper that quotes what the lexer cannot read, and that a test parses the written text
  back to the same id. _(Important)_ (TPL-3480)
- When a diff iterates `KrsFile.systems`, check that top-level orphans are included through
  `withUnassignedSystem()` or that a comment says why this view excludes them. _(Important)_
  (TPL-1160)

## Text is the source of truth

- When a diff adds a persisted key or store outside `.krs`/`.krs.style`, check that it holds only
  UI state or a cache derivable from the text. When a diff adds a UI action that changes the model
  or a style, check that it edits the text through the editor/document path and lets compile
  re-derive the view. _(Important)_ (TPL-1207)

## Locale

- When a diff changes where a host reads the locale from (the browser in
  `packages/app/src/i18n/locale.ts`, the environment in the CLI, the client's locale in the LSP
  server and the VS Code extension) or how `packages/i18n/src/locale.ts` normalizes it, check that it follows the host's whole precedence
  chain (POSIX `LC_ALL` > `LC_MESSAGES` > `LANG`, browser `navigator.languages`), treats empty
  values as unset, and names any source it skips with a reason in a comment. _(Important)_
  (TPL-2536)

## Diagnostic positions

- When a diff prints or converts a diagnostic position, check that it uses the file carried in the
  location (not the entry file or a directory argument) and the shared 1-based conversion.
  _(Important)_ (TPL-2715, TPL-2942)

## Removals and skills

- When a diff removes or renames an identifier (env var, secret, config key, script, package,
  export, CLI command), grep the whole repository at the PR head, including `.devcontainer/`,
  `.github/`, `.vscode/`, `scripts/`, `.claude/` and docs procedures, and flag every remaining
  reference. _(Important)_ (TPL-2253)
- When a diff adds a `karasu <command>` step or a capability claim to a skill
  (`packages/skills/**`, `.claude/skills/**`), check against `packages/cli/src` that the command
  takes that input and does what the step relies on, and that the step judges output by the JSON
  `code` field rather than translated text. _(Important)_ (TPL-2084, TPL-3654)

## Packaging

- When a diff in `packages/vscode`, `packages/lsp` or `packages/cli` resolves a file through `..`
  or a sibling package directory, check that resolution tries both the packaged and the dev-tree
  path. _(Important)_ (TPL-1024)

## Trust boundaries and external calls

- When a diff adds an entry point for outside input (HTTP route, webview or IPC message, CLI
  argument, file or ZIP import), trace each input to where it builds a path, URL, shell command,
  HTML/SVG attribute or merged object, and check that it is validated at the boundary before any
  side effect, with path containment checked on the resolved real path. _(Important)_ (TPL-168)
- When a diff passes a URL from a `.krs` model or user input to `href`, `src`, `window.open` or
  navigation, check that it goes through `isSafeLinkUrl` (`packages/core/src/parser/link-url.ts`),
  not only HTML escaping. _(Important)_ (TPL-168)
- When a diff in `functions/` or `packages/nest` makes a public, unauthenticated URL trigger a
  costly operation, or adds a branch to a URL resolver, check that the cost is bound to someone
  (auth, a cache keyed on the stored record, a limit) and that the original URL keeps returning
  the same content for every visitor. _(Important)_ (TPL-2249, TPL-1961)
- When a diff makes automation (`scripts/**`, `.github/**`) read an approval, record or command
  from PR or Issue content, check that it reads only places the author and maintainers can write,
  or verifies the commenter, and that GitHub-interpreted declarations (closing keywords) come from
  the rendered result. _(Important)_ (TPL-3286)
- When a diff adds or changes a call to an external API (`fetch` in `packages/nest` or
  `packages/app`, `curl` or `gh api` in scripts and workflows), check that a non-success response
  is detected and its cause reaches the log, that errors keep only fixed-vocabulary fields
  (status, code), and that mocked-transport tests assert the request itself.
  (TPL-2291, TPL-2379)

## Order

- When a diff sorts by a timestamp, check that ties are broken by real creation order or a
  deterministic second key, that "oldest" and "latest" use the same order, and that tests which
  need distinct timestamps fix the clock with fake timers instead of sleeping. (TPL-3470)

## Tests and guards that cannot fail

- When a diff adds or narrows a `paths:` filter (or a lefthook `glob:`) on a consistency or drift
  check, list the files the check reads and check that a change to any of them still triggers it.
  _(Important)_ (TPL-1480)
- When a diff adds a test that asserts absence (no diagnostics, not drawn, zero overlaps), check
  that it filters by severity or says it means every severity, pairs it with a positive assertion
  where the element should appear, and selects every element type involved (`polyline` too).
  (TPL-1608, TPL-2200, TPL-1954, TPL-3654)
- When a diff adds an exhaustiveness guard, meta-test, drift check or corpus test, check that it
  cannot pass vacuously: input is enumerated from the type or from the whole tree minus named
  exclusions, parity tests walk the union of both key sets, docs are not compared with regions
  generated from the same code, and a corpus test asserts that the corpus contains the shape it
  fences. Ask for the PR to show it going red with the fix reverted. _(Important)_
  (TPL-1101, TPL-2707, TPL-2804, TPL-1415, TPL-2158, TPL-2598)
- When a diff places or wraps text by an estimated width (`estimateTextWidth`, `charDisplayWidth`)
  or changes the estimate's factors, check that a browser test measures the drawn width against
  the space reserved for it with both Japanese and English text, and that unit tests check fixed
  numbers rather than measuring with the same estimate. _(Important)_ (TPL-4087)
- When a diff adds a detector rule (redaction, lint scanner, diagnostic detector), check that its
  tests assert the full output with `toBe`/`toEqual` and include a near-miss input per rule.
  (TPL-2287)
