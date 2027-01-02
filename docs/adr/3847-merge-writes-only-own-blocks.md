---
id: ADR-3847
title: import のマージは自分が作ったブロックにだけ書き込み、ほかのブロックはコピーしてから書き換える
status: accepted
date: 2026-12-21
topic: resolver
authors: [kompiro]
refines:
  - ADR-4048
related_to:
  - ADR-1381
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/fs/block-ownership.ts :: BlockOwnership"
  - "symbol: packages/core/src/fs/block-ownership.ts :: writable"
  - "symbol: packages/core/src/fs/deploy-org-merge.ts :: DeployOrgMerge"
  - "symbol: packages/core/src/fs/deploy-org-merge.ts :: isCopyOf"
  - "symbol: packages/core/src/fs/property-reconcile.ts :: inherit"
  - "file: packages/core/src/fs/import-arrival.test.ts"
  - "grep: packages/core/src/fs/import-resolver.test.ts :: reopening an imported deploy or organization writes into this file's own copy"
  - "file: docs/test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md"
---

# ADR-3847: import のマージは自分が作ったブロックにだけ書き込み、ほかのブロックはコピーしてから書き換える

- **日付**: 2026-12-21
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3847](https://github.com/kompiro/karasu/issues/3847)
  - 実装 PR: [#3848](https://github.com/kompiro/karasu/pull/3848)（`system` と infra block、path import が通るノード）、[#4170](https://github.com/kompiro/karasu/pull/4170)（`deploy` と `organization`）
  - [ADR-4048](4048-same-id-arrival.md)（既にある id に届いたノードの扱い。**accepted のまま、「残した例外」の `deploy` と `organization` の行を本 ADR が片付ける**。ADR-4048 の本文は書き換えない（[kompiro の回答](https://github.com/kompiro/karasu/pull/4170#issuecomment-7896718512)））
  - [ADR-1381](1381-multi-file-import-semantics.md)（ファイル単位の memoize と、インスタンスの一致による dedup）
  - 関連 TPL: [TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)
  - spec: [`docs/spec/syntax.md` § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics) の S2〜S5

## 背景

`ImportResolver` は、ファイルごとの解決結果を 1 度だけ作り、そのファイルを import するすべてのファイルに同じオブジェクトで渡す（ADR-1381、S2・S5）。import したブロックは、そのオブジェクトのまま取り込む側のモデルに入る。

取り込む側がそのブロックを再オープンすると、マージはそのオブジェクトに子・エッジ・ユニット・チーム・`label` を書き込んでいた。すると、同じファイルを import しているほかのファイルの中身が変わる。

```krs fragment
// index.krs
import { Unrelated } from "a.krs"
import { S } from "shared.krs"

// a.krs
import "shared.krs"
import "extra.krs"
system Unrelated { service U }
```

`shared.krs` の `system S { service Base }` と `extra.krs` の `system S { service Extra }` があると、entry は `shared.krs` の `S` だけを名指したのに、`Base` と `Extra` の両方を持つ `S` を受け取った。`a.krs` のマージが、`shared.krs` のキャッシュされたブロックに書き込んでいたためである。診断は出ない。

同じことが、`system` の子孫、path import が通るノード、infra block、`deploy`、`organization` のすべての再オープンで起きていた。#3848 が `system` と infra block と path import の経路を直し、`deploy` と `organization` は ADR-4048 の「残した例外」として残っていた。#4170 がそれを直した。

## 決定

**マージが書き込むのは、そのファイルのマージが作ったブロックだけとする。ほかのファイルの解決結果か、パースしたままのブロックに書き込む前に、そのブロックのコピーを、それを入れているリストの位置に置き、コピーに書き込む。**

1. **書き込む前に持ち主を確かめる処理を、ブロックの種類ごとに 1 つのクラスに置く。** ノードの木（`system`・その子孫・トップレベルの `service` / `client` / `domain`・infra block）は `BlockOwnership`、`deploy` と `organization` は `DeployOrgMerge` がこれを行う。どちらの `writable` も、自分のマージが作ったブロックならそのまま返し、そうでなければコピーを作って差し替える（ノードの木では、自分を書き換えるだけのときの `restatable` も同じ）。本体の無いブロックに本体が届いたとき、または path import が作った場所に中身の無い `service` の宣言が届いたときは、`BlockOwnership.fill` が、届いた宣言のコピーでそのブロックを置き換える。どれも、持ち主でないブロックには書き込まない
2. **コピーは、書き込むリストも自分のものを持つ。** `children`・`edges`・`boundaries`・`properties`、`deploy` の `nodes`、`organization` の `teams` と `properties` をコピーする。ブロックを入れているリストも、自分のマージが作ったものでなければならない。中に入っている `deploy` のユニットと `organization` のチームは、マージが書き換えないので、コピーしない
3. **コピーは、元のブロックと同じ宣言として扱う。** コピーには元のブロックを記録する。元のブロックがもう一度届いたときは、何も足さない。`label` と `description` がどのファイルから来たか（S3・S4 の「entry に近いほうが勝つ」の判定に使う距離）は、`PropertyReconciler.inherit` でコピーに移す
4. **2 つのファイルのコピーが 3 つ目のファイルで出会ったら、1 つのブロックにまとめる。** ノードの木では、どの宣言の本体を持つかで判定する（ADR-4048）。`deploy` と `organization` では、ユニットとチームがコピーされない同じオブジェクトなので、インスタンスの一致で重複を除く。どちらでも、別々の宣言が同じ id を持つときは、これまでどおり重複として報告する

## 理由

- **ファイルの解決結果は、そのファイルだけで決まるべきである。** ほかのファイルがそれをどう使ったかで変わると、同じ import でも、import の行の並びや無関係な import の有無で図が変わり、診断も出ない
- **キャッシュをやめずに済む。** ファイルごとの memoize（ADR-1381）は、深い import グラフで解決を 1 度にするためのものである。コピーは書き込むときにだけ作り、同じファイルが自分で作ったコピーをコピーし直すことは無い（`fill` が本体の無いブロックを置き換えるときを除く。それも 1 つの位置で、場所から中身の無い宣言へ、そこから本体へ、の高々 2 度である）。だから memoize の効果を保てる
- **書き込む経路は全部まとめて切り替える必要がある。** 一部の種類だけ共有のまま書き込むと、コピーを作った後で元のほうが増え、「コピーは元を全部含む」という前提が崩れて、増えた分が黙って消える（#3848 のレビュー）。`deploy` と `organization` が残っていたあいだ、この 2 つの種類では漏れが続いていた
- **インスタンスの一致で dedup できる範囲を保てる。** ユニットとチームをコピーしないので、ADR-1381 の dedup はそのまま働く。ノードの木では、コピーが増える分を宣言の本体で判定する（ADR-4048）

## 却下した案

- **ファイルごとに解決結果を深くコピーしてから渡す**: 書き込みが無いブロックまでコピーする。大きなモデルでは import のたびに木全体を写すことになる
- **キャッシュをやめ、import のたびに解決し直す**: ADR-1381 が却下した案 E と同じで、深い import グラフで遅くなる
- **`deploy` と `organization` を `BlockOwnership` に載せる**: `BlockOwnership` はノードの木の本体と場所を記録するもので、`KrsNode` を前提にしている。`deploy` と `organization` は子の木を持たず、同じ規則を小さく書くほうが読みやすい。規則は TPL-3847 が 1 つにまとめている

## 結果

- ADR-4048 の「残した例外」のうち、「`deploy` と `organization` の再オープンは、この規則の外にある」は解消した。ほかの例外はそのまま残る
- `import-resolver.ts` は、`deploy` と `organization` のマージを `deploy-org-merge.ts` に移して 908 行から 804 行になり、行数の上限も 804 に下げた
- 回帰テストは主に `import-resolver.test.ts` の 2 つの describe（`system`・infra block・path import が通るノード、`deploy` と `organization`）で、entry が受け取るものに、別のファイルの再オープンが漏れないことを確かめる。`import-arrival.test.ts` は、無作為に作ったモデルで、import されたファイルの解決結果が単独で解決した結果と同じままであることを確かめる。このモデルには `deploy` と `organization` が無いので、この 2 つは `import-resolver.test.ts` だけが確かめる
