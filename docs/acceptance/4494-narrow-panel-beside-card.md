---
type: product
---

# AT: カードの左に開く詳細パネルは、幅が狭くてもカードのすぐ横に出る（#4494）

- **日付**: 2026-12-30
- **関連 Issue**: [#4494](https://github.com/kompiro/karasu/issues/4494)
- **Related TPLs**: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)
- **対象ファイル**: `packages/app/src/utils/panel-anchor.ts`、`packages/app/src/components/DetailPanelFrame.tsx`、`packages/app/src/styles/components/panels.css`

> 詳細パネルの幅は中身で決まり、最大 360 px である。左に開くときは、いつも 360 px として場所を決めていたので、狭いパネルはカードから離れた。focus canvas では、中央のカードに重なっていた。

## 受け入れ条件

### AC-1: 狭いパネルが、カードのすぐ横に出る

- [x] focus canvas の右のカードの ⓘ から開くと、パネルの右端がカードのすぐ左に来る（ウィンドウの幅 1280 px と 800 px）

  > ✅ Automated — `packages/e2e/tests/at-4494-narrow-panel-beside-card.spec.ts` › `a narrow panel stands beside the card on the focus canvas, 1280 px (AC-1)`、`a narrow panel stands beside the card on the focus canvas, 800 px (AC-1)`

- [x] 図のカードの ⓘ から開いても、左右どちらに出てもカードのすぐ横に来る

  > ✅ Automated — `packages/e2e/tests/at-4494-narrow-panel-beside-card.spec.ts` › `a narrow panel stands beside the card on the diagram (AC-1)`

### AC-2: パネルはプレビューの中に収まる

- [x] 幅が最大のパネルも収まり、focus canvas の上では、開いたあとにプレビューが狭くなっても収まる

  > ✅ Automated — `packages/e2e/tests/at-4494-narrow-panel-beside-card.spec.ts` › `a wide panel stays in the pane, also when the pane gets narrower (AC-2)`

- [x] 図のカードの右に開いたパネルは、開いたあとにプレビューが狭くなると、それに合わせて縮む

  > ✅ Automated — `packages/e2e/tests/at-4494-narrow-panel-beside-card.spec.ts` › `a panel right of its card shrinks with the pane, on the diagram too (AC-2)`

- [x] カードの左の余地が最大幅に満たないときは、パネルが縮んでカードのすぐ横に出る。説明の中の表は、語の途中で折り返さない

  > ✅ Automated — `packages/e2e/tests/at-4494-narrow-panel-beside-card.spec.ts` › `a wide panel gets narrower beside the card, and a table in it keeps its words (AC-2)`

- [x] 空白の無い長い URL があっても、ノードのパネルも線のパネルも収まり、× を押せて、URL は途中で切れずに読める

  > ✅ Automated — `packages/e2e/tests/at-4494-narrow-panel-beside-card.spec.ts` › `a long URL does not push the panel out of the pane (AC-2)`

- [x] 左右のどちらにも最大幅の余地がないときは、余地の広いほうに出る。右の余地が 200 px に満たなければ左に出る。左右とも足りなければ、カードに重なる

  > ✅ Automated — `packages/app/src/utils/panel-anchor.test.ts` › `puts the panel %s`

- [x] 図の外に出たカードから開いても、プレビューの中に出る

  > ✅ Automated — `packages/app/src/utils/panel-anchor.test.ts` › `puts the panel %s`

## 手動確認

N/A — 自動テストですべて覆っている
