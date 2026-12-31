---
id: ADR-4493
title: 線のスタイルは、セレクターが見分ける線ごとに持つ
status: accepted
date: 2026-12-31
topic: edges
related_to:
  - ADR-1096
  - ADR-3702
  - ADR-9019
  - ADR-4096
  - ADR-4497
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/view/edge-key.ts :: edgeOwnStyleKey"
  - "symbol: packages/core/src/renderer/card-edge.ts :: edgeDirectionsIn"
---

# ADR-4493: 線のスタイルは、セレクターが見分ける線ごとに持つ

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4493](https://github.com/kompiro/karasu/issues/4493)
  - [ADR-4096](4096-expand-in-every-system-frame.md): 「既知の限界」に挙げた、2 つの system の線がスタイルと `direction` を共有する件を、この ADR が解く
  - [ADR-3702](3702-edge-style-kind-key-disjoint.md): 2 つの id と種類で作るキー。deploy 図の線が引くキーとして残る
  - [ADR-1096](1096-edge-id-selector.md): `edge#<id>`
  - [ADR-9019](9019-edge-direction-style.md): `direction`
  - AT [4493](../acceptance/4493-edge-style-per-edge.md)

## 背景

解決済みのスタイルを、両端の 2 つの id と種類で覚えていた。それが同じ 2 本の線は、後に書いた線のスタイルを共有する。
片方にだけ `#main` を書いて `edge#main` の色を決めると、2 本とも塗られるか、どちらも塗られなかった。2 つの system に
同じ id の service があるときのほか、1 つの system の中に線を 2 本書いたときにも起きた。

## 決定

**線のスタイルは、`edge` セレクターが読むもの（両端・種類・タグ・facet・線の id・循環）と文言を入れたキーで、線ごとに
持つ。** 1 つのモデルの中で同じキーになる 2 本の線は、どの規則でも見分けられないので、同じスタイルでよい。文言を入れるのは
比較のためである。比較は線の id を版ごとに決めるので、残った線と消えた線は、id が違ってもほかが同じことがある。文言も同じなら、
線の id を持つほうのスタイルを使う。

**`direction` は、1 つの枠の中で同じ 2 枚のカードを結ぶ線が 1 つを共有する。** `auto` でないもののうち、最後の線の
ものが効く。

## 理由

- `edge#<id>` は 1 本の線だけを指すと、仕様に書いてある
- `direction` が決めるのは線の見た目でなくカードの置き方なので、同じ 2 枚のカードに 2 つの答えは持てない。線ごとに読むと、
  `up` の線とヒントの無い線が互いに逆の順を求める。循環を避ける仕組みが働き、その図のすべての `up` が無視される

## 却下した案

- **キーに system を足す**: 1 つの system の中の 2 本が残る
- **キーに `edge#<id>` が読む id そのものを入れる**: 静的な書き出しは、その id をページごとに線の写しへ付けるので、
  描く側の線からは引けない。id の元になるもの（書いた id・両端・種類）を入れれば足りる

## 既知の限界

- 比較の図で、残った線と消えた線が文言まで同じなら、消えた線は残った線のスタイルで描かれる
- deploy 図は、同じ 2 つのコンテナの間の線を 1 本にまとめて描く。その線は、これまでどおり、まとめた線の最後のもののスタイルで
  描かれる（[#4497](https://github.com/kompiro/karasu/issues/4497)）
