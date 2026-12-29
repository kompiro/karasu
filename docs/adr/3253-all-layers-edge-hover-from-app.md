---
id: ADR-3253
title: 全レイヤー表示のエッジの hover は、アプリが iframe に規則を渡して実現する
status: accepted
date: 2026-12-29
topic: renderer
refines: [ADR-2632, ADR-3090]
scope:
  packages:
    - app
  concerns: []
assumptions:
  - "symbol: packages/app/src/components/AllLayersFrame.tsx :: AllLayersFrame"
  - "symbol: packages/app/src/components/focus-canvas/node-focus.ts :: edgeMarkHoverCss"
  - "grep: packages/app/src/styles/index.css :: components/edge-hover\\.css"
  - "grep: packages/app/src/components/AllLayersFrame.tsx :: edge-hover\\.css\\?raw"
  - "file: packages/e2e/tests/at-3253-all-layers-edge-hover.spec.ts"
---

# ADR-3253: 全レイヤー表示のエッジの hover は、アプリが iframe に規則を渡して実現する

- **日付**: 2026-12-29
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3253](https://github.com/kompiro/karasu/issues/3253)
  - [ADR-2632](./2632-edge-hover-affordance.md): 範囲外として残した「app の all-layers」を、この ADR が埋める
  - [ADR-3090](./3090-crossing-marks-follow-edge-focus.md): 交差マークの減光を、層が並ぶ図に広げる
  - AT [3253](../acceptance/3253-all-layers-edge-hover.md)

## 背景

通常のプレビューでは、エッジに hover するとそのエッジが太くなり、ほかのエッジが沈む。「全レイヤー表示」では何も起きなかった。
図が `srcDoc` の iframe に描かれ、アプリの CSS が届かないためである。SVG の構造（hit-line と `krs-edge`）はもともと揃っていた。

## 決定

1. **hover の規則を `edge-hover.css` に分け、両方がそれを読む。** 通常のプレビューは `index.css` から import し、`AllLayersFrame` は
   同じファイルの文字列を `srcDoc` の `<style>` に入れる。図は規則の対象の `.preview-container` で包む。
2. **エクスポートする SVG は変えない。** 規則は iframe の文書に入り、SVG には入らない。
3. **`edge-hover.css` には、iframe でも成り立つ規則だけを置く。** iframe に無い `var()` と、iframe に無い操作の予告
   （右クリックのメニューを示す `cursor` など）は `preview.css` に残す。
4. **交差マークの減光は、アプリが図から CSS を作って行う（`edgeMarkHoverCss`）。** エッジに hover したらすべてのマークを沈め、
   hover したエッジのマークだけを、エッジの番号ごとの規則で戻す。番号は 1 つの層の中でだけ一意なので、戻すのは hover した
   エッジと同じ層のマークに限る。
5. **沈めるのは、すべての層のエッジである。** 規則が図全体を 1 つの `svg` として見るためで、通常のプレビューの「ほかは沈む」と同じ読み方になる。

## 理由

- 規則を写して 2 つ持つと、片方だけが変わる（TPL-1983）。#2632 の修正が iframe に届かなかったのと同じずれになる。
- iframe の sandbox は `allow-scripts` を持たないので、図の中でスクリプトは動かない。CSS だけなら、sandbox を緩めずに、どの
  ブラウザでも同じに効く。
- マークを明るいまま残すと、沈んだエッジの経路をなぞり続け、hover したエッジのものに見える（ADR-3090 の背景と同じ）。

## 却下した案

- **`buildAllLayersSvg` が SVG に `<style>` を入れる**: エクスポートしたファイルでも hover が効くようになるが、ほかのエクスポート
  （drill-down、all-views）は hover の規則を持たないので、これだけが違う振る舞いになる。規則の元も core とアプリに分かれる。
- **iframe をやめて、図を直接描く**: 境界は無くなるが、図の id とスタイルが通常のプレビューとぶつからないように分ける仕組みが別に
  要る。hover のためだけには大きい。
- **交差マークの減光を、アプリが iframe の文書に付けるリスナーで行う**: 通常のプレビューと同じ作り方で、規則の数も増えない。
  しかし WebKit は、`allow-scripts` の無い iframe に親が付けたリスナーを動かさない
  （[WebKit bug 218086](https://bugs.webkit.org/show_bug.cgi?id=218086)）。Safari では線だけが沈み、マークが明るいまま残る。

## 影響

- ADR-3090 は、エッジ 1 本ごとの規則を CSS で生成する案を、規則が千個を超え出力 SVG が大きくなるとして却下した。ここでは規則を
  出力 SVG に入れず、番号を層の間で共有するので、数は「マークを持つエッジが最も多い層」の本数で済む（`examples/` では最大 8）。
  300 本のエッジの層を 20 枚重ね、300 個の規則を付けた合成の図で、hover が移るたびのスタイルの再計算は約 170 ms だった
  （Chromium。マークの規則が無ければ約 15 ms）。
