---
id: ADR-4098
title: 自分自身への edge は、ほかの線の経路が決まった後に、カードの角を回る輪で描く
status: accepted
date: 2026-12-26
topic: renderer
authors: [kompiro]
related_to:
  - ADR-968
  - ADR-1184
  - ADR-1858
  - ADR-2048
  - ADR-3155
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/renderer/self-loop.ts :: routeSelfLoops"
  - "symbol: packages/core/src/renderer/self-loop.ts :: CORNERS"
  - "symbol: packages/core/src/renderer/layout-edges.ts :: drawLoops"
  - "file: packages/core/src/renderer/self-loop.test.ts"
---

# ADR-4098: 自分自身への edge は、ほかの線の経路が決まった後に、カードの角を回る輪で描く

- **日付**: 2026-12-26
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4098](https://github.com/kompiro/karasu/issues/4098)
  - 実装 PR: [#4344](https://github.com/kompiro/karasu/pull/4344)（kompiro の決定: 輪は右上の角、[グループの枠は広げない](https://github.com/kompiro/karasu/pull/4344#issuecomment-8088085337)）
  - [ADR-1184](1184-edge-label-position-offset.md)（作者が決めたラベルの位置。**accepted のまま、自分自身への edge に、`label-offset` だけを設定したときの起点の例外を足す**）
  - [ADR-2048](2048-edge-label-collision-avoidance.md)（ラベルの自動配置。**accepted のまま、「cyclic edge はラベルの配置の対象外」から、自分自身への edge を除く**）
  - [ADR-968](968-orthogonal-edge-routing-skip-layer.md)（edge の配線）、[ADR-1858](1858-system-view-group-by-team.md)（グループの枠）、[ADR-3155](3155-label-placement-frame-borders.md)（ラベルの配置）
  - 関連 TPL: [TPL-3494](../test-perspectives/TPL-3494-edge-never-crosses-its-own-endpoint-cards.md)、[TPL-1954](../test-perspectives/TPL-1954-new-route-shape-participates-in-overlap-passes.md)
  - AT: [4098-self-loop-beside-card.md](../acceptance/4098-self-loop-beside-card.md)
  - spec: [`docs/spec/style.md`](../spec/style.md) の `label-position` / `label-offset`

## 背景

両端が同じカードの edge（`A -> A`）は、カードの右の辺と左の辺を結ぶ直線になっていた。カードはその上に描かれるので、線も矢じりも見えず、ラベルだけが残った。system の図、database のページ、entity の図のどれでも起き、自分を参照する table や entity のようなふつうの使い方で線が消えた。

その場で開いた service では輪が見えていたが、それは `-->` のときだけで、`->` は枠を横切る線になり、中のカードの後ろに隠れていた。

## 決定

**自分自身への edge は、カードの上の辺の右端から出て右上の角を回り、右の辺に戻る輪で描く。輪はほかのすべての線の経路が決まった後に引き、輪を通すためにほかの線・カード・グループの枠を動かさない。**

- どのビューでも、その場で開いた service の枠でも、`->` でも `-->` でも、同じ規則で描く
- 右上の角に、カード・枠の題名・線・ほかの輪などの邪魔があれば、右下、左上、左下の角のうち、邪魔がいちばん少ない角に回す
- 1 枚のカードに輪が 2 本以上あれば、別々の角に置く。同じ角に重ねるのは、ほかの角が空いていないときだけにする
- ラベルは輪の横の線のそばで、輪の外側に置く。上の角では線の上、下の角では線の下になる。`label-offset` だけを設定したときは、ADR-1184 の `position × 全長` の点ではなく、この位置から動かす
- 輪のラベルは、ふつうの edge のラベルと同じく配置のパスに入れ、輪の線と矢じりもほかのラベルが避ける障害物にする。帯に並ぶ ghost edge の線は、輪のラベルの上を通らないように脇へ寄る
- グループの枠とカードのあいだは 16px、輪の出っぱりは 24px なので、枠の端のカードの輪は枠の線を約 8px またぐことがある。枠をまたがずに済む角が空いていればそちらに置き、無ければまたぐことを認める

## 理由

- **辺の中央は、隣のカードへ行く線の場所である。** 同じ段の隣へ行く線は、右の辺の中央から出る。角を回る輪は、その線と交わらない
- **最後に引けば、輪がほかの線の経路を変えない。** 自分自身への edge が無い図は変わらない。`examples/` と `docs/` の 99 個の `.krs` を、グループなしと team のグループの両方で描いた SVG は、変更前とバイト単位で同じだった
- **枠の線をまたいでも、読めなくなるものは無い。** 線も矢じりもカードも重ならず、グループの枠もカードの位置も変わらない。広がるのは、輪とラベルを収めるための canvas だけである

## 却下した案

- **右の辺から出て右の辺に戻る輪（案 B）。** 開いた枠の輪のそれまでの形に近いが、同じ段の隣へ行く線と必ず交わり、ラベルもその線のラベルと重なりやすい
- **2 本目以降の輪を、同じ角に入れ子で重ねる。** 外側の線が内側の矢じりを通り、内側のラベルが外側の輪のものに読めた。4 つの角がすべて使われているときだけに限った
- **端に輪のあるカードを含むグループの枠を、8px 広げる。** 輪は枠の中に収まるが、隣のカードの位置がずれる

## 影響

- 自分自身への edge も段を決める計算には数えられるので、user も client も無い図では、`A -> B` に `A -> A` を足すと、B が A の下ではなく横に並ぶことがある。この変更の前からの動きで、図は正しいので、kompiro の確認を得てそのままにした
- 輪は経路の決定の後に引くので、線の経路を変えるパスを後ろに足すときは、輪より前に置く。輪が避けた相手が後から動くと、輪と重なる
- 太い線の矢じりは輪の出っぱりより長くなる。ラベルの配置は、線の太さから求めた矢じりの箱を避ける（`loopArrowBox`）
