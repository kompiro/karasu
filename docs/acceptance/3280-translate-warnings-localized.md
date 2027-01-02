---
type: product
---

# AT: translate の警告が表示言語に従う（#3280）

- **日付**: 2026-12-24
- **関連 Issue**: [#3280](https://github.com/kompiro/karasu/issues/3280)
- **関連**: [i18n ポリシー](../spec/i18n.md) / [ADR-1463](../adr/1463-app-translate.md)
- **対象ファイル**: `packages/core/src/translate/warnings.ts`, `packages/i18n/src/render-translate-warning.ts`, `packages/cli/src/translate/index.ts`, `packages/app/src/components/TranslateDialog.tsx`

> compose / k8s / openapi / db / wrangler の警告は、日本語の表示でも英語のまま出ていた。core は code と params で報告し、CLI と App の「変換」ダイアログが同じ renderer で文にする。

## 受け入れ条件

- [x] AT-A: どの警告にも英語と日本語の文があり、id や名前が文に入る。英語の文は変更前と同じ

  > ✅ Automated — `packages/i18n/src/render-translate-warning.test.ts` › `renderTranslateWarning` › `renders %s in en and ja`

- [x] AT-B: `LC_ALL=ja_JP.UTF-8` で `karasu translate` を実行すると、変換の警告もフラグの警告も日本語で stderr に出る

  > ✅ Automated — `packages/cli/src/translate/localized-warnings.e2e.test.ts` › `prints them in Japanese under a ja locale`

- [x] AT-C: 英語の locale では、stderr の行が変更前と同じ

  > ✅ Automated — `packages/cli/src/translate/localized-warnings.e2e.test.ts` › `prints the same English lines as before under an en locale`

- [x] AT-D: App の表示言語が日本語のとき、「変換」ダイアログの警告が日本語で出る

  > ✅ Automated — `packages/app/src/components/TranslateDialog.test.tsx` › `shows the warnings in Japanese in the ja locale`

## 手動確認

N/A — 自動テストですべて覆っている
