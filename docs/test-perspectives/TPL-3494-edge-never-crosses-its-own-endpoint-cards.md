---
id: TPL-3494
title: "エッジは自分の端点のカードの内側も通らない。障害物の検査は端点を除外するので、別に測る"
status: active
date: 2026-11-01
applicable_to:
  - "エッジの端点（ポート）の辺や位置を決めるロジック（初期アンカー、ポートの分散、外形への seat）"
  - "配置の単位（layer、tier、band）と描画上の位置（行、列）が一致しない可能性のある配置。幅の上限による折り返しなど"
known_consumers:
  - renderer
discovered_from:
  - issue: "#3494"
  - issue: "#4019"
  - issue: "#4098"
  - root_cause_file: "packages/core/src/renderer/layout-edges.ts"
related_to:
  - TPL-1927
  - TPL-3026
topic: renderer
scope:
  packages:
    - core
---

# TPL-3494: エッジは自分の端点のカードの内側も通らない。障害物の検査は端点を除外するので、別に測る

## 観点

ルーティングの障害物検査（`ObstacleIndex.forEdge`、[TPL-1927](TPL-1927-routing-measures-crossings-and-penetrations.md) の貫通 0）は、エッジ自身の 2 枚の端点カードを障害物から外す。端点はカードの縁にあり、線は必ずそこに触れるからである。

この除外のため、**線が自分の端点カードの内側を通っても、どの検査にも引っかからない**。直線は clear と判定されてそのまま残り、カードがエッジより後に描かれるので、終点側を通る区間と矢印はカードに隠れる。

したがって端点の辺を決めるロジックを変えるときは、障害物の貫通とは別に、**各エッジの線が自分の端点カードの内側を通らないこと**を測る。

## 想定される失敗モード

- **配置の単位を描画上の位置と取り違える**（#3494）: 初期アンカーは「同じ layer なら横並び」として左右の辺を使っていた。幅の上限で 1 つの layer が複数の行に折り返すと、同じ layer の 2 枚が別の行にあり、右辺から左辺への直線が両方のカードを突っ切る。Umami の `UmamiApp` で 41 本中 12 か所、矢印が隠れたのは 6 本。#3027 で両方向の組を 1 本にすると、両端の矢印が隠れて向きの無い線に見えた。
- **辺を選ぶ場所がもう 1 つある**（#4019）: 別の system への線は別の関数が引き、相手の位置によらず右辺から左辺へ結んでいた。相手の system が左にあると、線が両方のカードを突っ切って矢印が隠れた。
- **柵が green のまま見逃す**: 貫通 0 の柵は端点を除外する定義どおりに動いていて、メトリクスは正しい。端点の内側は測る対象に入っていなかった。

## チェックリスト

端点の辺や位置を決める・動かす変更で確認する:

- [ ] 各エッジの線と、その 2 枚の端点カードの内側の交差を数え、0 であることを確かめた（矩形のカードで測る。上辺にメダリオンを載せたカードは、上辺の端点が、メダリオンの外形か、その脇のカードの上辺（bbox の上端より下）に着いて bbox の内側に入りうるので、bbox で測ると正しい端点まで数えてしまう）
- [ ] 終点の矢印（終点から少し戻った点）が終点カードの外にあることを確かめた [guard: `packages/core/src/renderer/routing-corpus.test.ts`]
- [ ] 辺を選ぶ条件が、layer や tier の番号ではなく、描画上の位置（縦に重なるか、どちらが上か）で決まっていることを確かめた
- [ ] 足したテストが修正前のツリーで落ちることを確認した [judgment]

## 関連テスト

- `packages/core/src/renderer/layout-edges.test.ts` — `anchors between cards of one layer on different rows (#3494, TPL-3494)`: Umami の `UmamiApp` で、自分の端点カードの内側を通るエッジが無いこと、矢印が終点カードの外にあること、同じ行のカードは左右の辺のままであること。修正前のツリーで前の 2 件が落ちる
- `packages/core/src/renderer/layout-edges.test.ts` — `computeEdgePoints anchors by row, not by layer (#3494, TPL-3494)`: 手で置いた同じ layer の 3 枚で、同じ行は左右の辺、後の行へは下から上、前の行へは上から下。実モデルの折り返しに頼らないので、幅の上限が変わって Umami が折り返さなくなっても柵が残る。修正前のツリーで後の 2 件が落ちる
- `packages/core/src/renderer/routing-corpus.test.ts` — `no edge runs through a card it ends on (#4019)`: 配線の評価用モデルすべてで、線が自分の端点カードの中央を横切らないこと
- `packages/core/src/renderer/self-loop.test.ts` — `an edge from a card to itself is drawn beside it (#4098, TPL-3494)`: 両端が同じカードの edge が、system・database・entity・複数システムのルート図とその場で開いた枠で、カードの内側を通らず、矢印の長さ（20px）だけカードの外に出ていること。評価用モデルに自分自身への edge が無いので、上の corpus のテストでは見つからなかった
- `packages/core/src/renderer/routing-corpus.test.ts` — `every arrowhead lies outside the card it points at (#3494, TPL-3494)`: 全 example の全ビュー（drill-down・deploy を含む）を全 Group-by モードで描き、各エッジの終点から最後の区間に沿って矢印の長さ（組み込みのスタイルで最も太い線の矢印、20px）だけ戻った点が終点カードの箱の外にあること。箱の内側にある終点は、そのカードの形が宣言する外形の深さ（`getShapePortFrame` の `depth`。矩形は 0）まで許し、実際の終点から矢印の長さとその深さの和だけ戻った点で測る（辺に沿って着く矢印も、根元が箱の内側にあれば落ちる）。それより深い終点は矢印がカードの下にあるので違反として数える（終点をカードの中へ 10px 押し込むと落ちることを確認済み）。deploy ビューのエッジはコンテナの箱（矩形、深さ 0）で測る（終点をコンテナの中へ 25px 押し込むと落ちることを確認済み）。矢印が 4 辺すべてに着くこと、曲線の外形で箱の内側に置かれた終点があること、deploy のエッジを測ったことも確かめるので、素通りしない。論理ビューで、囲む枠（カードではない）へ向かう ghost のエッジ（`Customer->ECommerce` など）と、作者がスタイルシートで太くした線の矢印の長さは見ない
- `packages/core/src/renderer/diagram-appearance.test.ts` — `a cross-system edge ends on the side that faces its source (#4019)`: 相手の system が左右どちらにあっても、向き合う辺を結ぶこと
