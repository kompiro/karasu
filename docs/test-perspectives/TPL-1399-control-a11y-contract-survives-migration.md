---
id: TPL-1399
title: "interactive control の a11y 契約は機能テストに映らないので移行・リファクタで静かに壊れる"
status: active
date: 2026-05-16
applicable_to:
  - "既存の interactive control（button / tab / list item / menu item / toggle）を別の primitive やコンポーネントに移行・リファクタする変更"
  - "ARIA role / aria-* 属性 / 可視ラベルといった markup レベルの契約を持つ UI 要素"
known_consumers:
  - shadcn-ui-primitives
  - snapshot-picker-modal
  - preview-toolbar
  - diff-mode-banner
discovered_from:
  - issue: "#1399"
  - root_cause_adr: "ADR-1368"
related_to:
  - TPL-948
topic: app-ui
scope:
  packages:
    - app
---

# TPL-1399: interactive control の a11y 契約は機能テストに映らないので移行・リファクタで静かに壊れる

## 観点

interactive control（button / tab / list item / menu item / toggle）は、クリックハンドラやレンダリング結果といった「機能」の他に、**markup レベルの a11y 契約**を持つ:

- **ARIA role の入れ子の妥当性** — `role="listitem"` は `role="list"` の子であること、`role="menuitem"` は menu コンテナの子であること等。`<button role="listitem">` のように role を非互換な要素に付けると無効になる
- **ボタンの可視テキストラベル** — アイコンのみのボタンは禁止（ADR-20260328 / `.claude/rules/app-ui.md`。例外も同ファイル）。`aria-label` だけでは sighted user に伝わらない
- **toggle の状態反映** — トグルは `aria-pressed` を持ち、かつ可視ラベルやスタイルでも押下状態が分かること

これらの契約は **機能テスト（クリックで何が起きるか）には現れない**。コンポーネントを別の primitive に移行したりリファクタしたりすると、機能は維持されても a11y 契約だけが静かに劣化する。移行 PR ではこの契約を明示的に点検する。

## 想定される失敗モード

- コンポーネントを shadcn / Radix 等の primitive に移行した際、元のコードが持っていた `aria-*` 属性や role が引き継がれず欠落する（機能テストは緑のまま）
- 旧実装の `active` CSS クラスを `aria-pressed` に置き換えたが、可視ラベルが状態を反映しないまま残る（例: トグルなのに常に同じ語）
- 既存コードに最初から潜んでいた無効な ARIA（`<button role="listitem">` 等）が、移行時に「そのまま移植」されて温存される
- アイコンのみのボタンが「既存もそうだから」とレビューを素通りする
- 実例（#1399）: shadcn/ui 移行レビューで `SnapshotPickerModal` の `<button role="listitem">`、`export-error-dismiss` のアイコンのみボタン、`DiffModeBanner` Swap ボタンのラベル不変が同時に表面化した

## チェックリスト

- [ ] 移行・リファクタ対象の control が持っていた `aria-*` 属性・`role`・`type` を、移行後の要素がすべて引き継いでいるか差分で確認した [judgment]
- [ ] `role` を持つ要素は、その role が要素タグおよび親コンテナの role と ARIA 仕様上整合しているか（`listitem`→`list` の子、`menuitem`→menu の子、`button` に `listitem` を付けていない 等） [guard: `packages/app/src/test-guards/a11y-sweep-setup.ts`, `packages/app/src/test-guards/a11y-sweep.test.tsx`]
- [ ] すべてのボタンに可視テキストラベルがあるか（アイコンのみは不可。`aria-label` は補助であって代替ではない）。例外は `button-label.ts` の表（`BUTTON_LABEL_EXEMPTIONS`）に理由付きで載せたものだけで、パネル隅の閉じる ×（#3833 の /pr-verify で決定）と、文字を付けると node や線の文字の場所を取る、カードの操作のアイコンと線の ⓘ（ADR-4495）はアイコンのみでよい [guard: `packages/app/src/test-guards/a11y-sweep-setup.ts`, `packages/app/src/test-guards/a11y-sweep.test.tsx`]
- [ ] toggle は `aria-pressed` を持ち、かつ可視ラベルまたはスタイルでも押下状態が区別できるか

