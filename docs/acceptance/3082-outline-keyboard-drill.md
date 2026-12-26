---
type: product
---

# AT: キーボードだけで、どの深さの階層にも降りられる（#3082）

- **日付**: 2026-12-26
- **関連 Issue**: [#3082](https://github.com/kompiro/karasu/issues/3082)
- **関連 ADR**: [ADR-1408](../adr/1408-app-outline-view.md)（アウトラインの 1 クリックとダブルクリック）、[ADR-1421](../adr/1421-app-command-palette.md)（コマンドパレット）
- **Related TPLs**: [TPL-1419](../test-perspectives/TPL-1419-global-shortcut-text-input-inhibition.md)（キーはアウトラインの行にフォーカスがあるときだけ効き、コマンドはパレット専用なので、入力中のキーを奪わない）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id のノードが 2 つあるときの着地点）
- **対象ファイル**: `packages/app/src/components/OutlineView.tsx`（行のキー）、`packages/app/src/hooks/useHighlightedNodeCommands.ts`（コマンド）

> 階層を降りる手段は、カードのクリックとアウトラインのダブルクリックだけで、キーボードには無かった。Enter は開く、Space は選ぶ、という WAI-ARIA の tree の割り当てにそろえる。Enter はこれまで Space と同じくハイライトだけをしていた。

## 受け入れ条件

- [x] AT-A: アウトラインの行で Enter を押すと、どの深さのノードでもその階層が開く。自分の階層を持たないノードでは、そのノードが描かれる階層が開いてハイライトされる。フォーカスは行に残る

  > ✅ Automated — `packages/e2e/tests/at-3082-outline-keyboard-drill.spec.ts` › `Enter on an Outline entry opens its level, at any depth (AT-A)`

  > ✅ Automated — `packages/app/src/components/OutlineView.test.tsx` › `activates the node on Enter, once however long it is held (#3082)`

- [x] AT-B: Space はハイライトだけをして、階層は変わらない

  > ✅ Automated — `packages/e2e/tests/at-3082-outline-keyboard-drill.spec.ts` › `Space highlights and stays on the level (AT-B)`

- [x] AT-C: コマンドパレットの「Drill Into Highlighted Node」は、ハイライト中のノードの階層を開く。同じ id のノードが複数あれば、ハイライトしたほうに着く。ハイライトが無ければ何もしない

  > ✅ Automated — `packages/e2e/tests/at-3082-outline-keyboard-drill.spec.ts` › `the palette opens the level of the highlighted node (AT-C)`

  > ✅ Automated — `packages/app/src/hooks/useHighlightedNodeCommands.test.tsx` › `activates the row of the highlighted node, among rows of one id (#3082)` ／ … › `does nothing without a highlight, or for one that names no row`

- [x] AT-D: マウスの動きは変わらない（1 クリックでハイライト、ダブルクリックで階層を開く）。ダブルクリックは、画面にある階層より 2 段以上深いノードでも、途中で止まらずにその階層を開く

  > ✅ Automated — `packages/e2e/tests/at-3082-outline-keyboard-drill.spec.ts` › `a click highlights and a double click opens the level, as before (AT-D)`

  > ✅ Automated — `packages/app/src/hooks/useOutline.test.ts` › `system: drills %s under %j to %j (#2935)`

## 手動確認

N/A — 自動テストですべて覆っている。
