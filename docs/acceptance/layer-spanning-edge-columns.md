---
type: product
---

# AT: 層をまたぐエッジが内部の列を通る（#2611）

- **日付**: 2026-09-09
- **関連 Issue**: [#2611](https://github.com/kompiro/karasu/issues/2611)（slice D。親: [#2598](https://github.com/kompiro/karasu/issues/2598)）
- **設計**: [ADR-2611](../adr/2611-layer-spanning-edge-columns.md)
- **Related TPLs**: [TPL-2611](../test-perspectives/TPL-2611-feedback-key-survives-the-next-pass.md)（フィードバックの鍵は次のパスで動かない構造キーで持つ）, [TPL-1954](../test-perspectives/TPL-1954-new-route-shape-participates-in-overlap-passes.md)（新しい経路形が重なり回避に参加する）, [TPL-1927](../test-perspectives/TPL-1927-routing-measures-crossings-and-penetrations.md)（交差と貫通を両方測る）, [TPL-2598](../test-perspectives/TPL-2598-fence-corpus-must-reach-the-limit.md)（柵の corpus は限界に達していること）, [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（同じ規則を 2 箇所に書き分けない）
- **対象ファイル**:
  - `packages/core/src/renderer/edge-routing-corridors.ts`（回廊への進入 / staircase）
  - `packages/core/src/renderer/edge-routing-gutter-ports.ts`（fan-out の裁定）
  - `packages/core/src/renderer/edge-routing-claims.ts`（資源キーの claim）
  - `packages/core/src/renderer/edge-routing-segment-index.ts`（fan-out が見る、使用中の線分の索引）
  - `packages/core/src/renderer/layout-reservations.ts`（`columnReservations`）
  - `packages/core/src/renderer/layer-layout-logics.ts`（`extraGapBeforeCard` / `ROW_END_COLUMN`）
  - `packages/core/src/renderer/layout-geometry.ts`（予約した gap を保つ中央寄せ）

> 層をまたぐエッジは、行の間に空いている列があってもそこへ「入る方法」が無く、外側のガターへ落ちていた。
> 進入規則をガター経路と共有し（側面 stub が塞がれていれば上下ポート + 行間チャネル）、行の隙間を
> 1 つずつ辿る staircase を足し、列が 1 本も無い行にだけ列を 1 本予約する。dify（20 view / 1,102 edge）で
> ガター送り 987 → 592、共線ペア 3/13 → **0/0**、交差 -17.3%、経路長 -12.8%、キャンバス面積 -9.7%。

## 受け入れ条件

### AC-1: 層をまたぐエッジが配置の内部を通る

- [x] TC-A1: 内部の列を使い切る混雑モデルで、内部回廊を通るエッジが 24 本以上・ガター送りが 4 本以下になる（main は 18 / 10）

  > ✅ Automated — `packages/core/src/renderer/edge-routing-groups.test.ts` › layer-spanning edges reach the interior (#2611) › takes the columns between the cards instead of running out to a gutter (TC-A1)

- [x] TC-A2: 内部を使うことで幅が増えない（同モデルのキャンバス幅が main の 1628 以下に収まる）

  > ✅ Automated — `packages/core/src/renderer/edge-routing-groups.test.ts` › layer-spanning edges reach the interior (#2611) › does not pay for the columns with width — the canvas gets narrower (TC-A2)

- [x] TC-A3: 配線が要らない図は 1 バイトも変わらない（waypoint 0 本・配置 1 パス）

  > ✅ Automated — `packages/core/src/renderer/edge-routing-groups.test.ts` › layer-spanning edges reach the interior (#2611) › leaves a diagram that needs no routing exactly where it was (never worse) (TC-A3)

### AC-2: 貫通 0 と共線 0 が両軸で保たれる（TPL-1927 / TPL-1954）

- [x] TC-B1: 混雑モデルで貫通 0、共線ペアが縦横とも 0

  > ✅ Automated — `packages/core/src/renderer/edge-routing-groups.test.ts` › layer-spanning edges reach the interior (#2611) › keeps penetration and collinear overlap at zero on both axes (TPL-1927) (TC-B1)

- [x] TC-B2: 内部の列を使い切る入力（柵 corpus に追加）で、貫通 0・共線 0 が両軸で保たれる

  > ✅ Automated — `packages/core/src/renderer/routing-parity.test.ts` › exhausted interior corridors — column fence (#2611, TPL-2598) › no two edges share a collinear corridor on either axis / no column spills into a card (TC-B2)

- [x] TC-B3: 既存 12 モデルの貫通 0・共線 0、grouped のピン留め値が不変

  > ✅ Automated — `packages/core/src/renderer/routing-parity.test.ts` › shared routing chain — ungrouped fences / grouped output is unchanged（既存の柵。値の変更なしで通過）(TC-B3)

- [x] TC-B4: 実世界規模のモデル（`pnpm bench:large-model` が生成する約 10k 行のモデル）で、共線ペアが縦横とも 0、貫通 0

  > ✅ Automated — `packages/core/src/renderer/routing-parity.test.ts` › `a model of real-world size (#2611, #3668)` › `view %j: no edge pierces a card and no two edges share a corridor`

  当初は reverse した langgenius/dify のモデル（20 view / 1,102 edge）で測った（共線 3/13 → 0/0、貫通 7 → 7）。そのモデルは repo に無く誰も測り直せないので、#3668 で生成モデルの自動テストに置き換えた。生成モデルは列を使い切るところまで混まず、#2611 より前のコードでも 0 になる。いま守っているのは「規模が大きくても 0 のまま」までで、#2611 の改善そのものは TC-B2（列を使い切る柵）が守る。

### AC-3: 予約の鍵が 2 パス目で壊れない（TPL-2611）

- [x] TC-C1: 予約を与えたときと与えないときで `rows`（行の構成と順序）が完全に一致する

  > ✅ Automated — `packages/core/src/renderer/layer-layout-logics.test.ts` › placeNodesInLayers > column reservation (#2611, TPL-2611) › keeps the rows a reservation was measured on (the key stays valid) (TC-C1)

- [x] TC-C2: 予約が指すカードがその行に居ない場合、予約は破棄され既定の配置に戻る

  > ✅ Automated — `packages/core/src/renderer/layer-layout-logics.test.ts` › placeNodesInLayers > column reservation (#2611, TPL-2611) › drops a reservation whose card is not in that row — never worse (TC-C2)

- [x] TC-C3: 予約が空なら配置はバイト単位で不変。行末の列（`ROW_END_COLUMN`）はカードを動かさずに行幅だけ広げる

  > ✅ Automated — `packages/core/src/renderer/layer-layout-logics.test.ts` › placeNodesInLayers > column reservation (#2611, TPL-2611) › leaves the placement byte-identical without a reservation / appends at the row end for ROW_END_COLUMN (TC-C3)

### AC-4: 決定性とパス数の上限（ADR-2593 / ADR-2598）

- [x] TC-D1: 同じ入力を 2 回レイアウトして、ノード座標・エッジの点列・キャンバスが完全に一致する

  > ✅ Automated — `packages/core/src/renderer/routing-parity.test.ts` › exhausted interior corridors — column fence (#2611, TPL-2598) › gives the same canvas twice — the reservation is deterministic (TC-D1)

- [x] TC-D2: 列を使い切る入力でも `placementPasses` が 2 を超えない

  > ✅ Automated — `packages/core/src/renderer/routing-parity.test.ts` › exhausted interior corridors — column fence (#2611, TPL-2598) › re-places at most once (ADR-2598's bound holds on the other axis) (TC-D2)

### AC-5: 目視（実機確認）

- [ ] TC-E1: 次のモデルを `index.krs` として開くと、最初に出る system ビュー（ルート）で、Service から Target へのエッジの多くがカードの間の列を通って下り、残りが左右のガターに分かれる（ガターで束ねた線は太線になり、本数の印が付く）。全部が右端の帯に寄ることはなく、カードを貫通するエッジも無い。束ねていない 2 本が近くを並んで下りるところはあるが、拡大すると別々の線に見える

  ```krs
  system Crowded {
    service S0 { label "Service 0" }
    service S1 { label "Service 1" }
    service S2 { label "Service 2" }
    service S3 { label "Service 3" }
    service S4 { label "Service 4" }
    service S5 { label "Service 5" }
    service S6 { label "Service 6" }
    service S7 { label "Service 7" }
    service M0 { label "Mid 0" }
    service M1 { label "Mid 1" }
    service M2 { label "Mid 2" }
    service M3 { label "Mid 3" }
    service M4 { label "Mid 4" }
    service T0 { label "Target 0" }
    service T1 { label "Target 1" }
    service T2 { label "Target 2" }
    S0 -> T0
    S0 -> T1
    S0 -> T2
    S1 -> T0
    S1 -> T1
    S1 -> T2
    S2 -> T0
    S2 -> T1
    S2 -> T2
    S3 -> T0
    S3 -> T1
    S3 -> T2
    S4 -> T0
    S4 -> T1
    S4 -> T2
    S5 -> T0
    S5 -> T1
    S5 -> T2
    S6 -> T0
    S6 -> T1
    S6 -> T2
    S7 -> T0
    S7 -> T1
    S7 -> T2
    S0 -> M0
    S1 -> M1
    S2 -> M2
    S3 -> M3
    S4 -> M4
    M0 -> T0
    M1 -> T1
    M2 -> T2
    M3 -> T0
    M4 -> T1
  }
  ```

  TC-B2 の柵と同じ、列を使い切るモデルである。当初は reverse した dify のモデルの `Knowledge` / `Workflow` view を開く手順だった。#2611 での測定値は、幅 85% より右の waypoint が Knowledge 58 → 54、Workflow 42 → 34、キャンバス幅が 4995 → 4573 / 3653 → 3080。そのモデルは repo に無いので、#3717 で置き換えた

- [ ] TC-E2: [#2490](https://github.com/kompiro/karasu/issues/2490) の再現手順（`S1`/`S2`/`S3` を app で in-place 展開）で、2 本の `S1 -> S3` が回廊もアンカーも共有しないこと
- [ ] TC-E3: `examples/` のサンプルをいくつか app で開き、経路が読みづらくなっていないこと（スナップショットは通るが、見た目の劣化は自動では測れない）
