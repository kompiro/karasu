---
id: TPL-4087
title: "文字幅の見積もりで決めた配置は、見積もりではなく描かれた幅で確かめる"
status: active
date: 2026-12-20
applicable_to:
  - "`estimateTextWidth` / `charDisplayWidth` などの見積もりで、折り返しの位置・領域の幅・隣の要素までの間隔を決める描画"
  - "見積もりを使う関数の単体テストが、同じ見積もりで結果の幅を測っているもの"
known_consumers:
  - focus-canvas
discovered_from:
  - issue: "#4087"
  - root_cause_file: "packages/app/src/components/focus-canvas/build.ts"
related_to:
  - TPL-3180
topic: app-ui
scope:
  packages:
    - app
    - core
---

# TPL-4087: 文字幅の見積もりで決めた配置は、見積もりではなく描かれた幅で確かめる

## 観点

karasu の描画は、ブラウザに測らせずに文字幅を見積もって配置を決める（どの実行環境でも同じ入力が同じ配置になるようにするため）。見積もりが描かれる幅より短いと、折り返した行が決めた領域からはみ出し、隣の要素に重なる。

見積もりを使う関数を、同じ見積もりで測るテストは、この誤りを見つけられない。見積もりが短くても、テストも同じだけ短く測るので、必ず通る。誤りを見つけるのは、ブラウザが描いた幅（`getComputedTextLength()`・`getBoundingClientRect()`）を測るテストか、見積もりと独立に決めた数（「12 px の CJK 文字は 16 文字で 192 px」）で確かめるテストである。

発見事例（#4087）: focus canvas は当時、ラベルを 300 px で折り返していた。core の edge ラベルの見積もりは、12 px の CJK 文字を 10.8 px、Latin 文字を 5.76 px と数えていた。描かれる幅は CJK が 12 px、Latin が 6 px 台なので、行いっぱいの日本語のラベルは約 323 px で描かれ、隣のカードの下に入った。`wrapLabel` の単体テストは同じ `labelTextWidth` で行の幅を測っていたので通っていた。

## 想定される失敗モード

- 折り返した行が領域からはみ出し、隣のカード・線・ラベルの下に入る
- 見積もりで大きさを決めた当たり判定の領域（[TPL-3180](TPL-3180-svg-control-hit-area-is-its-region.md)）が、描かれた文字の端まで届かない
- 日本語でだけ、または英語でだけ起きる。見積もりの誤差は文字の種類ごとに違うので、片方の言語のテストでは見つからない

## チェックリスト

見積もりで配置を決める描画を足す・見積もりの係数を変えるときに確認する:

- [ ] 実ブラウザで、描かれた幅（`getComputedTextLength()` か `getBoundingClientRect()`）が、見積もりで決めた領域に収まることをテストした
- [ ] そのテストに、日本語と英語の両方の長いラベルを入れた
- [ ] 単体テストは、見積もりの関数で結果を測るのではなく、見積もりと独立に決めた数（文字数・px）で確かめた
- [ ] 足したテストが修正前のツリーで落ちることを確認した [judgment]

## 既知の対処パターン

- **見積もりを、ふつうの文の描かれる幅より短くならない値にする**（#4087）。focus canvas のラベルは、Latin 文字を 0.6 em、CJK 文字を 1 em、絵文字と記号（BMP の外の文字と、U+2190〜U+2BFF の矢印・記号・dingbats）を 1.25 em と数える（`packages/app/src/components/focus-canvas/label.ts`）。core の `estimateTextWidth` に、CJK 文字の幅を渡す省略可能な引数を足した。dense fixture の英語のラベルで、描かれた幅は見積もりの 0.93 倍以下、日本語は 1.0 倍（Chromium の sans-serif）。上限ではないので、長い数字の並び、M・W の並び、ダッシュの並びは見積もりより広く描かれる
- **折り返しの見積もりと、隣の要素を離す幅を分ける**（#3181）。欄の幅をラベルに合わせて詰めると、見積もりの不足がそのまま重なりになる。欄の幅には、大文字・数字・記号を実際の字幅の上限で数えた `labelDrawnWidth` を使う

## 関連テスト

- `packages/e2e/tests/at-4087-focus-label-fits-zone.spec.ts` › `AT-4087 a long label on the focus canvas stays inside the label zone, at its own size`・`…, at 0.75`: 日本語と英語の長いラベルの各行が、描かれた幅で 200 px 以下で、どのカードとも重ならない。原寸と 0.75 倍で確かめる
- 同じ spec › `AT-4087 a short label in capitals or digits stays off the card beside it`: 大文字だけ・数字だけの短いラベルが、隣のカードから 10 px より離れている
- `packages/app/src/components/focus-canvas/label.test.ts` › `wrapLabel`: CJK 文字は 1 行に 16 文字、長い Latin の単語は 41 文字、絵文字と記号は 20 文字
- `packages/e2e/tests/at-3035-description-fills-card.spec.ts`: カードの長い description の各行を、日本語と英語で、ブラウザが描いた幅で測る
