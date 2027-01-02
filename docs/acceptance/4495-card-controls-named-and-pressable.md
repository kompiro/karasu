---
type: product
---

# AT: カードの操作に名前があり、キーボードで押せる（#4495）

- **日付**: 2026-12-31
- **関連 Issue**: [#4495](https://github.com/kompiro/karasu/issues/4495)
- **設計 (ADR)**: [ADR-4495](../adr/4495-assist-icon-without-label.md)
- **Related TPLs**: [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)、[TPL-1001](../test-perspectives/TPL-1001-display-mode-cross-surface.md)
- **対象ファイル**: `packages/core/src/renderer/card-control.ts`、`packages/app/src/hooks/useControlKeys.ts`、`packages/app/src/hooks/useCardButton.ts`

> メインの canvas のカードにある ⓘ・D・📖・リンクと team のチップは、名前の無い図形だった。読み上げでは何の操作か分からず、キーボードでも押せなかった。⊕/⊖ は名前があったが、押せるのはマウスだけだった。

## 受け入れ条件

### AC-1: カードの操作に名前がある

- [x] それぞれが、操作と対象を言う名前を持つボタンになっている。英語でも日本語でも、記号を含むラベルでも同じ

  > ✅ Automated — `packages/core/src/renderer/card-control.test.ts` › `names each control of a card by what it does and to which node`、`packages/app/src/components/PreviewPane.controls.test.tsx` › `names them in the reader's language: %s`

- [x] 矢印キーで 1 つずつ進み（#4523）、今どこにいるかが枠で見える

  > ✅ Automated — `packages/e2e/tests/at-4495-card-controls-keyboard.spec.ts` › `the arrow keys go through the named controls of a card, and mark where they are (AC-1)`

- [x] 新しいアイコンだけのボタンは、例外表に理由が無いか、`aria-label` が無ければテストで落ちる

  > ✅ Automated — `packages/app/src/test-guards/a11y-sweep.test.tsx` › `reports an icon-only button, even with an aria-label`、`asks an icon-only button that is let through for an aria-label`

### AC-2: Enter と Space で、クリックと同じことが起きる

- [x] ⓘ は詳細パネルを開いてフォーカスを移し、Esc で ⓘ に戻る。開いている間に編集で描き直されても、system の名前が変わっても戻る

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `%j on ⓘ opens the details, and Esc gives focus back to it`、`Esc gives focus back to a card whose system was renamed meanwhile`、`packages/e2e/tests/at-4495-card-controls-keyboard.spec.ts` › `Enter on ⓘ opens the details, and Esc comes back to it (AC-2)`

- [x] リンクのチップは詳細を開き、D は Deploy ビューへ、team のチップは Org ビューへ移る

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `does what a click on it does`、`packages/e2e/tests/at-4495-card-controls-keyboard.spec.ts` › `D goes to the Deploy view, and the reader goes on from the page (AC-2)`

- [x] ⊕ を押すと ⊖ に変わり、フォーカスはそこに残る。別の system に同じ id の service があっても、描き直しの前に次の操作へ進んでいても、読み手のいた場所に残る

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `comes back to the pressed one of two services with the same id`、`stays on the control the reader has gone on to before the redraw`、`packages/e2e/tests/at-4495-card-controls-keyboard.spec.ts` › `⊕ keeps the reader's place through the redraw (AC-2)`

### AC-3: 押せない場所では、ボタンにならない

- [x] focus canvas を開いている間、下に隠れた図の操作に Tab が止まらない

  > ✅ Automated — `packages/e2e/tests/at-4495-card-controls-keyboard.spec.ts` › `Tab does not stop on what the focus canvas covers (AC-3)`

- [x] focus canvas が写したカードの中に、ボタンが入れ子にならない

  > ✅ Automated — `packages/app/src/components/PreviewPane.controls.test.tsx` › `the focus canvas covers them, and its copies of the cards hold no button in a button`

- [x] 静的な SVG とエクスポートしたファイルでは、チップは文字のままで、ボタンではない

  > ✅ Automated — `packages/core/src/renderer/card-control.test.ts` › `draws the chips of a static SVG as text, not as buttons`、`packages/app/src/components/PreviewPane.controls.test.tsx` › `an exported file keeps the chips as text, and no button`

## 手動確認

N/A — 自動テストですべて覆っている
