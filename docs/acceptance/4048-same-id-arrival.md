---
type: feature
---

# AT: 同じ id のノードが、分かれて届いても全体で届いても 1 つにそろう（#4048）

- **日付**: 2026-12-13
- **関連 Issue**: [#4048](https://github.com/kompiro/karasu/issues/4048)（スライス A: [#3846](https://github.com/kompiro/karasu/issues/3846)、[#4030](https://github.com/kompiro/karasu/issues/4030)、スライス B: [#4045](https://github.com/kompiro/karasu/issues/4045)、スライス C: [#4044](https://github.com/kompiro/karasu/issues/4044)）
- **関連 ADR**: [ADR-1381](../adr/1381-multi-file-import-semantics.md)、[ADR-412](../adr/412-named-import-toplevel-service.md)、[ADR-927](../adr/927-import-system-nested.md)、[ADR-4048](../adr/4048-same-id-arrival.md)
- **Related TPLs**: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md)
- **対象ファイル**: `packages/core/src/fs/node-arrival.ts`、`packages/core/src/fs/block-ownership.ts`、`packages/core/src/fs/top-level-index.ts`、`packages/core/src/fs/import-resolver.ts`

> path import が途中に作る `system` や `service` は、名指したノードを置く場所であって、2 つ目の宣言ではない。
> あとから届いた宣言がその場所を埋める。衝突になるのは、別々の宣言の本体が同じ場所に届いたときだけで、
> 衝突した子だけが報告され、ほかの子は合わさる。
>
> 中身の無い `service` は「定義は別の場所にある」という意味なので、衝突に数えない（AC-5）。
> 衝突は、どの import 形が 2 つ目を持ち込んでも報告する。kind が違う 2 つも衝突である（AC-6）。

## 受け入れ条件

### AC-1: 1 つの宣言は、分かれて届いても全部そろい、1 つだけ描かれる

