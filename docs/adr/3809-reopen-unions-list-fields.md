---
id: ADR-3809
title: 再オープンした system のタグ・アノテーション・facets・link は、どれかを選ばず和集合にする
status: accepted
date: 2026-12-22
topic: resolver
authors: [kompiro]
refines:
  - ADR-1381
  - ADR-4048
related_to:
  - ADR-2065
  - ADR-3847
  - ADR-3720
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/fs/property-reconcile.ts :: unionLists"
  - "symbol: packages/core/src/fs/property-reconcile.ts :: unionLinks"
  - "symbol: packages/core/src/fs/node-arrival.ts :: unionLists"
  - "symbol: packages/core/src/fs/deploy-org-merge.ts :: unionLinks"
  - "file: packages/core/src/fs/system-reopen-lists.test.ts"
  - "grep: docs/spec/syntax.md :: Tags, annotations, .facets. and .link. lines"
---

# ADR-3809: 再オープンした system のタグ・アノテーション・facets・link は、どれかを選ばず和集合にする

- **日付**: 2026-12-22
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3809](https://github.com/kompiro/karasu/issues/3809)（kompiro の決定: [タグとアノテーション](https://github.com/kompiro/karasu/issues/3809#issuecomment-7914691220)、[facets と link](https://github.com/kompiro/karasu/issues/3809#issuecomment-7914748386)）
  - 実装 PR: [#4192](https://github.com/kompiro/karasu/pull/4192)
  - [ADR-1381](1381-multi-file-import-semantics.md)（複数ファイルの merge。**accepted のまま、S3 の「タグは root に近い側が勝ち、衝突は警告する」を和集合に改める。`label` と `description` の規則は変えない**）
  - [ADR-2065](2065-tags-and-facets.md)（タグと facet の区別）、[ADR-3847](3847-merge-writes-only-own-blocks.md)（マージは自分が作ったブロックにだけ書き込む規則）
  - [ADR-4048](4048-same-id-arrival.md)（既にある id に届いたノードの扱い。**accepted のまま、「残した例外」のうち再オープンした `system` のタグを本 ADR が決める**）
  - 関連 TPL: [TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md)
  - spec: [`docs/spec/syntax.md` § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics) の S3・S4

## 背景

同じ id の `system` を複数のファイルに書くと、1 つにまとまる（再オープン）。ADR-1381 は、本体プロパティ（`label` / `description` / タグ）について「entry のファイルに近い側が勝ち、値が衝突すれば警告する」と決めていた。

実装が照合していたのは `label` と `description` だけだった。タグは、マージ先になった宣言のものだけが残り、ほかの宣言のものは診断なしに消えた。

```krs fragment
// index.krs
import "x.krs"
system B { service A {} }

// x.krs
system B [external] { service C {} }
```

spec では `B` に `[external]` が付くはずだが、結果のタグは空だった。調べると、spec が触れていないアノテーション・`facets`・`link` も同じように消えていた。`organization` の `link` も同じだった。

実装を spec に合わせる（近い側が勝つ）か、規則のほうを改めるかを決める必要があった。

## 決定

**再オープンした `system` のタグ・アノテーション・`facets`・`link` は、すべての宣言のものの和集合にし、診断は出さない。`label` と `description` は、これまでどおり近い側が勝ち、違う値が衝突すれば `system-property-conflict` を出す。**

1. **並びは entry からの距離で決める。** 近いファイルのものが先に並ぶ。同じ距離なら、先にマージしたファイル（先の `import`）のものが先になる。1 つのファイルの中では、書いた順を保つ
2. **同じものは 1 つにまとめる。** `link` は、URL とラベルの両方が同じものを同じとみなす
3. **アノテーションのパラメータは和集合にしない。** `@deprecated(until: "…")` のようなパラメータは、それを書いた宣言のうち、いちばん近いもののものを使う。同じ距離なら、先にマージしたファイルのものを使う
4. **`organization` は `link` だけに同じ規則を当てる。** `organization` はタグ・アノテーション・`facets` を取らない。`deploy` は 4 つのどれも取らないので、当てるものが無い

次の 2 つは変えない。

- 複数のファイルに書いた infra block（`database` / `queue` / `storage`、S4.5）のタグは、和集合にせず、マージ先になった宣言のものだけを残す。食い違いは知らせない。S3 と違って、いまの実装は距離を比べず、空の値も埋めない（[#4234](https://github.com/kompiro/karasu/issues/4234)）
- 中身の無い `service` のタグとアノテーションは、和集合にしない。タグの並びとアノテーションの並び（パラメータも含む）を、それぞれ 1 つの宣言から丸ごと採る（ADR-4048）

## 理由

- **どの宣言のタグ・アノテーション・`facets`・`link` も消えない。** 4 つはどれも複数の値を持てる欄なので、1 つの宣言を選ばなくても全部を残せる。`label` と `description` は値を 1 つしか持てないので、選ぶ規則と、選ばなかった値を知らせる警告が要る
- **知らせることが無いので、診断が要らない。** 4 つの欄では捨てる値が無い。例外はアノテーションのパラメータで、違う値を書くと、選ばれなかったほうは診断なしに使われない（決定 3）。1 つの `system` をファイルに分け、それぞれにタグや `link` を書くのはふつうの使い方で、警告すると直しようの無い警告になる
- **前例がある。** S4.5 の infra block は、`facets` をすでに和集合にしている
- **並びを距離で決めるので、`import` の行の順に左右されにくい。** `label` と同じ物差しを使う。順が効くのは、同じ距離のファイルどうしだけである

## 却下した案

- **タグの並びを 1 つの値とみなし、近い側を勝たせて、違えば警告する**: ADR-1381 の文面に実装を合わせる案で、実装した Claude はこれを勧めた。近いファイルが、深いファイルのタグを上書きできる利点がある。kompiro は、どの宣言のものも残る和集合を選んだ
- **近い側を勝たせ、警告は出さない**: S4.5 のタグと同じく、食い違いを知らせない扱い。書いたタグが診断なしに消えるという #3809 の問題が残る
- **`description` も和集合にする（つなげて残す）**: 検討したが、kompiro が今の規則のままにすると決めた

## 結果

- **近いファイルから、深いファイルのタグやアノテーションを外す手段は無い。** 外すには、それを書いた宣言のほうを直す
- **path import（`import { S.A }`）は対象外である。** すでにある `system` への path import は、`label` と `description` を照合せず、4 つの欄も足さない。S3 がこの形を [#3720](https://github.com/kompiro/karasu/issues/3720) に回しており、4 つの欄もその範囲に入れた（[#3720 のコメント](https://github.com/kompiro/karasu/issues/3720#issuecomment-7958780477)）
- ADR-4048 の「残した例外」のうち、再オープンした `system` のタグは本 ADR で決まった。同じ項目の「ほかのプロパティ」のうち、アノテーション・`facets`・`link` も決まった（path import で届いたときは、上のとおり #3720 に残る）。`deploy` と `organization` の再オープンの例外は ADR-3847 が解消済みで、本 ADR はほかの例外を変えない
- `system-reopen-lists.test.ts` が、4 つの欄の和集合と並びを固定する。欄は手で並べた一覧なので、新しい欄が和集合から漏れても落ちない。そのため TPL-2168 の 6 項目目（和集合の項目）には `[guard: …]` の印を付けず（[kompiro の回答](https://github.com/kompiro/karasu/pull/4192#issuecomment-7958779596)）、`packages/core/REVIEW.md` の規則でレビューのときに見る
