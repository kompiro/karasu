---
type: product
---

# AT: プロジェクトの SVG ファイルをノードのアイコンに使う（#4501）

- **日付**: 2027-01-01
- **関連 Issue**: [#4501](https://github.com/kompiro/karasu/issues/4501)
- **関連 ADR**: [ADR-9005](../adr/9005-svg-icon-file-import.md)、[ADR-2802](../adr/2802-builtin-icon-registration.md)、[ADR-1314](../adr/1314-krs-spec-v1-freeze.md)、[ADR-4501](../adr/4501-svg-file-as-shape.md)
- **Related TPLs**: [TPL-4501](../test-perspectives/TPL-4501-authors-picture-is-embedded-as-an-image.md)、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)、[TPL-1001](../test-perspectives/TPL-1001-display-mode-cross-surface.md)、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)、[TPL-2259](../test-perspectives/TPL-2259-shared-budget-enforced-at-every-producer.md)、[TPL-1799](../test-perspectives/TPL-1799-raster-pipeline-glyph-coverage.md)、[TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md)

> `shape: url("…")` が受け取るのは登録済みアイコンの名前だけで、作者は自分のアイコンを使えなかった。

## 入力

`index.krs` が `theme/main.krs.style` を `@import` し、シートが別のフォルダの SVG を指す。

```css
#Payment { shape: url("../icons/pay.svg"); }
```

## 受け入れ条件

- [x] AT-A: `.svg` で終わるパスを書いたノードのカードの左上に、そのファイルの絵が 20×20px で出る。パスはシートからの相対で、シェイプモードでもアイコンモードでも同じ

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `the same file shows in the preview, in icon mode, in the exports and behind a shared link (AT-A, AT-B, AT-C, AT-F)`
  >
  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `is relative to the sheet, so two sheets can name two files by one path`

- [x] AT-B: SVG の書き出しと全ビューの書き出しに、画面と同じ絵が入る。`karasu render` の出力と、それを `svgo` に通したものも同じ

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `the same file shows in the preview, in icon mode, in the exports and behind a shared link (AT-A, AT-B, AT-C, AT-F)`
  >
  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `is in the export of the drill-down levels, on each level that shows it`
  >
  > ✅ Automated — `packages/cli/src/check.test.ts` › `draws the file, by its path from the sheet, in one view and in all`
  >
  > ✅ Automated — `packages/cli/src/svgo-pipe.e2e.test.ts` › `keeps the SVG file of a shape`

- [x] AT-C: エンティティビューのカードにも同じ絵が出る

  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `is drawn in an entity view`

- [x] AT-D: ファイルが無いときは、シートの宣言の位置に警告が出て、ノードは `box` になる。SVG でないファイル、大きすぎるファイル、URL、絶対パスは、理由の付いた警告になる

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `adding, editing and deleting the file redraws the node (AT-D, AT-E)`
  >
  > ✅ Automated — `packages/cli/src/check.test.ts` › `warns of %s at the line of the sheet, and still draws the node`

- [x] AT-N: ルートは `<svg>` だが中の XML が壊れているファイルは、警告なしでそのまま埋め込む（何が見えるかは表示側が決める）。カードと文字はそのまま出る

  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `embeds a file whose XML is broken below its root, and draws the card whole`

- [x] AT-E: app で `.svg` を足す、書き換える、消すと、再読み込みなしで図が変わる

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `adding, editing and deleting the file redraws the node (AT-D, AT-E)`

- [x] AT-L: `.svg` を開いているあいだ、`.krs` を書き換える操作（Format と、エッジの向きのメニュー）は出ない

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `nothing that writes .krs is offered while an SVG file is open (AT-L)`

- [x] AT-M: 同じファイルを多くのカードが使っても、絵のデータは書き出した文書に 1 回だけ入る

  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `is defined once in a drawing, however many cards show it`
  >
  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `is defined once in every document that holds several drawings`

- [x] AT-F: 共有リンクを開いた側にも絵が出る。リポジトリの固定リンクは、絵を入れると上限を超えるとき、絵を省いて開く

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `the same file shows in the preview, in icon mode, in the exports and behind a shared link (AT-A, AT-B, AT-C, AT-F)`
  >
  > ✅ Automated — `packages/app/src/render/repo-permalink.test.ts` › `opens the model without its pictures when only they do not fit`
  >
  > ✅ Automated — `packages/app/src/render/repo-permalink.test.ts` › `leaves requests for the rest of the model`

- [x] AT-G: `karasu serve` でも絵が出て、ディスクの上のファイルの変更に追従する。VS Code のプレビューも、開いているファイルの変更で描き直す

  > ✅ Automated — `packages/e2e/tests/at-4501-serve-svg-file-shape.spec.ts` › `a node shows its SVG file, and follows the file on disk without a reload (AT-G)`
  >
  > ✅ Automated — `packages/vscode/src/preview-panel.test.ts` › `reads an SVG file, its unsaved edit first, and reports a change of it (#4501)`
  >
  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `redraws when the host reports a change of a shape's SVG file (#4501)`

- [x] AT-H: スクリプト、外への要求、CSS を含む SVG が、画面、全ビューの書き出し、全階層の表示、共有リンクのどれでも何もしない

  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `does nothing in the preview, in all views, in all layers and behind a shared link`
  >
  > ✅ Automated — `packages/e2e/tests/at-4501-svg-file-shape.spec.ts` › `${name} acts when it is opened as a page`

- [x] AT-I: 比較では後の版の絵が出る

  > ✅ Automated — `packages/core/src/compile/svg-file-shape.test.ts` › `draws the later version's picture in a comparison`

- [x] AT-J: 共有リンクからサーバーが描く PNG には絵が無く、カードと文字は出る

  > ✅ Automated — `packages/app/src/render/share-render.test.ts` › `leaves the author's SVG files out, which the SVG answer keeps (#4501)`

- [x] AT-K: ZIP の取り込みと「サンプルを開く」で `.svg` が残る

  > ✅ Automated — `packages/app/src/utils/import-project-zip.test.ts` › `keeps the SVG files that a shape can name, and never opens one first (#4501)`
  >
  > ✅ Automated — `packages/app/src/utils/fetch-example.test.ts` › `fetches the SVG files a sheet names, and opens without one that is missing (#4501)`

## 手動確認

N/A — 自動テストですべて覆っている
