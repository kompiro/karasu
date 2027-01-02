---
type: product
---

# AT: 線の多い database のキャンバスが、畳んで開く（#4540）

- **日付**: 2027-01-01
- **関連 Issue**: [#4540](https://github.com/kompiro/karasu/issues/4540)（親: [#2728](https://github.com/kompiro/karasu/issues/2728)）
- **Related TPLs**: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-1886](../test-perspectives/TPL-1886-rekey-transform-preserves-per-element-decoration.md)、[TPL-1983](../test-perspectives/TPL-1983-view-state-gate-parity-across-surfaces.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)
- **対象ファイル**: `packages/core/src/compile/database-folds.ts`、`packages/core/src/compile/compile-diff.ts`、`packages/core/src/view/entity-relations.ts`、`packages/app/src/hooks/useDatabaseFolds.ts`、`packages/app/src/hooks/useFolds.ts`、`packages/app/src/hooks/useUnfoldHighlighted.ts`

> 線の多い database を開くと、全部の table と線が 1 枚に描かれ、どの線がどこへ行くのかを目で追えなかった。畳むには、分け方を選んでから「すべて畳む」を押す必要があった。

## 受け入れ条件

### AC-1: 線の多い database は、畳んで開く

- [x] 線が 60 本なら全部の table を描いて、61 本なら畳んで開く

  > ✅ Automated — `packages/core/src/compile/database-folds.test.ts` › `opens with every table at 60 lines, and folded at 61`、`packages/app/src/hooks/useDatabaseFolds.test.tsx` › `opens with every table at 60 lines, and folded at 61`

- [x] boundary が 4 つなら boundary、3 つ以下ならドメインで畳む。それで 2 つ以上の group に分かれなければもう一方で畳み、どちらでも分かれなければ畳まずに全部の table を描く。「グループ化」に、使っている分け方が出る

  > ✅ Automated — `packages/core/src/compile/database-folds.test.ts` › `folds by $axis with $boundaries boundaries and $domains domains`、`packages/e2e/tests/at-4540-open-dense-database-folded.spec.ts` › `opens folded, says by what, and keeps an opened group over Back (AC-1, AC-2)`

- [x] 2 つのドメインに対応する table は、カードのまま残る

  > ✅ Automated — `packages/core/src/compile/database-folds.test.ts` › `keeps a table of two domains as a card, and names a folded domain by its label`

### AC-2: 読み手が選んだ状態が残る

- [x] group を 1 つ開き、別の階層へ移って戻っても、開いたままになる

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `keeps an opened group while the reader goes to another level and back`、`packages/e2e/tests/at-4540-open-dense-database-folded.spec.ts` › `opens folded, says by what, and keeps an opened group over Back (AC-1, AC-2)`

- [x] root で boundary を選んでから 60 本以下の database に入ると、枠を描き、畳まない。database で選んだ分け方は、ほかの階層に持ち出されない

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `frames the boundaries chosen at the root, folding nothing, at 60 lines`、`keeps the axis chosen here to this canvas`

- [x] 編集で 60 本を超えても、開いているキャンバスは畳まれない

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `does not fold what is on screen when an edit adds the 61st line`

- [x] 図が入れ替わる前の画面で group を押しても、次の分け方、階層、ファイルの状態は変わらない

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `takes no press on a group while another axis is not drawn yet`、`takes no press on the picture of the file before`、`takes no press on its groups while another level is not drawn yet`

### AC-3: 畳まれた table へ移ると、その group だけが開く

- [x] Outline、共有リンク、文書の中の id から移ると、その table の group だけが開く

  > ✅ Automated — `packages/e2e/tests/at-4540-open-dense-database-folded.spec.ts` › `the Outline opens the group of its table, each time (AC-3)`、`a shared link opens the group of its table (AC-3)`、`an id in a document opens the group of its table alone (AC-3)`

- [x] ハイライトの指定で、その table の group だけが開く。ghost のクリックと VS Code のカーソルも、この指定を通る（table の ghost は、今はどの図にも描かれない）

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `opens its group alone, named by the path %s`、`opens the group on a canvas that is reached with the highlight`

- [x] 開いた group を読み手が畳み直せる

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `ends the highlight when the reader folds the group again`

- [x] External の折り畳みに隠れた table も出る。開くのは、その table を隠している折り畳みだけで、ほかは畳んだまま残る

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `opens the folded category of an external table too`、`opens the folded category for a link of a document, which also lights the table`、`opens one group of two, and leaves a category that does not hold the table`

- [x] パースエラーの間に移っても前の図は消えず、エラーが無くなると group が開く

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `waits for a picture without errors`

### AC-4: 比較モードで、変更が隠れない

- [x] 変更のある table か、中だけの関連の変更を含む group が最初から開いていて、読み手が閉じられる

  > ✅ Automated — `packages/core/src/compile/database-folds.test.ts` › `opens the group of a changed table`、`opens the group that a removed table was in`、`opens the team of a changed table, where the reader takes that axis`、`opens a group with a changed relation inside it, and lets the reader fold it`、`packages/app/src/hooks/useDatabaseFolds.test.tsx` › `opens the group with the change, and is decided again on the way in and out`

- [x] 比較に入るたびに判定し直す。同じ場所に別の内容を貼り付けて比べ直したときも同じ。比較の左右を入れ替えても、読み手が選んだ分け方は残る

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `decides again when the same path is compared with once more`、`keeps what the reader did when the sides are swapped`

### AC-5: 書き出したファイルに、全部の table がある

- [x] 「Export SVG」のファイルは「すべて展開」の後に書き出したものと一致し、操作用のボタンが無く、画面は畳んだまま残る

  > ✅ Automated — `packages/e2e/tests/at-4540-open-dense-database-folded.spec.ts` › `Export SVG writes every table, and leaves the screen folded (AC-5)`、`packages/core/src/compile/database-folds.test.ts` › `is what “Expand all” draws, and adds no finding to the screen`

- [x] 読み手が畳んだ 60 本以下の database でも、全部の table を書く

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `has every table of a small database that the reader folded`

- [x] 隠れた table の `.krs.style` だけの変更と、比較の変更前の側だけの変更も、ファイルに入る

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `has an edit that only a hidden table shows`、`exports an edit of the other side that only a hidden table shows`

- [x] パースエラーで前の図が残っている間は、その図を全部開いて書く

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `is the picture on screen while the source has errors`

- [x] system のビューで畳んだ team は、畳んだまま出る

  > ✅ Automated — `packages/app/src/hooks/useDatabaseFolds.test.tsx` › `keeps a team folded at the root as it is on screen`

- [x] 複数のビューをまとめた書き出しと、CLI の出力は、全部の table を含む

  > ✅ Automated — `packages/core/src/compile/database-folds.test.ts` › `writes every table to the files of several views`、`draws every table when it is not asked to fold, as the CLI does`

### AC-6: 図のほかの結果は変わらない

- [x] `karasu coverage` が報告する、記録した関連と entity の関連の突き合わせは、この変更の前と同じである

  > ✅ Automated — `packages/core/src/view/coverage-extract.test.ts` › `reports a recorded relation the logical model lacks, separately from the reverse (TC-C1, TPL-999)`、`reads a recorded relation written as a whole path, as the canvas does (#4038)`（この変更でテストは変えていない）

## 手動確認

N/A — 自動テストですべて覆っている
