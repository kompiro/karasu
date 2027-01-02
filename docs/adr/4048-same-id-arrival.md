---
id: ADR-4048
title: import で届いたノードが既にある id と出会ったときの扱いを、import の形によらず 1 つの規則で決める
status: accepted
date: 2026-12-16
topic: resolver
authors: [kompiro]
refines:
  - ADR-1381
  - ADR-412
  - ADR-2596
related_to:
  - ADR-927
  - ADR-4047
  - ADR-3720
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/fs/node-arrival.ts :: NodeArrival"
  - "symbol: packages/core/src/fs/node-arrival.ts :: landDefinition"
  - "symbol: packages/core/src/fs/block-ownership.ts :: BlockOwnership"
  - "symbol: packages/core/src/fs/block-ownership.ts :: declarationKey"
  - "symbol: packages/core/src/fs/top-level-index.ts :: TopLevelIndex"
  - "symbol: packages/core/src/fs/import-arrival.test.ts :: BY_DESIGN"
  - "file: packages/core/src/fs/import-collision.test.ts"
  - "grep: docs/spec/syntax.md :: service. without content"
---

# ADR-4048: import で届いたノードが既にある id と出会ったときの扱いを、import の形によらず 1 つの規則で決める

- **日付**: 2026-12-16
- **ステータス**: 決定済み・実装完了
- **関連**:
  - 親 Issue [#4048](https://github.com/kompiro/karasu/issues/4048)、設計 PR [#4063](https://github.com/kompiro/karasu/pull/4063)（旧 `docs/design/same-id-arrival.md`。本 ADR に集約して削除）
  - 実装 PR: スライス A [#4072](https://github.com/kompiro/karasu/pull/4072)（[#3846](https://github.com/kompiro/karasu/issues/3846)・[#4030](https://github.com/kompiro/karasu/issues/4030)）、B [#4092](https://github.com/kompiro/karasu/pull/4092)（[#4045](https://github.com/kompiro/karasu/issues/4045)）、C [#4133](https://github.com/kompiro/karasu/pull/4133)（[#4044](https://github.com/kompiro/karasu/issues/4044)）
  - [ADR-1381](1381-multi-file-import-semantics.md)（複数ファイルの merge。**accepted のまま、「別インスタンス + 同 id は `duplicate-node-in-system`」を、インスタンスではなく宣言の本体で判定する形に改める。場所と中身の無い `service` は衝突に数えない**）
  - [ADR-412](412-named-import-toplevel-service.md)（トップレベルの `service` の named import。**accepted のまま、中身のある `service` は置き換えず、`facets` は両方を残す形に改める**）
  - [ADR-2596](2596-node-path-index-merged-model.md)（`node-id-multiple-locations` の判定。**accepted のまま、宣言の数え方を決定 6 で改める**）
  - [ADR-927](927-import-system-nested.md)（path 構文。移行のモデルの前提）
  - 関連 TPL: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md)
  - spec: [`docs/spec/syntax.md` § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics) の S3・S4.5・S7

## 背景

import したノードと同じ id のノードが、マージ先にもうあることがある。そのとき何をするかを、import の経路がそれぞれ自分で決めていた。既にあるノードを id だけで探す経路、id と kind で探す経路、探さない経路があり、同じものを import しても、書き方と行の順序で結果が変わった。

- `import { Shop.Api.Order }` のあとにファイル全体を import すると、`Api` が衝突のエラーになり、残りの子が欠けた（#3846）。あとに `import { Shop.Api }` を書くと、診断なしで欠けた
- トップレベルの `service` を 2 回名指すと、2 つ描かれた（#4030）
- 中身の無い `service` を定義で埋めると、path import で足した部分が診断なしで消えた（#4045）
- 名指しの import が持ち込んだ別の宣言は、診断なしで捨てられるか、先にあった中身を置き換えるか、kind の違う兄弟として並んだ（#4044）

import の形を 2 つずつ両方の順序で組み合わせて測ると、Issue に無い形でも同じ種類の問題が見つかった。経路ごとに直すと、1 つの経路を直すたびに隣の経路の判定とずれる。そこで、先に規則を 1 つ決めた。

## 決定

**経路は「何をどこに置くか」だけを決める。既にある id に届いたノードをどう扱うかは、両者がどの宣言の本体を持つかで、1 つの規則（`NodeArrival`）が決める。**

1. **場所と本体を分ける。** path import が途中に作る `system`・`service`・`domain` は、名指したノードを置く**場所**で、本体を持たない。子・エッジ・境界がどれも無い `service` の宣言も本体を持たない。「定義は別の場所にある」という意味だからである（ADR-412）。どのノードが誰の本体を持つかは `BlockOwnership` が記録する
2. **`system` の中とその下では、届いたノードを id だけで突き合わせる。** 兄弟の id は kind によらず一意である

   | 既にあるノードと届いたノード | すること |
   | --- | --- |
   | 片方に本体が無い | 本体のあるほうで埋める。両方の子を残す |
   | どちらにも本体が無い | 1 つにし、両方の子を残す |
   | 同じ宣言の本体 | 一方にだけあるものを足す。診断は出さない |
   | 別々の宣言の本体 | 衝突 |
   | kind が違う（片方に中身が無くても） | 衝突。path の途中で当たったときも、その先へは入らない |

   衝突では先にあったほうを残し、`system` の直下なら `duplicate-node-in-system`、それより深い所なら `duplicate-node-id-parent` の error を出す。error は、残らなかった宣言のファイルと行を指す。衝突した子だけを報告し、ほかの子は同じ規則で合わせる。`system` は S3、infra（`database` / `queue` / `storage`）は S4.5 の規則で合わせ、別の宣言でも衝突にしない。path の途中の infra は、場所ではなく宣言として扱う
3. **中身の無い `service` は、同じ id の `service` とは、どの import の形でも衝突しない。** どちらが先に届いても、中身のあるほうで埋まる。タグとアノテーション（引数も含む）は、中身の無い側に書かれていればそれが勝つ。`facets` は両方を合わせる。子・エッジ・境界・`label`・ほかのプロパティは定義のもので、path import が足した部分は残る
4. **名指したトップレベルの `service` の定義は、次のうち最初に当てはまるところに入る。** どれにも当てはまらなければ、トップレベルに置く
   1. それを求める `system` のすべて。中身の無い宣言が、どのファイルでもよいのでその `system` の中に書かれている `system` と、その id を端点とするエッジを直下に持ち、`system` の中に書かれた中身も、別の kind のノードもその id に持たない `system` である
   2. path import がその `service` を（全体でも部分でも）置いた `system` のうち、中身が `system` の中に書かれたものでないもののすべて
   3. `system` の中に書かれた中身を持つ `system`。ここで衝突になる。届いた定義に中身が無ければ衝突しない
   4. 別の kind のノードがその id にあり、それを端点とするエッジを持つ `system`。ここで衝突になる

   中身のある `service` を定義で置き換えることは、もうしない。移行のモデルでは、`system New` の中身の無い `Orders` だけが埋まり、`system Legacy` の `Orders` はそのまま残る。ファイル全体の import は、これまでどおり、トップレベルの定義を `system` に入れない
5. **トップレベルでは、`service`・`client`・`domain` の別々の宣言が並んでよい。** 届いたノードが入るのは、同じ宣言のノードか、`service` なら中身の無い宣言だけが届いているものに限る。届いた `service` に中身が無ければ、同じ id の最初の `service` に入る。それ以外は隣に並ぶ。だから path は、別の宣言のノードの中へ入らない
6. **`node-id-multiple-locations` は、ノードのオブジェクトではなく宣言で数える。** 1 つの宣言を merge が 2 つの `system` に置くと、それぞれが自分のコピーを持つことがある。どのコピーが同じ宣言かは resolver が答える（`declarationKey`）。`system` がそれぞれ自分で `service` を宣言していれば、同じ定義で埋まっていても別の宣言と数える

### 保証すること

3 つとも TPL-4048 の観点にし、2 は S7 に書いた。

1. 届いたのに merge 後のモデルに無いノードがあれば、そこか、その祖先に診断がある
2. `import` の行を入れ替えても、衝突があるかどうかは変わらない。衝突が無ければ、ノードの集合も、診断のコードと対象の id も変わらない
3. 1 つの宣言は、同じ場所に 1 つだけ現れる

`import-arrival.test.ts` が、import の形の組を両方の順序で、seed を固定して作った 3 つの import を全部の順序で比べて確かめる。成り立たない形は「残した例外」に挙げる。

## 理由

- **4 件の原因は 1 つだった。** 「規則が経路ごとにある」ことが原因なので、規則を 1 つにするのが直接の対処になる。新しい import の形を足しても、置き場所を決めるだけで同じ規則に従う
- **失われるものがあるときだけ error にできる。** 場所や中身の無い宣言を 2 つ目の宣言と数えると、何も失われない組がエラーになる。本体どうしか、違う kind がぶつかったときに限れば、error は必ず「片方が残らない」ことを意味する
- **書き方で扱いが分かれない。** 別の宣言を名指したときだけ warning にすると、ファイル全体の import とで結果が変わる。名指しのときだけ埋める規則も、行の順序で結果が変わる
- **衝突した子だけを報告すれば、ほかの子が残るかどうかは順序で変わらない。** 上のブロックを丸ごと衝突にすると、変わる

### 代償

- これまで描けていたモデルの一部が error になり、直すまで図が出ない。どれも、片方が診断なしで消えるか置き換わるか、同じ id の兄弟が並ぶか、kind の違うノードの中へ子が入っていた形である。直し方は、片方の id を変えるか、要らない import を消すか、`service` を中身の無い形で書くことである
- トップレベルの `service` や `domain` に、別々のファイルの宣言から path で子を集めていたモデルは、ブロックが分かれて並ぶ。`system` の中に書けば 1 つにまとまる
- 中身の無い同じ `service` を誤って 2 か所に書いても、error は出なくなる
- `system Legacy` に中身のある `Orders` があり、別の場所に `service Orders @deprecated {}` とも書いていると、`Legacy` も定義を求めていることになり、移行のモデルが error になる。アノテーションは、中身のあるほうに書く（[kompiro の回答](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075)）
- 中身の無い `service` にだけ書いた `label` は表示されない。#3720 で決めるまで、このままとする（[kompiro の回答](https://github.com/kompiro/karasu/pull/4092#issuecomment-7702168049)）
- 極端に大きい入力では、#4092 の前より遅い形が 3 つある。足した部分を捨てなくなったことと、ブロックごとの記録とコピーが増えたことによる。ふつうの大きさでは差が無い（[計測と kompiro の回答](https://github.com/kompiro/karasu/pull/4092#issuecomment-7702168049)）

## 却下した案

- **Issue ごとに、その経路を直す**: 1 件の差分は小さいが、経路ごとの違いが残り、Issue に無かった形は直らない
- **すべての宣言を集めてから、最後に 1 度で組み立てる**: 順序に依存しないことが作りから保証され、#4047 も直る。ただし、ファイルごとに解決して結果を使い回す今の構造（S2、S5）を作り直すことになり、影響が resolver 全体に及ぶ
- **中身のある `service` に届いた定義で中身を置き換え、warning を出す**: 先にあった中身が図から消える
- **中身の無い `service` を、名指しの import のときだけ埋める**: `import` の行の順序で結果が変わる
- **子孫に 1 つでも衝突があれば、上のブロックを丸ごと衝突にする**: ほかの子が残るかどうかが、順序で変わる

## Design Doc との違い

旧 Design Doc と、今のコードと spec が違う点を残す。どれも kompiro が答えている。

| Design Doc | 今の動き | 回答 |
| --- | --- | --- |
| エッジを持つ `system` は、求める `system` に数える | `system` の中に書かれた中身も持つ `system` は数えない。定義の行き先がほかにあれば、そのまま残る（決定 4 の 1 と 3） | [このまま](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075) |
| 場所として作られただけの `service` は、求める `system` が無いときに埋める | path import が丸ごと持ち込んだ `service` も、中身がトップレベルに書かれたものなら、場所と同じ組に数える（決定 4 の 2） | [このまま](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075) |
| 中身の無い `service` の宣言がある `system` は、求める `system` に数える | トップレベルに書かれた中身の無い `service` が、別のファイルを通って path import で届いただけの `system` は数えない（届いた宣言がどれも `system` の中に書かれたものでなく、merge 後のその `system` に `service` を端点とするエッジも無いとき。path import は、元の `system` のエッジを持ち込まない）。ほかの `system` が求めていれば、埋まらない | [このまま](https://github.com/kompiro/karasu/pull/4092#issuecomment-7717556647) |
| 衝突は、その場所で 1 回だけ報告する | 1 つの定義が複数の `system` で衝突しても、報告は 1 件である。逆に、1 つのファイルが同じ id を 2 回宣言し、両方が別のファイルのノードと衝突すると、同じ文の error が 2 件出る | [どちらもこのまま](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075) |
| 1 つのブロックが同じ id を 2 回宣言した形に触れていない | その 2 つは並んだまま残り、parser の error だけが出る。別のファイルのノードは、kind が同じほう（無ければ先のほう）と突き合わせる | [このまま](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075) |
| 保証 3 に例外を書いていない | 中身の無いトップレベルの `service` を共有する 2 つのファイルが、別々の宣言の中身か部分をそれぞれ足すと、2 つ並ぶ。トップレベルの選び方（決定 5）がそう決めている | [このまま](https://github.com/kompiro/karasu/pull/4092#issuecomment-7702168049) |
| 保証 2 の例外に、境界と `facets` を挙げていない | 2 つの宣言の場所が重なると、どちらの境界と `facets` が残るか、それについての診断が出るかは、順序で変わる（#4070） | [ADR に残す](https://github.com/kompiro/karasu/pull/4072#issuecomment-7667946507) |
| 本体の宣言と、重なった宣言の集合を 1 つずつ持つ | 中身の無い宣言の記録（`Naming`）は、その集合と別に持つ | [このまま](https://github.com/kompiro/karasu/pull/4092#issuecomment-7702168049) |
| `nodePathIndex` の数え方に触れていない | 宣言の数え方を ADR-2596 から変える（決定 6） | [このまま](https://github.com/kompiro/karasu/pull/4092#issuecomment-7702168049) |
| 同じオブジェクトが届いたら、子をたどらずに終える | 先に別の宣言と合わせた `system` がもう一度届くと、直下の子までたどる。その下はたどらない | [ADR に残す](https://github.com/kompiro/karasu/pull/4072#issuecomment-7667946507) |
| TPL-4048 の項目に guard の印を付ける | 付けない。形の一覧は手で持つ表で、新しい形の登録を強制できない（[#3942](https://github.com/kompiro/karasu/issues/3942)） | [このまま](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075) |
| 衝突の診断は今のものを使う | `duplicate-node-in-system` に、ファイルと行を足した | [この PR で直す](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075) |

次の 3 つは Design Doc の文が不正確だっただけで、動きは意図のとおりである（[回答](https://github.com/kompiro/karasu/pull/4133#issuecomment-7776898075)）。

- 移行のモデルを「診断なし」と書いていた。衝突の error は出ないが、2 つの `system` に同じ id の `service` があるので、`node-id-multiple-locations` の warning はこれまでどおり出る
- 「その id を指すエッジ」と書いていた。その id から始まるエッジも数える
- 中身のある `service` にしか行き先が無ければ衝突、と書いていた。届いた定義に中身が無ければ衝突しない

C の前まで一時的に変わっていた診断と、一時的に残していた記録は、C で無くなった。

## 残した例外

- **素の id の import の置き場所は、行の順序で決まる。** `import { Api }` は、その行を読んだ時点で `system` を探す。置き場所が後の行で届くと、定義はトップレベルに残る。`system` の中の `Api` を名指したのに、その `system` がまだ無ければ、診断なしで何も入らない。だから保証 1 と 2 はこの形では成り立たない。[#4047](https://github.com/kompiro/karasu/issues/4047) で決める
- **`deploy` と `organization` の再オープンは、この規則の外にある。** import したファイルの解決済みの結果に、いまも書き込む。[#3847](https://github.com/kompiro/karasu/issues/3847) で直す
- **どの宣言の `label`・タグ・ほかのプロパティが勝つかは、決めていない形がある。** どれが残るかと、それについての診断（`system-property-conflict` など）は行の順序で変わり、保証 2 の例外になる。path import が既にある `system` に届いたときの `label` は [#3720](https://github.com/kompiro/karasu/issues/3720)、再オープンした `system` のタグは [#3809](https://github.com/kompiro/karasu/issues/3809) で決める
- **1 つの宣言が、トップレベルに 2 つ並ぶ形がある。** 中身の無いトップレベルの `service` を共有する 2 つのファイルが、それぞれ別の宣言の中身か部分を足したときで、保証 3 はこの形では成り立たない（上の表）。決めたとおりの動きで、`import-arrival.test.ts` の `BY_DESIGN` に書いてある
- **場所が重なったときの境界と `facets`**（上の表の #4070）も、保証 2 の例外である。まれな形なので、open の Issue を残していない
- **1 つのブロックが同じ id を 2 回宣言していると**、別のファイルのノードとの 2 件目の error が出るかどうかが、行の順序で変わることがある。どの順序でも parser の error で図は出ないので、Issue にしていない
