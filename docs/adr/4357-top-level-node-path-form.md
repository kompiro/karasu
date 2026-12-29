---
id: ADR-4357
title: トップレベルのノードの path は擬似 system の段を省き、同じ id の system があるときだけ付ける
status: accepted
date: 2026-12-29
topic: navigation
authors: [kompiro]
refines: [ADR-3113]
related_to: [ADR-681, ADR-2088, ADR-2917, ADR-2935]
scope:
  packages: [core, app, lsp]
assumptions:
  - "symbol: packages/core/src/view/unassigned-system.ts :: rootPrefixOf"
  - "symbol: packages/core/src/view/unassigned-system.ts :: modelPathIn"
  - "symbol: packages/core/src/view/unassigned-system.ts :: withoutUnassignedSegment"
  - "symbol: packages/core/src/view/unassigned-system.ts :: cardPathIn"
  - "symbol: packages/core/src/parser/declared-node-paths.ts :: IndexedNodePath"
  - "symbol: packages/core/src/compile/align-top-level-paths.ts :: alignTopLevelPaths"
  - "symbol: packages/app/src/hooks/useSharedIdPaths.ts :: useSharedIdPaths"
  - "file: packages/core/src/compile/top-level-canvas-scope.test.ts"
  - "file: packages/core/src/compile/top-level-system-id.test.ts"
  - "file: docs/acceptance/4357-top-level-node-page.md"
---

# ADR-4357: トップレベルのノードの path は擬似 system の段を省き、同じ id の system があるときだけ付ける

- **日付**: 2026-12-29
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4357](https://github.com/kompiro/karasu/issues/4357)、[#4377](https://github.com/kompiro/karasu/issues/4377)、実装 PR [#4412](https://github.com/kompiro/karasu/pull/4412)
  - kompiro の決定: [同じ id の混ざりもこの PR で直す](https://github.com/kompiro/karasu/pull/4412#issuecomment-8133560090)。path を分けるのを id が重なるときだけにすることも、kompiro が実装のセッションで選んだ
  - [ADR-3113](3113-top-level-same-id-drill.md)（system の段のない path の読み方。本 ADR はそこで決めなかった 2 点を決める）、[ADR-681](681-top-level-service-rendering.md)（擬似 system）、[ADR-2088](2088-node-reference-path-notation.md)（参照の末尾一致）
  - TPL: [TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md)、[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)
  - AT: `docs/acceptance/4357-top-level-node-page.md`

## 背景

`system` の外に書いたノードは、実行時には擬似 system `__unassigned__` の子として扱う。ADR-3113 は、そのノードを指す path の読み方を決め、次の 2 点を残した。

- **カードの `data-node-path` の形**: ルートのカードは擬似 system の段を省き（`Web`）、開いた先のカードは残していた（`__unassigned__.Web.A`）。どちらでも同じノードに着くので、表示上の都合だけで決められると見ていた。
- **トップレベルのノードの id が system の id と同じ場合**: 先頭が system の id に一致するので、トップレベルのノードには入れなかった。

1 点目は表示だけの問題ではなかった。境界、担当、facet、スタイルの索引は、段を省いた path を鍵にしている。開いた先の画面は段の付いた path で引くので 1 件も当たらず、枠、輪、担当が出なかった（#4357、#4377）。

段を省くだけにすると、2 点目が広がる。`system Web` と外の `service Web` の子はどちらも `Web.A` になり、互いの facet、担当、枠、スタイルを読む。

## 決定

**トップレベルのノードの path は擬似 system の段を省いて書く。同じ id の `system` があるノードとその子孫だけは、段を付けて書く（`__unassigned__.Web.A`）。**

1. **鍵の形は 1 つにする。** path を鍵にする索引、カードの `data-node-path`、メタデータ、画面の範囲は、どれも `unassigned-system.ts` の同じ規則（`rootPrefixOf`、`modelPathIn`）で書く。読み手と書き手が自分で段を付け外ししない。
2. **参照の形は変えない。** 矢印、`owns`、`contains` に書く path には段が無い（`withoutUnassignedSegment`）。`owns Web.A` は末尾一致の規則（ADR-2088）どおり、両方に `A` があれば両方を指す。宣言の索引は、参照と比べる `path` と、索引を引く `key` を別に持つ（`IndexedNodePath`）。
3. **比較では、片側だけに同じ id の `system` があっても、両側で段を付ける**（`alignTopLevelPaths`）。同じノードの path が左右で違うと、変わっていないノードが削除と追加に見えるためである。app が比較中に別に作るモデルも同じ path にする（`comparedWith`）。
4. **app は、開いているページと強調しているノードを path の変化に追従させる**（`useSharedIdPaths`）。編集や比較で同じ id の `system` が現れるか消えると、同じノードの path が変わる。
5. **`client` の anchor には段を付けない。** ルートの図で擬似 system を描く Unassigned の枠は、`client` を含まない。そのため、トップレベルの `client` には開くページが無い。

ADR-3113 の決定 5（`nodePathIndex` の値とカードの `data-node-path` の形を変えない）のうち、上に書いた形の部分は本 ADR が置き換える。path の読み方（決定 1〜4）は、次の 1 点を除いて変わらない。比較で相手側だけに同じ id の `system` があるとき、段の無い path はその `system` を指すものとして読み、トップレベルのノードには解決しない（`resolveContainerChain`）。

### 柵

- `top-level-canvas-scope.test.ts`: トップレベルのノードのページの SVG を、同じノードを `system` の中に置いたページと丸ごと比べる。
- `top-level-system-id.test.ts`: id が重なるモデルの各ページを、片方だけのモデルのページと丸ごと比べる。比較の追加、削除、両方の削除も見る。

## 理由

- **重ならないモデルの path が短いまま変わらない。** 重なりは珍しく、知られている実例のモデルには無い。索引、ルートのカード、permalink がすでに使っている形に、開いた先のカードを合わせるだけで済む。
- **重なるときは、path だけで 2 つのノードを区別できる。** 段の無い `Web` は `system` を指すので、読み手はほかの情報を要しない。
- **参照と鍵を分けると、書き方の規則が増えない。** `__unassigned__` は karasu が予約した内部の id で（ADR-681）、参照に書いてもトップレベルのノードには解決しない。利用者がこの段を覚える必要は無い。

## 却下した案

### いつも段を付ける

形が 1 つになり、比較での調整も、app の追従も要らなくなる。しかし、id が重ならないすべてのモデルで、索引の値、ルートのカードの path、permalink の解決先が変わる。ADR-3113 が同じ理由で退けている。

### いつも段を省き、種類や id の検査で見分ける

path を鍵にする索引は 2 つのノードに 1 つの項目しか持てない。引く側がどれも種類を合わせて渡す必要があり、漏れた所で黙って混ざる。

### 同じ id を診断で禁止する

`system Web` と外の `service Web` は、書いても構文上の誤りではない。`import` で合わせた結果として重なることもあり、利用者がすぐに直せるとは限らない。

## 影響

- `system` の外のノードのページに、`system` の中と同じ枠、輪、担当、スタイルが出る。id が重ならないときは、そのページのカードの `data-node-path` が `__unassigned__.Web.A` から `Web.A` に変わった。重なるときは `__unassigned__.Web.A` のままである。
- id が重なるモデルでは、両方が持つ id に `node-id-multiple-locations` の警告が出る。以前は path が重なって隠れていた。
- path を鍵にする索引を新しく作るときは `rootPrefixIn` を使う。team 間の依存の集計は参照の形を鍵にしたまま残っており、[#4441](https://github.com/kompiro/karasu/issues/4441) で扱う。
