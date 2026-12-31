---
id: ADR-4495
title: カードの操作を補助するアイコンと線の ⓘ には、テキストラベルを付けない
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

# ADR-4495: カードの操作を補助するアイコンと線の ⓘ には、テキストラベルを付けない

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4495](https://github.com/kompiro/karasu/issues/4495)。決めた場所は [#4476 での kompiro の答え](https://github.com/kompiro/karasu/pull/4476#issuecomment-8237797097)（カード）と [#4496 での答え](https://github.com/kompiro/karasu/pull/4496#issuecomment-8243292855)（線）
  - [ADR-9009](9009-toolbar-icon-label.md)（ツールバーのボタンはアイコン + テキストラベル。**accepted のまま変えない**）
  - [ADR-3059](3059-focus-canvas-drill-down.md)（focus canvas のカードの「↓ 下の階層へ」）
  - 規則: [.claude/rules/app-ui.md](../../.claude/rules/app-ui.md) の「Label rule」
  - 関連 TPL: [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)

## 背景

app のボタンには、アイコンとテキストラベルの両方を付ける。ADR-9009 がツールバーについて決め、`.claude/rules/app-ui.md` がすべてのボタンに広げた。

一方、図のカードに載る操作は、以前からアイコンだけで描いている（⊕/⊖、詳細を開く ⓘ、Deploy の図へ移る D）。この扱いを書いた ADR も規則も無かった。テストの例外表 `BUTTON_LABEL_EXEMPTIONS` では、聞かずに足してよい例外はパネルの隅の × だけだった。そのため #4476 で focus canvas のカードに ⓘ を足したときも、文字なしでよいかを kompiro に聞くことになった。

## 決定

**カードの操作を補助するアイコンは、カードの場所を空けておくために、テキストラベルを付けずにアイコンだけで表示する。focus canvas の線の ⓘ も同じにする。**

これが #4476 と #4496 での kompiro の答えである。規則として使えるように、次の線引きを足した。

1. **当てはまるもの**: カードの中か、カードの隅、カードが広がった枠の隅に置く、操作のためだけのアイコン。今あるのは service の ⊕/⊖、ⓘ、D である。focus canvas の線では、線のラベルの前に置く ⓘ が当てはまる。リンクの数や team の名前を示すチップは、押せるが、文字が node の情報なので当てはまらない。infra / external の帯の ⊖ と team の枠の ⊕/⊖ には広げず、これまでどおり例外表の理由で通す。
2. **名前は要る**: 新しいアイコンはボタン（`<button>` か `role="button"`）として描く。見える文字の代わりに `aria-label` で操作と対象を伝え、`BUTTON_LABEL_EXEMPTIONS` に理由付きで載せる。この規則に当てはまれば、足す前に聞かなくてよい。
3. **「↓ 下の階層へ」はラベルを持ったままにする**: カードの下端をまたいで置くので、文字を付けても node の名前と説明の場所を取らない（ADR-3059）。

## 理由

- **線の ⓘ は、カードの ⓘ と同じ操作である。** 同じ印で詳細が開くので、線だけに文字を付ける理由が無い
- **カードの場所は、node の名前と説明のためにある。** 補助の操作に文字を付けると、その分だけカードの中身が狭くなる
- **アイコンだけでは、読み上げで何の操作か分からない。** そのためボタンの `aria-label` は省けない

## 却下した案

- **カードに関わる操作を、「↓ 下の階層へ」も含めてすべてアイコンだけにする。** 場所を取らない操作からも文字が消え、読み手が得るものは無い
- **「押しても今の図にとどまる操作」で線を引く。** D は押すと Deploy の図へ移るので、今の描き方と合わない
- **例外を今までどおり 1 つずつ聞いて決める。** 同じ問いを、アイコンを足すたびに繰り返す

## 残したもの

メインの canvas の ⓘ と D、リンクと team のチップは `role` を持たない図形で、`aria-label` も無い。例外表の検査はボタンだけを見るので、これを知らせない。決定 2 の前からあるもので、本 ADR では変えていない。
