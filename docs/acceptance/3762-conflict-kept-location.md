---
type: product
---

# AT: 値の衝突の警告が、採用された側の宣言の場所も示す（#3762）

- **日付**: 2026-12-25
- **関連 Issue**: [#3762](https://github.com/kompiro/karasu/issues/3762)
- **設計 (ADR)**: [ADR-3762](../adr/3762-diagnostic-related-locations.md)
- **Related TPLs**: [TPL-2715](../test-perspectives/TPL-2715-source-position-carries-its-document.md)、[TPL-3654](../test-perspectives/TPL-3654-cli-diagnostics-carry-stable-code.md)、[TPL-1417](../test-perspectives/TPL-1417-single-renderer-for-structured-messages.md)
- **対象ファイル**: `packages/core/src/fs/property-reconcile.ts`、`packages/i18n/src/render-related-location.ts`、`packages/cli/src/report-diagnostics.ts`、`packages/cli/src/diff.ts`、`packages/app/src/components/DiagnosticsPanel.tsx`

> `system-property-conflict` は負けた側の宣言だけを指し、採用された側は値しか示さなかった。

## 受け入れ条件

### AC-1: 警告は、採用された値を宣言したブロックを指す

- [x] AT-A: `system`・`deploy`・`organization` のどれでも、import の順によらず、採用された値を書いたファイルのブロックを指す

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `S3: the value closest to the entry wins, whatever the import order (#3713)`

### AC-2: どの面でも、採用された側の場所が読める

- [x] AT-B: `karasu check` は、警告の下に字下げした 1 行で場所を出す。文は locale に従う

  > ✅ Automated — `packages/cli/src/diagnostic-output.test.ts` › `a diagnostic's other place (#3762)`

- [x] AT-C: `karasu check --format json` は、`related` に `role` と場所を持つ。`role` は locale によらず、場所の無い診断では `[]` になる

  > ✅ Automated — `packages/cli/src/diagnostic-output.test.ts` › `a diagnostic's other place (#3762)` › `is in related, in the JSON, with a role that does not follow the locale`
  >
  > ✅ Automated — `packages/cli/src/diagnostic-output.test.ts` › `karasu check --format json (#3654)` › `prints one document on stdout and keeps catalog lines off stderr`

- [x] AT-D: `karasu diff` は、比べる両側の警告で、採用された側のファイルを名指す

  > ✅ Automated — `packages/cli/src/diff.e2e.test.ts` › `karasu diff: a diagnostic's other place names its file (#3762)`

- [x] AT-E: app の一覧は、警告のメッセージの下に場所を出す

  > ✅ Automated — `packages/app/src/components/DiagnosticsPanel.test.tsx` › `DiagnosticsPanel location` › `shows the other place a diagnostic points at on a line of its own`

## 手動確認

N/A — 自動テストですべて覆っている
