---
id: TPL-1954
title: "新しいエッジ route 形（waypoint 構成）を足したら、既存の overlap 回避パス（lane 分離・port fan-out）がその形を素通りしていないか確認する"
status: active
date: 2026-07-15
applicable_to:
  - "既存ルーターに新しい route 形（waypoint 数・bend 構成の違う経路）を追加する機能"
  - "エッジの新しいアンカー先（node 以外の frame / band など）を追加する機能"
  - "route を後続で加工するパス（レーン分離・port 分散・束ね・marks）が『特定の waypoint 形』や『既知のカテゴリ列挙』を gate 条件にしている箇所"
known_consumers:
  - system-view-group-routing
  - expand-in-place
  - renderer
discovered_from:
  - root_cause_file: "packages/core/src/renderer/edge-routing-gutter-lanes.ts:distributeGutterLanes"
  - root_cause_file: "packages/core/src/renderer/edge-routing-gutter-ports.ts:fanOutGutterPorts"
  - issue: "#1954"
  - issue: "#2362"
  - issue: "#2477"
related_to:
  - TPL-1927
topic: renderer
scope:
  packages:
    - core
  paths:
    - "packages/core/src/renderer/edge-routing-*.ts"
---

# TPL-1954: 新しいエッジ route 形を足したら、既存の overlap 回避パスがその形を素通りしていないか確認する

## 観点

ルーターに**新しい route 形**（従来と waypoint 数や bend 構成が違う経路）を追加するとき、その route を**後続で加工するパス**が「特定の waypoint 形」を暗黙の前提（gate）にしていると、新しい形は**そのパスを黙って素通りし**、パスが担保していた不変条件（overlap ゼロ等）が新 route に対してだけ破れる。

#1954 の実例:

- grouped ルーティングの overlap 回避パス（`distributeGutterLanes` / `fanOutGutterPorts`）は `isVerticalGutterRoute`（`waypoints.length === 2` かつ両 waypoint 同一 x）を gate にしていた。
- 貫通を直すために **4 waypoint の channel route** を足すと、この gate を外れて 2 パスの対象外になり、channel route のガター回廊が既存 2-waypoint route と**共線オーバーラップ**（偽の接続）を新たに生んだ。
- 貫通（[TPL-1927](TPL-1927-routing-measures-crossings-and-penetrations.md) 第1・2軸）はゼロになるが、**共線オーバーラップ（第3軸）が増える** — 片方の可読性軸を直して別軸を悪化させる、計測しないと見えない退行。

**教訓**: 新 route 形の追加は「経路を作る」だけで完結しない。**その route を消費する下流パスの gate を洗い出し、新形も同じ不変条件の下に置く**（gate を waypoint 数依存でなく「回廊を持つか」「どの辺にアンカーするか」のような**形不変な述語**に一般化する）まで含めて 1 つの変更である。

## 想定される失敗モード

- 新 route 形を追加した PR が、**その形を後段パスに参加させ忘れる**。gate（`waypoints.length === N` 等）に一致しないので後段パスが黙ってスキップし、後段パスが守っていた不変条件（overlap ゼロ・レーン非衝突・fan-out・marks 付与）が新 route にだけ効かない。
- 既存テストは**古い route 形の fixture しか無い**ため全部 green のまま。新形の退行は新 fixture を足すまで顕在化しない（#1954 は synthetic fixture が貫通・overlap ゼロを通す一方、実サンプルで漏れていた）。
- gate が**構造ではなく偶然の形**（waypoint 数・特定 index の座標）に依存している。route 形が一つ増えるたびに gate の分岐が漏れる。
- gate が守りたい事実ではなく、**その事実を当時満たしていたカテゴリの列挙**で書かれている。#2477 の実例: 並列エッジの perpendicular nudge（`markParallelBundles`）は「port が分散されていないエッジ」を動かすつもりで `edge.ghost || edge.cyclic` と書かれていた。in-place 展開（ADR-1815 / ADR-1955）が 3 つ目の経路 — 端点が `layoutNodes` に無い frame アンカーなので `distributePorts` が skip する — を足すと、列挙に載っていない新カテゴリが両方のパスを素通りし、並列エッジが完全に重なって 1 本しか見えなくなった。**カテゴリ列挙は事実の当時の代理**にすぎず、代理は形が増えるたびに黙って乖離する。
- **消費側がテストのセレクタでも同じことが起きる。** #2362 で ungrouped のエッジが直交ルーティングされるようになると、それまで `<line>` だったエッジが `<polyline>` になった。E2E が `querySelectorAll("line, path")` と**要素型を数え上げて**いたため polyline を拾えず、`stroke-dasharray` が空文字として読まれて「async エッジが破線でない」と誤検出した（プロダクトは正しく `stroke-dasharray="8 4"` を出していた）。否定的アサーション（「どの図形にも diff 色が出ない」）で同じ数え上げをしていた箇所は、**落ちずに偽の pass** になる分さらに危ない。

## チェックリスト

新しい route 形（waypoint 構成の違う経路）をルーターに追加する実装で確認する:

