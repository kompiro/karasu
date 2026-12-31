---
type: product
---

# AT: 同じ 2 つの id を結ぶ 2 本の線は、それぞれ自分のスタイルで描かれる（#4493）

- **日付**: 2026-12-31
- **関連 Issue**: [#4493](https://github.com/kompiro/karasu/issues/4493)
- **設計 (ADR)**: [ADR-4493](../adr/4493-edge-style-per-edge.md)
- **Related TPLs**: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（2 つの id と種類だけでは線を見分けられない）、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（1 枚の図と、全ビューの書き出し）

> 線のスタイルを両端の 2 つの id と種類で覚えていたので、片方の線だけに向けた規則が 2 本とも塗るか、どちらも塗らなかった。

## 入力

```krs
system Shop {
  service Order {}
  service Stock {}
  Order -> Stock "reserves"
}
system Admin {
  service Order {}
  service Stock {}
  Order -> Stock "checks" #main
}
```

```css
edge#main { color: #FF0000; }
```

## 受け入れ条件

- [x] AT-A: `checks` だけが赤になる。`#main` を `Shop` の線に付けると、その線だけが赤になる。タグと facet で書いた規則でも同じである

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `a rule colors only its line, written %s`

- [x] AT-B: 1 つの system の中に線を 2 本書いたときも、規則に合う線だけが赤になる

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `a rule colors only its line, written %s`

- [x] AT-C: その場で展開した service の domain どうしの線と、全ビューの書き出しでも同じになる

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `between the domains of services expanded in place`
  >
  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `in the bundle of all views`

- [x] AT-D: 片方の線への `direction: up` は、その線がある system のカードだけを入れ替える

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `moves only the cards of its own system, written %s`

- [x] AT-E: 同じ 2 枚のカードを結ぶ 2 本の線の片方に `direction: up` があれば、線を書いた順によらず効く

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `moves the two cards that both lines join, written %s`
  >
  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `does so on the page of a service too, written %s`

- [x] AT-F: 比較の図で、残った線は消えた線の隣でも `edge#<id>` のスタイルを保ち、消えた線も自分のスタイルで描かれる

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `a line keeps the style of its id beside a removed one`
  >
  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `also where the removed one has the same label, %s`
  >
  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `a line removed from the %s of two systems keeps its own style`

- [x] AT-G: service の中の図で、畳んだ team に届く線も自分の規則の色で描かれる

  > ✅ Automated — `packages/core/src/compile/edge-own-style.test.ts` › `a line of a service page keeps its rule when it ends on a collapsed team (#4493)`

## 手動確認

N/A — 自動テストですべて覆っている
