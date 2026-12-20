# Review rules for packages/vscode

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

- When a diff reads `.krs` or `.krs.style` content, check that open documents are read from the
  editor buffer (`readThroughBuffers`) before disk, for imported files as well as the entry file.
  _(Important)_ (TPL-2996)
- When a diff adds or changes the listener that redraws a preview, check that an edit or save of
  any project file (imported `.krs`, `.krs.style`) triggers it, not only the entry file, and that a
  test exercises it with an unsaved edit. _(Important)_ (TPL-2996)
