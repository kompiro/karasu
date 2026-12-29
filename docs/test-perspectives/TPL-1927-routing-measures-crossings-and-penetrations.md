---
id: TPL-1927
title: "エッジルーティング/レイアウトの可読性を検証するときは、交差数だけでなくノード/フレーム貫通数も測る（貫通は 0 を assert）"
status: active
date: 2026-07-11
applicable_to:
  - "エッジのルーティング規律（直交化・チャネル・ガター・トランク束ね）を変更/追加してレイアウトの可読性を改善する機能"
  - "境界フレーム / バンド / スイムレーンなど、ノード以外の描画領域をまたいでエッジを通す配置ロジック"
known_consumers:
  - system-view-group-routing
  - renderer
discovered_from:
  - root_cause_adr: "ADR-1858"
  - root_cause_adr: "ADR-968"
  - root_cause_file: "packages/core/src/renderer/edge-routing-channels.ts"
  - issue: "#1927"
related_to:
  - TPL-1736
  - TPL-1738
  - TPL-1954
topic: renderer
scope:
  packages:
    - core
  paths:
    - "packages/core/src/renderer/edge-routing-*.ts"
---

# TPL-1927: エッジルーティング/レイアウトの可読性を検証するときは、交差数だけでなくノード/フレーム貫通数も測る（貫通は 0 を assert）

## 観点

エッジルーティングやレイアウトを「読みやすくする」変更を検証するとき、**交差（crossing）数だけを可読性の指標にすると、真の欠陥を見逃す**。

system-view grouping の設計計測（`docs/design/system-view-grouping.md` § 「計測 5」）で実測された事実:

| | 直線モック | 直交 + 集約 + marks |
| --- | --- | --- |
| エッジ交差 | 76 | 61 |
| **ノード/フレーム貫通** | **38** | **0** |

直線モックの読みづらさの**主因は交差ではなくノード/フレーム貫通（38 本）**だった。交差数だけを見ると 76→61 の小改善にしか見えず、貫通を 38→0 にした本質的な改善を測れない。さらに:

- **交差は「表現」で無害化できる**（直交交差を hop アークで「非接続」と明示、トランク合流を junction dot で「接続」と明示）ので、幾何的な交差数が残っていても可読性上の害は消える。→ **交差の総数最小化は可読性の代理指標として弱い。**
- **貫通は「表現」で無害化できない**（線がカード/枠の内部を突っ切っている時点で読めない）ので、**貫通数 == 0 を厳密 assert する**のが正しい柵。

### 第3の計測軸: 別エッジの共線オーバーラップ（#1927 で追加）

交差数・貫通数のどちらでも捕まらない**第3の失敗モード**が #1927 で判明した: **相異なる2エッジが同一 x 上に共線の縦回廊を敷き、正の長さで重なる**と、2本が1本の見分けのつかない線として描かれ、**存在しない接続に読める**。

- 交差判定では捕まらない（2 セグメントが同一直線上で重なる場合、線分交差は「交差」と数えない）。
- 貫通判定でも捕まらない（回廊はガター＝カード/枠の外側にあり、貫通ゼロのまま）。

したがって **相異なるエッジ対で「同一 x かつ y 区間が正の長さで重なる縦セグメント」の数 == 0 を assert する**のが第3の柵。ただし**意図的な集約トランク（同一 `trunkId` の兄弟エッジが1本の spine を共有）は接続の明示**（junction dot）なので除外する — 除外対象は「偶然同じガター x に載っただけの無関係エッジ」。

**縦だけでなく横も同型**: 同じノードの同じ辺から出る複数エッジが**同一のアンカー点**（辺の中点ポート）に付くと、**横スタブが共線オーバーラップ**して source 付近で1本に見える（#1927 の source-exit。縦のレーン分離だけでは残る）。対処の計測軸は縦と対称で、**同一 y かつ x 区間が正長で重なる横セグメント == 0** も assert する。

