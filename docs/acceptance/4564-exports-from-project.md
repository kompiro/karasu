---
type: product
---

# AT: 書き出しと all-layers を、プレビューと同じプロジェクトから作る（#4564）

- **日付**: 2027-01-02
- **関連 Issue**: [#4564](https://github.com/kompiro/karasu/issues/4564)
- **Related TPLs**: [TPL-239](../test-perspectives/TPL-239-convenience-vs-principled-api.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)

> プレビューはプロジェクト全体を描くのに、書き出しは編集中のファイル 1 つから作っていた。`.krs.style` や `.svg` を開いていると
> 「No diagram」になり、`index.krs` を開いていても `import` した分が抜けていた。

## 受け入れ条件

対象は Export Drill-down SVG、Export All Diagrams SVG、Open All Views、Show All Layers の 4 つ。

- [x] AT-A: `.krs.style` か `.svg` を開いていても、`index.krs` を開いているときと同じ図が出る。別の `.krs` を開くと、プレビューと同じくそのファイルの図になる

  > ✅ Automated — `packages/e2e/tests/at-4564-exports-from-project.spec.ts` › `the exports show the project, also while a sheet or an SVG file is open (AT-A, AT-B)`

- [x] AT-B: `import` したファイルのノードと、プロジェクトのスタイルが入る

  > ✅ Automated — `packages/e2e/tests/at-4564-exports-from-project.spec.ts` › `the exports show the project, also while a sheet or an SVG file is open (AT-A, AT-B)`、`packages/core/src/compile/project-bundles.test.ts` › ``draws what the files import, with their sheets, as `karasu render` does``

- [x] AT-C: ファイルが 1 つのプロジェクトでは、書き出しは前と同じ

  > ✅ Automated — `packages/core/src/compile/project-bundles.test.ts` › `draws one file as the builders that take its text do, with every option`

- [x] AT-D: スタイルを編集すると、開いたままの All Layers も書き出しも新しいスタイルになる

  > ✅ Automated — `packages/e2e/tests/at-4564-exports-from-project.spec.ts` › `an edit of the open sheet reaches the all-layers panel and the export (AT-D)`

## 手動確認

N/A — 自動テストですべて覆っている
