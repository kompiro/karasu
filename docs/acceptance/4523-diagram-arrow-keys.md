---
type: product
---

# AT: 図の中で Tab が止まるのは 1 か所で、矢印キーでボタンの間を動ける（#4523）

- **日付**: 2027-01-01
- **関連 Issue**: [#4523](https://github.com/kompiro/karasu/issues/4523)
- **設計 (ADR)**: [ADR-4523](../adr/4523-one-tab-stop-for-the-diagram.md)
- **Related TPLs**: [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)、[TPL-1716](../test-perspectives/TPL-1716-user-facing-surface-docs-sync.md)
- **対象ファイル**: `packages/app/src/hooks/useArrowKeys.ts`、`packages/app/src/keyboard/control-rows.ts`、`packages/app/src/state/preview-reveal.ts`

> カードのボタンは、1 つずつが Tab で止まる場所だった。service が 8 つの図で 40 か所あり、図を通り過ぎるまでに、すべてを通る必要があった。拡大した図では、見えないボタンにもフォーカスが移った。

## 受け入れ条件

### AC-1: Tab が止まるのは、図全体で 1 か所

- [x] Tab を 1 回押すと図を抜け、Shift+Tab で、さっきいたボタンに戻る

  > ✅ Automated — `packages/e2e/tests/at-4523-diagram-arrow-keys.spec.ts` › `one Tab goes past the diagram, and Shift+Tab comes back to the same button (AC-1)`、`packages/app/src/components/PreviewPane.controls.test.tsx` › `goes past it with one Tab, and comes back to the control left`

- [x] 編集で図が描き直されても、止まる場所は同じボタンに残る。そのカードが消えたら、最初のボタンになる

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `keeps the stop through an edit, and takes the first when its card is gone`、`keeps it on the ⊖ of the second of two systems through an edit`

- [x] ボタンの無い図（Deploy や Org など）では、矢印キーの案内を読み上げない

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `says nothing of arrow keys for a diagram without controls`

### AC-2: 矢印キーで、すべてのボタンに届く

- [x] ← → で同じカードのボタンの間を（⊕ も含めて）、↑ ↓ で前後のカードへ、Home / End で最初と最後のボタンへ移る

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `goes with the arrow keys along a card, its ⊕ included, and between the cards`、`packages/e2e/tests/at-4523-diagram-arrow-keys.spec.ts` › `the arrow keys reach every button, and bring it into a zoomed diagram (AC-2, AC-3)`

- [x] 広げた service の ⊖ は、その枠の中のカードのすぐ前に来る

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `puts the ⊖ of an expanded service just before the cards in its frame`

- [x] Alt などの修飾キーと一緒に押した矢印キーは、ほかの操作のために残す

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `leaves an arrow key with a modifier alone`

### AC-3: フォーカスのあるボタンが見える

- [x] 拡大した図で、画面の外のボタンに移ると、図が動いてそのボタンが見える

  > ✅ Automated — `packages/e2e/tests/at-4523-diagram-arrow-keys.spec.ts` › `the arrow keys reach every button, and bring it into a zoomed diagram (AC-2, AC-3)`

- [x] 拡大した図で ⊕ を押したあとも、⊖ が見えている

  > ✅ Automated — `packages/e2e/tests/at-4523-diagram-arrow-keys.spec.ts` › `⊕ pressed in a zoomed diagram leaves its ⊖ in sight (AC-3)`

- [x] マウスで押したときは、ボタンが端で切れていても図は動かない

  > ✅ Automated — `packages/e2e/tests/at-4523-diagram-arrow-keys.spec.ts` › `a click on a button does not move the diagram (AC-3)`

- [x] 別のウィンドウから戻ってフォーカスが返ったときは、図は動かない。拡大や移動をしたあとの見え方が残る

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `not when the reader comes back from another window`

### AC-4: focus canvas も同じキーで動く

- [x] 絵の中で Tab が止まるのは 1 か所で、矢印キーですべてのカード・線・ボタンに届く。フォーカスのあるものはスクロールして見える

  > ✅ Automated — `packages/e2e/tests/at-4523-diagram-arrow-keys.spec.ts` › `the focus canvas is one Tab stop too, and scrolls to the one in focus (AC-4)`、`packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `is one Tab stop, with the arrow keys between its cards, lines and buttons (#4523)`

- [x] 編集で接続先が両側に出たり、同じ組の線が増えたり、線のラベルや種類が変わったりしても、止まる場所は同じカード・線・ボタンに残る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps its Tab stop on %s through an edit of the edges (#4523)`、`packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `leaves the Tab stop on a line's ⓘ through an edit of its %s (#4523)`

## 手動確認

N/A — 自動テストですべて覆っている