対処は 2 段:
- **縦**: 衝突する回廊に区間分割（interval partitioning）で別々のレーン x を割り当てる（`distributeGutterLanes`）。既存のレーン割り当て（トランクレーン P2c-B / チャネルレーン）と x が衝突しないよう採番を協調させる。
- **横（port fan-out）**: 同一ノード・同一辺に付くガターエッジのアンカー y を辺の高さに沿って分散させ、各スタブを独立させる（`fanOutGutterPorts`）。**出る辺（source）だけでなく入る辺（target）も同じ辺に集まれば衝突する**（例: グループ collapse で入出両方が同じ側に来る）ので、source/target を**まとめて**分散させる。集約トランクの共有エントリ（同一 `trunkId`）は 1 スロットとして扱い、兄弟をまとめて動かして merge を保つ。penetration-safe に verify し、ダメなら中点ポートに戻す。

この観点は [TPL-1736](TPL-1736-tier-split-no-edge-penetration.md)（ティア分割で中間カードを貫通しない）を **2 点で拡張**する:

1. 貫通の対象を**ノードカードだけでなく境界フレーム（グループ枠）の内部**にも広げる。grouped view ではフレームが obstacle であり、フレーム内部を横切るエッジも貫通である。
2. 「救済されること」の定性チェックにとどめず、**貫通数を数値で測って 0 を assert する**（＋交差数も併記して回帰を観測する）二重計測を要求する。

## 想定される失敗モード

- ルーティング変更の PR が「交差が N 本減った」だけを根拠に可読性改善を主張し、**貫通が残っている / 増えている**のを見逃す。
- 障害物集合に**ノードカードしか入れず、フレーム矩形を入れ忘れる**（既存 `routeOrthogonalEdges` がフレーム非対応なのが典型）。結果、エッジがグループ枠の内部を横切っても貫通判定に引っかからない。
- hop/junction を「交差数を減らす」ものと誤解し、交差数の減少で評価してしまう（hop/junction は**数を減らさず表現で無害化**する手段）。
- 集約トランクの spine を obstacle に入れ忘れ、別エッジが spine を貫通する。
- **単一の計算済み x（共有ガター / デフォルトレーン）に複数の縦回廊を載せ**、相異なるエッジが共線オーバーラップして偽の接続に読める（#1927。交差・貫通のどちらでも検出できない）。fan-in 集約だけレーン分離し**単一 incoming のガターエッジのレーン分離を忘れる**のが典型。

## チェックリスト

エッジルーティング/レイアウトの可読性を変える実装・変更で、以下を確認する:

- [ ] 可読性の検証で**交差数と貫通数を両方測る**テストを書いた（片方だけにしない）。 [guard: `packages/core/src/renderer/routing-parity.test.ts`]
- [ ] **ノード/フレーム貫通数 == 0** を厳密に assert した（「救済される」の定性確認で済ませない）。 [guard: `packages/core/src/renderer/routing-parity.test.ts`]
- [ ] **相異なるエッジの共線オーバーラップ数 == 0** を assert した（**縦**＝同一 x + y 区間の正長オーバーラップ／**横**＝同一 y + x 区間の正長オーバーラップの両方。意図的な集約トランク兄弟は同一 `trunkId` で除外）。単一 x にレーンを共有させる／単一アンカーに複数エッジを付ける実装では特に必須（#1927）。 [guard: `packages/core/src/renderer/routing-parity.test.ts`]
- [ ] 貫通判定の障害物集合に**ノードカードとフレーム矩形の両方**を含めた（grouped/framed view）。 [guard: `packages/core/src/renderer/routing-parity.test.ts`]
- [ ] 交差を hop/junction 等の**表現で無害化**する設計なら、交差数の残存を欠陥と誤認せず、代わりに「全交差が mark 付き（非接続/接続が明示）」を assert した。 [guard: `packages/core/src/renderer/routing-corpus.test.ts`]
- [ ] 退化ケース（グループ 1 つ / 枠なし / infra・external なし）で貫通ゼロが保たれることを確認した。 [guard: `packages/core/src/renderer/routing-corpus.test.ts`]
- [ ] 「Group by: none」等の**非対象モードが byte-identical で不変**であることを確認した（新ルーティングが gate 内でのみ走る）。

## 既知の対処パターン

