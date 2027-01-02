---
type: product
---

# AT: database キャンバスで畳んだ group が同じ行に並び、関連が 1 本も失われない（#4539）

- **日付**: 2027-01-01
- **関連 Issue**: [#4539](https://github.com/kompiro/karasu/issues/4539)（親: [#2728](https://github.com/kompiro/karasu/issues/2728)）
- **Related TPLs**: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-1886](../test-perspectives/TPL-1886-rekey-transform-preserves-per-element-decoration.md)、[TPL-1223](../test-perspectives/TPL-1223-scoped-glance-drill-down.md)
- **対象ファイル**: `packages/core/src/renderer/folded-relations.ts`、`packages/core/src/renderer/group-collapse.ts`、`packages/core/src/renderer/layout-grouping.ts`、`packages/core/src/renderer/canvas-controls.ts`、`packages/app/src/utils/edge-detail.ts`、`packages/app/src/components/EdgeDetailPanel.tsx`

> 畳んだカードは 1 枚ずつ別の行に置かれ、group の多い database をすべて畳むと縦 1 列の長い図になった。まとめた線は、何本の関連を表すのかも、確認済みでない関連が混ざっていることも示さなかった。

## 受け入れ条件

### AC-1: 畳んだカードが同じ行に並ぶ

- [x] すべて畳むと、複数のカードが同じ行に並び、どのテーブルもカードか畳んだ group のどちらか 1 か所に数えられる

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `puts folded cards side by side, and tells each table once (AC-1)`、`packages/e2e/tests/at-4539-folded-database-groups.spec.ts` › `folded cards stand side by side (AC-1)`

- [x] 一部だけ開くと、開いた枠の下に、畳んだカードと group に属さないテーブルが並ぶ

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `stands the folded cards below an open group, among the tables of no group (AC-1)`

- [x] 枠の外にあるカード 2 枚が同じ行にあるとき、間の線は、途中のカードを通り抜けずに迂回する（group で分けた図のどれでも）

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `takes a line of a row round the card between its ends, with one group open`、`takes a line of a row round the card between its ends too, outside every frame`

### AC-2: 関連の数が合う

- [x] まとめた線の内訳、group の中だけの関連、まとめなかった線の本数を足すと、畳む前の線の数になる（group のどの組み合わせを畳んでも）

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `accounts for every relation with the groups %i folded (AC-2)`

### AC-3: まとめた線から、全部の関連を読める

- [x] 線は本数を示し、関連が 1 本でラベルがあればそのラベルを示す

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `labels a line with its count, or with the label of the only relation (AC-3)`

- [x] 線かラベルを押すと、まとめた関連がラベルと印つきで全部出る

  > ✅ Automated — `packages/app/src/components/PreviewPane.folded.test.tsx` › `lists its relations in full when its %s is pressed (AC-3)`、`packages/e2e/tests/at-4539-folded-database-groups.spec.ts` › `a line lists its relations, from its label and from the line (AC-3)`

- [x] 線のラベルは名前の付いたボタンで、矢印キーではカードの後に来る。Enter か Space で同じ一覧が出て、閉じるとラベルに戻る。集約エッジのラベルも同じ。書き出したファイルではボタンにならない

  > ✅ Automated — `packages/app/src/components/PreviewPane.folded.test.tsx` › `has a named button for its label: %s`、`comes after the cards for the arrow keys`、`lists its relations with the key %j, and gives focus back`、`gives focus to the label that stands for the one pressed after a redraw`、`an aggregated edge has the same button for its label`、`packages/e2e/tests/at-4539-folded-database-groups.spec.ts` › `the keyboard reaches the label of a line, and lists its relations (AC-3)`

### AC-4: 確認済みの色になるのは、全部が確認済みのときだけ

- [x] 確認済みと投影、`[inferred]` と投影が混ざった線は投影の色に、確認済みと `[inferred]` が混ざった線は `[inferred]` の色になる

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `draws a line as its least confirmed relation, and as confirmed only when all are (AC-4)`

- [x] `edge#<id>` と、自分で付けたタグの規則は、まとめた線に当たらない

  > ✅ Automated — `packages/core/src/renderer/folded-database-canvas.test.ts` › `takes no rule about one relation, whatever their order`

### AC-5: 全部を畳んだ状態からも開ける

- [x] カードを押すとその group だけが開き、「すべて展開」で全部が開く。キーボードでも開ける

  > ✅ Automated — `packages/e2e/tests/at-4539-folded-database-groups.spec.ts` › `with every group folded, a card opens its group and Expand all opens the rest (AC-5)`、`packages/app/src/components/PreviewPane.folded.test.tsx` › `opens with Enter, and leaves the reader on the ⊖ of the group`

## 手動確認

N/A — 自動テストですべて覆っている
