---
id: ADR-4495
title: カードの操作を補助するアイコンには、テキストラベルを付けない
status: accepted
date: 2026-12-31
topic: app-ui
authors: [kompiro]
related_to: [ADR-9009, ADR-3059]
scope:
  packages: [app, core]
  concerns: [accessibility]
assumptions:
  - "symbol: packages/app/src/test-guards/button-label.ts :: BUTTON_LABEL_EXEMPTIONS"
  - "grep: packages/app/src/test-guards/button-label.ts :: \\.krs-expand-control"
  - "grep: packages/app/src/test-guards/button-label.ts :: \\.focus-canvas__info"
  - "grep: .claude/rules/app-ui.md :: ADR-4495"
---

# ADR-4495: カードの操作を補助するアイコンには、テキストラベルを付けない

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4495](https://github.com/kompiro/karasu/issues/4495)。決めた場所は [#4476 での kompiro の答え](https://github.com/kompiro/karasu/pull/4476#issuecomment-8237797097)
  - [ADR-9009](9009-toolbar-icon-label.md)（ツールバーのボタンはアイコン + テキストラベル。**accepted のまま変えない**）
  - [ADR-3059](3059-focus-canvas-drill-down.md)（focus canvas のカードの「↓ 下の階層へ」）
  - 規則: [.claude/rules/app-ui.md](../../.claude/rules/app-ui.md) の「Label rule」
  - 関連 TPL: [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)

## 背景

app のボタンには、アイコンとテキストラベルの両方を付ける。ADR-9009 がツールバーについて決め、`.claude/rules/app-ui.md` がすべてのボタンに広げた。

一方、図のカードに載る操作は、以前からアイコンだけで描いている（⊕/⊖ と、詳細を開く ⓘ）。この扱いを書いた ADR も規則も無く、テストの例外表 `BUTTON_LABEL_EXEMPTIONS` に 1 つずつ理由を書いて通していた。聞かずに足してよい例外はパネルの隅の × だけだったので、#4476 で focus canvas のカードに ⓘ を足したときも、文字なしでよいかを kompiro に聞くことになった。

## 決定

**カードの操作を補助するアイコンは、テキストラベルを付けずにアイコンだけで表示する。**

1. **当てはまるもの**: カードの上に置き、押しても読み手が今の図にとどまる操作。今あるのは、service のカードを広げる ⊕/⊖ と、詳細を開く ⓘ である。帯や team の枠に載る ⊕/⊖ はカードの上に無いので、これまでどおり例外表の理由で通す。
2. **名前は要る**: 見える文字の代わりに、`aria-label` で操作と対象を伝える。
3. **例外表には載せる**: 新しいアイコンも `BUTTON_LABEL_EXEMPTIONS` に理由付きで足す。この規則に当てはまれば、足す前に聞かなくてよい。
4. **「↓ 下の階層へ」はラベルを持ったままにする**: 押すと focus canvas を閉じて別の階層の図へ移るので、1 に当てはまらない。

## 理由

- **カードの場所は、node の名前と説明のためにある。** 補助の操作に文字を付けると、その分だけカードの中身が狭くなる
- **「↓ 下の階層へ」は、押すと今の図から離れる。** 行き先を押す前に言葉で伝える必要がある。カードの下端をまたいで置くので、文字がカードの中身を狭めることもない（ADR-3059）
- **アイコンだけでは、読み上げで何の操作か分からない。** そのため `aria-label` は省けない

## 却下した案

- **カードの上の操作をすべてアイコンだけにする。** 規則は短くなるが、「↓ 下の階層へ」の行き先が押すまで分からなくなる
- **例外を今までどおり 1 つずつ聞いて決める。** 同じ問いを、アイコンを足すたびに繰り返す
