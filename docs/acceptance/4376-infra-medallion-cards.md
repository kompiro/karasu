---
type: product
---

# AT: database・queue・storage を user と同じメダリオン付きのカードで描く（#4376）

- **日付**: 2026-12-26
- **関連 Issue**: [#4376](https://github.com/kompiro/karasu/issues/4376)
- **関連 ADR**: [ADR-2366](../adr/2366-node-chrome-and-ports.md)、[ADR-4376](../adr/4376-infra-medallion-cards.md)
- **Related TPLs**: [TPL-2385](../test-perspectives/TPL-2385-attachment-follows-drawn-outline.md)（輪郭は描画出力から読む）、[TPL-3494](../test-perspectives/TPL-3494-edge-never-crosses-its-own-endpoint-cards.md)（矢印がカードの裏に隠れない）
- **対象ファイル**: `packages/core/src/renderer/shapes.ts`

> `cylinder`・`queue`・`cloud` は図形の全体をカードの大きさに引き伸ばしていたので、横に広いカードでは何の形か分からなくなっていた。`user` と同じ、角丸カードの上辺に比率の変わらない絵を載せる描き方に変える。キーワードは変わらない。

## 受け入れ条件

### AC-1: 絵の比率がカードの幅で変わらない

- [x] AT-A: 幅の狭いカードと広いカードで、絵の大きさと比率が同じになる。低いカードでは縦横が同じ比率で縮み、絵は円からはみ出さない

  > ✅ Automated — `packages/core/src/renderer/medallion-card.test.ts` › `draws the same pictogram on a narrow card and on a wide one`
  >
  > ✅ Automated — `packages/core/src/renderer/medallion-card.test.ts` › `scales both axes together on a short card`
  >
  > ✅ Automated — `packages/core/src/renderer/medallion-card.test.ts` › `keeps the pictogram inside the medallion, in the text color`

- [x] AT-B: `resource` の `[table]`・`[queue]`・`[storage]` も同じカードになり、3 つは絵で見分けられる

  > ✅ Automated — `packages/e2e/tests/at-0006-builtin-style.spec.ts` › `resource shapes are inferred from the infra kind (AC-1.2, AT-0049)`

### AC-2: カードに載るものが絵と輪郭に重ならない

- [x] AT-C: 明暗どちらのテーマでも、ラベル・説明・`i` ボタン・バッジ（`[index]`・`[cache]`・`[analytics]`・注釈）がメダリオンにもカードの枠にも重ならない。バッジがメダリオンに届く狭いカードは、その分だけ広くなる

  > ✅ Automated — `packages/core/src/renderer/medallion-card.test.ts` › `text, chips and buttons in the dark theme`
  >
  > ✅ Automated — `packages/core/src/renderer/medallion-card.test.ts` › `text, chips and buttons in the light theme`

- [x] AT-J: `border-width` を太くしても、バッジがメダリオンの線に重ならない

  > ✅ Automated — `packages/core/src/renderer/medallion-card.test.ts` › `a chip beside a medallion with a border of 16px`

### AC-3: エッジが描かれた輪郭で終わる

- [x] AT-D: システムビューとそのドリルダウンのビューで、上辺の中央に来るエッジはメダリオンの頂上で、それ以外はメダリオンから離れたカードの枠線で終わる

  > ✅ Automated — `packages/core/src/renderer/shape-port-frame.test.ts` › `lands an edge on the centre of the top on the medallion's crown`
  >
  > ✅ Automated — `packages/core/src/renderer/shape-port-frame.test.ts` › `puts every top port on the medallion or on the card's border clear of it`

- [x] AT-I: 同じ 2 枚のカードを結ぶ循環エッジが何本あっても、それぞれが離れた位置で、メダリオンの円かカードの枠線の上で終わる

  > ✅ Automated — `packages/core/src/renderer/port-bulge.test.ts` › `parallel edges end on the medallion's outline, not beside it (#4376)`

- [x] AT-E: 全例題のどの図でも、エッジが自分の端のカードのメダリオンの裏を通らない

  > ✅ Automated — `packages/core/src/renderer/routing-corpus.test.ts` › `no edge runs behind the medallion of a card it ends on (#4376)`

- [x] AT-F: 呼び出し元がいくつあっても、どちらに寄っていても、バッジがあっても、エッジがメダリオンの裏を通らない

  > ✅ Automated — `packages/core/src/renderer/port-bulge.test.ts` › `no caller's edge runs behind a store's medallion (#4376)`

- [x] AT-G: Relations の図で、線がメダリオンの横の空白ではなく、カードの枠線で終わる

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › `ends every lane of a busy database on its drawn border, below the medallion (#4376)`

### AC-4: 比較モードで絵が塗りつぶされない

- [x] AT-H: 追加・変更・削除されたカードは枠とメダリオンの円が差分の色になり、中の絵には差分の線が付かない

  > ✅ Automated — `packages/core/src/diff/diff-style.test.ts` › `leaves the picture in a card's medallion out, and strokes the medallion (#4376)`
  >
  > ✅ Automated — `packages/e2e/tests/at-0058-diff-colors.spec.ts` › `a changed store's medallion takes the colour, and the picture in it does not (#4376)`

## 手動確認

絵が何の形に見えるかは、目で判定する。

- [ ] 次のモデルを明暗両方のテーマで開き、メダリオンの絵が円柱・横向きの円柱・雲に見える

```krs
system Shop {
  service Api { label "API" }
  database Orders [index] { label "Orders database" description "Every order, its lines, payments and refunds" }
  queue Jobs { label "Jobs" }
  storage Media [cache] { label "Media" description "Product photos and exported reports" }
  Api -> Orders "reads"
  Api -> Jobs "enqueues"
  Api -> Media "stores"
}
```
