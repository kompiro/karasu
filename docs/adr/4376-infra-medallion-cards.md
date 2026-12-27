---
id: ADR-4376
title: database・queue・storage は、キーワードを変えずに、user と同じメダリオン付きのカードで描く
status: accepted
date: 2026-12-27
topic: renderer
authors: [kompiro]
related_to:
  - ADR-2366
  - ADR-2408
  - ADR-2803
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/renderer/shapes.ts :: medallionCard"
  - "symbol: packages/core/src/renderer/shapes.ts :: medallionPortFrame"
  - "symbol: packages/core/src/renderer/port-bulge.ts :: clearBulges"
  - "file: packages/core/src/renderer/medallion-card.test.ts"
---

# ADR-4376: database・queue・storage は、キーワードを変えずに、user と同じメダリオン付きのカードで描く

- **日付**: 2026-12-27
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4376](https://github.com/kompiro/karasu/issues/4376)（キーワードと対象の範囲は kompiro の決定）
  - 実装 PR: [#4380](https://github.com/kompiro/karasu/pull/4380)
  - [ADR-2366](2366-node-chrome-and-ports.md)（`user` のメダリオンと `portFrame`。**accepted のまま、メダリオン付きのカードの上辺のポートと、`cylinder`・`cloud` の輪郭の扱いを本 ADR が改める**）
  - [ADR-2408](2408-owns-infra-target-and-chip-gate.md)（infra のカードに team のチップを描かない。**理由の 1 つだった図形の輪郭が、本 ADR で変わる**）
  - [ADR-2803](2803-slotted-icon-card-text.md)（`url()` のアイコンはカードの角に描く。変わらない）
  - 関連 TPL: [TPL-2385](../test-perspectives/TPL-2385-attachment-follows-drawn-outline.md)、[TPL-3494](../test-perspectives/TPL-3494-edge-never-crosses-its-own-endpoint-cards.md)
  - AT: [4376-infra-medallion-cards.md](../acceptance/4376-infra-medallion-cards.md)
  - spec: [`docs/spec/style.md`](../spec/style.md) の `shape`

## 背景

`cylinder`・`queue`・`cloud` は、図形の全体をカードの幅と高さに引き伸ばして描いていた。ラベルと説明のあるカードは横に広いので、雲はつぶれた塊に、円柱は縁の浅い箱になり、何の形か分からなかった。

ADR-2366 のもとになった #2366 で、同じ問題を `user` だけ、上辺にまたがる円（メダリオン）に比率の変わらない絵を入れて解いていた。

## 決定

**`cylinder`・`queue`・`cloud` を、`user` と同じ、角丸カードの上辺のメダリオンに小さな絵を載せる形で描く。キーワードは増やさず、いまのキーワードの描き方を変える。**

- 4 つの図形は、描画・`contentInset`・`portFrame` を共有し、違うのは絵だけにする
- `resource[table]`・`resource[queue]`・`resource[storage]` と、これらのキーワードを使う利用者のスタイルシートの見た目も一緒に変わる
- `hexagon` は変えない
- shape mode の system view とそのドリルダウンのビューでは、上辺の中央に来る edge はメダリオンの円の上で止め、ほかの edge は円から離してカードの枠線で止める。`user` にも同じ規則を当てる。Relations canvas の線は、いつもカードの枠線で止める
- 同じビューで、円の裏を通る edge の端は、経路が決まった後に、その edge が来る側へ座り直させる。動かすと別のカードを横切るときは動かさない。円に端が隠れるより、関係のないカードを通る線のほうが誤って読まれるからである。例題のすべての図と、下の「理由」に挙げた調査では、動かせずに残った edge は無い
- shape mode では、コーナーレーンのバッジがメダリオンに届くカードを、届かなくなる幅まで広げる。icon mode のカードは大きさが決まっているので広げない

## 理由

- **絵の比率がカードの大きさに左右されない。** 幅が変わっても同じ絵に見え、`user` を含む 4 種が同じ一族に見える
- **キーワードを残せば、利用者は何も書き換えずに読みやすい図を得る。** `user` もキーワードを変えずに描き方だけを変えていて、それに揃う
- **描画・余白・ポートを 1 組にすると、片方だけ変えて文字や edge が輪郭からずれることがない。** 新しい絵を足すときは、絵の関数を 1 つ書けばよい
- **カードは線の上に描かれる。** 円の反対側のポートに着く斜めの edge は、最後の部分が円に隠れる。12,096 本の edge で調べると 450 本あり、座り直しで 0 本になった

## 却下した案

- **メダリオン用の新しいキーワードを足し、`cylinder` などは引き伸ばしたまま残す。** 読めない描き方が残り、既定のスタイルと利用者のスタイルシートで見た目が分かれる
- **`queue` を対象から外す。** 横に倒した円柱も同じように引き伸ばされる。infra の 3 種のうち 1 つだけ描き方が違ってしまう
- **`hexagon`（`resource[api]`）も一緒に変える。** Issue が扱う infra の 3 種ではないので、範囲に入れない

## 影響

- 短いラベルのカードは約 13px 高くなり、バッジのあるカードは広くなることがある（例: 説明のある `storage DW [analytics]` は 160px から 191px）
- edge の端を後から動かすパスを足すときは、動かした端がメダリオンの裏に回らないよう、`port-bulge.ts` の処理をその後に置くか、動かす前に `runsBehindBulge` で確かめる
- system view でもドリルダウンのビューでも、infra のカードには team のチップと deploy のボタンを描いていない。引き伸ばした円柱と雲の角に収まらないことが理由だった（ADR-2408）が、その理由は無くなった。描くかどうかはここでは決めず、いまの動きを残す
