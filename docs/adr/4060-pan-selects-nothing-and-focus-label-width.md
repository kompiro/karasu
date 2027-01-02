---
id: ADR-4060
title: プレビューの図の上のドラッグは文字を選択せず、Relations のラベルは描かれる幅に合わせて折り返す
status: accepted
date: 2026-12-21
topic: app-ui
related_to: [ADR-3883, ADR-3022, ADR-3181]
scope:
  packages: [app, core]
assumptions:
  - "grep: packages/app/src/styles/layout.css :: \\.preview-zoom-clip"
  - "grep: packages/app/src/styles/layout.css :: \\(#4060\\)"
  - "symbol: packages/app/src/components/focus-canvas/label.ts :: labelTextWidth"
  - "symbol: packages/app/src/components/focus-canvas/label.ts :: wrapLabel"
  - "symbol: packages/app/src/components/focus-canvas/label.ts :: LABEL_CJK_WIDTH"
  - "symbol: packages/app/src/components/focus-canvas/label.ts :: LABEL_SYMBOL_WIDTH"
  - "grep: packages/core/src/renderer/rendering-constants.ts :: estimateTextWidth\\(text: string, charWidth: number, cjkWidth\\?: number\\)"
  - "file: packages/e2e/tests/at-4060-pan-selects-nothing.spec.ts"
  - "file: packages/e2e/tests/at-4087-focus-label-fits-zone.spec.ts"
---

# ADR-4060: プレビューの図の上のドラッグは文字を選択せず、Relations のラベルは描かれる幅に合わせて折り返す

