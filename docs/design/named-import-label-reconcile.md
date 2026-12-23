# 名前付き import と中身の無い `service` の `label` / `description`

- **日付**: 2026-12-20
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3720](https://github.com/kompiro/karasu/issues/3720)
  - 関連 ADR: [ADR-1381](../adr/1381-multi-file-import-semantics.md)（S3 / S4）、[ADR-3809](../adr/3809-reopen-unions-list-fields.md)（S3 のタグなどの和集合）、[ADR-412](../adr/412-named-import-toplevel-service.md)（中身の無い `service` と定義）、[ADR-4048](../adr/4048-same-id-arrival.md)（既にある id に届いたとき）
  - 関連 TPL: [TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md)、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-1720](../test-perspectives/TPL-1720-validation-target-set-enumerates-all-kinds.md)、[TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)
  - コード: `packages/core/src/fs/node-arrival.ts`、`packages/core/src/fs/deploy-org-merge.ts`、`packages/core/src/fs/property-reconcile.ts`、`packages/core/src/fs/block-ownership.ts`

## 背景・課題

#3720 は 2 つのことを預かっている。

1. **名前付き import がブロックを 2 回目に持ち込むと、`label` / `description`（`system` ではタグなどの和集合も）が S3 の規則を通らない。** S3 は「entry に近いファイルの値が勝ち、衝突は `system-property-conflict`」と決め、`system` のタグ・アノテーション・`facets`・`link` 行を和集合にする。whole-file・directory import（#3713）と `import { S }`（#3801）は、これを `PropertyReconciler` で守る（和集合は下の #4192 から）。次の 2 つは守らない
   - path import が既にある `system` を通る（`import "y.krs"` のあとに `import { S.XSvc } from "x.krs"`）。`x.krs` のほうが近くても、先にあった値が診断なしに残る。S3 が和集合にするタグ・アノテーション（パラメータを含む）・`facets`・`link` 行（#3809、#4192）も同じで、`x.krs` のものが落ちる。main（6e34b4408）で、この形では `y.krs` のタグだけが診断なしに残り、whole-file import を 2 つ並べると両方が残ることを確かめた。#4192 は S3 の和集合を whole-file・directory import と `import { S }` に入れ、path import の分をこの Issue に預けた（[kompiro の確認](https://github.com/kompiro/karasu/issues/3720#issuecomment-7958780477)）
   - deploy unit の名前付き import が既にある `deploy` に届く。`deploy` の `label` を照合しない
2. **中身の無い `service` にだけ書いた `label` は表示されない。** `system S { service A { label "Stub" } }` と、別のファイルの定義 `service A { domain D {} }` があると、定義に `label` が無くても `Stub` は診断なしに消える。ADR-412 は「`label` / `description` / プロパティは定義側」と決め、ADR-4048 はこの形を「#3720 で決めるまで、このまま」とした（[kompiro の回答](https://github.com/kompiro/karasu/pull/4092#issuecomment-7702168049)）

1 は S3 / S4 がすでに決めている規則の実装漏れで、新しい判断は無い。この Design Doc が決めるのは 2 である。kompiro は 2 について「定義に値が無いときだけ、中身の無い宣言の値で埋める」を選んだ（このセッションでの回答）。以下はその形を詰めたものである。

## 現状（インベントリ）

| 形 | 今の `label` / `description` |
| --- | --- |
| 中身の無い宣言と定義（どちらが先でも） | 定義のもの。定義に無ければ空のまま |
| 中身の無い宣言どうし（定義はまだ無い） | 先に届いたほうのもの。先のほうに無ければ、後のほうに書いてあっても空のまま |
| 中身の無い宣言と、定義を通る path import が作った場所（どちらが先でも） | 中身の無い宣言の値。定義に値があっても使われない（ADR-412 の「定義側」と逆）。中身の無い宣言に値が無ければ空。場所は作るときに定義の `label` を写すが、中身の無い宣言が場所を埋めると置き換わる。path import が後なら、場所に入るだけで値を写さない。今回 `import { S.A.B }` と中身の無い `service A` で、両方の順序を確かめた |
| タグ・アノテーション（参考） | 中身の無い側に書かれていればそれ。中身の無い宣言どうしでは、先に届いたもののうち書かれているもの |

