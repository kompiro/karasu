---
type: feature
---

# AT: 素の id の import は、行の順番に依らずに置かれ、置けなければ知らせる（#4047）

- **日付**: 2026-12-17（行の順番の部分は 2026-12-23）
- **関連 Issue**: [#4047](https://github.com/kompiro/karasu/issues/4047)
- **設計 (ADR)**: [ADR-4047](../adr/4047-bare-id-import-placed-last.md)、[ADR-412](../adr/412-named-import-toplevel-service.md)、[ADR-4048](../adr/4048-same-id-arrival.md)
- **Related TPLs**: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)
- **対象ファイル**: `packages/core/src/fs/bare-id-imports.ts`、`packages/core/src/fs/import-resolver.ts`、`packages/core/src/fs/node-arrival.ts`

> `import { Api }` の `Api` が import 先の `system S` の中にあると、ノードは import 元の `system S` に入る。
> トップレベルの `service` なら、それを求める `system` に入る。どちらも、`import` の行の順番に依らない。
> `system S` がどの行からも届かなければ何も読み込まれない。それを warning で知らせ、直し方を示す。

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

- [ ] AT-3: その行を持つファイルが 2 つの経路で import されても、warning は 1 件で、その行のあるファイルを指す

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is reported once, in the file that has the line`

### AC-2: `system` がどの行から届いても、ノードはそこに入る

- [ ] AT-4: 後の行が `system S` を持ち込むとき、`Api` は `S` に入り、warning は出ない。`S` に別の宣言の `Api` か、別の kind の `Api` があれば、行がどちらの順でも衝突の error になる

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `the node lands where a later line brings the system %s`

- [ ] AT-5: 後の行が `Api` の中のノードだけを path で持ち込んでいても、`Api` のエッジ・境界・facet・ラベルがそろう。中身の無い `Api` のタグ・アノテーション・facet は、後の行が持ち込む中身のある `Api` に付く

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `the node has its %s where later lines bring its parts`
  >
  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `a service without content gives its %s to a later line's`

- [ ] AT-10: `system S` の中の `database` を素の id で名指したとき、entry からの距離が同じ別のファイルの同じ `database` をほかの形の import が持ち込めば、行がどちらの順でも、後者の `label` と `description` が残り、タグは両方が残る。もっと深いファイルの宣言には勝つ

  > ✅ Automated — `packages/core/src/fs/infra-reopen-properties.test.ts` › `gives way to %s at equal distance`
  >
  > ✅ Automated — `packages/core/src/fs/infra-reopen-properties.test.ts` › `wins over a deeper file`

- [ ] AT-6: import 元に `system S` があるとき、その id が `system`・トップレベルの `service`・deploy unit も指すとき、2 つの `system` の一方のノードが入るときは、warning は出ない

  > ✅ Automated — `packages/core/src/fs/import-not-placed.test.ts` › `is not reported where %s`

### AC-3: どの組み合わせでも、行の順番で結果が変わらない

- [ ] AT-7: どのファイルも単独では error が無いとき、`system S` の無いファイルで、import の形を 2 つずつ両方の順で組み合わせても、固定の seed で作った 3 つの import を全部の順で並べても、spec の S7 が「変わらない」と書いているもの（衝突の有無と、衝突が無いときのノードの集合・診断のコードと対象の id）は、S7 の例外を除いて変わらず、何も診断なしに消えない。衝突するときは、先に入った宣言が残る

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `every pair of import forms, into a file without their system (#4047)`
  >
  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `nothing is lost, doubled, or decided by the order, %s`

- [ ] AT-8: トップレベルの定義と、それを求める中身の無い `service` かエッジを、どちらも素の id で名指したとき、3 行をどの順に書いても、定義は `system` に入る

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `the definition goes into the system in every order: %s`

- [ ] AT-9: warning は、メッセージの示す path を最後の行に足せば何かが増えるときにだけ出る

  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `%s with %s: reported exactly where it is missing`
  >
  > ✅ Automated — `packages/core/src/fs/import-arrival.test.ts` › `is reported exactly where it is missing, among generated imports`

## 手動確認

N/A — 自動テストですべて覆っている
