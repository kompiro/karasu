---
id: ADR-4497
title: deploy の図も、書いた edge を 1 本ずつ描く
status: accepted
date: 2026-12-31
topic: edges
authors: [kompiro]
related_to:
  - ADR-1096
  - ADR-1658
  - ADR-4102
  - ADR-4417
  - ADR-4493
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/view/deploy-view-extract.ts :: extractDeployView"
  - "symbol: packages/core/src/renderer/deploy-styles.ts :: resolveDeployStyles"
  - "file: packages/core/src/compile/deploy-parallel-lines.test.ts"
---

# ADR-4497: deploy の図も、書いた edge を 1 本ずつ描く

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4497](https://github.com/kompiro/karasu/issues/4497)（[kompiro の決定](https://github.com/kompiro/karasu/issues/4497#issuecomment-8243507849)）
  - [ADR-4493](4493-edge-style-per-edge.md): 線ごとに持つスタイルを、deploy の図でも使う。「既知の限界」に挙げた deploy の図の件を、この ADR が解く
  - [ADR-4417](4417-cycles-between-services-and-outside-systems.md): 「影響」に挙げた、deploy の図が 1 つの向きに 1 本だけを描くことと、線が枠を区別せずにスタイルを引くことは、当てはまらなくなる
  - [ADR-4102](4102-compare-edges-one-by-one.md): 比較は edge を 1 本ずつ組にする。deploy の図でも、残った線は、増えた線や消えた線の隣で変わらない
  - [ADR-1658](1658-deploy-infra-dependency-edges.md): `resource` から導く線。書いた edge がある組には描かないことは変えない
  - [ADR-1096](1096-edge-id-selector.md): `edge#<id>`。deploy の図でも効くようになる
  - AT: [4497](../acceptance/4497-deploy-lines-one-per-edge.md)

## 背景

deploy の図は、2 つのコンテナの間に 1 本だけ線を描いていた。その線のラベルは最初の edge、スタイルは最後の edge のもの
だった。sync の `reserves` と async の `notifies` を書くと、`reserves` という破線が 1 本出る。`reserves` は sync であり、
`notifies` はどこにも出ない。

## 決定

**deploy の図も、system の図と同じように、書いた edge を 1 本ずつ、それぞれのラベルとスタイルで描く。**

- service のブロックに書いた edge が、`system` のブロックに書いた edge と両端・種類・ラベルまで同じなら、system の図と同じく 1 本にする
- 1 つのコンテナが複数の `system` の node をまとめて表すとき（`realizes Order` が 2 つの `Order` を指すなど）、
  ラベルが同じで、どの規則でも見分けられない edge が両方の `system` にあれば、1 本にする。
  1 つの `system` に同じ edge が何本もあれば、最も多く書いた `system` の本数だけ描く。`system` の並び順では変わらない。循環の印だけが違う 2 本は、循環を描かない比較の図では 1 本になる
- `resource` から導いた線は、2 つのコンテナの間に書いた edge が 1 本も無いときだけ描く。スタイルは、導いた線そのものから決める
- 自分自身への edge は、system の図のカードと同じ輪で、コンテナの外に描く。まっすぐな線では枠の中を横切り、2 本あると重なる
- コンテナの並び順は、線の本数で変えない
- `edge#<id>` の id を 2 本以上の線が共有すれば、system の図と同じく `ambiguous-edge-base` を出す
- 比較では、ラベルも種類も同じ edge が何本もあるとき、タグや facet まで同じものから先に組にする。deploy の図では、消えた edge が消えた線として描かれる。
  system の図の色は [ADR-4102](4102-compare-edges-one-by-one.md) のままで、そうした 2 本を区別しない

## 理由

- 図の線が、モデルに書かれていないことを言わなくなる
- 同じモデルの 2 つの図が、同じ線を見せる

## 却下した案

- **同期と非同期で 1 本ずつにまとめる。** 線は最大で 2 本に収まる。しかし、同じ種類の edge が 2 本あるときに、どちらのラベルとスタイルを出すかという問いが残る
- **1 本だけ描き、ラベルも線種も最初の edge に合わせる。** 図は変わらずに済み、線は嘘を言わない。しかし、2 本目の依存が図に出ない

## 影響

- 2 つの service の間に edge を何本も書いたモデルでは、deploy の図の線が増える
- `edge#<id>` の規則は、deploy の図の線にも効く。これまでは効かなかった