宣言どうしの出会いは `NodeArrival.fold` が扱い、タグとアノテーションは `mergeNaming` が決めている。1 つのファイルの中身の無いトップレベルの `service` どうしは `servicesNamed` / `joined` が `mergeNaming` を直接呼び、path import が既にあるノードを通るときは `enter` が扱う。どの道でも、届いたものが何も足さないと `BlockOwnership.saysNothingNew` などが判断すると、`mergeNaming` まで進まない。`saysNothingNew` と `addsTo` はタグ・アノテーション・facet などを見ていて、`label` / `description` を見ていない（`isRestatedBy` は、本体を持って来たときと場所に届いたときだけ `hasTextOfItsOwn` で見る）。

path import の場所は、取り込み元のファイルの merge 後のモデルのノードを写して作る。そのノードの `label` は、取り込み元のファイルの中で中身の無い宣言から来たものでもありうる。

## 制約・前提

- 定義に値があれば定義が勝つ（ADR-412）は変えない。変えるのは「定義に値が無いとき」だけ
- 定義と中身の無い宣言の出会いでは、どちらが先に届いても（ADR-4048 の保証 2）、どの import の形でも（ADR-4048 の決定「どう import したかは問わない」）、結果を同じにする。中身の無い宣言どうしは、タグ・アノテーションと同じく先に届いたものが勝つので、この保証の外（S7 の例外）に置く
- 中身の無い宣言から埋める（2）のは `label` と `description` だけ。`links`・`handles`・`delivers` は今までどおり定義のもの（`PropertyReconciler` が S3 で照合する 2 つに合わせる）。1 の修正はこの制約の外で、S3 が `system` に決めているもの（`label` / `description` の照合と、タグ・アノテーション・`facets`・`link` 行の和集合）をすべて当てる
- 中身の無い `service` は `system` の中にもトップレベルにも書ける。どちらも同じ規則にする
- 1 の修正は、決まっている規則の実装なので、この Design Doc の選択肢には入れない

## 検討した選択肢

### 案1: 定義に無ければ、中身の無い宣言の値で埋める

`label` と `description` それぞれについて、定義に値があれば定義のもの、無ければ中身の無い宣言のうち先に届いたもので値を持つもの。中身の無い宣言どうしでも、先に届いたもののうち書かれているもの（タグ・アノテーションと同じ）。定義と中身の無い宣言の値が違っても診断は出さない。

「定義の値」は、定義の宣言に書かれた値とする。merge 後のノードの今の値は使わない。ノードの今の値は、深いファイルで中身の無い宣言から埋まったものでもありうるので、それを定義の値と数えると、同じファイルを path import で取り込むか whole-file で取り込むかで結果が変わる。path import が定義を通っただけで、定義の宣言そのものが届いていないときも、通った定義に書かれた値を定義の値とする（ノードは、path import が通った宣言を「立つもの」として `BlockOwnership` に記録している）。こうしないと、定義が path import でしか届かない形で「定義が勝つ」が決まらず、今のように定義の `label` が消える。

中身の無い宣言のほうも、宣言に書かれた値で数える。path import が中身の無い宣言のあるノードを通ってきたときは、その宣言も届いた中身の無い宣言に入れる。

**メリット**

- 書いた値が、ほかに値が無いのに消える、ということが無くなる。定義を path import で取り込む形で、定義の `label` が消えることも無くなる
- 値を宣言から読むので、ノードがどの道でできたか（場所、埋めたノード、コピー）によらない
- ADR-412 の「定義側が勝つ」をそのまま残せる。定義に値があるモデルで変わるのは、定義が path import でしか届かず、中身の無い宣言にも値がある形だけで、その形では今 ADR-412 と逆に中身の無い側が勝っている
- 中身の無い宣言どうしの扱いがタグ・アノテーションと揃う

**デメリット**

- 中身の無い宣言どうしで値が違うと、先に届いたほうが勝つので、行の順序で変わる（S7 の例外に残る）
- 定義と値が違うときに、中身の無い側の値が黙って捨てられるのは今のまま

### 案2: 案1 に加え、定義と値が違えば warning を出す

`system-property-conflict` を `service` にも広げるか、新しい診断を作る。

**メリット**

- 中身の無い側に書いた値が使われないことに気づける

**デメリット**

