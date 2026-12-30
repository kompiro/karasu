---
type: product
---

# AT: Relations のキャンバスの長いラベルは、隣のカードの下に入らない（#4087）

- **日付**: 2026-12-20（12-30 に #3181 で欄の幅を 300 px から 200 px に変更）
- **関連 Issue**: [#4087](https://github.com/kompiro/karasu/issues/4087)
- **Related TPLs**: [TPL-4087](../test-perspectives/TPL-4087-text-width-estimate-checked-against-drawn-width.md)
- **対象ファイル**: `packages/app/src/components/focus-canvas/label.ts`（`labelTextWidth`）、`packages/core/src/renderer/rendering-constants.ts`（`estimateTextWidth`）
- **関連 ADR**: [ADR-4060](../adr/4060-pan-selects-nothing-and-focus-label-width.md)

> Relations のキャンバス（focus canvas）は、ラベルを 200 px で折り返す（それより長い単語があれば、300 px まで広げる）。折り返しは文字幅の見積もりで決めるが、見積もりが実際に描かれる幅より短く、行いっぱいの日本語のラベルは隣のカードの下まで伸びていた。英語でも同じく短かった。見積もりを、ふつうの文が描かれる幅より短くならない値にし（長い数字の並びなど、なお広く描かれる入力はある）、判定はブラウザが描いた幅で行う。

## 受け入れ条件

### AC-1: どの行もラベルの領域に収まる

- [x] AT-A: 長い日本語のラベルと長い英語のラベルを持つノードの Relations を開くと、ラベルのどの行も（長い識別子を含まないので）描かれた幅が 200 px 以下で、どのカードとも重ならず、ラベルの文字はすべて描かれている。原寸でも、開くときの下限の 0.75 倍でも同じ

  > ✅ Automated — `packages/e2e/tests/at-4087-focus-label-fits-zone.spec.ts` › `AT-4087 a long label on the focus canvas stays inside the label zone, at its own size`

  > ✅ Automated — `packages/e2e/tests/at-4087-focus-label-fits-zone.spec.ts` › `AT-4087 a long label on the focus canvas stays inside the label zone, at 0.75`

- [x] AT-B: 大文字・数字・記号だけの短いラベル（ラテン文字以外の大文字も）は、折り返しの見積もりより広く描かれるが、隣のカードから離れている

  > ✅ Automated — `packages/e2e/tests/at-4087-focus-label-fits-zone.spec.ts` › `AT-4087 a short label in capitals or digits stays off the card beside it`

## 手動確認

N/A — 自動テストですべて覆っている
