---
type: product
---

# AT: カードの description は、カードの行を埋めてから省略される（#3035）

- **日付**: 2026-12-29
- **関連 Issue**: [#3035](https://github.com/kompiro/karasu/issues/3035)
- **設計 (ADR)**: [ADR-3035](../adr/3035-description-cut-by-card-lines.md)
- **Related TPLs**: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-4087](../test-perspectives/TPL-4087-text-width-estimate-checked-against-drawn-width.md)
- **対象ファイル**: `packages/core/src/renderer/description-summary.ts`

## 受け入れ条件

### AC-1: 長い description は行を埋めてから省略される

- [x] AT-A: 長い日本語と長い英語の description を持つカードは、どちらも 2 行を埋めてから `…` で終わり、どの行も描かれた幅が、カードが description のために取った 260 px に収まっている

  > ✅ Automated — `packages/e2e/tests/at-3035-description-fills-card.spec.ts` › `AT-3035 a long description fills its card's lines and stays inside them`

### AC-2: 収まる description は全文が描かれる

- [x] AT-B: 50 文字を超えていても 2 行に収まる description は、省略されずに全文が描かれる

  > ✅ Automated — `packages/core/src/renderer/description-fills-card.test.ts` › `is drawn whole when it is over 50 characters and fits`

## 手動確認

N/A — 自動テストですべて覆っている
