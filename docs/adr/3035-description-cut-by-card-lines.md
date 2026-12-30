---
id: ADR-3035
title: カードの description は文字数でなく、カードの行に収まる分だけを描く
status: accepted
date: 2026-12-29
topic: renderer
refines: [ADR-9007]
related_to:
  - ADR-2366
  - ADR-2803
scope:
  packages:
    - core
  concerns: []
assumptions:
  - "symbol: packages/core/src/renderer/description-summary.ts :: summarizeDescription"
  - "symbol: packages/core/src/renderer/svg-builder.ts :: wrapToWidth"
  - "symbol: packages/core/src/renderer/rendering-constants.ts :: DESC_MAX_LINES"
  - "file: packages/core/src/renderer/description-fills-card.test.ts"
---

# ADR-3035: カードの description は文字数でなく、カードの行に収まる分だけを描く

- **日付**: 2026-12-29
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3035](https://github.com/kompiro/karasu/issues/3035)
  - [ADR-9007](./9007-interactive-svg-rendering.md): 常時表示する description を「1 行・約 50 文字」とした部分を、この ADR が改める。3 つの表示レイヤーと、全文を詳細パネルで出すことは ADR-9007 のまま
  - [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md): 省略した内容へ到達する経路

## 背景

ADR-9007 が 50 文字の上限を決めたとき、カードの description は 1 行だった。その後 #2366 で、カードは description を最大 2 行に
折り返すようになった。2 行には英文で 80 文字ほど入るが、先に 50 文字で切っていたので、2 行目の大半が空いていた。

## 決定

1. **要約（`summarizeDescription`）は長さを切らない。** description の 1 行目を取り、Markdown の記法を外すだけにする。
2. **省略は折り返し（`wrapToWidth`）だけが行う。** カードの幅と行数を知っているのはここで、`…` はその行に収まらないときに
   だけ付く。図形のカードは 2 行、アイコンモードのスロット付きカードは 3 行という行数の上限は変えない。

deploy のカードはもともと要約を通らず、折り返しだけで省略している。論理ビューのカードも同じ規則になる。

## 理由

- 上限が 2 つあると、片方を変えたときにもう片方が残る。今回のずれは、そうして生まれた。上限を行と幅の 1 つにすれば、
  行数や幅を変えても description はそれに付いてくる。
- 文字の幅は種類で違う。同じ 2 行に英文は 80 文字ほど、日本語は 44 文字ほど入るので、1 つの文字数では両方に合わない。
- カードの幅は変わらない。50 文字を超える文は、もとから幅の上限（`DESC_MAX_CONTENT_WIDTH`）に達していた。高さが変わるのは、
  長いラベルや role などでカードが幅の上限より広くなり、50 文字が 1 行に収まっていたときだけで、1 行分高くなる。`examples/` には、
  大きさの変わるカードは無かった。

## 却下した案

- **文字数の上限を 2 行分（80 文字ほど）に上げる**: 日本語では上限が効かず、広いカードでは今と同じ空きが残る。行数や幅を
  変えるたびに合わせ直す必要もある。
- **上限をカードの面積から計算して要約の側で切る**: 折り返しが同じ計算をもう一度するので、結果が同じになるうえに、2 つの
  計算を揃え続けることになる。
