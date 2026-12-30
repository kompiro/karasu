---
type: product
---

# AT: karasu が導いた線は、同じ id の別の線があっても自分の色で描かれる（#4413）

- **日付**: 2026-12-30
- **関連 Issue**: [#4413](https://github.com/kompiro/karasu/issues/4413)
- **Related TPLs**: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（2 つの id だけでは線を見分けられない）、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（1 枚の図と、全ビューの書き出し）
- **対象ファイル**: `packages/core/src/resolver/style-resolver.ts`（`styleSliceEdges`）、`packages/core/src/view/edge-key.ts`（`edgeStyleKey`）、`packages/core/src/renderer/`（`edge-line-key.ts`・`card-edge.ts`）

> 線のスタイルを両端の 2 つの id で覚えていたので、別のノードどうしの線でも id が同じなら、そちらの色で描かれていた。

## 入力

```krs
system Shop {
  service Order {
    domain Cart {
      Cart -> Pay "next"
      Cart -> Bill "bills"
    }
    domain Pay {}
  }
  service Pay { domain Bill {} }
}
```

## 受け入れ条件

- [x] AT-A: `Order` を展開すると、`Cart` から service `Pay` へ導いた線（`bills`）は琥珀色、domain `Pay` への線（`next`）は灰色で描かれる

  > ✅ Automated — `packages/core/src/compile/derived-edge-style.test.ts` › `from a domain of an expanded service, which has a line to its sibling %s`

- [x] AT-B: 展開していなくても、service と同じ id の domain どうしの線が別のページにあるとき、service のあいだに導いた線は琥珀色のままになる。全ビューの書き出しでも同じになる

  > ✅ Automated — `packages/core/src/compile/derived-edge-style.test.ts` › `between two services, where two domains with their ids have a line on another page`
  >
  > ✅ Automated — `packages/core/src/compile/derived-edge-style.test.ts` › `in the bundle of all views`

- [x] AT-C: 2 つの system に同じ id の service があり、片方だけが線を書いているとき、書いた線は灰色、導いた線は琥珀色で描かれる。`edge[implicit]` の `direction` も、導いた線にだけ効く

  > ✅ Automated — `packages/core/src/compile/derived-edge-style.test.ts` › `in a system that stands %s one with the written line`
  >
  > ✅ Automated — `packages/core/src/compile/derived-edge-style.test.ts` › `and its direction, which moves only the derived line's cards`

- [x] AT-D: database の図で entity の関係から導いた線は、同じ id の domain どうしの線があっても青で描かれる

  > ✅ Automated — `packages/core/src/compile/derived-edge-style.test.ts` › `between two tables, where two domains with their ids have a line`

## 手動確認

N/A — 自動テストですべて覆っている
