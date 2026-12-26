---
type: product
---

# AT-1062: CRUD matrix view (usecase × resource)

- **日付**: 2026-05-02
- **関連 Issue**: [#1062](https://github.com/kompiro/karasu/issues/1062)
- **対象ファイル**:
  - `packages/core/src/view/crud-matrix-extract.ts`
  - `packages/core/src/view/crud-matrix-extract.test.ts`
  - `packages/core/src/view/crud-matrix-format.ts`
  - `packages/core/src/view/crud-matrix-format.test.ts`
  - `packages/core/src/renderer/matrix-svg.ts`
  - `packages/core/src/renderer/matrix-svg.test.ts`
  - `packages/cli/src/matrix.ts`
  - `packages/cli/src/matrix.test.ts`
  - `packages/cli/src/render.ts` (`--include-matrix`)
  - `packages/app/src/components/CrudMatrixPanel.tsx`
  - `packages/app/src/components/CrudMatrixPanel.test.tsx`
  - `packages/app/src/components/DiagramTabBar.tsx` (Matrix tab)
  - `packages/app/src/components/PreviewColumn.tsx` (matrix view branch)
  - `packages/app/src/state/app-reducer.ts` (`ActiveView` += `"matrix"`)
  - `packages/app/src/state/preview-context.tsx` (`SystemViewData.systems`)
  - `packages/app/src/components/AppShell.tsx` (passes `resolvedSystems`)
  - `examples/en/feature-samples/crud-matrix.krs`
  - `examples/ja/getting-started/index.krs`, `examples/en/getting-started/index.krs`
  - `packages/core/src/builtins/examples.ts`
- **関連 ADR**: [ADR-1062](../adr/1062-crud-matrix-view.md)（本機能の決定）, [ADR-1046](../adr/1046-resource-crud-operations.md)（`operations` 構文）, [ADR-1061](../adr/1061-resource-rw-edges.md)（read/write edge 差別化）

## 受け入れ条件

- [x] AT-A: `extractCrudMatrix` が usecase × resource の関係から rows / columns / cells / rowTotals / columnTotals を生成し、行頭文字連結（`CR`, `CRU`, ...）形式の文字列を `formatCell` で得られる
  > ✅ Automated — `packages/core/src/view/crud-matrix-extract.test.ts` › `collects rows, columns, and cells with CRUD verbs`

- [x] AT-B: 装飾無しの unrecognized verb は cell に `?` suffix（`R?` 等）として現れ、`unknownVerbs` に raw 文字列が保持される
  > ✅ Automated — `crud-matrix-extract.test.ts` の `R?` / `unknownVerbs` 検証

- [x] AT-C: `operations` 未宣言の cell は `?` 単独表示（`declared: false`）になる
  > ✅ Automated — 同上テスト

- [x] AT-D: `--service` / `--infra` / `--writes-only` フィルタが行・列を正しく絞り込む
  > ✅ Automated — `crud-matrix-extract.test.ts` の filters by service / infra / writes-only

- [x] AT-E: 行末・列末の Σ集計セル（`ΣC ΣR ΣU ΣD`）が verb 別に正しくカウントされる
  > ✅ Automated — `crud-matrix-extract.test.ts` › `computes row and column totals`

- [x] AT-F: default は show-empty（`omitEmpty: false`）。`omitEmpty: true` で全セル空の行・列が drop され、`omitted.rows` / `omitted.columns` がカウントされる
  > ✅ Automated — `crud-matrix-extract.test.ts` › `default keeps empty rows/columns; --omit-empty drops them`

- [x] AT-G: `formatMatrixAsMarkdown` / `formatMatrixAsCsv` がヘッダー・rows・Σ集計・unknown_verbs 列／脚注を出力する
  > ✅ Automated — `crud-matrix-format.test.ts`

- [x] AT-H: `renderMatrixAsSvg` が SVG 文字列を生成し、cell ラベル / Σ ヘッダー / unknown verb 脚注を含む
  > ✅ Automated — `matrix-svg.test.ts`

- [x] AT-I: `karasu matrix` CLI が `--format md|csv|svg` で適切な出力を吐き、`--service` / `--no-totals` / 不正な `--format` を正しく処理する
  > ✅ Automated — `packages/cli/src/matrix.test.ts`

- [x] AT-J: `CrudMatrixPanel` が systems から HTML テーブルを描画し、service / infra dropdown フィルタが行・列を絞り込む
  > ✅ Automated — `packages/app/src/components/CrudMatrixPanel.test.tsx`
  > ✅ Automated — `packages/e2e/tests/at-1062-crud-matrix-view.spec.ts` › `the CRUD tab lists usecase rows × resource columns with C/R/U/D cells and Σ totals (AT-J)` / `the Service filter narrows rows and the Infra filter narrows columns (AT-J)`（editor → parser → CRUD タブまでの経路）

- [x] AT-J2: app の `DiagramTabBar` に Matrix タブが出て、選択すると `CrudMatrixPanel` が描画される（preview-toolbar は隠れる）
  > ✅ Automated — `packages/app/src/components/PreviewColumn.test.tsx` › `matrix tab`

- [ ] AT-L（manual）: `karasu matrix examples/en/feature-samples/crud-matrix.krs --format=svg -o /tmp/m.svg` を生成しブラウザで開き、grid layout が読めること、`R?`（`SearchOrders`）と単独 `?`（`ReplayOrderEvents`）が正しく描かれていること、unknown verb 脚注が表示されることを確認する
  > 🧑 Manual — SVG をブラウザで目視確認

- [x] AT-M: `karasu render examples/ja/getting-started/index.krs --include-matrix --output /tmp/out.svg` を実行し、`/tmp/out.svg` と `/tmp/out.matrix.svg` が同じディレクトリに出力されることを確認する
  > ✅ Automated — `packages/cli/src/render.e2e.test.ts` › `--include-matrix writes the SVG and a sibling .matrix.svg`（同じ getting-started example を使用。warning 経路も `--include-matrix without --output warns and skips the sidecar` / `--include-matrix with --format drawio warns and writes the drawio output only` で fence）

- [x] AT-N: `--omit-empty` を付けたときに全セル空の行・列（resource 参照を持たない usecase の行 / どの usecase からも参照されない resource の列）が消え、付けないとき（default）は残ることを比較する
  > ✅ Automated — `packages/cli/src/matrix.test.ts` › `--omit-empty drops empty rows/columns; the default keeps them`（`--writes-only` / `--external` / `--no-external` の CLI 配線も `--writes-only drops read-only rows and keeps writing usecases` / `--external / --no-external filter [external] resource columns` で fence）

- [x] AT-O: 別々の domain・service・system にある同じ id の usecase が、それぞれ 1 行になり、自分の `label` と `operations` だけを持つ（[#4300](https://github.com/kompiro/karasu/issues/4300)）
  > ✅ Automated — `packages/core/src/view/crud-matrix-extract.test.ts` › `keeps a row per usecase across %s`
  > ✅ Automated — `packages/cli/src/matrix.test.ts` › `gives usecases that share an id in two domains a row each in %s (#4300)`
  > ✅ Automated — `packages/app/src/components/CrudMatrixPanel.test.tsx` › `gives usecases that share an id in two domains a row each (#4300)`

  ```krs
  system Shop {
    service Shop1 {
      domain Orders { usecase Create { label "Create order" resource DB.OrdersT { operations create } } }
      domain Users { usecase Create { label "Create user" resource DB.UsersT { operations create } } }
    }
    database DB { table OrdersT table UsersT }
  }
  ```

- [x] AT-P: md / csv / svg とアプリの表で、usecase の左に `service` と `domain` の列がこの順に並び、それぞれの `label`（無ければ id）が出る。`label` が同じ usecase を、属する service か domain の `label` が違えば見分けられる。合計の行の `ΣC`〜`ΣD` は usecase の列に出て、`service` と `domain` は空になる（[#4300](https://github.com/kompiro/karasu/issues/4300)）
  > ✅ Automated — `packages/core/src/view/crud-matrix-format.test.ts` › `tells two usecases of one label apart by their service and domain (#4300)` / `names the service and the domain, and gives every line as many fields as the header has (#4300)`
  > ✅ Automated — `packages/core/src/renderer/matrix-svg.test.ts` › `draws the service and the domain left of the usecase, each wide enough for its label (#4300)`
  > ✅ Automated — `packages/app/src/components/CrudMatrixPanel.test.tsx` › `shows the labels of the service and the domain, and as many cells in every row as in the header (#4300)`

- [x] AT-Q: 行は service、domain、usecase の順に `label`（無ければ id）で並び、1 つの domain の行は続けて出る。`label` が同じ domain が 2 つあっても、それぞれの行は混ざらない（[#4300](https://github.com/kompiro/karasu/issues/4300)）
  > ✅ Automated — `packages/core/src/view/crud-matrix-extract.test.ts` › `sorts by service, then domain, then usecase` / `sorts by the labels, not the ids` / `keeps the rows of each together where %s share a label`

## 補足

verb 装飾構文（`<verb>:<crud>` の 1:N マッピング、例 `replace:create,delete`）は本 PR のスコープ外。装飾無しの unrecognized verb は cell に `?` suffix として現れる。装飾構文が landed 後は `?` suffix が自然に減る — design doc の「未起票の follow-up」セクション参照。

App panel は `DiagramTabBar` の 4 つ目のタブとして組み込まれており、System / Deploy / Org と並んで Matrix を選択できる。Matrix モード時は preview-toolbar（Icon Mode / All Layers 等）は描画されない（適用対象でないため）。state 永続化（タブ復帰時に最後の Matrix フィルタを覚える）は別 Issue で扱う。

旧 AT-K（`--format=md` の出力を terminal で目視する項目）は削除した（[#2387](https://github.com/kompiro/karasu/issues/2387)）。verb 文字列と Σ 集計セルの描画は `packages/core/src/view/crud-matrix-format.test.ts` › `renders a header, rows, totals, and unknown-verbs footnote` と `packages/cli/src/matrix.test.ts` › `writes markdown to stdout by default` が判定しており、目で読み直しても新しい情報は出ない。欠番の letter は既存の参照を保つためそのままにしている。
