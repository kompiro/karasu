---
id: ADR-4523
title: 図と focus canvas は Tab で 1 回だけ止まり、中は矢印キーで動く
status: accepted
date: 2027-01-01
topic: app-ui
authors: [kompiro]
related_to: [ADR-4495, ADR-3022, ADR-3059, ADR-3932]
scope:
  packages: [app]
  concerns: [accessibility]
assumptions:
  - "symbol: packages/app/src/hooks/useArrowKeys.ts :: useArrowKeys"
  - "symbol: packages/app/src/keyboard/control-rows.ts :: diagramRows"
  - "symbol: packages/app/src/keyboard/control-rows.ts :: canvasRows"
  - "symbol: packages/app/src/state/preview-reveal.ts :: useKeepInView"
  - "grep: .claude/rules/app-ui.md :: ADR-4523"
---

# ADR-4523: 図と focus canvas は Tab で 1 回だけ止まり、中は矢印キーで動く

- **日付**: 2027-01-01
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4523](https://github.com/kompiro/karasu/issues/4523)。止まる場所の単位と、focus canvas もそろえることは、kompiro が実装セッションで決めた
  - [ADR-4495](4495-assist-icon-without-label.md)（カードの操作をボタンとして描く。止まる場所が増えることを「影響」に書いている）
  - [ADR-3059](3059-focus-canvas-drill-down.md)（「↓ 下の階層へ」のボタン。**accepted のまま、決定 4 のうち「カードの次に Tab で止まる」「中心のカードでは、ボタンにだけ止まる」を本 ADR が改める**。ボタンへは矢印キーで移る。決定 4 の残り（Enter / Space、閉じた後の focus、読み上げの名前）と、ほかの決定は有効）
  - [ADR-3932](3932-preview-layers-and-edge-details.md)（focus canvas のカードと線の ⓘ。矢印キーで移る先に入る）
  - 関連 TPL: [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)

## 背景

ADR-4495 で、図のカードの操作がすべてボタンになった。Tab はその 1 つずつに止まるので、service が 8 つの図で 40 か所になり、図の先にある画面へ Tab で進むには、全部を通る必要があった。図が大きくなるほど増える。

また、拡大や移動をした図では、画面の外のボタンにもフォーカスが移った。図はスクロールする領域ではないので、ブラウザは見えるようにしない。

focus canvas（ADR-3022）の中も、カードと線を Tab だけで順に回っていた。

## 決定

**図と focus canvas は、それぞれ Tab で 1 回だけ止まる。中は矢印キーで動く。**

1. **止まる場所**: 最後にフォーカスのあったボタン。まだ無ければ最初のボタン。描き直しのあとは、同じカード（線）の同じボタンに引き継ぐ。focus canvas の両側に出ている接続先では、同じ側のものを優先する。
2. **キー**:

   | キー | 動く先 |
   | --- | --- |
   | ← → | 同じカード（線）のボタンの間。端で止まる |
   | ↑ ↓ | 前後のカード（線）の最初のボタン |
   | Home / End | 最初と最後のボタン |
   | Enter / Space | フォーカスのあるボタンを押す（今までどおり） |

   矢印キーと Home / End は、修飾キーと一緒に押したときは何もしない。
3. **カードの順**は、描かれた SVG の中の順とする。service の ⊕ はそのカードに属し、広げた service の ⊖ は、枠の中の最初のカードの前に置く。team の枠の ⊕/⊖ と、infra・external の枠の ⊖ は、カードの後に来る。
4. **見えるようにする**: キーボードで移ったボタンが画面の外なら、見えるところまで図を動かす。マウスで押したときと、別のウィンドウから戻ったときは動かさない。focus canvas は自分でスクロールする。
5. **知らせ方**: 図（ボタンのあるときだけ）と絵のグループの読み上げ名で矢印キーを案内し、`docs/tools/app.md` に書く。
6. **範囲は app の中だけ**: `tabindex` は、描いた SVG を app に入れたあとで変える。core の出力は変えない。

## 理由

- **図を通り過ぎる手間が、図の大きさで変わらない。** Tab 1 回で抜けられる
- **ツールバーやメニューと同じ、広く使われている方式である。** フォーカスのある 1 つだけを Tab の対象にする
- **図と focus canvas で同じキーが使える。** 片方だけ変えると、読み手は 2 つの操作を覚えることになる
- **マウスで押したものは、もう見えている。** 押した下で図が動くと、別のものを押したように見える

## 却下した案

- **カードごとに 1 つ止まる。** 40 か所が 8 か所に減るが、カードが 100 枚なら 100 か所になる
- **focus canvas は Tab のまま残す。** 数は少なくスクロールもするので困りにくいが、図とキーの操作が食い違う
- **↑ ↓ を画面上の位置で動かす。** 図のカードは格子に並ばないので、どこへ移るかを読み手が予想しにくく、届かないカードも出うる

## 影響

- 矢印キーを知らない読み手は、Tab だけではほかのボタンに届かない。読み上げ名と docs で案内する
- 図に新しいボタンを足すときは、`control-rows.ts` のどのカードに属するかを確かめる（`.claude/rules/app-ui.md`）