## 既知の対処パターン

- 移行 PR の diff レビューで、旧 markup と新 markup の `aria-*` / `role` / `type` を 1 対 1 で突き合わせる
- ARIA role を持つリスト/メニューは、interactive 要素（`<button>`）を role 専用のラッパ要素で包む（`<div role="listitem"><button>…</button></div>`）。role を interactive 要素に直付けしない
- toggle は「状態を変える語のペア」をラベルにする（`↗ Focus` / `↙ Exit Focus` のように）。状態の無い動詞だけ（`Swap`）は避け、`Swap` / `Swap back` のように press 後の意味が読めるラベルにする
- a11y 属性を contract test で固定する（`getByRole` でのクエリ、`toHaveAttribute("aria-pressed", …)` 等）。class ベースの assert は移行で容易に壊れるので role / 属性ベースにする（`.claude/rules/testing.md` 参照）

## 関連テスト

- `packages/app/src/components/PreviewPane.test.tsx` — `the ⊕/⊖ controls drawn inside the diagram have accessible names (#4027)`: 図の SVG に描く service・帯・team の ⊕/⊖ の `aria-label` を、英語と日本語で、記号を含むラベルでも assert
- `packages/app/src/components/PreviewPane.controls.test.tsx` — カードのⓘ・D・📖・リンクと team のチップが名前を持つボタンで、Enter と Space で押せることを固定する（[#4495](https://github.com/kompiro/karasu/issues/4495)）
- `packages/app/src/components/PreviewColumn.test.tsx` — toggle 状態を `aria-pressed` で assert（shadcn Button 移行で class → 属性に変更）
- `packages/e2e/tests/at-0033-drilldown-export.spec.ts` / `at-0044-org-tree-view.spec.ts` / `at-0048-resource-shape-icon-mode.spec.ts` — トグルの `aria-pressed` を E2E で固定
- `packages/app/src/components/DiffModeBanner.test.tsx` — Swap トグルの可視ラベルが状態に応じて「⇄ Swap」/「⇄ Swap back」に変わり、`aria-pressed` も `false` / `true` で一致することを固定する（`aria-pressed` だけでなく可視ラベルでも押下状態が区別できること。#1399）
- `packages/app/src/components/PreviewViewControls.test.tsx` — `PreviewViewControls — contracts the move must not drop` › `keeps aria-pressed on the toggles it carries, in both states (TPL-1399, TPL-1402)`：toolbar から移したトグルが両状態で `aria-pressed` を引き継いでいることを固定する（移行で a11y 契約を落とさない）
- `packages/e2e/tests/at-0058-graphical-diff-viewer.spec.ts` — diff の Swap ボタンを押すと `aria-pressed="true"` になり diff の向きも反転することを E2E で固定する
- `packages/app/src/test-guards/a11y-sweep-setup.ts` — app の全テストで、描いた DOM の role を ARIA 1.2 の Required Context と Required Owned Elements、ARIA in HTML の許可 role の表に照らす（チェックリスト項目 2）。Required Owned Elements は ARIA 1.2 の読み方どおり「列挙された role を 1 つ以上持つ」ことの確認で、列挙にない子（grid の caption など）は拒まない。`role` を明示したコンテナは、子 role を 1 つも持たない空のものも報告するので、「一致なし」などの空の状態の文は listbox / list の外に出す（[#3867](https://github.com/kompiro/karasu/issues/3867)）。`aria-busy="true"` の中（読み込み中）と隠れたコンテナ（`hidden` / `aria-hidden="true"`）、`role` の無い空の `<ul>` や `<table>` は報告しない。同じ sweep がボタンの可視テキスト（`aria-hidden` と `sr-only` を除き、文字か数字を含む）も見る（項目 3）。既存の icon-only ボタン（パネル隅の ×、split button の ▾、図の SVG に描く service・帯・team の ⊕/⊖、カードの ⓘ・D・📖）は `button-label.ts` の例外表で外している。図の ⊕/⊖ は、可視テキストの代わりに `aria-label` で名前を持つ（[#4027](https://github.com/kompiro/karasu/issues/4027)）。sweep は、どの app テストも描かないボタンと、`tab` や `option` など別の role を持つ `<button>` は見ない
