---
type: feature
---

# AT: 名前付き import が持ち込むブロックと、中身の無い `service` の `label` / `description`（#3720）

- **日付**: 2026-12-23
- **関連 Issue**: [#3720](https://github.com/kompiro/karasu/issues/3720)、[#4547](https://github.com/kompiro/karasu/issues/4547)
- **関連 ADR**: [ADR-1381](../adr/1381-multi-file-import-semantics.md)、[ADR-412](../adr/412-named-import-toplevel-service.md)、[ADR-4048](../adr/4048-same-id-arrival.md)、[ADR-3809](../adr/3809-reopen-unions-list-fields.md)、[ADR-3720](../adr/3720-named-import-label-reconcile.md)
- **Related TPLs**: [TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md)、[TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)、[TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md)
- **対象ファイル**: `packages/core/src/fs/node-arrival.ts`、`packages/core/src/fs/block-ownership.ts`、`packages/core/src/fs/stub-texts.ts`、`packages/core/src/fs/deploy-org-merge.ts`

> 既にある `system` を path import（`import { S.XSvc }`）が通るときも、deploy unit の名前付き import が既にある `deploy` に届くときも、
> ブロックの `label` / `description` は S3 のとおり entry に近いファイルのものになり、`system` のタグ・アノテーション・`facets`・`link` 行は
> whole-file import と同じ和集合になる（AC-1）。
>
> 中身の無い `service` に書いた `label` / `description` は、定義に無ければ表示される。定義に書かれていれば定義のものが勝つ。
> path import が定義を通っただけでも、その定義に書かれた値を定義の値と数える（AC-2）。2 つのファイルから組み立てた
> `service` を通るときの定義は、その `service` が見せている中身の宣言である（#4547）。

## 受け入れ条件

### AC-1: 名前付き import がブロックを 2 回目に持ち込んでも、S3 / S4 の規則に従う

- [ ] AT-1: `import "y.krs"` と `import { S.XSvc } from "x.krs"` を、どちらの順序で書いても、`system S` の `label` / `description` は entry に近い `x.krs` のものになる。`y.krs` が `z.krs` から持ち込んだ値とは `system-property-conflict` になり、警告は `z.krs` の宣言を指す

  > ✅ Automated — `packages/core/src/fs/import-merge-tables.test.ts` › `every block kind reopened across files follows S3 / S4 (TPL-2168) › system › label: a named import of a child decides it by the same rule (%s)`
  >
  > ✅ Automated — `packages/core/src/fs/import-merge-tables.test.ts` › `every block kind reopened across files follows S3 / S4 (TPL-2168) › system › description: a named import of a child decides it by the same rule (%s)`

- [ ] AT-2: deploy unit の名前付き import が既にある `deploy` に届いても、`deploy` の `label` は同じ規則で決まる

  > ✅ Automated — `packages/core/src/fs/import-merge-tables.test.ts` › `every block kind reopened across files follows S3 / S4 (TPL-2168) › deploy › label: a named import of a child decides it by the same rule (%s)`

- [ ] AT-3: `y.krs` と `x.krs` の `system S` に別々のタグ・アノテーション・`facets`・`link` 行を書くと、`import { S.XSvc } from "x.krs"` がどちらの順序でも、2 つの whole-file import と同じ和集合と並びになる

  > ✅ Automated — `packages/core/src/fs/system-reopen-lists.test.ts` › `$name: the same union as two whole-file imports`

### AC-2: 中身の無い `service` の `label` / `description` は、定義に無ければ表示される

- [ ] AT-4: `system S` に `service A { label "Stub" }` と書き、定義 `service A { domain D {} }` に `label` が無いと、`import { A }`・whole-file import・定義を通る path import のどれでも、import 行が前でも後でも、`A` の `label` は `Stub` になり、診断は出ない。`description` も同じ

  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a service without content fills what its definition does not write (#3720) › the definition writes neither: the stub's, path import through the definition, import last`（bare-id import・whole-file import と import first も同じ describe にある）

- [ ] AT-5: 定義に `label` / `description` が書かれていれば、どの形でも定義のものが出る。`label` と `description` はそれぞれに決まる

  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a service without content fills what its definition does not write (#3720) › the definition writes both: the definition's, path import through the definition, import last`（bare-id import・whole-file import と import first も同じ describe にある）
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a service without content fills what its definition does not write (#3720) › each is decided on its own: the stub's label, the definition's description, path import through the definition, import last`（bare-id import・whole-file import と import first も同じ describe にある）
  >
  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › `its tags are shown, not those of the file of a part, whose label is the definition's (#3720), %s`

- [ ] AT-6: 定義が path import（`import { S.A.D }`）でしか届かず、中身の無い `service A` に `label` が無いと、定義の `label` が出る（今までは空だった）

  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a service without content fills what its definition does not write (#3720) › the stub writes neither: the definition's, path import through the definition, import last`（bare-id import・whole-file import と import first も同じ describe にある）

- [ ] AT-7: 取り込み元のファイルの中で中身の無い宣言から埋まった値は、定義の値と数えない。entry の中身の無い宣言に `label` があればそれが、無ければ取り込み元の中身の無い宣言のものが出る

  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a value the imported file filled in from its own stub is the stub's, not the definition's`

- [ ] AT-8: 中身の無い宣言どうしでは、先に届いたもののうち書かれているものが出る。後のほうだけに `label` があっても消えない

  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `only the second has a label: the second's, not dropped as adding nothing`
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `both have a label: the first's`
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `at the top level, two in one file`

- [ ] AT-9: `assembled.krs` が `import { S.A.P } from "part.krs"` と `import "d.krs"` で `service A` を組み立て、`index.krs` が `import { S.A.D } from "assembled.krs"` と書くと、`A` の `label` / `description` は `assembled.krs` を開いたときと同じ `d.krs` のものになる。`part.krs` のものにはならず、`part.krs` に無くても空にならない。`d.krs` の定義を `import { S }`・`import { S.A }`・素の id（`import { A }`、どちらの行が先でも）で取り込んでも、`index.krs` に中身の無い `service A {}` があっても、もう 1 つファイルを挟んでも（そのファイルを path import で通っても、丸ごと取り込んでも）同じ（#4547）

  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a path import through a service put together from two files (#4547) › a part, then the definition by the whole file: the definition's, on its own`（ほかの取り込み方と、中身の無い `service A {}` へ入る形・もう 1 つファイルを挟む形も同じ describe にある）
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a path import through a service put together from two files (#4547) › into a service without content, by import a file whose path import goes through a service put together from two files`（中身の無い `service A {}` が無い `on its own, …` の形と、`import { S }`・`import { S.A }` で取り込む形も同じ describe にある）
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a path import through a service put together from two files (#4547) › the part writes neither: the definition's, not none`
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a path import through a service put together from two files (#4547) › the definition writes neither: not the part's, and a stub's where there is one`
  >
  > ✅ Automated — `packages/core/src/fs/service-stub-texts.test.ts` › `a path import through a service put together from two files (#4547) › shows what the file it goes through shows, whichever two imports are there`

## 手動確認

N/A — 自動テストですべて覆っている
