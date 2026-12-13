---
type: feature
---

# AT: 同じ id のノードが、分かれて届いても全体で届いても 1 つにそろう（#4048）

- **日付**: 2026-12-13
- **関連 Issue**: [#4048](https://github.com/kompiro/karasu/issues/4048)（スライス A: [#3846](https://github.com/kompiro/karasu/issues/3846)、[#4030](https://github.com/kompiro/karasu/issues/4030)）
- **関連 ADR**: [ADR-1381](../adr/1381-multi-file-import-semantics.md)、[ADR-412](../adr/412-named-import-toplevel-service.md)、[ADR-927](../adr/927-import-system-nested.md)
- **Related TPLs**: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)、[TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md)
- **対象ファイル**: `packages/core/src/fs/node-arrival.ts`、`packages/core/src/fs/block-ownership.ts`、`packages/core/src/fs/top-level-index.ts`、`packages/core/src/fs/import-resolver.ts`

> path import が途中に作る `system` や `service` は、名指したノードを置く場所であって、2 つ目の宣言ではない。
> あとから届いた宣言がその場所を埋める。衝突になるのは、別々の宣言の本体が同じ場所に届いたときだけで、
> 衝突した子だけが報告され、ほかの子は合わさる。
>
> 中身の無い `service` を衝突に数えない規則（#4045）と、名指しの import の衝突を報告する規則（#4044）は、
> それぞれの Issue の PR で条件を足す。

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

- [ ] AT-12: infra block の `label` とアノテーションは、先に届いた宣言のものが残る。あとから届いたファイルが、先の宣言を自分でも import して再オープンしていても変わらない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `an infra block keeps its label and annotations when a reopen of it arrives, %s`

- [ ] AT-13: `system` が名指す `service` が中身を持ったあとに、中身の無い定義が届いても、その中身は消えない

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a service without content does not empty the one a system names, %s`

- [ ] AT-14: 中身の無い `service` が、それを土台にした barrel 経由の定義で埋まるとき、`service` に書いたタグとアノテーションが残り、`facets` は両方のものがそろう

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a service without content keeps its tags and facets in the one that fills it, %s`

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

- [ ] AT-9: 形を 2 つずつ両方の順序で組み合わせたとき、届いたノードが診断なしに消えず、衝突の有無とノードの集合が順序で変わらず、1 つの宣言が 2 つに増えない。破れる組は、#4044 と #4045 に属するものだけである。素の id の import の置き場所（#4047）と、どの宣言の `label`・境界が残るか（#3720、#4070）は比べない

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `every pair of import forms, in both orders (TPL-4048)`

- [ ] AT-10: 別のファイルを挟む形を含めて無作為に作った 3 つの import でも、全部の順序で AT-9 と同じことが成り立つ

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `nothing is lost, doubled, or decided by the order`

- [ ] AT-11: ファイルを import しても、そのファイルの解決結果は変わらない。補完した `service` に path で足した部分は、`service` の定義にも、同じ定義を使うほかの `system` にも現れない

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `no imported file is written into, also where services are completed (TPL-3847)`
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `a part added to a completed service stays out of its definition (TPL-3847)`

## 手動確認

N/A — 自動テストですべて覆っている
