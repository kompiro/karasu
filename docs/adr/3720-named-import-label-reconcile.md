---
id: ADR-3720
title: 既にあるブロックに届くどの import も S3 で値を決め、中身の無い service の label と description は定義に無いときだけ埋める
status: accepted
date: 2026-12-24
topic: resolver
authors: [kompiro]
related_to:
  - ADR-412
  - ADR-1381
  - ADR-3809
  - ADR-3847
  - ADR-4048
  - ADR-4234
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/fs/stub-texts.ts :: StubTextRecord"
  - "symbol: packages/core/src/fs/stub-texts.ts :: gatherDeclared"
  - "symbol: packages/core/src/fs/node-arrival.ts :: reconcileSystem"
  - "file: packages/core/src/fs/service-stub-texts.test.ts"
---

# ADR-3720: 既にあるブロックに届くどの import も S3 で値を決め、中身の無い service の label と description は定義に無いときだけ埋める

- **日付**: 2026-12-24
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3720](https://github.com/kompiro/karasu/issues/3720)
  - Design PR: [#4187](https://github.com/kompiro/karasu/pull/4187)（path import の定義の値を定義の値と数える [kompiro の回答](https://github.com/kompiro/karasu/pull/4187#issuecomment-7997513665)）
  - 実装 PR: [#4265](https://github.com/kompiro/karasu/pull/4265)（作り方の違いをこの ADR に記録する [kompiro の回答](https://github.com/kompiro/karasu/pull/4265#issuecomment-8032179846)）
  - [ADR-412](412-named-import-toplevel-service.md)（中身の無い `service` と定義。定義が勝つ決定は変えない）、[ADR-4048](4048-same-id-arrival.md)（既にある id に届いたとき。#3720 に預けた形を本 ADR が決める）
  - [ADR-1381](1381-multi-file-import-semantics.md)（S3 / S4）、[ADR-3809](3809-reopen-unions-list-fields.md)（S3 のリストの和集合。#3720 に回した path import の形を、本 ADR の決定 1 が和集合に入れる）、[ADR-4234](4234-infra-reopen-by-distance.md)（infra block の再オープン。決定 3 の「既にある `system` への path import は、まだ値を持ち込まない」を本 ADR が改める）
  - [ADR-3847](3847-merge-writes-only-own-blocks.md)（マージは自分が作ったブロックにだけ書き込む）
  - 関連 TPL: [TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md)（チェックリスト 7 項目目を #3720 で足した）、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)
  - spec: [`docs/spec/syntax.md` § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics) の S3 と S7
  - AT: [`docs/acceptance/3720-named-import-label.md`](../acceptance/3720-named-import-label.md)

## 背景

#3720 は 2 つの問題を持っていた。

1. **名前付き import がブロックを 2 回目に持ち込むと、値が S3 の規則を通らなかった。** S3 は「entry に近いファイルの値が勝ち、衝突は `system-property-conflict`」と決め、`system` のタグ・アノテーション・`facets`・`link` 行を和集合にする。whole-file・directory import（#3713）と `import { S }`（#3801）はこれを `PropertyReconciler` で守っていた。次の 2 つは守らず、先にあった値が診断なしに残った
   - path import が既にある `system` を通る（`import "y.krs"` のあとに `import { S.XSvc } from "x.krs"`）。`x.krs` のほうが近くても `label` / `description` は先の値のままで、タグなどのリストも `x.krs` のものが落ちた
   - deploy unit の名前付き import が既にある `deploy` に届く。`deploy` の `label` を照合しなかった
2. **中身の無い `service` にだけ書いた `label` は表示されなかった。** `system S { service A { label "Stub" } }` と、別のファイルの定義 `service A { domain D {} }` があると、定義に `label` が無くても `Stub` は診断なしに消えた。ADR-412 は「`label` / `description` / プロパティは定義側」と決め、ADR-4048 はこの形を #3720 に預けていた。また、定義が path import（`import { S.A.D }`）でしか届かない形では、ADR-412 と逆に中身の無い側の値が出ていた（無ければ空）

1 は S3 / S4 がすでに決めていた規則の実装漏れで、新しい判断は無い。判断が要ったのは 2 で、kompiro は「定義に値が無いときだけ、中身の無い宣言の値で埋める」を選んだ。

## 決定

**ブロックを持ち込むどの import の形でも、既にあるブロックの値を S3 で決める。中身の無い `service` に書いた `label` / `description` は、定義に無いときだけ使う。**

1. **既にあるブロックへの path import と deploy unit の名前付き import も、S3 を通る。** `system` の `label` / `description` は entry に近いファイルのものになり、衝突は `system-property-conflict` になる。タグ・アノテーション・`facets`・`link` 行は whole-file import と同じ和集合と並びになる。`deploy` は `label` を照合する（S4 のとおり、`deploy` はリストを持たない）。`system` の子の素の id の import（`import { A }`）は子だけを入れるので、ブロックの値は持ち込まない
2. **`label` と `description` は、それぞれ、定義に値があれば定義のもの、無ければ中身の無い宣言のうち先に届いたもので値を持つものにする。** 定義と値が違っても診断は出さない。`links`・`handles`・`delivers` などほかのプロパティは今までどおり定義のもの
3. **定義の値は、定義の宣言に書かれた値で数える。** merge 後のノードの今の値（深いファイルで中身の無い宣言から埋まった値でありうる）は数えない。path import が定義を通っただけで定義の宣言そのものが届いていないときも、通った定義に書かれた値を定義の値と数える（kompiro の回答 (a)）
4. **中身の無い宣言どうしでは、タグ・アノテーションと同じく、先に届いたもののうち書かれているものが残る。** 行の順で変わるので、S7 の例外（規則が「先のもの」と決めている形）に入れる

## 理由

- **書いた値が、ほかに値が無いのに消えることが無くなる。** 定義を path import で取り込む形で、定義の `label` が消えることも無くなる
- **ADR-412 の「定義が勝つ」をそのまま残せる。** 定義に値のあるモデルで変わるのは、定義が path import でしか届かず中身の無い宣言にも値がある形だけで、その形では ADR-412 に合わない出力を直すことになる
- **値を宣言から読むので、ノードがどの道でできたか（場所、埋めたノード、コピー）によらない。** 同じファイルを path import で取り込んでも whole-file で取り込んでも、同じ値になる
- **1 は新しい判断ではない。** S3 は import の形を問わない規則で、形ごとに合流の経路が別だったために 1 つの形だけが照合を飛ばしていた

## 却下した案

- **定義と値が違えば warning を出す**: `system-property-conflict` を `service` に広げると、S3 / S4 の表に `service` の行が要るうえ、`service` は「近いほうが勝つ」ではなく「定義が勝つ」なので、同じ診断の意味が種類で変わる。新しい診断を作るのは、kompiro が選んだ「両方にあれば今までどおり定義が勝つ」より広い
- **中身の無い宣言どうしは entry に近いほうが勝つ**: `PropertyReconciler` が距離を知っているのはトップレベルのブロックだけで、`system` の子の宣言ごとにファイルと距離を運ぶ仕組みが要る。タグ・アノテーションは先に届いたもので決まるので、同じノードの中で決め方が 2 つになる

## 実装

- path import が既にある `system` を通るときは、`NodeArrival.landChain` が `landSystem` と同じ `reconcileSystem`（`reconcileLabel` / `reconcileDescription` / `unionLists`）を当てる。deploy unit は `DeployOrgMerge.landDeployUnits` が `reconcileLabel` を当てる
- 中身の無い宣言の `label` / `description` は、ブロックごとに `StubTextRecord`（`packages/core/src/fs/stub-texts.ts`）が、項目ごとに先に届いたものを覚える。`BlockOwnership` は場所とコピーにこの記録を引き継ぎ、テキストだけを持って来た中身の無い宣言を「何も足さない」と数えない（`saysNothingNew`・`isRestatedBy`）
- 値は、entry のすべての宣言が届いたあとで、entry の `service` に 1 回だけ書く（`NodeArrival.gatherLists` から呼ぶ `gatherDeclared`）。書き込むのは entry のマージが作ったブロックだけで、`description` は `properties` を自前に持つブロックにしてから書く（ADR-3847）

### Design Doc の実装の指針との違い

kompiro はどれも、このまま記録すると決めた。挙動は Design Doc の決定のとおりである。

- **中身の無い宣言の値を `Naming` に足さず、別の記録（`StubTextRecord`）にした。** `Naming` は「ブロックが宣言されたか」を表す（`isDeclared`）。テキストを持つ場所が宣言に変わらないように、記録を分けた。Design Doc は、場所に `Naming` を付けないことを制約に挙げていたので、それを守る形である
- **`mergeNaming` と `enter` では値を記録するだけにして、決めるのは最後の 1 回にした。** すべての宣言が届いてから決めるので、定義と中身の無い宣言のどちらが先に届いても同じ値になる（中身の無い宣言どうしは、決定 4 のとおり、項目ごとに先に届いたもののうち書かれているものが残る）
- **新しい場所は、取り込み元のノードの記録を `placeFor` のつながりからたどって読まず、場所に写す。** 記録は `Naming` ではないので、場所は宣言にならない
- **S7 は、Design Doc の差分ではなく #4251 の 1 段落に合わせた。** #4251 が Design Doc のマージの後に S7 を 1 段落に書き直したので、Design Doc の変更（「先のもの（…）と決めているとき」を足し、#3720 を外す）をその段落に当てた。S3 の差分は Design Doc の差分のとおりである
- **AT はすべて自動テストで判定する。** Design Doc は `karasu render` か App での確認を挙げていたが、`.claude/rules/acceptance.md` のとおり、自動テストで判定できる項目は手動にしない

## 結果

- 中身の無い `service` に `label` / `description` を書き、定義に無かったモデルで、図にその値が出る
- 定義を path import でしか取り込まず、中身の無い `service` もあるモデルでは、中身の無い側の値（無ければ空）の代わりに定義の値が出る
- 名前付き import でブロックを 2 回目に持ち込むモデルで、`label` / `description` が entry に近いほうになり、`system-property-conflict` が出ることがある。path import で既にある `system` を通るモデルで、その `system` のリストが whole-file import と同じ和集合になる
- **定義と中身の無い宣言の値が違っても知らせない。** 要るとなれば、診断の名前と種類から別に決める。`links`・`handles`・`delivers` を中身の無い宣言から埋めるかも決めていない
- **import の形はテストに手で並べてある。** 新しい形が `PropertyReconciler` を飛ばしても、テストは落ちない。TPL-2168 の 7 項目目に印は付けず（kompiro の回答）、`packages/core/REVIEW.md` の規則がレビューで見る
