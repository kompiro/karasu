---
type: product
---

# AT: focus canvas（edge ラベルの段階的開示の段 3）（#3031）

- **日付**: 2026-10-04
- **関連 Issue**: [#3031](https://github.com/kompiro/karasu/issues/3031)（slice B）（親: [#3022](https://github.com/kompiro/karasu/issues/3022)）、[#3059](https://github.com/kompiro/karasu/issues/3059)（AC-7）、[#3181](https://github.com/kompiro/karasu/issues/3181)（AC-8）
- **Related TPLs**: [TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)（押せる要素は描いた線と文字の形ではなく、押せる領域を持つ）, [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)（canvas が省略・保留したラベルの全文に、pointer が届く経路で辿り着ける）, [TPL-2048](../test-perspectives/TPL-2048-label-placement-measured-and-byte-stable.md)（衝突は数値で数える）, [TPL-1468](../test-perspectives/TPL-1468-overlay-z-index-scale.md)（overlay の重なり順は `--z-*` スケールから）, [TPL-1537](../test-perspectives/TPL-1537-react-passive-event-preventdefault-noop.md)（wheel は native の non-passive なリスナーで受ける）
- **関連 ADR**: [ADR-3059](../adr/3059-focus-canvas-drill-down.md)
- **対象ファイル**:
  - `packages/app/src/components/focus-canvas/build.ts`（focus canvas の組み立て。純粋関数）
  - `packages/app/src/components/focus-canvas/drill-button.ts`（card の下の階層を開くボタン）
  - `packages/app/src/components/focus-canvas/FocusCanvas.tsx`（overlay）
  - `packages/app/src/components/focus-canvas/scale.ts`・`use-canvas-scale.ts`（絵を表示する倍率）
  - `packages/app/src/components/focus-canvas/node-focus.ts`（card hover の dim と `Relations`）
  - `packages/app/src/components/PreviewPane.tsx`（edge クリックと overlay の配線）

> 密な canvas では、edge のラベルは省略され、重なるものは描かれない（slice A）。edge をクリックするか、card に hover して出る `⇄ Relations` を押すと、canvas の上にもう 1 枚の canvas が開き、対象の card と edge だけをラベル全文で描く。

## 受け入れ条件

### AC-1: edge をクリックすると、その組の edge が全文で開く

- [x] edge のクリックで、両端の card と、その 2 つの間の edge 全部（逆向きも）が 1 本 1 行で開く。ラベルは canvas の上限文字数にかかわらず全文

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › opens on an edge click, with its two cards and every edge between them

  > ✅ Automated — `packages/e2e/tests/at-3031-focus-canvas.spec.ts` › AT-3031 focus canvas › an edge click shows the label the canvas left off, in full

- [x] クリックした向きが先頭の行になる

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › buildFocusCanvas on the dense canvas › puts the clicked direction on the first lane

- [x] pan の終わりでは開かない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › does not open at the end of a pan

- [x] 詳細パネルを開く集約 edge は、今までどおりパネルを開く

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › leaves an aggregated edge to its detail panel

### AC-2: card の hover と `Relations` で、node と接続先が開く

- [x] card に hover すると、その node に繋がらない edge が薄くなり、edge の本数を示す `⇄ Relations N` が出る。図から離れると消える

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › dims the edges a hovered card does not touch, and shows how many it has

  > ✅ Automated — `packages/e2e/tests/at-3031-focus-canvas.spec.ts` › AT-3031 focus canvas › hovering a card dims its unrelated edges; Relations lists every edge it has

- [x] `Relations` を押すと、その node に出入りする edge が 1 本 1 行で開く。入る側と出る側の本数が見出しに出る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › opens a node from the Relations pill, one lane per edge

- [x] 依存する側と依存される側を分けて並べる

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › buildFocusCanvas on the dense canvas › separates dependents from dependencies

- [x] 並べ方は preview の幅で変わらない。狭い preview では同じ絵を 0.75 倍まで縮め、残りはスクロールする。開いたときは対象の node が見えている

  > ✅ Automated — `packages/e2e/tests/at-3031-focus-canvas.spec.ts` › AT-3031 focus canvas › a narrow preview keeps the same picture and scrolls, opening on the node

### AC-3: 何も重ならない

- [x] 41 本のラベル付き edge を持つ密な canvas で、全 node を、全 27 組を edge の focus canvas で開き、ラベル↔card、ラベル↔ラベル、線↔ラベル、線↔card の衝突が 0 件

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › buildFocusCanvas on the dense canvas › draws every node with nothing colliding

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › buildFocusCanvas on the dense canvas › draws every pair with nothing colliding, both directions on lanes of their own

### AC-4: 辿れて、閉じられる

- [x] focus canvas の中の card でその node へ、node の canvas の行でその組へ移り、`← Back` で戻る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › walks the graph: a card moves to that node, a lane to that pair, Back returns

- [x] node の canvas の行は、線の上だけでなく、線に沿った帯とラベルの領域のどこを押しても（単語と単語のあいだ、折り返した 2 行のあいだでも）その組へ移る（[#3180](https://github.com/kompiro/karasu/issues/3180)。それまでは線の 1.5px と文字の形の上しか押せなかった）

  > ✅ Automated — `packages/e2e/tests/at-3031-focus-canvas.spec.ts` › AT-3031 focus canvas › a lane takes a press between the lines of its label (#3180)

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › lane hit areas (#3180) › gives every lane that acts a band along its line and an area over its whole label

- [x] canvas と同じく、ドラッグで表示範囲を動かせる。ボタンを離せばそこで止まり、動かしたドラッグは離した位置の card や行のクリックにならない。ラベルや card の文字の上で押したときは動かさず、文字を選択できる（選択を終えても別のノードや組へは移らない）。描画の外で離したドラッグの後も、次のクリックは 1 回で効く

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › moves the view on a drag, and a drag that ends on a card does not open it

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › takes a press on a card's text after a drag that ended outside the drawing

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › leaves a press on a label to text selection, and does not navigate after one

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › leaves a press on a card's text to text selection too

  > ✅ Automated — `packages/e2e/tests/at-3031-focus-canvas.spec.ts` › AT-3031 focus canvas › a narrow preview keeps the same picture and scrolls, opening on the node

- [x] `✕ Close`・Esc・背景のクリックで閉じる

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › closes from Close, Esc and the backdrop

- [x] focus canvas の上のクリックは、下の図の drill-down や詳細パネルを起動しない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › keeps a press on the canvas from reaching the diagram under it

- [x] source を編集すると開いたまま追従し、対象が無くなったら閉じる

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the focus canvas in the preview › follows the diagram, and closes when an edit removes what it shows

### AC-5: どの edge にも届く（TPL-3022）

- [x] 線をクリックできる点が無い edge も、端の node の `Relations` から全文に届く

  > ✅ Automated — `packages/e2e/tests/at-3031-focus-canvas.spec.ts` › AT-3031 focus canvas › every edge is reachable: by its own line, or from either end's Relations (TPL-3022)

### AC-6: マウスを使わずに開いて辿れる（#3057）

- [x] touch: ノードの詳細パネルに `⇄ Relations N` があり、押すとそのノードの focus canvas が開く。`N` は開いたときの行数と一致し、edge の無いノードでは出ない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › keyboard and touch routes into the focus canvas (#3057) › offers Relations in the node detail panel, which a tap opens

  > ✅ Automated — `packages/e2e/tests/at-3057-focus-canvas-keyboard-touch.spec.ts` › AT-3057 focus canvas from touch › a tap on ⓘ, then on Relations in the panel, opens the node's canvas

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › keyboard and touch routes into the focus canvas (#3057) › shows no Relations button for a node with no edges

- [x] キーボード: パレット専用のコマンド「Show Relations of Highlighted Node」が、ハイライトされたノードの focus canvas を開く。ハイライトが無い、またはそのノードが表示中の階層に無いときは何もしない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › keyboard and touch routes into the focus canvas (#3057) › registers a palette-only command that opens the highlighted node

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › keyboard and touch routes into the focus canvas (#3057) › opens nothing without a highlighted node, or for one not on this level

- [x] キーボード: 開くと focus が canvas に移り、Tab でノードと（ノードの canvas では）行を辿り、Enter / Space で開く。閉じると元の場所に focus が戻る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › keyboard and touch routes into the focus canvas (#3057) › is a set of buttons to the keyboard: focus moves in, Enter moves on, focus returns

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › keyboard and touch routes into the focus canvas (#3057) › makes no lane a button on an edge's canvas, where a lane leads nowhere

- [x] Outline でノードを選び、パレットでコマンドを実行し、Tab と Enter で辿る流れが、マウスを使わずに通る（下の階層へは Outline の Enter で降りる。#3082）

  > ✅ Automated — `packages/e2e/tests/at-3057-focus-canvas-keyboard-touch.spec.ts` › AT-3057 focus canvas from the keyboard › Outline, then the palette command, then Tab and Enter: no mouse

### AC-7: card のボタンから下の階層へ降りる（#3059）

- [x] 子を持つ card の下端に `↓ Drill down`（ja: `↓ 下の階層へ`）が出る。対象の card でも接続先の card でも、押すと focus canvas が閉じ、その card の階層が開く。同じ id の node が 2 つあっても、押した card のほうが開く。ハイライトと詳細パネルは、main canvas の card を押したときと同じく消える

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › opens the level of the node of the canvas, and closes the canvas

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › opens the level of a neighbour, and closes the canvas

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › opens the level of either end of an edge's canvas

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › opens the level of its own card, of two with one id

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › closes the detail panel that Relations was opened from

- [x] canvas の文字を選択したままでも、ボタンは 1 回押せば効く

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › takes a press while text of the canvas is selected

- [x] ボタンの文字は、英語でも日本語でもボタンからはみ出さない

  > ✅ Automated — `packages/e2e/tests/at-3059-focus-canvas-drill-down.spec.ts` › the button's text is drawn inside it (en)

  > ✅ Automated — `packages/e2e/tests/at-3059-focus-canvas-drill-down.spec.ts` › the button's text is drawn inside it (ja)

- [x] ボタンは文字の外を押しても効く。touch でも同じ。戻るで元の階層に戻り、focus canvas は開き直さない

  > ✅ Automated — `packages/e2e/tests/at-3059-focus-canvas-drill-down.spec.ts` › the button on a neighbour opens its level, and Back returns without the canvas

  > ✅ Automated — `packages/e2e/tests/at-3059-focus-canvas-drill-down.spec.ts` › by touch › a tap on the button opens the level

- [x] 子を持たない card、ghost（子を持つ node のものも）、降りる階層の無いペインの card には出ない。compare で削除として描かれた card には、子があれば出る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › is on no ghost, though the ghost's node has children

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › is on no card in a pane that has no levels to open

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › is on a card with children that a compare draws as removed

- [x] ボタン以外の card を押すと、今までどおりその node の focus canvas に移る。ボタンから始めたドラッグは表示範囲を動かし、階層を開かない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › leaves the rest of the card to a move, and a drag from the button to the view

- [x] キーボード: Tab で card の次に止まり、Enter / Space で押せる。読み上げ名は `↓ Drill down: <ノード名>`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › is a stop after its card, and the key "{Enter}" presses it

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › the button that opens the level inside a card (#3059) › is a stop after its card, and the key " " presses it

- [x] ボタンは、ラベル・線・ほかの card・ほかのボタンと重ならない。下端に境界のタブ（`◇ <境界>`）がある card では、ボタンはタブの下に出て、行と canvas がその分だけ高くなる

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › the drill-down button › collides with nothing on the dense canvas (en)

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › the drill-down button › collides with nothing on the dense canvas (ja)

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › the drill-down button › goes below a boundary tab, and gives the row and the canvas its height

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › the drill-down button › stands across the lower border of a card without a tab, one with a `◇ planned` badge too

### AC-8: パネルに収まる大きさで開き、拡大と縮小ができる（#3181）

- [x] 1280 px の窓でエディタを隠し、`getting-started` の `ECommerce` を開くと、すべての接続先の card がパネルの中に見える

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › with the editor hidden, every neighbour is inside the panel (AT-A)

- [x] エディタを出した狭いパネルでは 0.75 倍で止まり、対象の node が中央に見える

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › a narrow panel stops at 0.75, and opens on the node (AT-B)

- [x] `− 縮小` / `＋ 拡大` はパネルの中央を動かさずに 1.25 倍ずつ変え、1 倍をまたぐときは 1 倍で止まる。2 倍と、絵の全体が収まる倍率で押せなくなる。押してもボタンの位置は変わらない

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › the buttons zoom around the middle of the panel, and end at both ends (AT-C)

  > ✅ Automated — `packages/app/src/components/focus-canvas/scale.test.ts` › a zoom of the reader's › goes by 1.25, and stops at the drawing's own size on its way past it

- [x] `Ctrl` + ホイールはカーソルの下の点を動かさずに大きさを変える。ホイールだけならスクロールする

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › Ctrl + wheel zooms at the pointer, and the wheel alone scrolls (AT-D)

- [x] 読み手が変えた倍率とスクロールの位置は、編集しても残る。別の node か組へ移るか `← Back` で戻ると、倍率は決め直される

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › an edit keeps the reader's zoom and place, and a move forgets them (AT-E)

- [x] 窓を広げると、縮んでいた絵が大きくなる。読み手が倍率を変えていれば、そのまま

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › a wider window enlarges a fitted canvas, and leaves a zoomed one (AT-F)

- [x] 縦に長い絵では、スクロールバーの幅を引いて収める。縮めた絵でも、原寸でパネルより狭い絵でも、横のスクロールは出ない

  > ✅ Automated — `packages/e2e/tests/at-3181-focus-canvas-scrollbar.spec.ts` › a scrollbar takes no room from a tall canvas at 1280 px (AT-G)

  > ✅ Automated — `packages/e2e/tests/at-3181-focus-canvas-scrollbar.spec.ts` › a scrollbar takes no room from a tall canvas at 1900 px (AT-G)

- [x] スマートフォンの幅でも、見出しの帯のボタンがすべてパネルの中にある

  > ✅ Automated — `packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts` › on a phone, every button of the bar is inside the panel (AT-H)

- [x] ラベルの欄は、その側でいちばん長いラベルの幅だけを取る

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › buildFocusCanvas on the dense canvas › gives the labels of a side no more room than the longest of them needs (#3181)

## 手動確認

- [ ] 本番 app（<https://karasu.kompiro.dev/>）で、edge が十数本以上ある図を開く。card に hover して `⇄ Relations` を押し、開いた canvas のラベルが自分の線のすぐ上に読める形で並び、card と重ならないことを目で確かめる

  > 🧑 Manual — 文字幅は推定値でレイアウトしているので、実際のフォントで文字が欄からはみ出さないことは実機でしか確かめられない
