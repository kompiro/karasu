---
id: ADR-4495
title: 文字の場所が無いカードと線の操作だけを、アイコンだけで表示する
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
  - "grep: packages/app/src/test-guards/button-label.ts :: \\.krs-node-controls"
  - "symbol: packages/core/src/renderer/card-control.ts :: cardControlNames"
  - "file: packages/app/src/hooks/useControlKeys.ts"
  - "grep: .claude/rules/app-ui.md :: ADR-4495"
---

# ADR-4495: 文字の場所が無いカードと線の操作だけを、アイコンだけで表示する

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4495](https://github.com/kompiro/karasu/issues/4495)。決めた場所は [#4476 での kompiro の答え](https://github.com/kompiro/karasu/pull/4476#issuecomment-8237797097)（カード）と [#4496 での答え](https://github.com/kompiro/karasu/pull/4496#issuecomment-8243292855)（線）、[#4508 での答え](https://github.com/kompiro/karasu/pull/4508#issuecomment-8257665576)（範囲を絞ることと、メインの canvas に名前を付けること）
  - [ADR-9009](9009-toolbar-icon-label.md)（ツールバーのボタンはアイコン + テキストラベル。**accepted のまま変えない**）
  - [ADR-3059](3059-focus-canvas-drill-down.md)（focus canvas のカードの「↓ 下の階層へ」）
  - 規則: [.claude/rules/app-ui.md](../../.claude/rules/app-ui.md) の「Label rule」
  - 関連 TPL: [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)

## 背景

app のボタンには、アイコンとテキストラベルの両方を付ける。ADR-9009 がツールバーについて決め、`.claude/rules/app-ui.md` がすべてのボタンに広げた。

一方、図のカードに載る操作は、以前からアイコンだけで描いている（⊕/⊖、詳細を開く ⓘ、Deploy の図へ移る D）。この扱いを書いた ADR も規則も無かった。テストの例外表 `BUTTON_LABEL_EXEMPTIONS` では、聞かずに足してよい例外はパネルの隅の × だけだった。そのため #4476 で focus canvas のカードに ⓘ を足したときも、文字なしでよいかを kompiro に聞くことになった。

また、メインの canvas の ⓘ・D・リンクと team のチップは、`role` も名前も持たない図形だった。読み上げでは操作だと分からず、キーボードでも押せなかった。

## 決定

**カードと線の操作は、文字を付ける場所が無いときだけ、アイコンだけで表示する。場所があれば文字を付ける。**

1. **アイコンだけにする条件**: 図のカードか線に描く操作で、文字を付けると node の名前・説明・バッジか、線のラベルの場所を取る。カードの上にあることだけでは理由にならない。
   - **見分け方**: いちばん狭いカードと、いちばん短い線のラベルに、文字付きで置いたところを考える。node や線の文字が隠れる、切れる、押しのけられる、またはカードを広げることになるなら、アイコンだけにする。そうならなければ文字を付ける
   - ツールバー・パネル・メニュー・ダイアログのように図の外にある操作は、パネルの隅の × を除いて、いつも文字を付ける
2. **今ある操作の分け方**:

   | 操作 | 場所 | 表示 |
   | --- | --- | --- |
   | ⓘ・D・📖 | カードの右上。node の名前やバッジと同じ行 | アイコンだけ |
   | service の ⊕/⊖ | カードの隅か、広がった枠の隅 | アイコンだけ |
   | 線の ⓘ（focus canvas） | 線のラベルの前 | アイコンだけ |
   | ↓ 下の階層へ（focus canvas） | カードの下端をまたぐ。node の文字の場所を取らない（ADR-3059） | 文字付き |
   | ⇄ 関係の pill | カードの外に浮かぶ | 文字付き |

   リンクの数と team の名前を示すチップは、文字そのものが node の情報なので、文字の無いアイコンではない。infra / external の帯の ⊖ と team の枠の ⊕/⊖ は、これまでどおり例外表の理由で通す。
3. **アイコンだけのボタンにも名前は要る**: `aria-label` で操作と対象を伝え、`BUTTON_LABEL_EXEMPTIONS` に、文字を付けるとどの文字の場所を取るかを理由として載せる。条件に当てはまれば、足す前に聞かなくてよい。
4. **カードの操作は、押せる画面ではボタンとして描く**: メインの canvas の ⓘ・D・📖・リンクと team のチップに、`role="button"`・`tabindex="0"`・`aria-label` を付ける。Enter と Space で押せるようにし、⊕/⊖ も同じにする。静的な SVG とエクスポートしたファイルでは押せないので、チップは文字のまま描き、ボタンにしない。

## 理由

- **カードの場所は、node の名前と説明のためにある。** 補助の操作に文字を付けると、その分だけカードの中身が狭くなる。逆に、場所を取らない操作から文字を省いても、読み手が得るものは無い
- **線の ⓘ は、カードの ⓘ と同じ操作である。** 線のラベルの前にあり、文字を付けるとラベルが後ろへ押される
- **アイコンだけでは、読み上げで何の操作か分からない。** そのため `aria-label` は省けない
- **`role="button"` は、キーボードで押せるという約束である。** 名前と `tabindex` だけを付けると、Tab で止まるのに押せないものが増える。⊕/⊖ は前からその状態だったので、合わせて直した

## 却下した案

- **カードの操作なら、場所があってもアイコンだけにする。** 規則が広すぎ、文字を付けられるボタンからも文字が消える。kompiro が #4508 で絞るように決めた
- **カードに関わる操作を、「↓ 下の階層へ」も含めてすべてアイコンだけにする。** 同じ理由で採らない
- **「押しても今の図にとどまる操作」で線を引く。** D は押すと Deploy の図へ移るので、今の描き方と合わない
- **例外を今までどおり 1 つずつ聞いて決める。** 同じ問いを、アイコンを足すたびに繰り返す
- **メインの canvas の操作に、`role="img"` と名前だけを付ける。** Tab で止まる場所は増えないが、読み上げで押せると分からない

## 影響

- 図のカードが多いと、Tab で止まる場所も増える。カードごとに多くて 5 つ（ⓘ・D・📖・リンク・team）で、service には ⊕ も加わる
- focus canvas を開いている間は、下に隠れた図の操作に Tab が止まらない
