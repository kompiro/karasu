# Review rules for packages/lsp

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

- When a diff reads `.krs` or `.krs.style` content, check that open documents are read from the
  LSP `documents` store before disk, for imported files as well as the entry file.
  _(Important)_ (TPL-2996)
