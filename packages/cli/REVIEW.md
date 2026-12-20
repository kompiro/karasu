# Review rules for packages/cli

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

- When a diff adds a command that takes a path or changes how one is read, check that it goes
  through the shared path helpers (`resolveKrsFileOrExit` in `src/compile-system-view.ts`,
  `fileArgumentOrExit` in `src/path-arg.ts`, `resolveTargets` in `src/find-files.ts`) and that
  diagnostic positions name the file actually read (`dir/index.krs:3:5`). _(Important)_
  (TPL-2942)
- When a diff changes how the CLI fills the file system passed to `compileProject`, check that
  every file reachable by imports (including `.krs.style`) is written at its real relative path,
  and that tests use a multi-file fixture with whole-file, named and directory imports.
  _(Important)_ (TPL-3258)
- When a diff changes how the CLI reads the locale (`src/i18n.ts`), check that it follows the
  POSIX precedence `LC_ALL` > `LC_MESSAGES` > `LANG`, treats empty values as unset (`||`, not
  `??`), and hands the tag to `resolveLocaleTag`. _(Important)_ (TPL-2536)
- When a diff changes the shape of CLI output, grep the shipped skills and the tests (including
  negative matches such as `not.toMatch(/^Error: /m)`) and check that they still match, or that the
  JSON `schemaVersion` changes. _(Important)_ (TPL-3654)
