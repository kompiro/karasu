---
id: ADR-4286
title: 書き出した SVG は、svgo の既定の設定を通してもリンクと表示が壊れない形にする
status: accepted
date: 2026-12-27
topic: renderer
authors: [kompiro]
related_to:
  - ADR-22
  - ADR-121
  - ADR-9015
scope:
  packages: [core, cli]
assumptions:
  - "symbol: packages/core/src/renderer/svg-builder.ts :: levelLink"
  - "symbol: packages/core/src/renderer/svg-builder.ts :: svgRoot"
  - "symbol: packages/core/src/renderer/tabbed-bundle.ts :: VIEW_TARGET_CSS"
  - "file: packages/cli/src/svgo-pipe.e2e.test.ts"
---

# ADR-4286: 書き出した SVG は、svgo の既定の設定を通してもリンクと表示が壊れない形にする

- **日付**: 2026-12-27
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4286](https://github.com/kompiro/karasu/issues/4286)（2 つの案の計測と、kompiro が選んだ案）
  - 実装 PR: [#4368](https://github.com/kompiro/karasu/pull/4368)
  - [ADR-121](121-cli-render-command.md)（`karasu render` の出力を `svgo` にパイプする使い方）、[ADR-9015](9015-all-diagrams-bundled-svg.md)（全ビューを 1 つにまとめた SVG）、[ADR-22](22-svg-export-two-phase.md)
  - AT: [0042-cli-render-command.md](../acceptance/0042-cli-render-command.md) の「Pipe to svgo」

## 背景

`karasu render index.krs | svgo -` は、CLI のヘルプが勧める使い方である。ところが svgo の既定の設定を通すと、リンクの飛び先がすべて消え、階層が 1 つだけの図は空になり、タブの色も失われた。svgo はエラーを出さないので、開いて試すまで気づけない。

出力の側を変えるか、壊れない svgo の設定を資料に書くかを、両方の試作を測って比べ、kompiro が決めた。

## 決定

**書き出した SVG は、svgo の既定の設定を通しても、リンクが動き、見た目が変わらない形で出力する。使う人に svgo の設定を求めない。**

- 階層を開くリンクは、`href` と `xlink:href` の両方を持つ（`levelLink`）。svgo は `<a>` の `href` を知らない属性として消すが、`xlink:href` は残す
- 要素を隠す CSS の規則には、必ず `:target` のような、svgo が評価できない条件を付ける。`:not(.class)` は svgo が評価できるので、条件にならない。無条件の「既定で隠す」規則は要素に埋め込まれ、「いつも隠す」に変わる
- タブの既定の色は要素の属性に書き、CSS は開いているタブの色を変える。規則は class で選ぶ。svgo は角の丸くない `<rect>` を `<path>` に変えるので、`rect` で選ぶ規則は当たらなくなる

## 理由

- **勧めているコマンドが、書いてあるとおりに動く。** 利用者が svgo の設定を知っている必要が無い
- **設定に手を出せない場面でも壊れない。** build の途中で svgo が既定のまま走る構成は、資料では救えない
- **費用が小さい。** svgo を通す前のファイルは、98 個のサンプルで 0.3% から 3.7% 大きくなるだけである。svgo を通さない図は、比べた 42 個のビューで変更前とピクセル単位で同じだった

## 却下した案

- **壊れない `svgo.config.mjs` を資料と `--help` に載せる。** `unknownAttrs: false` と `inlineStyles: false` でリンクと表示の切り替えは保てるが、タブの色には `convertShapeToPath` を止める設定も要る。設定がそろっても、資料を読んだ人しか救えない。既定のまま svgo を走らせている利用者の図は、黙って壊れ続ける

## 影響

- リンクや表示の切り替えの CSS を足すときは、この形に従う。`svgo-pipe.e2e.test.ts` が svgo の既定の設定を通した出力を確かめる
- `xlink:href` は SVG 2 で非推奨だが、ブラウザは対応している。`href` があればそちらが優先される
