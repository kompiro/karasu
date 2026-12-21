---
id: ADR-4102
title: 比較モードは辺を両端・種類・書かれたラベルで 1 本ずつ対応付け、ラベルか種類が変わった辺は消えた辺と足された辺として描く
status: accepted
date: 2026-12-21
topic: edges
authors: [kompiro]
refines:
  - ADR-650
related_to:
  - ADR-3702
  - ADR-3480
  - ADR-3027
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/view/edge-key.ts :: edgeDiffKey"
  - "symbol: packages/core/src/view/edge-key.ts :: edgeKey"
  - "symbol: packages/core/src/diff/view-diff.ts :: pairEdgesOneByOne"
  - "symbol: packages/core/src/diff/view-diff.ts :: foldPairStates"
  - "grep: packages/core/src/diff/deploy-view-diff.ts :: pairEdgesOneByOne\\("
  - "symbol: packages/core/src/renderer/card-edge.ts :: edgeDiffStateOf"
  - "symbol: packages/core/src/renderer/layout-edges.ts :: listedDomainEdges"
  - "grep: packages/core/src/view/deploy-view-extract.ts :: diffState\\?: string"
  - "grep: packages/core/src/diff/diff-style.ts :: line:where\\(:not\\(\\.krs-edge__hitline"
  - "grep: packages/app/src/styles/components/diff.css :: krs-edge__hitline"
  - "file: packages/core/src/diff/parallel-edge-diff.test.ts"
  - "file: packages/core/src/diff/deploy-parallel-edge-diff.test.ts"
  - "file: packages/core/src/diff/diff-style.test.ts"
---

# ADR-4102: 比較モードは辺を両端・種類・書かれたラベルで 1 本ずつ対応付け、ラベルか種類が変わった辺は消えた辺と足された辺として描く

