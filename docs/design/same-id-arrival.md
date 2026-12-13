# 同じ id のノードが届いたときの規則を 1 つにする

- **日付**: 2026-12-13
- **ステータス**: 検討中
- **関連**:
  - 親 Issue: [#4048](https://github.com/kompiro/karasu/issues/4048)（[#3846](https://github.com/kompiro/karasu/issues/3846)、[#4030](https://github.com/kompiro/karasu/issues/4030)、[#4044](https://github.com/kompiro/karasu/issues/4044)、[#4045](https://github.com/kompiro/karasu/issues/4045)）
  - 範囲外の Issue: [#4047](https://github.com/kompiro/karasu/issues/4047)、[#3847](https://github.com/kompiro/karasu/issues/3847)、[#3720](https://github.com/kompiro/karasu/issues/3720)、[#3809](https://github.com/kompiro/karasu/issues/3809)、[#3942](https://github.com/kompiro/karasu/issues/3942)
  - 前提の PR: [#3848](https://github.com/kompiro/karasu/pull/3848)
  - 関連 ADR: [ADR-1381](../adr/1381-multi-file-import-semantics.md)、[ADR-412](../adr/412-named-import-toplevel-service.md)、[ADR-927](../adr/927-import-system-nested.md)
  - 関連 TPL: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)（本 PR で起こす）、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-1381](../test-perspectives/TPL-1381-import-dag-not-cycle.md)、[TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md)、[TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)、[TPL-1720](../test-perspectives/TPL-1720-validation-target-set-enumerates-all-kinds.md)
  - コード: `packages/core/src/fs/import-resolver.ts`、`packages/core/src/fs/block-ownership.ts`

## 背景・課題

import したノードと同じ id のノードが、マージ先にもうあることがある。そのとき何をするかを、import の経路がそれぞれ自分で決めている。このため、同じものを import しても、書き方と順序で結果が変わる。

次の `lib.krs` で例を示す。

```krs
system Shop {
  service Api {
    domain Order {}
    domain Catalog {}
  }
}
```

| `index.krs`                                                | 今の結果                                |
| ---------------------------------------------------------- | --------------------------------------- |
| `import "lib.krs"` のあとに `import { Shop.Api.Order }`    | `Order` と `Catalog` がある。正しい     |
| `import { Shop.Api.Order }` のあとに `import "lib.krs"`    | エラーになり、`Catalog` が無い（#3846） |
| `import { Shop.Api.Order }` のあとに `import { Shop.Api }` | `Catalog` が無い。**診断も出ない**      |

3 行目は #3846 に書かれていない。経路ごとに直すと、こうした形がまた残る。#3848 では、1 つの経路を直すたびに、隣の経路で同じ種類の問題が見つかった。そこで、先に規則を 1 つ決める。

## 現状（インベントリ）

### 測定

main（2559866da）で、import の形を 2 つずつ、両方の順序で組み合わせて動かした。

| 組み合わせ          | 組数 | 結果                                                                                  |
| ------------------- | ---- | ------------------------------------------------------------------------------------- |
| 同じ宣言が 2 回届く | 49   | 8 組で中身が欠ける（うち 4 組は診断なし）。7 組で 2 つ描かれる（うち 3 組は診断なし） |
| 別々の宣言が届く    | 56   | 37 組で、順序を入れ替えるとノードの集合か診断が変わる                                 |

2 つの宣言がぶつかれば片方しか残せないので、37 組のすべてが問題なのではない。ただし 11 組は、どちらの順序でも診断が無いまま結果だけが変わる。

### 経路ごとの違い

| 届き方                                                 | 既にあるノードの探し方 | 別の宣言だったとき           |
| ------------------------------------------------------ | ---------------------- | ---------------------------- |
| ファイル全体、`import { S }`（system の子）            | id                     | `duplicate-node-in-system`   |
| `import { Api }`（system の子）                        | id と kind             | 診断なしで捨てる             |
| path の末尾 `import { S.Api.Order }`                   | id と kind             | 診断なしで捨てる             |
| path の途中                                            | id（kind を見ない）    | そのまま中へ入る             |
| トップレベルの service / client / domain、ファイル全体 | id                     | 並べる                       |
| トップレベルの service、`import { Api }`               | 探さない               | 並べる                       |
| `import { Api }` で system の service を埋める         | id と kind             | 中身を定義のもので置き換える |

### Issue に無かった形

| 形                                                                                                         | 今の結果                                                                     |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `import { Shop.Api.Order }` のあとに `import { Shop.Api }`                                                 | 残りの子が診断なしで消える                                                   |
| マージ先に `client Api` があり、`import { S.Api.Order }` の `Api` は `service`                             | `client` の中に `domain` が入る。診断なし                                    |
| 自分のファイルに `service Api {}` と書き、`import { Api }` の `Api` は別ファイルの `system` の中の service | `Api` は空のまま。診断なし                                                   |
| マージ先の system に `database DB` があり、`import { S.DB }` は別の宣言                                    | 届いた `DB` が診断なしで捨てられる。ファイル全体の import なら中身が合わさる |

## 制約・前提

- **変えない決定**
  - 同じ id の `system` は 1 つに合わせる（ADR-1381、spec S3）。infra の再オープンも合わせる（S4.5）
  - 別々の宣言が同じ id を持つ場合は、エラーにする（ADR-1381 の「identity dedup」）。中身を混ぜない
  - path import は、名指したものだけを持ち込む（ADR-927）
  - 中身の無い service に定義を埋めるとき、タグとアノテーションは system の側、それ以外は定義の側を使う（ADR-412）
  - 共有された結果には書き込まない（TPL-3847）。書く前のコピー（`BlockOwnership.writable`）はそのまま使う
  - 隠れていた衝突はエラーにする（#3848 での kompiro の判断）
- **範囲外**
  - `deploy` と `organization` の再オープンの漏れ（#3847）。方式は決まっていて、データの形も別である
  - どの宣言の `label` やタグが勝つか（#3720、#3809）
  - `import { Api }` が、その行を読んだ時点で置き場所を探すこと（#4047）。S7 と ADR-412 に触れるので、別に決める
  - トップレベルに別々の宣言が並ぶこと。何も失われず、`service` と `client` には `node-id-multiple-locations` が出る。`domain` 同士は仕様で対象外である

## 検討した選択肢

### 案1: Issue ごとに、その経路を直す

**メリット**

- 1 件の差分が小さい

**デメリット**

- 経路ごとの違いが残る。上の「Issue に無かった形」は直らない
- 1 つの経路を直すと、別の経路の判定とずれる。#3848 で起きたことである

### 案2: 「届いたノードを置く」処理を 1 つにし、すべての経路がそれを呼ぶ

経路は「何をどこに置くか」だけを決める。既にあるノードをどう扱うかは、1 つの規則が決める。

**メリット**

- 規則が 1 か所にあるので、形を足しても漏れにくい
- `BlockOwnership` の判定（`standsFor`、`canFold`、`sameBlock`、`sameLineage`、`hasBodyOf`）を、1 つの問いに置き換えられる

**デメリット**

- 挙動が変わる形が多い。診断なしで通っていた一部のモデルがエラーになる

### 案3: すべての宣言を集めてから、最後に 1 度で組み立てる

**メリット**

- 順序に依存しないことが、作りから保証される。#4047 も一緒に直る

**デメリット**

- 「ファイルごとに解決し、結果を使い回す」という今の構造（S2、S5）を作り直すことになる
- 診断の出どころも変わるので、影響が resolver 全体に及ぶ

## 比較

| 観点                         | 案1          | 案2              | 案3                |
| ---------------------------- | ------------ | ---------------- | ------------------ |
| 4 件の Issue が直る          | 直る         | 直る             | 直る               |
| 測定で見つけたほかの形が直る | 直らない     | 直る             | 直る               |
| 順序に依存しない             | 保証できない | テストで確かめる | 作りから保証される |
| 変更の範囲                   | 小さい       | マージの処理     | resolver 全体      |

## 現時点の方針

**案2 を採用する。** 4 件の原因は「規則が経路ごとにある」ことなので、規則を 1 つにするのが直接の対処になる。案3 は #4047 まで直るが、今の構造を作り直すほどの理由が無い。

### 考え方: 場所と本体を分ける

`import { Shop.Api.Order }` は、`Order` を持ち込む。`Shop` と `Api` は、`Order` を置く**場所**として作られるだけで、その中身を持ち込んだわけではない。今の実装は、この場所を「`Api` の宣言が届いた」と同じに扱うので、あとから届いた本物の `Api` とぶつかる。

そこで、マージ後の各ノードについて「誰の**本体**を持っているか」を記録する。場所として作られただけのノードは、本体を持たない。

- 本体を持たないノードに本体が届いたら、埋める
- 同じ宣言の本体がもう一度届いたら、足りない部分だけを足す
- 別の宣言の本体が届いたら、衝突である

### 規則

ノード `N` が、親 `P` の下の id `x` に届いたとき:

1. **探すのは id だけで行う。** kind は見ない。兄弟の id は kind によらず一意だからである（`duplicate-node-id-parent` と同じ）
2. 無ければ、置く
3. あって、kind が違えば、**衝突**
4. `N` が path の途中なら、場所として使い、その中へ進む。ここでは衝突しない
5. `N` が本体を持って届いたなら、既にあるノード `H` の本体を見る

| `H` の本体       | すること                                                                            |
| ---------------- | ----------------------------------------------------------------------------------- |
| 無い（場所だけ） | `N` の本体で埋める。`label` やタグなども `N` のものにする。`H` が持っていた子は残す |
| `N` と同じ宣言   | 一方にだけある子を足す。診断は出さない                                              |
| 別の宣言         | infra なら S4.5 の規則、`system` なら S3 の規則で合わせる。それ以外は**衝突**       |

「埋める」と「足す」では、子を 1 つずつ同じ規則で置く。

**衝突**では、先にあったほうを残し、その場所で 1 回だけ報告する。診断は今のものを使う。

| 場所            | 診断                       |
| --------------- | -------------------------- |
| `system` の直下 | `duplicate-node-in-system` |
| それより深い所  | `duplicate-node-id-parent` |
| トップレベル    | 報告せず並べる（今と同じ） |

同じ宣言の infra が path とファイル全体の両方で届いた場合は、2 行目に当たる。今出ている `infra-redeclared-across-files` は出なくなる。

#### 合わせられる部分は合わせる

#3848 は、子孫に 1 つでも衝突があれば何も合わせず、上のブロックを丸ごと衝突にした。この設計では、衝突した子だけを報告し、ほかの子は合わせる。

例えば、`lib.krs` の `Api` が `Order` と `Catalog` を持ち、`other.krs` の `Api` からは別の `Order` を path で import したとする。どちらを先に書いても、`Order` の衝突が 1 件出て、`Catalog` は残る。丸ごと衝突にすると、`Catalog` が残るかどうかが順序で変わる。#3848 の方式が防いでいた「報告の無い欠落」は、衝突した場所で必ず報告することで防ぐ。

### service を定義で埋める（ADR-412）

`system S { service Api {} }` の `Api` は、ADR-412 で「定義を別に書く」という意味を持つ。これを上の規則に当てはめる。

1. **中身（子、エッジ、境界）の無い service に、名指しの import で別の宣言が届いたら、埋める。** タグとアノテーションは元の service のもの、それ以外は定義のものを使う。path で足されていた子は残す（#4045）
2. **埋めたあとの service は、元の宣言と定義の両方を本体として持つ。** 2 つのファイルがそれぞれ手を加えた `Api` が合流したとき、片方の本体がもう片方に含まれていれば、同じノードとして合わせる。含まれていなければ衝突である

2 により、#3848 でエラーにした形の一部は、エラーでなくなる。一方のファイルが `Api` に `Stock` を足し、もう一方が `Api` を定義で埋めた場合、失われるものが無いので合わせられる。#3848 での判断は「片方が失われるならエラー」であり、それとは矛盾しない。

ファイル全体の import では埋めない。同じ system に `Api` を 2 回宣言しているので、今と同じく `duplicate-node-in-system` になる（S3）。

### 結果の変化

| 形                                                                       | 今                                      | 変更後                              |
| ------------------------------------------------------------------------ | --------------------------------------- | ----------------------------------- |
| `{ Shop.Api.Order }` のあとに、`lib.krs` 全体か `{ Shop }`               | エラー。`Catalog` が欠ける              | 全部そろう。診断なし                |
| `{ Shop.Api.Order }` のあとに `{ Shop.Api }`                             | `Catalog` が診断なしで欠ける            | 全部そろう。診断なし                |
| トップレベルの `Api` を 2 回名指す                                       | 2 つ描かれる                            | 1 つ                                |
| `{ DB.A }` のあとに、同じファイルの全体                                  | `infra-redeclared-across-files`（info） | 診断なし                            |
| 別々の宣言の部分と全体（`Stock` と、`Order`・`Catalog` を持つ `Api`）    | 順序によってエラー                      | どちらの順でも 3 つそろう。診断なし |
| 別の宣言を、既にある id に名指しで import                                | 診断なしで捨てる                        | **エラー**                          |
| 同じ id で kind が違う子                                                 | 両方が並ぶ                              | **エラー**                          |
| path の途中が、別の kind のノードに当たる                                | そのまま中へ入る                        | **エラー**                          |
| 中身の無い自分の service を、別ファイルの system の中の service で名指す | 空のまま。診断なし                      | 埋まる                              |
| `Api` に足した部分があり、あとから定義で埋める                           | 足した部分が診断なしで消える            | 両方そろう                          |
| 中身のある service に定義が届く                                          | 中身が診断なしで置き換わる              | **エラー**（未解決の問い 2）        |

太字の形は、今は図が出るが、変更後は直すまで出ない。実装の PR で、AT とサンプルに該当するものが無いことを `pnpm` の描画比較で確かめ、changeset に書く。

### 保証すること

次の 2 つを、すべての形の組み合わせで成り立たせる。TPL-4048 のチェックリストでもある。

1. **届いたのにマージ後のモデルに無いノードがあれば、そこか、その祖先に診断がある。**
2. **import の行を入れ替えても、診断の集合は同じである。診断が無ければ、ノードの集合も同じである。** 衝突したときは先のものが残るので、ノードの集合は変わりうる

#4047 の形（置き場所の system がまだ無い、名指しの import）は、直るまで対象から外す。

### スライス

| スライス                                                                                                                                   | 前提 | 独立に出荷できる理由                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ---------------------------------------------------------------------------------- |
| **A** 場所と本体を分ける（[#3846](https://github.com/kompiro/karasu/issues/3846)、[#4030](https://github.com/kompiro/karasu/issues/4030)） | なし | 同じ宣言が正しくそろうだけで、今描けているモデルは新しくエラーにならない           |
| **B** 衝突を経路によらず報告する（[#4044](https://github.com/kompiro/karasu/issues/4044)）                                                 | A    | 新しいエラーはここに集まる。A が先に無いと、同じ宣言の再到達まで衝突に数えてしまう |
| **C** 定義で埋めるとき、足した部分を残す（[#4045](https://github.com/kompiro/karasu/issues/4045)）                                         | A、B | service の定義の扱いだけを変える                                                   |

各スライスで何ができ、何がまだできないかは、親 Issue [#4048](https://github.com/kompiro/karasu/issues/4048) の `## Slice status` を参照。

### 実装の指針

<!-- absent-path-next-line: a test file slice A creates (#3846) -->

1. **テストを先に置く。** 測定に使った総当たりを `packages/core/src/fs/import-arrival.test.ts` として commit する。形の一覧と、保証すること 2 つを、組み合わせごとに確かめる。まだ直っていない組は、スライスごとに減らす表に書き、直ったのに残っていれば落ちるようにする（`import-merge-tables.test.ts` の `KNOWN_GAPS` と同じ）。2 ファイルのコピーが 3 つ目で合流する形も、この総当たりに入れる
2. **本体の記録は `BlockOwnership` に置く。** `origins`、`completes`、`completedBy`、`replacedBody` を「本体の宣言の集合」1 つに置き換える。通常のノードは最大 1 つ、定義で埋めた service は 2 つ、infra は S4.5 で合わせた数だけ持つ。`system` は S3 が合わせるので、衝突の判定には使わない
3. **置く処理は `import-resolver.ts` の外に出す。** `foldSameBlock`、`landTopLevel`、`foldNamedChild`、`mergeNodeIntoSystems` の判定、`materializeChain` の末尾を 1 つにまとめる。`import-resolver.ts` は行数の上限に近いので、減らす方向で進める
4. **同じ import の繰り返しで重くしない。** 同じオブジェクトが届いたら、子をたどらずに終える。#3848 の security review が見つけた、メモリ・スタック・計算量の回帰テストを残す
5. **spec を直す。** `docs/spec/syntax.md` と `.ja.md` の S3 の children の項と、パス構文の節に、上の規則を書く。S7 には「順序を入れ替えても診断は変わらない」を足す。skill の複製も合わせる
6. **TPL を直す。** TPL-3847 の「合流は全部か無しかにする」を、「合わせられない部分は、その場所で報告する」に変える。TPL-4048 の項目に `[guard: …]` を付ける
7. **AT**: `docs/acceptance/4048-same-id-arrival.md` を作る。結果の変化の表の各行を TC にし、すべて自動テストで確かめる
8. **ADR 昇格**: C のあとに `docs/adr/4048-same-id-arrival.md` として昇格し、本 Design Doc を同じ PR で削除する

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: 「結果の変化」の太字の形が、エラーになる。直し方は、片方の id を変えるか、要らない import を消すことである
- ドキュメント更新: `docs/spec/syntax.md`、`docs/spec/diagnostics.md` と、それぞれの `.ja.md`
- changeset: core、karasu、karasu-vscode、karasu-skills の要否を `.claude/rules/changesets.md` で決める

## 未解決の問い

### 1. 既にある id に、別の宣言を名指しで import したら、エラーにするか

`import "lib.krs"` のあとに `import { Api } from "other.krs"` と書き、両方に `S.Api` がある場合である。今は `other.krs` の `Api` が診断なしで捨てられる。

- **エラー（推奨）:** ファイル全体の import なら今もエラーで、書き方によって変わらなくなる
- **warning:** 図は出るが、書き方による違いが残る

### 2. 中身のある service に定義が届いたら、エラーにするか

`system S { service Api { domain Old {} } }` があり、`import { Api }` でトップレベルの `service Api { domain Order {} }` が届く場合である。今は `Old` が診断なしで消え、`Order` だけになる。

- **エラーにし、先にあった `Old` を残す（推奨）:** ADR-412 が定義で埋めるとしたのは、中身の無い service だけである。ほかの衝突とも同じになる
- **warning を出し、今と同じく定義で置き換える:** 今描けている図は変わらない

### 3. 中身の無い service を、別ファイルの system の中の service でも埋めるか

自分のファイルに `system S { service Api {} }` と書き、`import { Api } from "lib.krs"` の `Api` が `lib.krs` の `system S` の中にある場合である。今は空のまま、診断も出ない。

- **埋める（推奨）:** 定義がトップレベルにあっても system の中にあっても、書いた人の意図は同じである
- **エラーにする:** ADR-412 の範囲を広げずに済むが、定義をトップレベルへ移すよう求めることになる
