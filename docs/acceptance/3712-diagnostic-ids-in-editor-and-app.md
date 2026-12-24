---
type: product
---

# AT: VS Code と app の診断に、CLI と同じ ID とカタログへのリンクが付く（#3712）

- **日付**: 2026-12-23
- **関連 Issue**: [#3712](https://github.com/kompiro/karasu/issues/3712)（CLI は [#3654](https://github.com/kompiro/karasu/issues/3654)）
- **設計 (ADR)**: [ADR-3654](../adr/3654-cli-diagnostic-codes.md) の契約 5
- **Related TPLs**: [TPL-3654](../test-perspectives/TPL-3654-cli-diagnostics-carry-stable-code.md)、[TPL-1621](../test-perspectives/TPL-1621-docs-pipeline-link-anchor-resolution.md)、[TPL-1417](../test-perspectives/TPL-1417-single-renderer-for-structured-messages.md)
- **対象ファイル**: `packages/i18n/src/docs-site-links.ts`、`packages/lsp/src/diagnostics.ts`、`packages/app/src/components/DiagnosticIdLink.tsx`、`packages/app/src/components/DiagnosticBanner.tsx`、`packages/app/src/components/WarningPanel.tsx`、`scripts/lint/reference-docs-links.ts`

> CLI の行は診断の ID（`KRS041`）を出すが、VS Code の問題パネルと app は出していなかった。エディタや図のそばで見た診断を
> カタログで引けず、面によって文言が違う診断を同じものだと見分けられなかった。

## 受け入れ条件

### AC-1: VS Code の問題パネルが `karasu(KRS0xx)` を出し、ID がカタログへのリンクになる

- [x] AT-A: parser の診断にも resolver の警告にも、CLI と同じ ID が付く

  > ✅ Automated — `packages/lsp/src/diagnostics.test.ts` › `computeDiagnostics — diagnostic IDs` › `gives parser diagnostics and resolver warnings the ID the CLI prints`

- [x] AT-B: `.krs.style` の診断にも ID とリンクが付く

  > ✅ Automated — `packages/lsp/src/diagnostics.test.ts` › `computeDiagnostics — diagnostic IDs` › `gives a style document's diagnostics their ID and link`

- [x] AT-C: 実際の VS Code に、ID とリンク先を持つ診断が届く

  > ✅ Automated — `packages/vscode-e2e/tests/suite/lsp-features.test.ts` › `AT-3712: diagnostic IDs` › `carries the ID and the catalog link through to the editor`

### AC-2: app のバナーと警告のパネルが、同じ診断に CLI と同じ ID を出す

- [x] AT-D: 警告のパネルの行がアイコンの直後に ID を持ち、押すとカタログが新しいタブで開く

  > ✅ Automated — `packages/e2e/tests/at-3712-diagnostic-ids.spec.ts` › `the warnings panel links a warning's ID to the catalog in a new tab`
  >
  > ✅ Automated — `packages/app/src/components/WarningPanel.test.tsx` › `WarningPanel diagnostic ID` › `puts the ID right after the severity icon, as a link to the catalog in a new tab`

- [x] AT-E: バナーの行も ID で始まり、同じページへのリンクになる

  > ✅ Automated — `packages/e2e/tests/at-3712-diagnostic-ids.spec.ts` › `the diagnostic banner links an error's ID to the catalog`
  >
  > ✅ Automated — `packages/app/src/components/PreviewPane.test.tsx` › `diagnostic banner ID` › `puts the ID first in the row, as a link to the catalog in a new tab`

### AC-3: locale で変わるのはリンク先だけ

- [x] AT-F: VS Code では `ja` でも ID が同じで、リンク先だけが `ja/` のカタログになる

  > ✅ Automated — `packages/lsp/src/diagnostics.test.ts` › `computeDiagnostics — diagnostic IDs` › `keeps the IDs under the ja locale and moves only the link to the ja catalog`

- [x] AT-G: app でも同じ

  > ✅ Automated — `packages/app/src/components/PreviewPane.test.tsx` › `diagnostic banner ID` › `keeps the ID and moves the link to the ja catalog under the ja locale`
  >
  > ✅ Automated — `packages/app/src/components/WarningPanel.test.tsx` › `WarningPanel diagnostic ID` › `keeps the ID and moves the link to the ja catalog under the ja locale`

### AC-4: リンク先が公開ページでなくなったら落ちる

- [x] AT-H: カタログのページが en / ja のどちらかで公開されなくなるか、リンクに `#fragment` が付くと、検査が落ちる

  > ✅ Automated — `scripts/lint/reference-docs-links.test.ts` › `check` › `covers the diagnostics catalog the IDs link to`

## 手動確認

N/A — 自動テストですべて覆っている