- **日付**: 2026-12-21
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4102](https://github.com/kompiro/karasu/issues/4102)（同じ 2 ノード間の辺）、[#4175](https://github.com/kompiro/karasu/issues/4175)（Deploy ビューの依存線）、[#4179](https://github.com/kompiro/karasu/issues/4179)（domain の辺から導いた service の辺）、[#4173](https://github.com/kompiro/karasu/issues/4173)（当たり判定の線が太い帯に塗られる）
  - 実装 PR [#4182](https://github.com/kompiro/karasu/pull/4182)（4 件をまとめて修正。#4173・#4175・#4179 は最初のローカルレビューで先送りしたものを、kompiro の差し戻しで同じ PR に入れた）
  - [ADR-650](650-graphical-diff-viewer.md)（グラフィカル diff ビューア。**accepted のまま、辺の対応付けの単位を本 ADR で決める**）
  - [ADR-3702](3702-edge-style-kind-key-disjoint.md)（kind 無しのキーと kind 付きのキーを重ならないようにする。同じ考え方を diff のキーにも当てる）
  - [ADR-3480](3480-edge-canonical-id-quoted-endpoints.md)（辺の canonical id）、[ADR-3027](3027-mutual-edge-pair-merge.md)（両方向の組を 1 本の線にする。組の線も diff の状態を読む）
  - 関連 TPL: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（#4102・#4175・#4179）、[TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)（#4173）、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)
  - 受け入れテスト: [AT-0058](../acceptance/0058-graphical-diff-viewer.md) の TC-1・TC-4・TC-10・TC-11

## 背景

比較モード（ADR-650）は、辺を `edgeKey`（両端の id だけ）で対応付け、状態も同じキーで書き、描画側も同じキーで読んでいた。同じ 2 ノードの間の辺はふつうの入力（`examples/en/feature-samples/parallel-edges.krs`）なのに、その間の辺がすべて 1 つの状態を共有した。

- 2 本目の辺を足しても、両方 unchanged に見えた
- 2 本目の辺を消すと、消えた辺は描かれなかった
- ラベルや矢印の種類を変えても unchanged に見えた

同じ形の問題がほかに 2 か所あった。Deploy ビューはコンテナの組ごとに 1 本の依存線を描き、その線を組だけで対応付けていた（#4175）。domain の辺から導いた service の辺は、もとの domain の辺が 1 本のとき、その辺が名前を変えても差し替えられても、2 本目が足されても unchanged に見えた（#4179）。

直している途中で、比較モードの CSS が、透明なはずの当たり判定の線（14px）やラベルのクリック領域まで差分の色で塗り、まっすぐな辺が太い帯に見えることも分かった（#4173）。

決める必要があったのは、ラベルが変わった辺を、ラベルが変わったノードと同じように `changed` とするか、消えた辺と足された辺とするかである。

## 決定

**比較モードは、辺を「両端・種類・書かれたラベル」の組で 1 本ずつ対応付ける。この組が同じ辺だけを同じ辺とみなし、ラベルか種類が変わった辺は、古い辺が消えて新しい辺が足されたものとして 2 本描く。**（kompiro の決定、#4102、2026-12-20）

1. **辺の同一性は `edgeDiffKey` が決める。** 両端・種類・書かれたラベルからなる。機械が付けるラベル（`N domain edges`、リソースの辺の `W` / `R`）と、domain の辺から導いた service の辺（`implicit`）のラベルは含めない。導いた辺は、もとの domain の辺の本数やラベルが変わっても 1 本の同じ辺のままにする
2. **対応付けは `pairEdgesOneByOne` が 1 か所で行う。** 同じキーのコピーは数えて 1 本ずつ組にし、相手の無い before 側の辺も描く対象（union）に残す。System ビューと Deploy ビューが同じ関数を使う
3. **diff のマップは 2 種類のキーを持つ。** 各辺の状態を `edgeDiffKey` の下に、両端の組の状態を `edgeKey` の下に書く。組の状態は組の中の状態を畳んだもの（すべて同じならその状態、違えば `changed`）で、組しか知らない読み手（畳んだカテゴリの stub、マップを外から読む利用者）が答えを得られる。2 つのキーの形は重ならない（`edgeDiffKey` は `["` で始まり、`edgeKey` はそうならない。ADR-3702 と同じ考え方）。読み手はすべて `edgeDiffStateOf` を通る
4. **Deploy ビューの依存線も同じ規則に従う**（kompiro の決定、#4175、2026-12-21）。依存線は組の最初の辺を描く。その辺が変われば、1 本を `changed` にするのではなく、古い線を removed、新しい線を added として 2 本描く。線は種類を持たずに描かれるので、状態は描画側でキーを作り直さず、線そのもの（`DeployGhostEdge.diffState`）に載せる。kompiro はこれに伴う 2 つの結果も受け入れた
   - 2 本のうち最初の辺を消すと、残った辺が added に見える（あったが描かれていなかった辺が、描かれる辺になる）
   - Deploy ビューが描かない 2 本目の辺を足しても、線は unchanged のまま
5. **導いた service の辺は、もとの domain の辺の集合で比べる**（#4179、ADR-650 の #737 の延長）。domain の辺が 1 本だけの場合も含めて、集合が変われば線を `changed` にし、詳細パネルに各 domain の辺の状態（変化なし・追加・削除）を並べる。詳細パネルに行を出すのは、domain の辺を代表する線（導いた辺か集約の辺）で、行が 2 つ以上あるときだけにする（`listedDomainEdges`）。比較モードの外で 1 本の domain の辺を代表する線は、今までどおり行を出さない
6. **比較モードの色は、描く線にだけ付ける**（#4173）。当たり判定の線（`.krs-edge__hitline`）、束ねた辺のラベルのクリック領域（`.krs-edge__label-hit`）、facet の辺の縁取り（`[data-facet-casing]`）、カードの facet リング（`[data-facet-ring]`）は、差分の色の規則から外す。外す条件は `:where()` に入れて詳細度を上げず、アノテーションバッジの規則がカードの規則に勝つ順序を保つ。曲がった辺（`polyline`）にも、まっすぐな辺と同じ色を付ける。core が SVG に埋める CSS（`diff-style.ts`）と app の CSS（`diff.css`）の両方に同じ規則を置く

## 理由

- 同じ 2 ノードの間に辺が何本あっても、1 本ずつ足し引きが見えなければ比較の意味がない。両端だけのキーは、辺を区別する次元（種類・ラベル）を落としていた（TPL-1352）
- ラベルや種類は辺の意味そのもので、ノードのラベルのような表示名ではない。`"asks"` の辺が `"pays"` の辺に変わったことは、別の依存に置き換わったと読むほうが実態に合う。2 本描けば、何が何に変わったかが図の上で両方見える
- 書き手と読み手が別々にキーを組み立てると、片方だけ直したときにずれる。キーを作る関数（`edgeDiffKey`）と読む関数（`edgeDiffStateOf`）を 1 つずつにして、すべての経路（1 枚のキャンバス、複数 system のルートのフレーム、畳んだ stub、両方向の組の線）を通した（TPL-219）
- 組のキーを残したのは、辺 1 本ずつのキーを知らない読み手を壊さないためである。組に辺が 1 本しかなければ、組の状態は以前と同じ意味になる
- Deploy ビューを System ビューと同じ規則にしたのは、同じ変更がビューによって違って見えないようにするためである
- 当たり判定の領域は透明であることが前提で（TPL-3180）、状態ごとの一括の規則がそれを塗っていた。外す条件を `:where()` に入れたのは、`:not()` のままでは規則の詳細度が上がり、バッジの色がカードの色に負けたため（ローカルレビュー #21）

## 却下した案

- **ラベルか種類が変わった辺を `changed` にする（ノードと同じ扱い）**: 両端が同じ辺どうしを、どれとどれが「同じ辺の変更」かで組にする必要がある。2 本以上あると組み方が一意に決まらず、決め方によって結果が変わる。kompiro が両案の図を比べて、消えた辺と足された辺として描くほうを選んだ（#4102）
- **Deploy ビューの線を 1 本の `changed` にする**: 線は組ごとに 1 本なので描きやすいが、System ビューの規則とずれ、何が何に変わったかが線から読めない（#4175）
- **全く同じ辺のコピーを区別する**: 同じ両端・種類・ラベルの辺は同じキーを持ち、どの読み手も区別できない。そうした入力には `ambiguous-edge-base` の警告がすでに出る。2 本のコピーが 1 本になると、両方の線が unchanged で描かれ、組のエントリだけが `changed` になるが、直さない（ローカルレビュー #7、P1f）

## 影響

- 比較モードの外では描画は変わらない。束ねた辺のラベルのクリック領域に `class="krs-edge__label-hit"` が 1 つ増えるだけである（`pnpm pr:shots` で例の描画に変化なし）
- 公開 API: `edgeDiffKey` を `edgeKey` の隣で export した。`DiffedView.edges` と `SystemDiffCompileResult.edgeDiff` は、2 種類のキーを持つことを doc に書いた
- `LayoutEdge.implicit` が `implicit` の印を描画側に運び、書き手と読み手が同じキーを作れるようにした。`LayoutEdge.diffState` は Deploy ビューの線の状態を運び、描画側はこれを先に読む
- e2e の `at-0058-diff-colors.spec.ts` は、辺の色を最初の `line`（透明な当たり判定の線）から読んでいた。描く線（`line:not(.krs-edge__hitline)`）を読むように変え、当たり判定の線が透明のままかも確かめる
