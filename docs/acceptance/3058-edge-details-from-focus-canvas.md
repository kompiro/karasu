---
type: product
---

# AT: 線の説明とリンクに focus canvas からたどり着け、線の詳細パネルから focus canvas を開ける（#3058）

- **日付**: 2026-12-30
- **関連 Issue**: [#3058](https://github.com/kompiro/karasu/issues/3058)
- **設計 (ADR)**: [ADR-3932](../adr/3932-preview-layers-and-edge-details.md)
- **Related TPLs**: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)、[TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)、[TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)
- **対象ファイル**: `packages/app/src/components/EdgeDetailPanel.tsx`、`packages/app/src/hooks/useEdgePanel.ts`、`packages/app/src/components/focus-canvas/info-button.ts`、`packages/app/src/components/focus-canvas/lane.ts`、`packages/app/src/utils/edge-detail.ts`

> 説明かリンクのある線を押すと詳細パネルが、ラベルだけの線を押すと focus canvas が開き、一方からもう一方へは行けなかった。押したときに開くものは変えずに、両方向の入口を足す。

## 受け入れ条件

### AC-1: 線の詳細パネルから、その線の両端の canvas を開ける

- [x] パネルの `⇄ 関係 N` を押すと、パネルが閉じ、押した線の両端の canvas が開く。N は canvas に描かれる線の数と同じ

  > ✅ Automated — `packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts` › `an edge's panel opens the canvas of its two nodes (AC-1)`

- [x] 内訳が長くてパネルに収まらないときは、パネルをスクロールして押せる

  > ✅ Automated — `packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts` › `the button is in reach below a long breakdown, on the diagram too (AC-1)`

- [x] 集約された線の内訳のパネルにもある。開いた canvas の行には `N domain edges` が描かれる

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › is on the panel of an aggregated edge too, whose text its lane has`

- [x] パネルを開いているあいだの編集で線が増えると N も変わり、両端のノードか線が図から無くなっているあいだは出ない。両端のカードの呼び名が編集で変わっても、同じ組を指す

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › counts again after an edit, and goes while the pair is not drawn`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › follows the pair from edit to edit, past another system that takes the old id`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › follows the pair through an edit that takes its edge away`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › where the node has another ghost › comes back with the edge`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › where the node has another ghost › comes back with the edge after the system was renamed`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › follows a line whose cards are called something else after an edit`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › finds the ⓘ again after an edit gave a card of its line another key`

- [x] 同じ id のカードが 2 枚ある図でも、押した線の両端が開く

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › opens the cards of the edge that was pressed, where another card has the same id`

- [x] 自分自身への線と、枠に付く線のパネルには出ない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › is not on the panel of an edge from a node to itself`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from an edge's panel to the focus canvas › is not on the panel of an edge that ends on a frame`

### AC-2: focus canvas の線の ⓘ から、説明とリンクを読める

- [x] 説明かリンクを持つ線は、ノードの canvas でも組の canvas でも、ラベルの前に `ⓘ` が付く。押すと、canvas を残したまま、その上に線の詳細パネルが開く。すでにその組の canvas なら、逆向きの線のパネルにも `⇄ 関係` は出ない。`ⓘ` 以外を押すと、今までどおり組の canvas へ移る

  > ✅ Automated — `packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts` › `the ⓘ of a line shows its description and links over the canvas (AC-2)`

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › offers no way to the canvas the reader is on, from a line the other way either`

- [x] touch では、`ⓘ` を囲む 24 × 24 px の中なら、描かれた丸の外を tap しても開く（同じ 2 つのノードの間に同じ向きの線が 6 本以上並ぶと、角の数 px は隣の線のものになることがある）

  > ✅ Automated — `packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts` › `a tap on the ⓘ of a line opens its details (AC-2)`

- [x] 密な図のどの canvas でも、`ⓘ` はカード、ラベル、線、ほかのボタンのどれとも重ならない。ラベルの無い線にも付く。`ⓘ` の無い絵は今までと同じ

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › `the ⓘ of a line with details (#3058) › is on the lines with details only, and collides with nothing on any canvas`

  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › `the ⓘ of a line with details (#3058) › wraps the labels as without it, and leaves the lines without details where they were`

- [x] 何行にもわたる説明は、図の線から開いたときと同じ形（段落や箇条書き）で出る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › shows a description of several lines as the panel opened from the diagram does`

- [x] `ⓘ` の付いた長いラベルも、ブラウザーが描いた幅で測って、隣のカードに重ならない

  > ✅ Automated — `packages/e2e/tests/at-4087-focus-label-fits-zone.spec.ts` › `AT-4087 a long label on the focus canvas stays inside the label zone, at its own size, after an ⓘ`

- [x] 許可していない scheme のリンクはパネルに出ない。それしか無い線には `ⓘ` が付かない

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › has none for a line whose only link is not allowed`

### AC-3: 集約された線の内訳も読める

- [x] 集約された線の `ⓘ` から内訳が読め、パネルの `⇄ 関係` でその組へ移り、`← 戻る` で戻れる

  > ✅ Automated — `packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts` › `the breakdown of an aggregated edge leads to its pair, and Back returns (AC-3)`

- [x] 説明と内訳の両方を持つ線の `ⓘ` は、ラベル、説明、内訳の順に全部を 1 つのパネルに出す。図の上では、今までどおり、ラベルを押すと内訳、線を押すと説明が開く

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › shows what is written and the breakdown together on a line with both`

### AC-4: キーボードだけで開いて戻れる

- [x] ノードの canvas では、線から → でその `ⓘ` に移る。線がボタンでない edge の canvas では、↑ ↓ で `ⓘ` に移る。Enter でパネルに focus が移り、Esc で `ⓘ` に戻る

  > ✅ Automated — `packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts` › `the keyboard opens the details of a line and comes back to its ⓘ (AC-4)`

- [x] 編集で絵が描き直されても、同じ線の `ⓘ` に戻る。両端もラベルも同じ線が並んでいれば、その中の順番で決まる。線が無くなっていれば canvas に戻る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.edge-details.test.tsx` › `from a line of the focus canvas to its details › keeps focus in the panel, and gives it back to the ⓘ of the same line after an edit`

## 手動確認

N/A — 自動テストですべて覆っている
