---
id: ADR-3181
title: focus canvas は、線の区間を詰め、0.75 倍までの縮小で接続先の名前まで読める大きさに開く
status: accepted
date: 2026-12-30
topic: app-ui
authors: [kompiro]
related_to:
  - ADR-3022
  - ADR-4060
  - ADR-3883
  - ADR-3059
scope:
  packages: [app, i18n]
assumptions:
  - "symbol: packages/app/src/components/focus-canvas/scale.ts :: openingScale"
  - "grep: packages/app/src/components/focus-canvas/scale.ts :: MIN_OPENING_SCALE = 0\\.75"
  - "symbol: packages/app/src/components/focus-canvas/use-canvas-scale.ts :: useCanvasScale"
  - "grep: packages/app/src/components/focus-canvas/label.ts :: LABEL_WIDTH = 200"
  - "grep: packages/app/src/components/focus-canvas/label.ts :: LABEL_WIDTH_MAX = 300"
  - "symbol: packages/app/src/components/focus-canvas/label.ts :: labelDrawnWidth"
  - "file: packages/e2e/tests/at-3181-fit-focus-canvas.spec.ts"
  - "file: packages/e2e/tests/at-3181-focus-canvas-scrollbar.spec.ts"
---

# ADR-3181: focus canvas は、線の区間を詰め、0.75 倍までの縮小で接続先の名前まで読める大きさに開く