- `system-property-conflict` の `blockKind` を広げると、S3 / S4 の表（`import-merge-tables.test.ts` の `REOPEN`）に `service` の行が要る。`service` は S3 の「近いほうが勝つ」ではなく「定義が勝つ」なので、同じ診断の意味が種類で変わる
- 新しい診断は、kompiro が選んだ「両方にあれば今までどおり定義が勝つ」より広い

### 案3: 中身の無い宣言どうしは、entry に近いほうが勝つ

S3 と同じく距離で決め、S7 の例外から外す。

**メリット**

- 中身の無い宣言どうしの値が行の順序で変わらない

**デメリット**

- `PropertyReconciler` が距離を知っているのはトップレベルのブロックだけで、`system` の子の宣言ごとのファイルと距離を運ぶ仕組みが要る
- タグ・アノテーションは先に届いたものなので、同じノードの中で決め方が 2 つになる

## 現時点の方針

**案1 を採用する。** kompiro が選んだ「空なら埋める」をそのまま形にしたもので、今のモデルのうち変わるのは「どこにも値が無いはずだったところ」と、定義が path import でしか届かない形だけである。後者では、今は中身の無い宣言の値（無ければ空）が出ていて、これからは定義の値が出る。path import が通っただけの定義の値も定義の値と数えることは、kompiro が PR で決めた（[回答](https://github.com/kompiro/karasu/pull/4187#issuecomment-7997513665) の For Reviewers 1、(a)）。案2 の warning は、定義が勝つという決定に対して意味が分かれるので入れない。中身の無い宣言どうしで値が違う形は、タグ・アノテーションと同じく先のものが勝ち、S7 の例外として書く。

### 仕様の変更

1 と 2 の両方の文面である。1 は S3 の但し書き（#3720 を名指した部分）を外し、ブロックを持ち込む import の形を並べる。`system` の子の素の id の import（`import { A }`）は、子だけを既にある `system` に入れ、`system` のブロックを持ち込まない（#4047 で、`system` が無ければ何も入らない）ので、ブロックのプロパティも持ち込まないと書く。deploy unit の素の id の import は、`deploy` が無ければ作るので、ブロックを持ち込む側に入る。2 は中身の無い `service` の節に「定義に無ければ埋める」と「定義の値とは定義に書かれた値」を足し、場所と宣言の節から、中身の無い `service` のときはその規則に従うと指す。S7 の例外からは #3720 を外し、「先のもの」と決めている形を例外に含める。#4192（#3809）が足したタグ・アノテーション・`facets`・`link` 行の節は「上の本体プロパティと同じ import の形」で成り立つと書いているが、上の節には deploy unit の named import も入るので、「`system` のブロックを持ち込むどの import でも、ブロックを通る path import も含めて」と書き直す（`deploy` はこれらのリストを持たない、S4）。

```diff file=docs/spec/syntax.md
@@ -2370,15 +2370,15 @@ The importer absorbs:
 When the same `system` id appears in more than one file (the importer's own file and an imported file, or two imported files), the blocks are **merged into one** rather than treated as duplicates:
 
 - **System body properties** (`label` / `description`): the declaration in the file **closer to the import-graph root** wins. The root is `ImportResolver.resolve(entryPath)`'s `entryPath` — in practice the file currently open in the App / VS Code extension, or the file passed to `karasu render`. The resolver walks the graph bottom-up; values from deeper imports fill in only where the closer file left them unset.
-  - "Closer" is the shortest import path from the root, whatever order the `import` lines come in. A value filled in from a deeper file keeps that file's distance, so a file one level down beats a value carried up from two levels down. At equal distance, the file merged first (the earlier `import`) wins. This holds for whole-file and directory imports, and for a named import of a whole `system` (`import { S }`); a path import into a block already there (`import { S.A }`) and a named import of a deploy unit do not reconcile the block's properties yet (#3720).
+  - "Closer" is the shortest import path from the root, whatever order the `import` lines come in. A value filled in from a deeper file keeps that file's distance, so a file one level down beats a value carried up from two levels down. At equal distance, the file merged first (the earlier `import`) wins. This holds for every import that brings the block: a whole-file or directory import, a named import of a whole `system` (`import { S }`), a path import through it (`import { S.A }`), and a named import of a deploy unit. A bare-id import of a child of a `system` (`import { A }`) brings the child only, not the block's properties.
   - When two files declare conflicting non-empty values, the resolver picks the closer-to-root one and emits a `system-property-conflict` warning with the chosen and ignored values, located at the declaration that lost.
-- **Tags, annotations, `facets` and `link` lines**: the union of every declaration's, with no diagnostic. The entries of the file closer to the root come first, by the same distance and tie-break as above, and one declared twice is kept once (a `link` with the same URL and label). An annotation's parameters (`@deprecated(until: "…")`) come from the closest declaration that gives them. This holds for the same import forms as the properties above (#3809).
+- **Tags, annotations, `facets` and `link` lines**: the union of every declaration's, with no diagnostic. The entries of the file closer to the root come first, by the same distance and tie-break as above, and one declared twice is kept once (a `link` with the same URL and label). An annotation's parameters (`@deprecated(until: "…")`) come from the closest declaration that gives them. This holds for every import above that brings a `system` block, a path import through it included (#3809).
 - **Children**: merged by id with find-or-create. Two different ids merge cleanly. When a child arrives at an id the merged system already holds, what counts is which declaration each of the two is, not how it was imported:
   - **The same declaration**, reached twice or in parts (`import { S.A.B }`, then `import { S }`): one node with everything that arrived. No diagnostic.
-  - **A place** a path import made, and a declaration: the declaration fills the place. The children already there stay, and `label`, properties, edges and boundaries are the declaration's.
+  - **A place** a path import made, and a declaration: the declaration fills the place. The children already there stay, and `label`, properties, edges and boundaries are the declaration's. Where the declaration is a `service` without content, `label` and `description` follow the rule below.
   - **Two declarations**: a `duplicate-node-in-system` error, and the first one stays. It does not matter which import form brings the second: the whole file, `import { S }`, `import { A }` or `import { S.A }`. A `database` / `queue` / `storage` merges instead (S4.5).
   - **Two kinds**: the same error. Siblings have unique ids whatever their kind, so a `client A` and a `service A` collide even where one has no content. A path import that goes through `A` (`import { S.A.B }`) and meets another kind there reports `A`, and `B` stays out.
-  - **A `service` without content** (no children, edges or boundaries) says that the service is defined elsewhere, so it is no second declaration. Whichever side it is on, the two are one node with the children, edges, boundaries, `label` and properties of the one that has content, and the parts path imports added stay. Its own tags and annotations win where it has any, and its facets are added to the definition's. Two of them are one node, with the tags and annotations of the first that has some, and the `label` and properties of the first (#3720). This holds at the top level too, except that two `service` blocks that each have content, or parts, from different declarations stay side by side, even where one declaration without content is behind both.
+  - **A `service` without content** (no children, edges or boundaries) says that the service is defined elsewhere, so it is no second declaration. Whichever side it is on, the two are one node with the children, edges, boundaries, `label` and properties of the one that has content, and the parts path imports added stay. Where the definition has no `label` or `description`, the one without content fills it. The definition's values are the ones written in it, also where a path import only went through it; a value filled in from elsewhere does not count. Its own tags and annotations win where it has any, and its facets are added to the definition's. Two of them are one node, with the tags, annotations, `label` and `description` of the first that has each, and the other properties of the first. This holds at the top level too, except that two `service` blocks that each have content, or parts, from different declarations stay side by side, even where one declaration without content is behind both.
   - **A top-level `service` named by its id** (`import { A }`) goes to the first of these that there are:
     1. every `system` that asks for it: one that declares `A` without content, or one that has an edge from or to `A` written directly in it, and has neither an `A` whose content was written inside a `system` nor an `A` of another kind. In the edge, a whole path from that `system` through `A`, such as `S.A.B` in `S`, counts too. A `system` goes on asking after it got a definition, so a second, different one collides there
     2. every `system` that has `A` because a path import put it there, whole or in parts, where its content was not written inside a `system`
@@ -2508,7 +2508,7 @@ The same project always produces the same merged AST.
 Swapping `import` lines can change the order of the merged nodes and, where two declarations collide, which of them stays. It does not change whether something collides. Where nothing does, the nodes are the same in every order, and so are the codes and ids of the diagnostics; how many times one is reported can differ. The exceptions are:
 
 - a bare-id import, whose node goes where a `system` already has a place for it when its line is read, so the line also decides whether it collides there, and whether `import-target-not-placed` is reported (#4047);
-- which `label`, other properties, tags, facets and boundaries a block shows when several declarations are behind it and the rules above do not say whose, and with it the diagnostics about those, such as `system-property-conflict` and `contains-target-not-found` (#3720, #3809, #4070).
+- which `label`, other properties, tags, facets and boundaries a block shows when several declarations are behind it and the rules above do not say whose, or say the first (at the same distance from the entry, or among declarations without content), and with it the diagnostics about those, such as `system-property-conflict` and `contains-target-not-found` (#3809, #4070).
 
 > **Related TPLs**:
 > - [TPL-1381](../test-perspectives/TPL-1381-import-dag-not-cycle.md) — DAG re-arrival is not a cycle (S5)
```

```diff file=docs/spec/syntax.ja.md
@@ -2227,15 +2227,15 @@ importer が吸収するもの:
 同じ id の `system` が複数ファイルに現れた場合（importer 自身のファイルと imported ファイル、あるいは複数の imported ファイル）、重複として扱わず **1 つに merge** する:
 
 - **system 本体プロパティ**（`label` / `description`）: **import グラフの root に近いファイル**で書かれた宣言が勝つ。root とは `ImportResolver.resolve(entryPath)` に渡された `entryPath` — 実用上は App / VS Code 拡張で開いているファイル、または `karasu render` に渡したファイル。resolver は import グラフを bottom-up に traverse し、root 側で未設定のフィールドだけを imported 側の値で埋める。
-  - 「近い」は root からの最短の import 経路で測り、`import` 行の順には依らない。深いファイルから埋めた値はそのファイルの距離を持ち続けるので、1 段下のファイルは 2 段下から運ばれた値に勝つ。距離が同じなら、先にマージしたファイル（先の `import`）が勝つ。これは whole-file import・directory import と、`system` 全体の named import（`import { S }`）での規則で、すでにあるブロックへの path import（`import { S.A }`）と deploy unit の named import はまだブロックのプロパティを照合しない（#3720）。
+  - 「近い」は root からの最短の import 経路で測り、`import` 行の順には依らない。深いファイルから埋めた値はそのファイルの距離を持ち続けるので、1 段下のファイルは 2 段下から運ばれた値に勝つ。距離が同じなら、先にマージしたファイル（先の `import`）が勝つ。これはブロックを持ち込むどの import でも同じで、whole-file import・directory import、`system` 全体の named import（`import { S }`）、ブロックを通る path import（`import { S.A }`）、deploy unit の named import が当たる。`system` の子の素の id の import（`import { A }`）は子だけを持ち込み、ブロックのプロパティは持ち込まない。
   - 2 つのファイルが異なる non-empty 値で衝突した場合、root に近い側が採用され、`system-property-conflict` 警告が出る。警告は採用値と無視値を持ち、負けた側の宣言の位置を指す。
-- **タグ・アノテーション・`facets`・`link` 行**: すべての宣言のものの和集合で、診断は出ない。root に近いファイルのものが先に並び（距離と同じ距離での決め方は上と同じ）、2 回宣言されたものは 1 つにまとまる（`link` は URL とラベルが同じもの）。アノテーションのパラメータ（`@deprecated(until: "…")`）は、それを書いたいちばん近い宣言のものになる。これが成り立つ import の形は、上の本体プロパティと同じである（#3809）。
+- **タグ・アノテーション・`facets`・`link` 行**: すべての宣言のものの和集合で、診断は出ない。root に近いファイルのものが先に並び（距離と同じ距離での決め方は上と同じ）、2 回宣言されたものは 1 つにまとまる（`link` は URL とラベルが同じもの）。アノテーションのパラメータ（`@deprecated(until: "…")`）は、それを書いたいちばん近い宣言のものになる。これは上の、`system` のブロックを持ち込むどの import でも同じで、ブロックを通る path import も当たる（#3809）。
 - **children**: id ごとに find-or-create で union。異なる id なら問題なく union される。merge 後の system に既にある id へ child が届いたときは、どう import したかではなく、両者がどの宣言かで決まる:
   - **同じ宣言**が 2 回、または分かれて届いた（`import { S.A.B }` のあとに `import { S }`）: 届いたものがすべてそろった 1 つのノードになる。診断は出ない
-  - path import が作った**場所**と宣言: 宣言が場所を埋める。先にあった子は残り、`label`・プロパティ・エッジ・境界は宣言のものになる
+  - path import が作った**場所**と宣言: 宣言が場所を埋める。先にあった子は残り、`label`・プロパティ・エッジ・境界は宣言のものになる。宣言が中身の無い `service` なら、`label` と `description` は下の規則に従う
   - **別々の宣言**: `duplicate-node-in-system` エラーになり、先のものが残る。2 つ目をどの import 形が持ち込んだか（ファイル全体、`import { S }`、`import { A }`、`import { S.A }`）は問わない。`database` / `queue` / `storage` は、エラーにせず合わせる（S4.5）
   - **kind が違う**: 同じエラーになる。兄弟の id は kind によらず一意なので、`client A` と `service A` は、片方に中身が無くても衝突する。`A` を通る path import（`import { S.A.B }`）が別の kind に当たると、`A` を報告し、`B` は入らない
-  - **中身の無い `service`**（子・エッジ・境界がどれも無い）は、「定義は別の場所にある」という意味なので、2 つ目の宣言には数えない。どちらが先に届いても 1 つのノードになる。子・エッジ・境界・`label`・プロパティは中身のあるほうのものになり、path import が足した部分は残る。タグとアノテーションは、中身の無い側に書かれていればそれが勝ち、facet は両方を合わせる。中身の無いもの同士も 1 つのノードになり、タグとアノテーションは、先に届いたもののうち書かれているものが、`label` とプロパティは先に届いたほうのものが残る（#3720）。トップレベルでも同じである。ただしトップレベルでは、別々の宣言の中身か部分をそれぞれ持つ 2 つの `service` は、同じ中身の無い宣言が両方の背後にあっても、並んだまま残る
+  - **中身の無い `service`**（子・エッジ・境界がどれも無い）は、「定義は別の場所にある」という意味なので、2 つ目の宣言には数えない。どちらが先に届いても 1 つのノードになる。子・エッジ・境界・`label`・プロパティは中身のあるほうのものになり、path import が足した部分は残る。定義に `label` や `description` が無ければ、中身の無い側の値で埋める。定義の値とは定義に書かれた値で、path import が定義を通っただけのときも同じである。ほかから埋めた値は数えない。タグとアノテーションは、中身の無い側に書かれていればそれが勝ち、facet は両方を合わせる。中身の無いもの同士も 1 つのノードになり、タグ・アノテーション・`label`・`description` は、先に届いたもののうちそれぞれ書かれているものが、ほかのプロパティは先に届いたほうのものが残る。トップレベルでも同じである。ただしトップレベルでは、別々の宣言の中身か部分をそれぞれ持つ 2 つの `service` は、同じ中身の無い宣言が両方の背後にあっても、並んだまま残る
   - **素の id で名指したトップレベルの `service`**（`import { A }`）は、次のうち最初に当てはまるところに入る:
     1. それを求める `system` のすべて。求めるのは、中身の無い `A` を宣言した `system` と、`A` を端点とするエッジを直下に持ち、`system` の中に中身つきで書かれた `A` も、別の kind の `A` も持たない `system` である。エッジの端点は、`S` に書いた `S.A.B` のように、その `system` から `A` を通る完全な path でもよい。定義が入ったあとも求めるままなので、別の定義が続けて届くと、そこで衝突になる
     2. path import が `A` を（全体でも部分でも）置いた `system` のうち、その中身が `system` の中に書かれたものでないもののすべて
@@ -2365,7 +2365,7 @@ system Blog {
 `import` の行を入れ替えると、merge 後のノードの並び順と、別々の宣言が衝突したときにどちらが残るかは変わりうる。衝突があるかどうかは変わらない。衝突が無ければ、どの順序でもノードは同じで、診断のコードと対象の id も同じである（同じ診断が出る回数は変わりうる）。例外は次の 2 つである:
 
 - 素の id の import。ノードは、その行を読んだ時点で `system` に置き場所があればそこに入る。だから、そこで衝突するかどうかと、`import-target-not-placed` が出るかどうかも行の位置で決まる（#4047）
-- 1 つのブロックの背後に複数の宣言があり、上の規則がどれのものかを決めていないときの `label`・ほかのプロパティ・タグ・facet・境界と、それらについての診断（`system-property-conflict`、`contains-target-not-found` など）（#3720、#3809、#4070）
+- 1 つのブロックの背後に複数の宣言があり、上の規則がどれのものかを決めていないか、先のもの（entry からの距離が同じとき、中身の無い宣言どうし）と決めているときの `label`・ほかのプロパティ・タグ・facet・境界と、それらについての診断（`system-property-conflict`、`contains-target-not-found` など）（#3809、#4070）
 
 > **関連 TPL**:
 > - [TPL-1381](../test-perspectives/TPL-1381-import-dag-not-cycle.md) — DAG 経由再到達は循環ではない（S5）
```

### 実装の指針

1. 1 の修正（同じ PR に入れる）
   - `NodeArrival.landChain`: path import が既にある `system` を通るとき、`landSystem` と同じく `reconcileLabel` / `reconcileDescription` / `unionLists` を当てる（`landSystem` と同じ 1 つのメソッドにまとめる）。新しい場所を作るときは、今までどおり宣言の値を写す
   - `DeployOrgMerge.landDeployUnits`: 既にある `deploy` に unit が届くとき、`reconcileLabel` を当てる
2. 2 の実装
   - `Naming` に、中身の無い宣言が `label` / `description` を持つかを足す。何も足さない到着を見分ける判断（`saysNothingNew`・`addsTo`・`addNaming`・`isRestatedBy`、`holds` の `covers`）が、`label` / `description` だけを持って来た中身の無い宣言を「何も足さない」と数えないようにする
   - 値は宣言から読む。定義の値は、ノードの本体（`bodyOf`）に書かれた値。本体の無いノード（場所）だけ、ノードが立つ中身のある宣言（path import が通ったもの）のうち先のものに書かれた値を使う。本体を先に読むので、場所を先に作った順序でも、定義が後から場所を埋めた順序でも、同じ宣言の値になる
   - 中身の無い宣言の値は、`Naming` がたどる宣言に書かれた値。今の `addNaming` は、facet を持つ記録だけを `from` に残すので、`label` か `description` を持つ記録も、届いた順に残すようにする（`declarationsIn` が label だけの宣言を落とさないように）
   - merge 後のノードの `label` / `properties.description` は読まない
   - `NodeArrival.mergeNaming` で、タグ・アノテーションと並べて `label` と `description` を決め直す。定義の値があればそれ、無ければ中身の無い宣言のうち先に届いたもので値を持つもの。`servicesNamed` / `joined` も同じ `mergeNaming` を通るので、トップレベルの中身の無い宣言どうしもこれで決まる
   - `NodeArrival.enter`: path import が既にあるノードを通るとき、通った宣言を立つものに足したあと、同じ規則で決め直す。新しい場所を作るときは、場所に `Naming` を付けない（付けると `isDeclared` が変わり、`compare`・`isRestatedBy`・`facetsOf` と `landDefinition` の行き先が変わる）。取り込み元のノードの中身の無い宣言の値は、`facetsOf` と同じく `placeFor` のつながりから読む
   - ノードが立つ中身のある宣言が 2 つ以上ある形（別々の宣言の部分がそろったノード）は、先に届いたものの値を使う。S7 の例外の「先のもの」に入る
   - 書き込むのは `owner` のマージが作ったブロックだけ（`BlockOwnership.writable` / `restatable`、TPL-3847）。`description` は `properties` に入るので、`properties` を自前に持つブロックにしてから書く
3. テスト
   - `import-merge-tables.test.ts` の `REOPEN` に名前付き import の形の列を足し、`system` と `deploy` で、名前付き import が先でも後でも近いほうが勝ち、警告が負けた宣言を指すことを確かめる（organization は名前付き import で届かないので、理由を書いて外す）
   - `system-reopen-lists.test.ts`（#3809）に path import の形を足し、`import { S.XSvc }` が先でも後でも、タグ・アノテーション（パラメータを含む）・`facets`・`link` 行が whole-file import と同じ和集合と並びになることを確かめる
   - 中身の無い宣言と定義を、両方の順序、`import { A }`・whole-file・path import（定義を通る形と、取り込み元のファイルの中で中身の無い宣言から値が埋まった形を含む）で組み、定義に値が無いときに中身の無い側の値になること、定義に値があれば定義のままで診断が出ないことを確かめる。中身の無い宣言どうしは、先に届いたもののうち書かれているものになること。中身の無い宣言が 2 つ続き、後のほうだけが `label` を持つ形も入れる（何も足さない到着と数えない確認）
   - `import-arrival.test.ts` の冒頭の「比べないもの」は残す。entry が直接 import するファイルどうしは距離が同じで、`system` の `label` も行の順序で変わるからである。#3720 の番号だけを外し、理由を S7 の例外に合わせて書き直す
4. AT: `docs/acceptance/3720-named-import-label.md`。どれも `karasu render` か App で、マージ前に確かめられる
   - 中身の無い `service` に `label` を書き、定義に `label` が無いと、図にその `label` が出る
   - 定義に `label` があれば、定義の `label` が出る
   - `import "y.krs"` のあとに `import { S.XSvc } from "x.krs"` と書き、`y.krs` は `system S` の `label` を、さらに下の `z.krs` から持ち込む（`x.krs` のほうが entry に近い）。`x.krs` の `label` が出て、`system-property-conflict` が `z.krs` の宣言を指す
   - 同じ形で、`y.krs` と `x.krs` の `system S` に別々のタグを書くと、`S` に両方のタグが付く（whole-file import を 2 つ並べたときと同じ）
5. ADR 昇格: 実装 PR のマージ後、`docs/adr/3720-named-import-label-reconcile.md` として昇格し、本 Design Doc は同じ PR で削除する。ADR-412 と ADR-4048 は superseded にせず、`related_to` でつなぐ（定義が勝つ決定は変えず、定義に無いときを足すだけで、ADR-4048 が #3720 に預けた 2 つの形を決めるので）。ADR-3809 も、和集合を path import に広げるだけなので `related_to` でつなぐ。`docs/acceptance/4048-same-id-arrival.md` の AT-9 が #3720 を挙げているのは、その AT が比べなかったものの記録なので変えない

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: 中身の無い `service` に `label` / `description` を書き、定義に無かったモデルで、図にその値が出るようになる。定義を path import（`import { S.A.B }`）でしか取り込まず、中身の無い `service A` もあるモデルでは、中身の無い側の値（無ければ空）の代わりに定義の値が出るようになる。名前付き import でブロックを 2 回目に持ち込むモデルで、`label` / `description` が entry に近いほうになり、`system-property-conflict` が出ることがある。path import で既にある `system` を通るモデルで、その `system` のタグ・アノテーション・`facets`・`link` 行が whole-file import と同じ和集合になる（今は先にあったものだけが残る）
- ドキュメント更新: `docs/spec/syntax.md` / `syntax.ja.md`（上の差分）と、同梱の `packages/skills/skills/*/reference/syntax.md`（`lint:skill-reference-bundle-sync --write`）
- テスト・examples への影響: examples の診断の基準（`examples-diagnostic-baseline.test.ts`）が変わらないことを確かめる
- changeset: `@karasu-tools/core` と `karasu` に patch。同梱の skill の reference を変えるので `karasu-skills` にも patch（`.claude/rules/changesets.md`）
- 並行作業: #3809 は #4192 で main に入り、上の差分はそれを取り込んだ main に当てて作った。#4234（PR #4243）と #4047 の案 A は、どちらも 12/27 のリリースのために先に入る。#4243 の仕様の変更は S4.5 だけで上の差分と重ならないが、この実装が触る `node-arrival.ts`（`enter`・`covers`）、`property-reconcile.ts`、`import-merge-tables.test.ts`（`REOPEN` の隣の `MERGED_WITHOUT_S3`）を変える。#4047 の案 A は S7 の最初の例外を外すので、上の S7 の差分の文脈の行（変わる行の前の例外と、「例外は次の 2 つ」の導入）が変わる。どちらも入ったら main を取り込み、仕様の差分が当たらなくなっていれば作り直す

## 未解決の問い / 決めないこと

- 定義と中身の無い宣言で値が違うときに知らせるか（案2）は決めない。要るとなれば、診断の名前と種類（`system-property-conflict` を広げるか）から別に決める
- `links`・`handles`・`delivers` を中身の無い宣言から埋めるかは決めない
