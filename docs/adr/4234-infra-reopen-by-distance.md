---
id: ADR-4234
title: 再オープンした database / queue / storage の値は、system と同じく entry からの距離で決め、リストは和集合にする
status: accepted
date: 2026-12-24
topic: resolver
authors: [kompiro]
refines:
  - ADR-3809
related_to:
  - ADR-1381
  - ADR-1570
  - ADR-3847
  - ADR-4048
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/fs/infra-merge.ts :: INFRA_MERGE_POLICY"
  - "symbol: packages/core/src/fs/reopened-lists.ts :: ReopenedLists"
  - "symbol: packages/core/src/fs/property-reconcile.ts :: gatherLists"
  - "file: packages/core/src/fs/infra-reopen-properties.test.ts"
---

# ADR-4234: 再オープンした database / queue / storage の値は、system と同じく entry からの距離で決め、リストは和集合にする

- **日付**: 2026-12-24
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4234](https://github.com/kompiro/karasu/issues/4234)（[kompiro の決定](https://github.com/kompiro/karasu/issues/4234#issuecomment-7972374352)）
  - 実装 PR: [#4243](https://github.com/kompiro/karasu/pull/4243)
  - [ADR-3809](3809-reopen-unions-list-fields.md)（再オープンした `system` のリストを和集合にする。**accepted のまま、「次の 2 つは変えない」のうち infra block のタグを本 ADR が改める。中身の無い `service` のほうは変えない**）
  - [ADR-1381](1381-multi-file-import-semantics.md)（複数ファイルの merge）、[ADR-1570](1570-shared-infra-fan-in-diagnostic.md)（infra の共有を知らせる診断）
  - [ADR-3847](3847-merge-writes-only-own-blocks.md)（マージは自分が作ったブロックにだけ書き込む規則）、[ADR-4048](4048-same-id-arrival.md)（既にある id に届いたノードの扱い）
  - 関連 TPL: [TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md)、[TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md)
  - spec: [`docs/spec/syntax.md` § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics) の S4.5

## 背景

spec の S4.5 は、複数のファイルに書いた infra block（`database` / `queue` / `storage`）に S3 と同じ規則を当てると書いていた。実装は、`facets` を除き、マージ先になった宣言の値だけを残していた。entry からの距離を比べず、空の値も埋めなかった。

```krs fragment
// index.krs
import "x.krs"
database D {}

// x.krs
database D [external] @deprecated { label "Orders" }
```

この例では、`x.krs` に書いたタグ・アノテーション・ラベルがすべて消えた。値を書いたファイルが 2 つあるときは、`import` の行の順によって、2 段下のファイルが 1 段下のファイルに勝つこともあった。値が消えたことを知らせる診断は無かった。

ADR-3809 は `system` のリストを和集合にしたとき、infra block のタグを変えずに #4234 に回した。

## 決定

**再オープンした infra block の値は、再オープンした `system` と同じ規則で決める。違いは 2 つで、`label` と `description` が衝突しても診断を出さないことと、path import でも値を持ち込むこと（決定 3）である。**

1. **`label` と `description` は、entry にいちばん近いファイルのものを使う。** 近いファイルに無い値は、深いファイルの値で埋める。同じ距離なら、先の `import` のものを使う
2. **タグ・アノテーション・`link` は、すべての宣言のものの和集合にする。** 並び、重複、アノテーションのパラメータの扱いは ADR-3809 の決定 1〜3 と同じである。前から和集合だった `facets` も、マージした順ではなく距離で並べる
3. **ブロックの中への path import（`import { UserDB.users }`）でも同じ値を持ち込む。** すでにある `system` への path import は、まだ値を持ち込まない（[#3720](https://github.com/kompiro/karasu/issues/3720)）
4. **置き場所の無い bare id の import は、名指した infra block の値がモデルに欠けているときも `import-target-not-placed` で知らせる。** これまでは中身（leaf・エッジ・境界）と `facets` だけを比べ、ラベルやタグなどの不足は知らせなかった

リストは、マージのたびに作り直さず、entry のモデルに対して最後に 1 回だけまとめる。マージでは、どの宣言が合わさったかだけを記録する。`system` のリストと `organization` の `link` も同じ仕組みに載せる。

## 理由

- **書いた値が、知らせなく消えない。** 空の宣言を entry に置くだけで import 元の値が消えるのは、書いた人には気づけない
- **`system` と infra で覚える規則が 1 つになる。** S4.5 はもともと S3 と同じだと書いていた
- **衝突を知らせないことは、S4.5 が前から決めていた。** 共有 infra は移行の途中で同じ宣言が何か所にも残りやすく、値の警告は直しようの無い知らせになりやすい。宣言が複数あることは `infra-redeclared-across-files` が知らせる
- **1 回だけまとめるのは、処理時間のためである。** マージのたびに作り直すと、ファイル数とリストの長さの積で時間が伸びた。1,600 ファイルが、1,600 個ずつのタグと `link` を持つ 1 つの `database` を再オープンする形で約 2.8 秒かかり、1 回だけまとめる形では約 0.03 秒になった。`system` も同じだけ速くなった

## 却下した案

- **マージ先の宣言の値だけを残し、spec のほうを実装に合わせて書き直す**: 値が知らせなく消える問題が残る
- **タグなどのリストは 1 つの宣言から丸ごと採る**: 選ばれなかった宣言のタグが消える。ADR-3809 と規則が分かれる
- **マージのたびにリストを作り直す時間を受け入れる**: 実装した Claude はこれを勧めた。kompiro は同じ PR で直すと決めた（[回答](https://github.com/kompiro/karasu/pull/4243#issuecomment-7997053338)）

## 結果

- **近いファイルから、深いファイルのタグやアノテーションを外す手段は無い。** ADR-3809 と同じである
- **遅くなった形が 1 つある。** 多くのファイルが、同じ長い宣言の列の上に同じブロックをそれぞれ再オープンし、どれも置き場所の無い bare id で import される形である。1,000 ファイル、1,000 宣言、タグ 200 個で 0.5 秒が 1.7 秒になる。避けるには全マージのリストをメモリに持つことになるので、kompiro がこのまま受け入れた（[決定](https://github.com/kompiro/karasu/pull/4243#issuecomment-8000116337)）
- **再オープンされたブロックの 1 つの宣言に同じ `link` やアノテーションを 2 回書くと、1 つにまとまる。** S3 の「同じものは 1 つにまとめる」に合う
- infra block に欄を足すと、`INFRA_MERGE_POLICY`（`properties` の中のキーは `INFRA_PROPERTY_POLICY`）に規則を書くまで型検査が通らない。再オープンした `system` には同じ仕組みが無く、ADR-3809 のとおりレビューで見る