- **障害物 = 全ノードカード ∪ 全フレーム矩形**: grouped view の貫通判定は両方を obstacle に入れる。フレームは `ContainerRect { group: true }` から得られる。
- **帯間チャネルへのフォールバック（mixed route）**: 側面ガター stub が同 row の兄弟に塞がれるエッジ（挟まれ infra target / actor row に塞がれた source）は、**塞がれた端点だけを top/bottom port で隣接空き帯（帯間チャネル）へ迂回**させて貫通ゼロを構成的に達成する（#1954。ADR-968 の帯間チャネルと同型）。⚠️ **「最外ガターへ退避すれば貫通ゼロ」は誤り** — target の side に入る横 stub は隣の兄弟を横切るため、ガターを外へ動かしても貫通は残る。かつ 4-waypoint の channel route を後段 overlap パスに参加させ忘れると別軸（共線オーバーラップ）が悪化する（[TPL-1954](TPL-1954-new-route-shape-participates-in-overlap-passes.md)）。
- **交差は減らさず mark で無害化**: 直交ルーティングで全交差を直角にし、横 over 縦の hop アーク（非接続）とトランク junction dot（接続）で「接続か通過か」の曖昧さを消す。評価軸は「交差数」ではなく「全交差が mark 付きか」。
- **二重計測ヘルパー**: テストに `countCrossings(edges)` と `countPenetrations(edges, obstacles)` の両方を用意し、後者は必ず 0 を assert する。
- **共線オーバーラップのレーン分離**: 単一ガター x に載った複数回廊を、y 区間の interval partitioning で別レーン x に割り当てる（重ならない区間は同一レーン可＝幅とスナップショット差分を最小化）。トランクレーン等の既存レーン採番と x が衝突しないよう協調する（`distributeGutterLanes`, #1927）。第3計測ヘルパー `countCollinearOverlaps(edges)`（同一 `trunkId` 除外）で 0 を assert する。

## 関連テスト

- `packages/core/src/renderer/routing-corpus.test.ts`（`layout` を包み、全 example の全ビュー（drill-down・deploy を含む）を全 Group-by モードで計測する。交差ごとに hop mark が載っていること、貫通ゼロ、コーパスに退化ケース（枠 1 つ / Group-by 下で枠なし / infra・external なし）が含まれること。「非対象モードが byte-identical」は変更前との比較が要り、コーパスの golden が無いのでガードにしていない。モデルからグループ情報を外す metamorphic 比較も、none モードが `ownerIndex`（カードの owner 表示）と展開の membership を正当に読むので成り立たない）
- `packages/core/src/renderer/edge-routing-channels.test.ts`（skip-layer 直交ルーティング — ノードカード貫通の既存ガード）
- `packages/core/src/renderer/edge-routing-groups.test.ts`（grouped view のルーティング — `totalPenetrations == 0`・`collinearVerticalOverlaps == 0`・`collinearHorizontalOverlaps == 0` を assert。#1859 / #1927）
- `packages/core/src/renderer/routing-parity.test.ts`（`shared routing chain — ungrouped fences (#2362, TPL-1927)` で ungrouped の実サンプル群について貫通ゼロと共線オーバーラップゼロ、`shared routing chain — grouped output is unchanged` で grouped の貫通ゼロと交差数を同時に assert する）
- `packages/core/src/renderer/group-by-drilldown-render.test.ts`（`P2c routing on a grouped drill view (TPL-1927)` › `routes with zero penetrations where straight lines would pierce (dual metric)`: drill レベルの grouped view で貫通ゼロと交差数を両方測る。`draws no frame on a level without members — byte-identical to ungrouped (rule 3)` で非対象レベルの byte 一致）

## 派生元 spec / 設計

- `docs/design/system-view-grouping.md` § 「計測 5」 — 交差 vs 貫通の計測（本観点の一次ソース）
- `docs/adr/1859-system-view-p2c-grouped-edge-routing-and-marks.md`（ADR-1859）— 本観点を「正しさの柵」に採用
- [ADR-1858](../adr/1858-system-view-group-by-team.md) — system-view Group by team（P2a）
- [ADR-968](../adr/968-orthogonal-edge-routing-skip-layer.md) — skip-layer の直交チャネルルーティング
- [TPL-1736](TPL-1736-tier-split-no-edge-penetration.md) — ティア分割で中間カードを貫通しない（本 TPL が frame + 二重計測へ拡張）
