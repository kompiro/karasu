---
id: ADR-4474
title: 関数の行数の pin を下げるか消すだけの変更は、PR を High にしない
status: accepted
date: 2026-12-31
topic: build
related_to: [ADR-3286, ADR-3927]
assumptions:
  - "symbol: scripts/review/tier.ts :: functionBudgetTier"
  - "file: scripts/lint/function-budget.json"
---

# ADR-4474: 関数の行数の pin を下げるか消すだけの変更は、PR を High にしない

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4474](https://github.com/kompiro/karasu/issues/4474)
  - 段階の決め方: [ADR-3286](3286-risk-based-review-tiers.md)
  - 関数の行数の上限と pin: [ADR-3927](3927-function-line-budget.md)

## 背景

ADR-3286 は `scripts/lint/**` を High にする。ADR-3927 の pin の表もそこにあり、pin のある関数を縮めた PR は同じ PR で
pin を下げなければならない。このため、関数を短くしただけの PR が pin の 1 行で High になった（#4467）。ADR-3927 では
この影響を考えていなかった。

## 決定

`scripts/lint/function-budget.json` の段階は、変更の前と後の内容を比べて決める。既存の pin を下げるか、pin の行を消すだけなら
Medium、それ以外は High とする。比べるのは JSON として読んだ値で、値の変わらない書き換え（空白など）も Medium になる。

- High のままにするのは、pin を上げる、行を足す（rename・移動でのキーの書き換えを含む）、上限を変える、ファイルを足すか消す、
  どちらかの側を読めないか形が違う場合
- `scripts/lint/**` のほかのファイルの段階は変えない

## 理由

- **下げるか消すだけなら、検査は厳しくなる方にしか動かない。** 行を消した関数は既定の上限に収まっていなければ落ちる
- **Low ではなく Medium にする。** 関数を縮める PR は `packages/` に触れて Medium 以上になるので、Low にしても軽くならない。
  Low にすると、表だけを変える PR が人間を通らずにマージされる
- **rename での書き換えは High のままにする。** 行の追加と見分けるには、関数が同じものかをソースから判定する必要がある

## 却下した案

- **表を `scripts/lint/` の外へ移す。** パスだけで Medium になるが、pin を上げる変更や上限の変更まで軽くなる
