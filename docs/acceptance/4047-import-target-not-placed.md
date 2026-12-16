---
type: feature
---

# AT: 何も読み込まない素の id の import を知らせる（#4047）

- **日付**: 2026-12-17
- **関連 Issue**: [#4047](https://github.com/kompiro/karasu/issues/4047)（この AT は、診断の部分だけを扱う。行の順序で置き場所が変わることは扱わない）
- **関連 ADR**: [ADR-412](../adr/412-named-import-toplevel-service.md)、[ADR-4048](../adr/4048-same-id-arrival.md)
- **Related TPLs**: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)
- **対象ファイル**: `packages/core/src/fs/import-resolver.ts`、`packages/core/src/fs/node-arrival.ts`

> `import { Api }` の `Api` が import 先の `system S` の中にあると、ノードは import 元の `system S` に入る。
> `system S` が無ければ何も読み込まれない。それを warning で知らせ、直し方を示す。

## 受け入れ条件

### AC-1: 何も読み込まれなければ、その行のエントリに warning が出る

- [ ] AT-1: import 元に `system S` が無いとき、`import { Api }` の `Api` の位置に `import-target-not-placed` が出る。error ではないので、図は今までどおり描ける

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is a warning on the entry, and the model still draws`

- [ ] AT-2: メッセージの示す `{ S.Api }` に書き換えると、`Api` が `system S` ごと入り、warning は消える。`system` の id に引用符が要るときは path で書けないので、代わりにファイル全体の import か `system` の宣言を勧める

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `goes away with the entry the message gives`
  >
  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `gives no entry where the system's id needs quotes`
  >
  > ✅ Automated — `packages/i18n/src/render-diagnostic.test.ts` › `names another way in %s where no entry can be written`

- [ ] AT-3: あとの行が `system S` を持ち込んでも、名指した `Api` がそこに無い（別の宣言か、一部だけの）ときは warning が出る

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is reported where a later line brings the system %s`

  あとの行が子をすべて持ち込んでも、エッジ・境界・facet・タグ・アノテーション・ラベルなどが欠けていれば warning が出る

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is reported where later lines bring its parts without its %s`
  >
  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is reported where a service without content has a %s of its own`
  >
  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is reported where a place has every part but not the %s`

- [ ] AT-4: その行を持つファイルが 2 つの経路で import されても、warning は 1 件で、その行のあるファイルを指す

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is reported once, in the file that has the line`

### AC-2: 読み込まれていれば、warning は出ない

- [ ] AT-5: import 元に `system S` があるとき、あとの行が同じ `Api` を持ち込むとき、その id が `system`・トップレベルの `service`・deploy unit も指すとき、2 つの `system` の一方のノードが入るとき、そのノードかその中のノードの衝突が error になるときは出ない

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is not reported where %s`

- [ ] AT-6: `system S` の無いファイルで、素の id の import とほかの import の形をどちらの順に組み合わせても、メッセージの示す path を最後の行に足せば何かが増えるときにだけ出る。固定の seed で作った import の組でも同じである

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `%s with %s: reported exactly where it is missing`
  >
  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `is reported exactly where it is missing, among generated imports`

## 手動確認

N/A — 自動テストですべて覆っている
