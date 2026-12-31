---
type: product
---

# AT: 図の上の面は 1 つずつ閉じ、focus canvas のカードの詳細はその上に開く（#3932）

- **日付**: 2026-12-30
- **関連 Issue**: [#3932](https://github.com/kompiro/karasu/issues/3932)
- **設計 (ADR)**: [ADR-3932](../adr/3932-preview-layers-and-edge-details.md)
- **Related TPLs**: [TPL-1468](../test-perspectives/TPL-1468-overlay-z-index-scale.md)、[TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)
- **対象ファイル**: `.claude/rules/app-layers.md`（面の重なりと閉じ方の表）、`packages/app/src/hooks/usePaneEscape.ts`、`packages/app/src/hooks/useDetailPanel.ts`、`packages/app/src/components/focus-canvas/info-button.ts`、`packages/app/src/components/file-tree/use-dismiss-menu.ts`

> メニューを Esc で閉じると、下の focus canvas も一緒に閉じていた。Esc はいちばん上の面を 1 つだけ閉じる。あわせて、focus canvas のカードの ⓘ から、canvas を残したまま、そのノードの詳細を読めるようにする。

## 受け入れ条件

### AC-1: 上の面を Esc で閉じても、focus canvas は残る

- [x] ツールバーのメニューを focus canvas の上で開いて Esc を押すと、メニューだけが閉じる。次の Esc で canvas が閉じる

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `Esc in a toolbar menu closes the menu and leaves the focus canvas (AC-1)`

- [x] 押したままの Esc と、上の面が使った Esc では、プレビューの面は閉じない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `a card's details over the focus canvas › opens them on a click without moving focus, and one Esc closes them only`

### AC-2: カードの ⓘ から開いた詳細パネルは canvas の手前に出て、先に閉じる

- [x] パネルがいちばん手前に描かれ、1 回目の Esc でパネル、2 回目で canvas が閉じる

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `the panel is in front of the canvas, and Esc closes one at a time (AC-2)`

- [x] 絵の下のほうのカードから開いてもパネルはプレビューの中に収まり、canvas のスクロールと大きさは変わらない

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `details low on the canvas stay in the pane, and the canvas stays where it was (AC-2)`

- [x] プレビューが低いときは、パネルの中をスクロールして全部を読め、Tab で移った先は見出しに隠れない。パネルを開いたあとにプレビューが狭くなっても、パネルは見えている

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `details stay readable in a low pane and in one that gets narrower (AC-2)`

- [x] 左右の両方に描かれたノードでは、押したほうのカードの横に開く

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `the details open beside the copy that was pressed (AC-2)`

### AC-3: パネルが出ているあいだ、canvas のクリックはパネルだけを閉じる

- [x] カード、線、背景のどれをクリックしても、パネルだけが閉じ、canvas は同じノードのまま残る。その次のクリックは普段どおり働く

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `a click on a card, a line or the backdrop closes only the panel (AC-3)`

- [x] 絵のドラッグではパネルは閉じない

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `a drag of the drawing leaves the panel open (AC-3)`

### AC-4: 見出しの帯とプレビューの外は、1 回目の押下でそのまま働く

- [x] `← 戻る` と `✕ 閉じる` は 1 回で働いてパネルも閉じる。`＋ 拡大` ではパネルが残る

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `the canvas's bar acts at the first press (AC-4)`

- [x] エディタをクリックしても、パネルと canvas は残る。そのあいだの Esc はエディタのもので、次に ⓘ を押すと Esc はパネルに効く

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `a click in the editor leaves the panel open (AC-4)`

### AC-5: ファイルツリーのメニューは自分の Esc を使い、外を押すと閉じる

- [x] メニューを Esc で閉じても canvas は残る。canvas をクリックしてもメニューは閉じる。線を右クリックしたとき、メニューは 2 つ並ばない。メニューの上に開いたコマンドパレット、ツールバーのメニュー、tooltip は、Esc で先に閉じる

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `the file tree's menu takes its own Esc, and goes away on a press elsewhere (AC-5)`

### AC-6: ⓘ はキーボードと touch でも使え、focus の戻り先がある

- [x] Tab はカードの次に ⓘ で止まる。Enter / Space でパネルに focus が移り、Esc で ⓘ に戻る。パネルの `⇄ 関係` でそのノードの canvas へ移り、`← 戻る` で戻れる。すでにそのノードの canvas なら `⇄ 関係` は出ない

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `the keyboard opens the details from the ⓘ and comes back to it (AC-6)`

- [x] 双方向につながるノードは左右の両方に描かれる。戻り先は押したほうの ⓘ である

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `a card's details over the focus canvas › tells the two copies of a neighbour in both columns apart`

- [x] クリックで開いて `×` で閉じると、focus は canvas に残る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `a card's details over the focus canvas › opened with the pointer, puts focus on the canvas where Esc and × need it`

- [x] パネルを開いているあいだの編集で ⓘ が描き直されても、新しい ⓘ に戻る。ノードごと無くなったら canvas に戻る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `a card's details over the focus canvas › gives focus back to the ⓘ that an edit has redrawn, which then keeps it`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `a card's details over the focus canvas › gives focus to the canvas when an edit took the node away`

- [x] パネルから別の表示へ移って canvas も閉じたときは、focus が Outline の行かタブに移る

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `a panel that leads to another view keeps a place for focus (AC-6)`

- [x] touch では ⓘ の tap で開く

  > ✅ Automated — `packages/e2e/tests/at-3932-preview-layers.spec.ts` › `a tap on the ⓘ opens the details (AC-6)`

### AC-7: 開く詳細の無いカードには何も足さない

- [x] 詳細の情報の無いカードと、compare で削除されたカードの ⓘ は、押せず、Tab でも止まらない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `a card's details over the focus canvas › has no control where the card has no details`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.details.test.tsx` › `has no control on a card that a compare draws as removed`

## 手動確認

N/A — 自動テストですべて覆っている