- **日付**: 2026-12-21
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4060](https://github.com/kompiro/karasu/issues/4060)（カードからパンを始めると文字が選択される）、[#4087](https://github.com/kompiro/karasu/issues/4087)（Relations のキャンバスの長いラベルが隣のカードの下に入る）
  - 実装 PR [#4178](https://github.com/kompiro/karasu/pull/4178)（2 つを 1 本で直した）
  - 図の中の文字を選択できなくすることについての kompiro の決定: [#4178 のコメント](https://github.com/kompiro/karasu/pull/4178#issuecomment-7911842860)
  - AT: [AT-4060](../acceptance/4060-pan-selects-nothing.md)、[AT-4087](../acceptance/4087-focus-label-fits-zone.md)
  - TPL: [TPL-4060](../test-perspectives/TPL-4060-drag-to-pan-surface-selects-nothing.md)、[TPL-4087](../test-perspectives/TPL-4087-text-width-estimate-checked-against-drawn-width.md)、[TPL-2800](../test-perspectives/TPL-2800-diagram-pane-shared-viewer-affordances.md)、[TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)
  - [ADR-3883](3883-fit-diagram-to-pane.md)（図のパンとズーム。#4060 はその実装中に見つかり、前からある不具合として残した）、[ADR-3022](3022-edge-label-disclosure.md)（edge ラベルの全文を読む場所としての Relations のキャンバス）
  - コード: `packages/app/src/styles/layout.css`、`packages/app/src/components/focus-canvas/label.ts`、`packages/core/src/renderer/rendering-constants.ts`

## 背景

プレビューの見た目の不具合が 2 つあった。

- **#4060**: 図をドラッグしてパンするとき、押した場所がカードの上だと、そのカードの文字が選択された。選択の
  背景色はドラッグを終えても残り、ほかの場所をクリックするまで消えなかった。空いた場所から始めたパンでは
  起きない。図を囲む要素に `user-select` の指定が無く、押したときの既定の動作も止めていなかった。
- **#4087**: Relations のキャンバス（focus canvas）は edge ラベルを 300 px の領域で折り返す。折り返しは文字幅の
  見積もりで決めるが、見積もりに使っていた core の `estimateTextWidth` は 12 px のフォントで Latin を 0.48 em、
  CJK を 0.9 em と数えていた。全角の文字は 12 px（1 em）で描かれるので、300 px と見積もった日本語の行は
  323 px ほどで描かれ、行末が隣のカードの下に入った。英語の行も、見積もりより最大 14% 広く描かれていた。
  `wrapLabel` の単体テストは行の幅を同じ見積もりで測っていたので、この差を見られなかった。

## 決定

**図の上での押下はパンとして扱って図の中の文字は選択せず、Relations のキャンバスのラベルは、ふつうの文でブラウザが
描く幅を下回らない見積もりで折り返して、その見積もりをブラウザが描いた幅で確かめる。**

1. **図を描く枠 `.preview-zoom-clip` に `user-select: none` を付ける。** 詳細パネル、エッジのメニュー、
   Relations のキャンバスはこの枠の兄弟（`.preview-container` の子）なので、文字はこれまでどおり選択して
   コピーできる。system / deploy / org、entity、org tree、team dependencies のペインはどれも `PreviewPane` を
   通るので、同じ規則が効く。
2. **図の中から文字をそのままコピーする手段は無くす。** カードのラベル、説明、entity のフィールド、team の
   チップを押してドラッグすると、選択ではなくパンになる。文字は、詳細パネル（カードをクリック）、Relations の
   キャンバス、エディタのソースから写せる。kompiro はこれを受け入れた（PR #4178 の For Reviewers の (a)）。
   カードのラベルを選択する別の操作（Issue が挙げたダブルクリックなど）は、求められたときに Issue を起こす。
3. **Relations のキャンバスのラベルは、コードポイントごとに 0.6 em（Latin）、1 em（CJK）、1.25 em（絵文字と
   記号）と数える。** 記号は BMP の外と U+2190〜U+2BFF（矢印、各種の記号、dingbats を含む範囲）である。いくつかの
   コードポイントからなる絵文字はそれぞれを数えるので、遅れずに早めに折り返す。測ることと折り返すことは
   `focus-canvas/label.ts` に置く。
4. **core の見積もりは変えず、CJK の幅を渡せるようにする。** `estimateTextWidth(text, charWidth, cjkWidth?)` が
   省略できる CJK の幅を受け取り、すでに受け取れた `charDisplayWidth` へ渡す。既存の呼び出しはそのままで、
   ノードのカードや図の edge ラベルの大きさは変わらない。
5. **空白の無い長い語は、これまでどおりコードポイントで切るが、文字のまとまりの中では切らない。** 結合文字、
   異体字セレクタ、肌の色の修飾子の前と、ゼロ幅接合子の両側では切らない（main は `👍🏽` も分けていた）。
   `Intl.Segmenter` ではなくコードポイントで切るのは、core の `displayEdgeLabel` と同じく、どの実行環境でも
   同じラベルが同じ形で折り返されるようにするためである。
6. **見積もりは、ブラウザが描いた幅で確かめる。** AT-4087 は Chromium で、描かれた各行の幅を
   `getComputedTextLength()` で測り、300 px 以下であることと、どのカードとも重ならないことを確かめる。
   単体テストは見積もりそのものではなく、1 行に入る文字数（CJK 25、Latin 41、絵文字と記号 20）を固定して
   確かめる。

## 理由

- **図の上の押下の意味を 1 つにする。** パンと選択が同じ押下で同時に始まると、パンのたびに選択の色が残る。
  図の文字には、選択以外に読む場所と写す場所（詳細パネル、Relations、エディタ）がすでにある。
- **枠に CSS で付ければ、すべてのペインに 1 か所で効き、フォーカスの移動を止めない。** 押したときに
  `preventDefault()` を呼ぶと選択は止まるが、フォーカスの移動も止まる。
- **見積もりを描かれる幅に寄せれば、どの実行環境でも同じ形で折り返したまま、ふつうの文は領域からはみ出さない。**
  長い数字の並びのように、なお広く描かれる入力は残る（下の「受け入れた制限」）。
  ブラウザで測って折り返すと、フォントの違いで同じラベルが環境ごとに違う形になり、単体テストも描画に
  依存する。
- **core の係数を変えると、Relations とは関係の無いノードのカードまで動く。** CJK の幅を引数で渡せば、
  Relations のキャンバスだけを 12 px で測れる。
- **見積もりで見積もりを測るテストは、ずれを見つけられない。** #4087 はそのために見逃されていた。描かれた幅で
  確かめる観点を TPL-4087 にし、同じ形のずれを `REVIEW.md` の規則で見るようにした。図をドラッグで動かす面が
  文字を選択しない観点は TPL-4060 にし、`packages/app/REVIEW.md` の規則にした。

## 却下した案

- **押したときに `preventDefault()` を呼ぶ:** 選択は止まるが、フォーカスの移動も止まる。
- **Relations のキャンバスでブラウザの描いた幅を測って折り返す:** 環境ごとに折り返しが変わり、同じラベルが
  同じ形にならない（上の理由）。
- **core の CJK の係数そのものを変える:** ノードのカードの大きさまで変わる。
- **ダブルクリックでカードのラベルを選択できるようにする:** カードには今ダブルクリックの動作が無いが、
  2 回のクリックはそれぞれクリックとして働くので、別の設計が要る。求められるまで作らない（決定の 2）。

## 受け入れた制限

- **見積もりは上限ではない。** 長い数字の並び、幅の広い大文字（M、W）やダッシュの並びは、見積もりより広く
  描かれうる。ふつうの文で描かれる幅を下回らない値にした。
- **英語のラベルは、約 52 文字ではなく約 41 文字で折り返す。** その分、Relations のキャンバスのレーンが少し
  高くなる。
- **空白の無い日本語の並びは 1 つの語として丸ごと次の行に送られる。** その前の短い英単語が 1 行に 1 語だけ
  残ることがある（AT-4087 のラベルの `import`）。main でも同じで、どの行も領域に収まって順に読めるので、
  日本語をどこで改行するかは変えなかった。
- **core の `label-max-chars` で切った図の edge ラベルは、色付きの絵文字の直後で切れると肌の色が落ちる。**
  core の `isClusterGlue`（`packages/core/src/renderer/edge-label-disclosure.ts`）が肌の色の修飾子をまとまりに
  数えないためで、この変更の外にある。絵文字は既定の色で描かれ、全文は Relations のキャンバスで読める。
- **図の edge ラベルやカードが、同じ形で描かれた幅からはみ出すかは確かめていない。** 変えたのは
  Relations のキャンバスの見積もりだけである。