- [ ] その route を**消費する下流パスを列挙**した（レーン分離 / port fan-out / 束ね / crossing marks / 描画 / diff）。 [judgment]
- [ ] 各下流パスの **gate 条件**を確認し、新 route 形・新アンカー先が意図せず除外されていないか点検した（`waypoints.length === N`・`waypoints[0]` 決め打ち等の**形依存 gate**、`edge.ghost || edge.cyclic` のような**カテゴリ列挙 gate**、`layoutNodes.get(id)` が引けることを前提にした**lookup 依存 gate** が典型）。 [judgment]
- [ ] 除外すべきでないパスには、gate を**形不変な述語**（「ガター回廊を持つか」「どの辺にアンカーするか」「まだ重なっているか」等 — カテゴリ列挙ではなく、そのパスが守りたい事実そのもの）に一般化して新形を参加させた。除外してよいパスは**意図的な除外だと明記**した。 [judgment]
- [ ] 一般化後も**既存 route 形の結果が不変**であることを既存テスト（snapshot / 不変条件 assert）で確認した（＝一般化の回帰柵）。 [guard: `packages/core/src/renderer/routing-parity.test.ts`]
- [ ] 新 route 形を**実際に生む fixture**で、下流パスが守る不変条件（[TPL-1927](TPL-1927-routing-measures-crossings-and-penetrations.md) の貫通ゼロ＋共線オーバーラップゼロ等）を assert した。synthetic fixture だけでなく、退行が出た**実サンプル**を柵に加えた。
- [ ] **テスト・アサーション側の消費者も列挙**した。SVG 要素型を数え上げるセレクタ（`"line, path"` 等）は route 形が増えると黙って対象を落とす。エッジを引くセレクタは `line, polyline, path` を揃えるか、`[data-edge-from]` のような**形に依らない属性**で引く。とくに否定的アサーション（「〜が出ない」）は落ちずに偽の pass になるので優先して点検する。

## 既知の対処パターン

- **形不変な抽出ヘルパー**: 「route のガター回廊（極値 x の縦セグメント）」を waypoint 数に依らず取り出すヘルパー（`gutterCorridor`）を 1 つ用意し、レーン分離・fan-out・overlap 計測が全員それを使う。gate は「回廊があるか（= null でないか）」に一本化する。
- **アンカー辺の一般化**: port fan-out を「左右辺（高さ方向に分散）」だけでなく「上下辺（幅方向に分散）」も扱えるよう、辺の判定（`edge-routing-gutter-ports.ts` の `sideOf`）と分散軸を一般化する。side stub / channel stub の両方が同じ fan-out に載る。
- **既存 fixture を回帰柵に**: 新形を足す前の 2-waypoint route の結果・不変条件 assert を触らず green に保ち、一般化が旧形を変えないことを担保する。
- **カテゴリ列挙 → 事実の直接判定**: 「重なっているか」「回廊を持つか」のように、パスが解消したい状態そのものを述語にする。#2477 は `ghost || cyclic` を「束の中で polyline が一致しているか」に置き換え、旧カテゴリは互換のため disjunct として残した（既存の描画を byte-stable に保つ）。

## 関連テスト

- `packages/core/src/renderer/edge-routing-groups.test.ts`（`SYS`/`TRUNKS` = 旧 2-waypoint 形の回帰柵、`examples/en/getting-started` = mixed route を生む実サンプルで貫通・overlap ゼロを assert）
- `packages/core/src/renderer/routing-parity.test.ts`（#2362 — 共有候補列が生む全 route 形について、実サンプルで貫通ゼロ・共線オーバーラップゼロを assert）
- `packages/core/src/renderer/edge-routing-lanes.test.ts`（`distributeChannelLanes` › `enrols a mixed route's channel run alongside the interior L (TPL-1954)` / `enrols a route shape the chain does not produce today (TPL-1954)`: レーン分離の gate が waypoint 数ではなく帯間チャネルを走るかで判定し、新しい route 形も参加させる）
- `packages/e2e/tests/at-0006-builtin-style.spec.ts` / `at-0058-diff-colors.spec.ts`（#2362 — エッジを引くセレクタが `line, polyline, path` を揃える）
- `packages/core/src/renderer/layout.expand.test.ts` / `edge-routing-bundles.test.ts`（#2477 — frame アンカーの並列エッジが分離すること、および分散済みエッジが動かないこと）
- `packages/core/src/renderer/self-loop.test.ts`（#4098 — 自分自身への輪が、ラベル配置・ほかの線・ゴースト帯の線と重ならないこと）
- `packages/core/src/renderer/cyclic-routing.test.ts`（#4385 — `cyclic` をまとめて配線から外していた gate を無くし、循環する線がカードを突き抜けず、ほかの線と重ならないこと）

## 派生元 spec / 設計

- `docs/adr/1859-system-view-p2c-grouped-edge-routing-and-marks.md`（ADR-1859）— mixed route ＋ #1927 パス一般化（本観点の一次ソース、#1954）
- [TPL-1927](TPL-1927-routing-measures-crossings-and-penetrations.md) — 交差・貫通・共線オーバーラップの三重計測（本 TPL が守らせる不変条件の中身）
- `docs/adr/2330-ungrouped-routing-parity.md`（ADR-2330）— 共有候補列。ungrouped のエッジが `<line>` から `<polyline>` に変わり、テストのセレクタが消費者として漏れていた事例（#2362）
- `docs/adr/2477-parallel-edge-nudge-gate-colocation.md`（ADR-2477）— カテゴリ列挙 gate を事実（co-location）に置き換えた事例（#2477）
