---
type: product
---

# AT: ノードの詳細パネルを、キーボードだけで開いて読んで閉じられる（#3083）

- **日付**: 2026-12-26
- **関連 Issue**: [#3083](https://github.com/kompiro/karasu/issues/3083)
- **関連 ADR**: [ADR-1408](../adr/1408-app-outline-view.md)（アウトライン）、[ADR-1421](../adr/1421-app-command-palette.md)（コマンドパレット）
- **Related TPLs**: [TPL-1419](../test-perspectives/TPL-1419-global-shortcut-text-input-inhibition.md)（キーはアウトラインの行かパネルにフォーカスがあるときだけ効く）、[TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)（名前つきの region のまま、キーボードの操作を足す）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id のノードが 2 つあるときの着地点）
- **対象ファイル**: `packages/app/src/hooks/useNodeDetailsRequest.ts`（どのカードで開くか）、`packages/app/src/hooks/usePanelFocus.ts`（フォーカスの移動）

> 詳細パネルを開く手段は、カードと ⓘ のクリックだけだった。カードはフォーカスを受けないので、カードが省いた説明の続きやリンクは、キーボードでは読めなかった。

## 受け入れ条件

- [x] AT-A: アウトラインの行で Shift+Enter を押すと、そのノードの詳細パネルが開き、フォーカスがパネルに入る。Tab でパネルのリンクとボタンに届き、Esc で閉じるとフォーカスは行に戻る

  > ✅ Automated — `packages/e2e/tests/at-3083-keyboard-node-details.spec.ts` › `Shift+Enter opens the panel, Tab reaches what is in it, Escape returns (AT-A)`

- [x] AT-G: 画面にあるのがそのノードを写した ghost のカードなら、階層を移らずに、そこで詳細パネルが開く

  > ✅ Automated — `packages/app/src/components/PreviewPane.details-request.test.tsx` › `opens the panel at a ghost of the node, on the level on screen`

- [x] AT-H: 複数の usecase が使う同じ id の `resource` でも、選んだ行の詳細が開く（1 枚のカードで代表して描かれる階層では、その `resource` のある usecase の階層が開く）

  > ✅ Automated — `packages/app/src/components/PreviewPane.details-request.test.tsx` › `opens the level of a resource whose card on screen describes one of the same id`

- [x] AT-B: 画面にないノードでは、そのカードが描かれる階層が先に開く。カードが見つからない、別のノードを選んだ、次のキーかクリックに進んだ、のどれかなら開かずに終わる。階層の図がまだ作られている途中なら、できるまで待つ

  > ✅ Automated — `packages/e2e/tests/at-3083-keyboard-node-details.spec.ts` › `a node below the level on screen brings its level with it (AT-B)` ／ … › `a node asked for while its level is still opening is answered (AT-B)` ／ … › `the panel does not open over what the reader has gone on to do (AT-B)` ／ … › `from the CRUD view the System view opens with the panel (AT-B)` ／ … › `the entity view left on for its domain does not stop it elsewhere (AT-B)` ／ … › `nor the one left on before the CRUD view (AT-B)` ／ … › `the entity view stays on through a request for a level it does not cover (AT-B)`

  > ✅ Automated — `packages/app/src/components/PreviewPane.details-request.test.tsx` › `ends the request when %s` 

  > ✅ Automated — `packages/app/src/hooks/useNodeDetailsRequest.test.ts` › `ends a waiting request on the reader's next key or press, not on the held one`

  > ✅ Automated — `packages/app/src/components/PreviewPane.details-request.test.tsx` › `waits while the diagram on screen is still another file's`

- [x] AT-C: コマンドパレットの「Show Details of Highlighted Node」は、ハイライト中のノードの詳細パネルを開く。Esc で閉じると、フォーカスはパレットを開く前にあった場所に戻る（パレットから開いた Relations のキャンバスも同じ）

  > ✅ Automated — `packages/e2e/tests/at-3083-keyboard-node-details.spec.ts` › `the palette opens the panel of the highlighted node (AT-C)` ／ … › `Escape returns to what had focus before the palette, without the Outline (AT-C)` ／ … › `the Relations canvas gives focus back to what had it before the palette (AT-C)`

- [x] AT-I: パネルと一緒に戻り先も消えたとき（Relations のキャンバスから開いた、パネルから Deploy ビューに移った、フォーカスモードで隠れた）は、アウトラインの行か、表示中のビューのタブにフォーカスが移る

  > ✅ Automated — `packages/e2e/tests/at-3083-keyboard-node-details.spec.ts` › `Escape goes on to the view's tab when the panel took the canvas it was asked from (AT-C)` ／ … › `a move to the Deploy view from the panel keeps a place for focus (AT-A)` ／ … › `Escape goes on to the view's tab when Focus mode has hidden the Outline (AT-I)` ／ … › `so does the Relations canvas (AT-I)`

- [x] AT-D: 読み手がパネルの外に移したフォーカスは奪わない（閉じたとき、編集でパネルがいったん消えて戻ったとき）

  > ✅ Automated — `packages/app/src/components/PreviewPane.details-request.test.tsx` › `leaves focus where the reader took it, on close and when an edit brings the panel back`

- [x] AT-E: 詳細パネルを持たないビューとノード（Deploy・Org、`system` の行、エンティティビューの表示中の `entity` 以外の行）では、Shift+Enter はハイライトだけをする。`entity` の行は [AT-4532](./4532-entity-detail-panel.md) の AT-G が扱う

  > ✅ Automated — `packages/app/src/hooks/useOutline.test.ts` › `%s: only highlights %s, which has no panel` ／ `packages/e2e/tests/at-3083-keyboard-node-details.spec.ts` › `a node asked for under Show All Layers opens nothing when it closes (AT-E)`

- [x] AT-F: Relations のキャンバスが開いているときは、キャンバスを閉じてパネルを見せる

  > ✅ Automated — `packages/e2e/tests/at-3083-keyboard-node-details.spec.ts` › `the panel replaces the Relations canvas that covers it (AT-F)`

## 手動確認

N/A — 自動テストですべて覆っている。