- **日付**: 2026-12-30
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3181](https://github.com/kompiro/karasu/issues/3181)。Design PR [#4458](https://github.com/kompiro/karasu/pull/4458)、実装 PR [#4463](https://github.com/kompiro/karasu/pull/4463)
  - 縮小してよいこと、エディタを出した幅では 0.75 倍で止めてスクロールすることについての kompiro の決定: [#4458 のコメント](https://github.com/kompiro/karasu/pull/4458#issuecomment-8207167295)
  - [ADR-3022](3022-edge-label-disclosure.md)（focus canvas。**accepted のまま、決定 6 の「300 px で折り返し」と、決定 9 の「原寸のまま」「縮小もしない」を本 ADR が改める。決定 9 の「並べ方は幅で変えない」は守る**）
  - [ADR-4060](4060-pan-selects-nothing-and-focus-label-width.md)（ラベルの幅の見積もり。**accepted のまま、決定 6 の「300 px 以下」と 1 行に入る文字数を本 ADR が改める**）
  - [ADR-3883](3883-fit-diagram-to-pane.md)（メインの canvas をペインに収める）、[ADR-3059](3059-focus-canvas-drill-down.md)（カードのボタン）
  - 関連 TPL: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-4087](../test-perspectives/TPL-4087-text-width-estimate-checked-against-drawn-width.md)、[TPL-1537](../test-perspectives/TPL-1537-react-passive-event-preventdefault-noop.md)
  - AT: [edge-label-focus-canvas.md](../acceptance/edge-label-focus-canvas.md) の AC-8、[AT-4087](../acceptance/4087-focus-label-fits-zone.md)

## 背景

focus canvas は、対象の node を中央に、依存する側を左、依存される側を右に並べる。ADR-3022 は、原寸のまま開いてスクロールすると決めていた。使ってみると、両側に接続先があるときに左右のカードがパネルの端で切れた。切れるのはカードの中央にある名前なので、ラベルは読めても、どの node との関係なのかが分からない。

設計時に `examples/en` と密な fixture の全 node を測ると、両側に接続先がある 93 個は、すべてパネルの幅（1280 px の窓でエディタを隠して 1230 px）を超えていた。線の区間は片側 402 px あり、そのうちラベルの欄は、ラベルが短くても 300 px で固定だった。

## 決定

**線の区間をラベルの実際の幅まで詰め、それでもパネルより広い絵は 0.75 倍を下限に縮めて開く。読み手は拡大と縮小で倍率を変えられる。**

1. **ラベルの欄**: 片側の欄の幅は、その側でいちばん長い行の幅にする（最小 40 px）。組の canvas も同じ。
2. **折り返し**: 200 px で折り返す。それより長い単語（識別子など）があれば、その単語が折れない幅まで、300 px を上限に広げる。CJK の文字を含む語は、どこでも折れるので広げない。
3. **開く倍率**: `min(1, max(0.75, 使える幅 ÷ 絵の幅))` とする。縦は収めず、スクロールする。別の node か組へ移ったときと `← Back` で戻ったときも、この式で決め直す。
4. **使える幅**: focus canvas を置く枠の内側から測り、パネル自身の幅は測らない。パネルは絵に合わせて縮むので、測ると一度縮んだ絵が元に戻らなくなる。縦のスクロールバーが出るときは、その幅も引く。
5. **拡大と縮小**: 見出しの帯の `− 縮小` / `＋ 拡大` は 1 段 1.25 倍で、1 倍をまたぐときは 1 倍で止まる。`Ctrl` / `⌘` + ホイールとトラックパッドのピンチは連続して変わる。下限は絵の全体が縦横とも収まる倍率（1 倍で頭打ち）、上限は 2 倍で、端ではその向きのボタンを押せなくする。修飾キーの無いホイールはスクロールのままにする。
6. **動かさない点**: ボタンではパネルの中央、ホイールではカーソルの下の点を動かさない。
7. **読み手が変えた倍率**: 編集でも、窓の大きさが変わっても、倍率とスクロールの位置を保つ。別の node か組へ移るか `← Back` で戻ると忘れる。変えていなければ、使える幅が変わるか編集で描き直すたびに 3 の式で決め直し、対象を中央に置き直す。
8. **パネルの幅**: 読み手が一度でも倍率を変えたら、閉じるまで使える幅いっぱいに広げておく。絵に合わせて縮むままだと、押すたびにボタンの位置が動く。
9. **絵そのものは変えない**: 倍率は `<svg>` の外から掛ける。`buildFocusCanvas` の出力は原寸で、パネルの幅に左右されない。

実装の途中で、Design Doc に無かった次の規則も加えた。

10. **折り返す幅と、空けておく幅を分ける。** 折り返しは今までの見積もり（`labelTextWidth`）で決め、欄の幅は、大文字・数字・記号・ほかの文字体系を広めに取る見積もり（`labelDrawnWidth`）で決める。欄が 300 px で固定だったあいだは、見積もりより広く描かれた行も余白に収まっていた。欄を詰めると、大文字の続くラベルが隣のカードに届いた。
11. **見出しの帯は、狭いパネルでは折り返す。** ボタンが増えたので、スマートフォンの幅では 1 行に収まらない。
12. **端に着いて押せなくなったボタンに focus があれば、もう一方のボタンに移す。** 押せなくなったボタンは focus を失い、キーボードの読み手の居場所が消えるからである。

## 理由

- **開いた直後に、名前とラベルの両方を読める。** 設計時の計測では、両側に接続先がある 93 個のうち 83 個は、0.75 倍までの縮小で横幅の全体が収まった。残り 10 個も、はみ出しは左右の合計で 100 px 以内だった
- **0.75 倍は、12 px のラベルが 9 px になる倍率である。** 9 px は、カードがバッジなどに原寸で使っている大きさと同じで、これより自動では縮めない。カードの中の小さい文字は 6〜8 px になるが、メインの canvas と詳細パネルで読め、`＋ 拡大` で戻せる
- **並べ方を変えないので、同じ node はどの幅でも同じ絵になる。** ADR-3022 が並べ方を固定した理由（地図として読む）は、倍率を変えても残る
- **区間を詰めるだけでも、縮めるだけでも足りない。** 前者はカード 3 枚の幅が残り、後者はラベルが 7〜8 px になる

## 却下した案

- **縮小だけで収める。** 中央値で 0.70 倍、最大で 0.61 倍になり、ラベルを読むための面でラベルが読めなくなる
- **線の区間を詰めるだけにする。** ADR-3022 の「縮小しない」を守れるが、93 個のうち 61 個は詰めても 1230 px を超える
- **原寸で開き、縮小の操作だけを付ける。** 開いた直後に名前が読めない状態が残り、毎回 1 回操作することになる
- **パネルの端に、切れたカードの名前を札で出す。** 札は約 150 px 要り、見えているカードの端（約 40 px）からはみ出してラベルを覆う

## 影響

- エディタを出した 1280 px の窓（パネルは約 590 px）では 0.75 倍で止まり、左右の接続先は今までどおりスクロールして見る
- 長いラベルは行数が増える。設計時の計測では、fixture の `Identity` の絵が 11% 高くなった
- タッチのピンチで拡大・縮小する操作と、倍率の保存は入れていない。前者にはボタンで届き、後者は開くたびに決め直す
- トラックパッドのピンチは、小さい `Ctrl` + ホイールを続けて送る形で確かめた。実機では確かめていない（[kompiro の判断](https://github.com/kompiro/karasu/pull/4463#issuecomment-8209457294)）
