---
id: ADR-4385
title: 循環に入る edge も、ほかの edge と同じ配線に載せる
status: accepted
date: 2026-12-27
topic: edges
authors: [kompiro]
related_to:
  - ADR-968
  - ADR-1185
  - ADR-1859
  - ADR-2048
  - ADR-2360
  - ADR-2477
  - ADR-2791
  - ADR-3022
  - ADR-3026
  - ADR-3027
  - ADR-3036
  - ADR-3154
  - ADR-4098
  - ADR-4389
  - ADR-4404
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/renderer/band-routing.ts :: isPeripheralEdge"
  - "symbol: packages/core/src/renderer/edge-bundle-key.ts :: bundleEnd"
  - "grep: packages/core/src/renderer/mutual-pair.ts :: e\\.cyclic !== true"
  - "file: packages/core/src/renderer/cyclic-routing.test.ts"
---

# ADR-4385: 循環に入る edge も、ほかの edge と同じ配線に載せる

- **日付**: 2026-12-27
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4385](https://github.com/kompiro/karasu/issues/4385)
  - 実装 PR: [#4392](https://github.com/kompiro/karasu/pull/4392)（[kompiro の確認](https://github.com/kompiro/karasu/pull/4392#issuecomment-8121182774)）
  - 循環に入る edge の除外を改める ADR。**どれも accepted のまま、除外の部分だけを本 ADR が置き換える**
    - [ADR-968](968-orthogonal-edge-routing-skip-layer.md)、[ADR-3026](3026-same-row-channel-route.md)、[ADR-3154](3154-frame-bounded-gutters.md)（配線と、線のために空ける幅）
    - [ADR-1185](1185-parallel-edge-bundling.md)、[ADR-2477](2477-parallel-edge-nudge-gate-colocation.md)（同じ 2 枚のカードを結ぶ線をずらす対象）
    - [ADR-2048](2048-edge-label-collision-avoidance.md)、[ADR-2360](2360-label-placement-line-obstacles.md)、[ADR-3022](3022-edge-label-disclosure.md)、[ADR-3036](3036-withheld-label-room.md)（ラベルの配置と、ラベルのための余地）
    - [ADR-2791](2791-cyclic-flag-at-model-construction.md) の決定 6 のうち「routing が cyclic edge を除外する挙動」
  - [ADR-1859](1859-system-view-p2c-grouped-edge-routing-and-marks.md)（グループ化した図の配線と交差の印）、[ADR-3027](3027-mutual-edge-pair-merge.md)（往復の 2 本を 1 本にまとめる）、[ADR-4098](4098-self-loop-around-a-corner.md)（自分自身への edge）
  - 関連 TPL: [TPL-1927](../test-perspectives/TPL-1927-routing-measures-crossings-and-penetrations.md)、[TPL-1954](../test-perspectives/TPL-1954-new-route-shape-participates-in-overlap-passes.md)、[TPL-3027](../test-perspectives/TPL-3027-visual-merge-only-when-indistinguishable.md)
  - AT: [4385-cyclic-edges-around-cards.md](../acceptance/4385-cyclic-edges-around-cards.md)

## 背景

循環に入る edge（`A -> B` と `B -> A` など）は、ADR-968 が配線の対象から外して以来、両端を結ぶ直線のまま残していた。後から足した配線・ラベル・交差の印のパスも、この除外を引き継いだ。

直線は、間に立つカードを突き抜ける。カードは線の上に描かれるので、線がそのカードから出ているように見える。`A -> B -> C -> A` が 1 行に並ぶと、`C -> A` は B の後ろを通り、A と B が呼び合っているように読めた。隣り合う 2 つの service が呼び合うと、2 本の線がちょうど重なった。どちらもグループ化の有無によらず起きた。

循環は直してほしい問題として赤く描く線なので、つながりを読み違える描き方は避けたい。

## 決定

**循環に入る edge を、ほかの edge と同じ配線・ラベルの配置・交差の印のパスに載せる。見た目の違いは線の色と太さにとどめ、循環に入る線と入らない線は 1 本にまとめない。**

- 配線の対象から外れるのは、帯に並ばない ghost の edge と、自分自身への edge（ADR-4098）だけになる
- 1 枚のカードに集まる線や、1 枚のカードから出る線を 1 本にまとめるときは、これまでの分け方に加えて「循環に入るか」でも分ける。循環に入る線どうしはまとめてよい
- 往復の 2 本を 1 本にまとめる ADR-3027 の対象からは、これまでどおり外す。呼び合う 2 つの service は 2 本の線で描く
- 循環に入る線は、グループの流れに逆らう向きでも破線にしない
- ラベルは `label-display` の値によらず、ふつうの edge のラベルと同じに置く。線は、ほかのラベルが避ける障害物になる

## 理由

- **外しておく理由が残っていなかった。** ADR-968 は、循環の見せ方を保つために「当面」直線のままとした。循環を示しているのは線の色と太さで、直線であることは何も伝えていない
- **同じ規則にすれば、パスを足すたびに漏れない。** 除外した種類の線は、後から足したパスのどれからも漏れる（TPL-1954）。この不具合もその形だった
- **赤い線と灰色の線が同じ場所を通ると、灰色の線まで循環に見える。** 1 本の線は 1 色なので、まとめると循環の外の edge が循環の一部に読める
- **効果を測った。** ランダムなモデル 600 個（循環に入る edge 2,907 本）で、カードを突き抜ける線は、グループなしで 818 本から 0 本、team のグループで 895 本から 7 本になった
- **循環の無い図は変わらない。** `examples/` と `docs/` の 99 個の `.krs` を、グループなしと team のグループの両方で描いた SVG は、変更前とバイト単位で同じだった

## 却下した案

- **グループ化した図だけを直す。** 起点の Issue はグループ化した図で見つかったが、グループなしの図にも同じ問題があった。片方だけ直すと、同じモデルの循環が図によって違う読み方になる
- **循環に入る線を、ふつうの線と同じ幹にまとめる。** 線は減るが、循環に入らない edge が赤い線に重なり、循環の一部に見える
- **呼び合う 2 本を、両端に矢印のある 1 本にまとめる。** ADR-3027 は循環に入る edge を対象から外しており、この不具合を直すのにそこを変える必要は無かった

## 影響

- 循環を含む図は、グループ化していなくても見た目が変わる。線の経路のほか、線やラベルのために空ける幅が変わり、カードの位置が動くことがある
- 配線のパスを足すときは、循環に入る edge を外さない。線をまとめるパスでは、`bundleEnd`（`edge-bundle-key.ts`）を鍵に使う
- 線の密なモデルを team でグループ化すると、同じ行のカードの間でカードを突き抜ける線がまれに残る（上の 7 本）。`-->` の線でも同じように起きる配線の限界で、kompiro の確認を得てそのままにした
- 循環に入る edge でも、`.krs` の行の順によっては印が付かず、灰色で描かれることがある。検出の側の問題なので [#4389](https://github.com/kompiro/karasu/issues/4389) で扱う
