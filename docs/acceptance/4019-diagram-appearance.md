---
type: product
---

# AT: edge と ghost のカードが、どこに描かれても同じに見える（#4019）

- **日付**: 2026-12-15
- **関連 Issue**: [#4019](https://github.com/kompiro/karasu/issues/4019)、[#4023](https://github.com/kompiro/karasu/issues/4023)、[#4027](https://github.com/kompiro/karasu/issues/4027)、[#4055](https://github.com/kompiro/karasu/issues/4055)、[#3495](https://github.com/kompiro/karasu/issues/3495)、[#3660](https://github.com/kompiro/karasu/issues/3660)
- **Related TPLs**: [TPL-3494](../test-perspectives/TPL-3494-edge-never-crosses-its-own-endpoint-cards.md)（線は自分が着くカードの中を通らない）、[TPL-1666](../test-perspectives/TPL-1666-style-lookup-matches-layout-id-form.md)（言い換えた id で描く写しが default の見た目に落ちない）、[TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)（ボタンの名前）、[TPL-2756](../test-perspectives/TPL-2756-downstream-consumes-what-upstream-assembled.md)（system のページは root と同じ導出を使う）
- **対象ファイル**: `packages/core/src/renderer/cross-system-edges.ts`, `packages/core/src/renderer/ghost-layout.ts`, `packages/core/src/renderer/layout-edges.ts`, `packages/core/src/renderer/edge-routing.ts`, `packages/core/src/renderer/canvas-controls.ts`, `packages/core/src/view/view-extract.ts`, `packages/core/src/view/view-slice.ts`, `packages/app/src/components/focus-canvas/build.ts`

> 同じ edge や node が、描かれる場所によって違って見えていた。左の system へ向かう矢印は
> カードに隠れ、ghost system のカードは灰色になり、ghost への `->` と `-->` は同じ線になった。
> 矢じりは線が太くなると一緒に大きくなり、図の ⊕/⊖ には読み上げる名前が無かった。

## 受け入れ条件

### AC-1: 別の system への矢印は、向き合う辺から出て向き合う辺に着く（#4019）

- [ ] AT-1: 相手の system が右にあっても左にあっても、線は 2 枚のカードの向き合う辺を結び、矢じりはカードの外側に見える

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `a cross-system edge ends on the side that faces its source (#4019)` › `target system declared after the source system` ／ `target system declared before the source system`

- [ ] AT-11: system が 2 つ以上ある root でも、同じ system の中への path の edge は、system が 1 つのときと同じに配置され、同じ 2 枚を結ぶほかの線と重ならない。比較モードでは自分の状態（追加・削除）で描かれ、どちらかのカードが削除されていても、畳んだ帯の中にあっても同じ（線の出どころと同じ id の service がほかの system にもあるときを除く。比較の結果は、その線がどの system のものかを持たない）

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `two edges of one pair never share a line on a root of several systems (#4019)` › `a path and an ordinary edge` ／ `and one that comes back` ／ `a path past a card in between` ／ `places the two as the same system alone does` ／ `in compare mode` › `shows the path edge's own state, not its neighbour's` ／ `places the edges of a removed %s in the frame (%s, the %s system)` ／ `gives the state of a path edge to the stub its card is folded into`

- [ ] AT-2: 配線の評価用モデルのどれでも、自分が着くカードの中を横切る線が無い

  > ✅ Automated — `packages/core/src/renderer/routing-corpus.test.ts` › `no edge runs through a card it ends on (#4019)`

### AC-2: ghost のカードは、示している node の色になる（#4023）

- [ ] AT-3: ghost system のカード（呼ぶ側・呼ばれる側・その domain）と ghost entity が、light と dark のどちらでも本来のページのカードと同じ色になる

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `a ghost card takes the colours of the node it shows (#4023)` › `a ghost system's cards, dark theme` ／ `a ghost system's cards, light theme` ／ `a ghost entity, dark theme` ／ `a ghost entity, light theme`

- [ ] AT-4: 著者のスタイルシートの `#<id>` の規則が、ghost のカードにも、全ページを 1 つにまとめた SVG でも効く

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `a ghost card takes the colours of the node it shows (#4023)` › `a rule of the author's sheet reaches the ghost, in the all-views file too`

- [ ] AT-12: 別の system の queue への矢印の先が、root でも呼ぶ側のページでも、queue の輪郭に着く

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `an arrow into another system touches the shape it points at (#4023)` › `on the root` ／ `on the caller's page`

### AC-3: 別の system と ghost への線が、sync / async と向きを保つ（#4055）

- [ ] AT-5: 同じ 2 枚を結ぶ `->` と `-->` は、書く順によらず実線と破線になる。ghost domain でも、別の system への線を root と両側のページで見ても同じ

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `a ghost edge keeps its arrow (#4055)` › `two edges to one ghost domain: -> then -->` ／ `two edges to one ghost domain: --> then ->` ／ `two edges into another system, on the root and on the page of either end`

- [ ] AT-6: ghost から来る線に、著者の `edge[from=…]` の規則が、線の出どころのページと同じに効く

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `a ghost edge keeps its arrow (#4055)` › `the author's rule for an edge reaches it on the page of the service it calls` ／ `the same rule reaches a ghost domain and a ghost entity whose key is qualified`

- [ ] AT-7: user から service への線は service を、service から user への線は user を指す

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `a ghost edge keeps its arrow (#4055)` › `Buyer -> Mail points at its target beside the service's frame` ／ `Mail -> Buyer points at its target beside the service's frame`

### AC-4: 矢じりの大きさは、線が太くなっても変わらない（#3495）

- [ ] AT-8: 矢じりは線の太さの 8 倍の大きさで、`userSpaceOnUse` で定義される（線の太さを CSS が変えても追従しない）

  > ✅ Automated — `packages/core/src/renderer/diagram-appearance.test.ts` › `an arrowhead keeps its size when its line is widened (#3495)` › `is sized in user units, 8 times the line's own width`

### AC-5: 図の ⊕/⊖ に名前がある（#4027）

- [ ] AT-9: service の ⊕/⊖、infra / external の帯の ⊖、team の枠の ⊕/⊖ の名前が、向きと相手を英語と日本語で言う。ラベルの記号はそのまま読まれる

  > ✅ Automated — `packages/app/src/components/PreviewPane.test.tsx` › `the ⊕/⊖ controls drawn inside the diagram have accessible names (#4027)` › `en` ／ `ja`

### AC-6: system だけを指す viewPath のページが、root と同じ edge を描く（#3660）

- [ ] AT-10: `compile()` に system だけの `viewPath` を渡したページが、書かれた edge に加えて domain から導かれる edge も描き、2 つ目の system でも同じになる

  > ✅ Automated — `packages/core/src/view/system-page-edges.test.ts` › `the page of a system draws what the root draws of it (#3660)` › `draws the derived edges as well as the written ones` ／ `opens the domain edges behind a derived edge` ／ `draws the second system of a file the same way`

## 手動確認

アプリで次を `index.krs` として開く。

```krs
system Shop {
  service Web {}
  service Api {}
  Web -> Api "calls"
}
```

- [ ] 線にポインターを乗せると線は太くなり、矢じりの大きさは変わらない