- [ ] AT-1: `import { Shop.Api.Order }` のあとに、`import { Shop }`、ファイル全体、`import { Shop.Api }`、`import { Api }` のどれを書いても、`Api` に `Order` と `Catalog` がそろい、診断は出ない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a path import, then %s, gives the whole declaration (#3846)`

- [ ] AT-2: トップレベルの `service` を 2 回名指しても、先に別のファイルが持ち込んでいても、1 つだけになる。barrel が path で足した部分も残る

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `draws a top-level service once, %s (#4030)`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `keeps what a barrel added of the same service, %s (#4030)`

- [ ] AT-3: `import { DB.A }` のあとに同じファイルの全体を import しても、`infra-redeclared-across-files` は出ない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a part and the whole of one infra block is no redeclaration, %s`

- [ ] AT-12: entry からの距離が同じ 2 つの宣言では、infra block の `label` は先に届いた宣言のものが残り、アノテーションは両方のものが残る（#4234）。あとから届いたファイルが、先の宣言を自分でも import して再オープンしていても変わらない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `an infra block keeps its label and gains annotations when a reopen of it arrives, %s`

- [ ] AT-13: `system` が名指す `service` が中身を持ったあとに、中身の無い定義が届いても、その中身は消えない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a service without content does not empty the one a system names, %s`

### AC-2: 別々の宣言は、ぶつかる子だけが報告され、ほかは合わさる

- [ ] AT-4: `a.krs` の `{ S.Api.Order }` のあとに、別の `Order` を持つ `b.krs` の `{ S.Api }` を import すると、`Order` だけが `duplicate-node-id-parent` になり、`Stock` はそろう

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `reports only the child that collides when the service of a path's place arrives`

- [ ] AT-5: 一方の宣言の部分と、もう一方の宣言の全体は、どちらの順でもすべてそろい、診断は出ない。`label` とエッジは、全体で届いた宣言のものになる

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `puts a part of one declaration and the whole of another together, %s`

- [ ] AT-6: 中身のある別々の本体は、今までどおり `duplicate-node-in-system` になり、先のものが残る

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `%s collide, and the one already there is left as it was`

### AC-3: トップレベルでは、path は名指した宣言のノードにだけ入る

- [ ] AT-7: 別の宣言の `domain D`、または中身のある自分の `service Api` があるとき、`import { D.A }` や `import { Api.Order }` はその中に入らず、隣に並ぶ。`service` には `node-id-multiple-locations` が出る

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a path into one top-level node does not enter another's, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a path import does not add to this file's own top-level service with content`

- [ ] AT-8: 中身の無い自分の `service Api {}` には、1 つの宣言の部分が入る。別の宣言の部分は、隣に並ぶ

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a service without content takes one declaration's parts, and another's stands beside it`

### AC-4: import の形と順序の組み合わせで、ノードが失われない

- [ ] AT-9: 形を 2 つずつ両方の順序で組み合わせたとき、届いたノードが診断なしに消えず、衝突の有無とノードの集合が順序で変わらず、1 つの宣言が 2 つに増えない。破れる組は、中身の無い宣言だけを共有する 2 つのトップレベルの `service` が並ぶ形（#4048 で決めた）だけである。素の id の import の置き場所と、そこで衝突するかどうか（#4047）、どの宣言の `label`・境界が残るか（#3720、#4070）は比べない

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `every pair of import forms, in both orders (TPL-4048)`

- [ ] AT-10: 別のファイルを挟む形と、2 つのファイルが同じ id を宣言する形を含めて無作為に作った 3 つの import でも、全部の順序で AT-9 と同じことが成り立つ

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `nothing is lost, doubled, or decided by the order, %s`

- [ ] AT-11: ファイルを import しても、そのファイルの解決結果は変わらない。補完した `service` に path で足した部分は、`service` の定義にも、同じ定義を使うほかの `system` にも現れない

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `no imported file is written into, also where services are completed (TPL-3847)`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a part added to a completed service stays out of its definition (TPL-3847)`

### AC-5: 中身の無い `service` は衝突せず、中身のある宣言で埋まる（#4045）

- [ ] AT-14: `system S { service Api {} }` に path で `Stock` を足したあと、トップレベルの定義で `Api` を埋めると、定義の子と `Stock` の両方がそろう。2 つの import の順序を入れ替えても、`Stock` を別のファイルが持ち込んでも同じで、診断は出ない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `completing a service keeps the part a path import added to it, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `completing a service keeps the part another file passed on, %s`

- [ ] AT-15: 足した部分と定義に同じ id の別の子があれば、その子だけが `duplicate-node-id-parent` になり、ほかはそろう

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `only the part that collides with the definition is reported`

- [ ] AT-16: 中身の無い自分の `S.Api` は、別のファイルの `S.Api` を `{ S.Api }`、`{ Api }`、`{ S }`、ファイル全体のどれで import しても埋まる。診断は出ない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `the same service in another file's system fills it, named %s`

- [ ] AT-17: 中身の無い `S.Api` が 2 つのファイルから届くと 1 つになる。中身の無いトップレベルの `Api` は、トップレベルの定義で埋まる。どちらも診断は出ない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `two of them in two files are one`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a top-level definition fills a top-level one`

- [ ] AT-18: 中身の無い側のタグとアノテーション（引数も含む）が残り、`label` は定義のもの、facet は両方の和になる。どちらが先に届いても、トップレベルの定義で埋めても同じである。中身の無い側に書かれていなければ、定義のタグとアノテーションが出る

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `its tags and annotations stay, the rest is the definition's, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `the definition's tags and annotations show where it has none, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `annotation parameters come from the side the annotations come from`

- [ ] AT-19: 中身の無い宣言が 2 つあり、両方にタグがあるときは、entry のもの、または先に届いたものが残る。2 つのファイルが同じ定義で埋めていても、`Api` は 1 つになる

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `the entry's own tags win over those of another file's`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `two that one definition completes in two files are one, with the first one's tags`

- [ ] AT-20: `system New` に中身の無い `Api` があり、`system Legacy` には path で足した部分だけがあるとき、トップレベルの定義は `New` の `Api` だけを埋める。部分だけの `system` のほかに行き先が無ければ、そこを埋める

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a system that only has a part of the service is left as it is`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a system with only a part of the service takes the definition when no other asks`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a part takes the definition also where another system has content of its own`

- [ ] AT-21: 埋めたあとも、定義のファイルと、中身の無い `service` を書いたファイルを別に import した結果は変わらない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `completing it leaves the definition, and the file that names it, alone (TPL-3847)`

- [ ] AT-22: 2 つの `system` の矢印が指す 1 つの `service` に、定義と中身の無い宣言の両方が届いても、`node-id-multiple-locations` は出ない。どちらの import を先に書いても同じである。2 つの `system` がそれぞれ `service Api {}` と書いていれば、今までどおり警告が出る

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a service two systems point at is one declaration, in either order`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a service two systems each declare stays two, also when one file completes both`

### AC-6: 別の宣言は、どの import 形で届いても報告される（#4044）

- [ ] AT-23: `system S` に別の中身の `Api` があるとき、`{ S.Api }`、`{ Api }`、`{ S }` のどれで名指しても `duplicate-node-in-system` が 1 件出て、先のものが残る。`system` の直下より深い所を名指したときは `duplicate-node-id-parent` になる

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error, and the first stays, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error by its bare id too, and is reported once however often it is named`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error on the node itself further down`

- [ ] AT-24: 2 つのファイルが中身の無い `Api` をそれぞれ別の定義で埋めているとき、そのどちらとも関係の無い 3 つ目のファイルをどこで import しても、エラーが出る

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error wherever a file that brings neither is read, %s`

- [ ] AT-25: `system` の中の `database` を、別の宣言がある所へ名指しで import すると、両方の `table` がそろい、`infra-redeclared-across-files`（info）が出る

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `merges an infra block, with an info, named %s`

- [ ] AT-26: 同じ id で kind の違う 2 つは並ばず、`system` の直下なら `duplicate-node-in-system`、その下なら `duplicate-node-id-parent` になる。path の途中が別の kind に当たったときも同じで、その先のノードは入らない

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error under a system, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error further down, %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is an error in the file that puts the two together, whoever imports that file`

- [ ] AT-27: 中身のある `Api` を持つ `system` にしか行き先が無いとき、`import { Api }` のトップレベルの定義はエラーになり、先にあった中身が残る。`system` がいくつあっても、エラーは定義 1 つにつき 1 件である。エッジの先が別の kind の `Api` のときも同じである

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `content a system has is not replaced, and the definition left out is an error`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `is not put beside another kind an edge points at`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `another kind no edge points at leaves it at the top level`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `so do two systems that only point at it, and one report is enough`

- [ ] AT-28: 移行のモデルで、`New.Api` に中身が無く `Legacy.Api` に中身があるとき、`import { Api }` は `New.Api` だけを埋め、`Legacy.Api` は残る。衝突のエラーは出ない。`Legacy` の中に `Api` を指すエッジがあっても同じである

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `a migration fills the new system and leaves the old one's service%s`

- [ ] AT-29: `Api` を求める `system` と並ぶ `system` は、`import { Api }` を 2 回書いても、別の定義を続けて import しても、どちらの順序でも元のまま残る。中身の無いトップレベルの `Api` も、行の順序によらず、定義と同じ `system` に入る

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `a system beside the one that asks keeps %s, after %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `one without content goes where the definition goes, %s`

- [ ] AT-30: 1 つのファイルが 1 つのブロックの中で同じ id を 2 回宣言しているとき、名指しで import しても両方が残り、エラーはそのファイルの 1 件だけである

  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `what one block declares twice stays, with its one report, after %j`
  >
  > ✅ Automated — `packages/core/src/fs/import-collision.test.ts` › `another file's nodes at that id collide with them`

## 手動確認

N/A — 自動テストですべて覆っている
