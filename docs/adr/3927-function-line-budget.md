---
id: ADR-3927
title: いちばん外側の関数に行数の上限を設け、超えている関数は関数ごとに pin する
status: accepted
date: 2026-12-30
topic: build
related_to: [ADR-3344]
assumptions:
  - "file: scripts/lint/function-budget.json"
  - "symbol: scripts/lint/function-budget.ts :: functionLengths"
  - "grep: package.json :: \"lint\": \"oxlint .*lint:function-budget"
  - "file: .claude/rules/line-budget.md"
---

# ADR-3927: いちばん外側の関数に行数の上限を設け、超えている関数は関数ごとに pin する

- **日付**: 2026-12-30
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3927](https://github.com/kompiro/karasu/issues/3927)
  - ファイルの行数予算: [ADR-3344](3344-source-line-budget.md)

## 背景

ADR-3344 の行数予算はファイル単位なので、ファイルを分けて予算に収めても、長い関数はそのまま残せる。`layout.ts` は
#3440 で 600 行以下になったが、その大半は `layoutInner` 1 つである。2026-12-30 の時点で、いちばん外側の関数のうち
52 個が 150 行を超え、最長は `useHistoryNavigation` の 583 行だった。

## 決定

`packages/*/src` のいちばん外側の関数に 150 行の上限を設け、すでに超えている関数は `<ファイル>::<関数>` ごとに現在の行数で pin する。

- 検査は `scripts/lint/function-budget.ts`、上限と pin は `scripts/lint/function-budget.json` に置く
- `pnpm lint` の中で走らせる。CI の Check と pre-push はどちらも `pnpm lint` を呼ぶので、両方で落ちる
- pin は関数の現在の行数と等しくなければ落ちる。伸びたときだけでなく、縮んで pin が高く残ったときも落ちる
- 対象のファイルは ADR-3344 と同じ。中の関数の行は外側の関数の行数に入れ、別には数えない
- 運用の規則は `.claude/rules/line-budget.md`

## 理由

- **関数ごとに pin しないと、長い関数のあるファイルが柵の外に出る。** oxlint 1.99.0 は `max-lines-per-function` を
  持つが、override で変えられる上限はファイル単位である。`useHistoryNavigation` のために 583 行にすると、同じファイルの
  ほかの関数も 583 行まで伸ばせる
- **外側の関数だけを数えれば足りる。** 中の関数が伸びれば外側も伸びて落ちる。両方を pin すると、1 か所の変更で 2 つの
  pin を直すことになる
- **構文木から数えるので、disable コメントで外せない。** ADR-3344 のように、コメントを探す検査を別に置かなくて済む

## 却下した案

- **oxlint の `max-lines-per-function` をファイルごとの override で使う。** 上の理由のとおり、同じファイルのほかの関数を
  止められない。pin が高く残ったことも検出できない
- **oxlint に数えさせ、その報告を関数ごとの pin と照合する。** `const f = () => {}` の形の関数には報告に名前が無く、
  pin と対応づけられない。disable コメントで報告そのものも消せる
- **pin を `.oxlintrc.json` に置く。** oxlint が読まない項目を設定ファイルに混ぜることになる。このファイルは変更する PR が
  多く、52 行を足すとコンフリクトも増える
