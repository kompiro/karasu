---
id: ADR-4194
title: packages/ を変える High の PR では、手順 8 で組み込みの /code-review も 1 回当てる
status: accepted
date: 2027-01-01
topic: build
authors: [kompiro]
refines: [ADR-3052]
related_to:
  - ADR-3286
  - ADR-3818
  - ADR-4160
assumptions:
  - "grep: docs/process.md :: /code-review high"
  - "grep: docs/process/review.md :: /code-review high origin/main\\.\\.\\.HEAD"
---

# ADR-4194: packages/ を変える High の PR では、手順 8 で組み込みの /code-review も 1 回当てる

- **日付**: 2027-01-01
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4194](https://github.com/kompiro/karasu/issues/4194)（起点）、PR #4227（試行の設計）、PR #4252（試行の開始）
  - Issue [#3684](https://github.com/kompiro/karasu/issues/3684)（同じ手順 8 で `/branch-review` を測る計画）
  - [ADR-3052](3052-review-branch-diff-before-draft-pr.md): 手順 8 を `/engineering:code-review` にした決定。本 ADR はその隣にレビュアーを 1 つ足す
  - [ADR-3286](3286-risk-based-review-tiers.md): 段階とローカルレビューの記録
  - [ADR-3818](3818-trial-pr-keeps-issue-open.md): 試験の前に基準を決める
  - [ADR-4160](4160-review-md-rules-from-tpls.md): `/code-review` が読む `REVIEW.md`

## 背景

PR #4170 の修正前のコミットに `/code-review high` を当てたところ、`/engineering:code-review` と指摘が 1 件も重ならず、どのレビュアーも出していなかった本物の問題が 2 件見つかった。根拠が PR 1 本だったので、手順を変える前に、測ることと採否の基準を決めて試行した。

基準は試行の前に次のとおり決めた。数えるのは、条件に当たる PR のうち作った順に最初の 10 本である。

- **残す**: `/code-review` だけの本物がある PR が 3 本以上
- **やめる**: 1 本以下
- **2 本のとき**: 中身と費用を見て kompiro が決める
- **置き換え**（`/engineering:code-review` を外す）を問いにするのは、`/engineering:code-review` だけの本物がある PR が 1 本以下のときだけ

## 決定

**手順 8 に入る時点で段階が High で、差分に `packages/` の下のファイルがある PR では、`/engineering:code-review` の 1 回目と同じ HEAD に、指摘を直す前に、`/code-review high origin/main...HEAD` を 1 回当てる。** `/engineering:code-review`、CodeRabbit CLI、PR での CodeRabbit のレビューは今のまま残す。Medium の PR には広げない。

当て方と記録の書き方は `docs/process/review.md` が持つ。

## 理由

### 試行の結果

比べたのは、同じ HEAD を見た `/engineering:code-review` の 1 回目と `/code-review` だけである。「本物」は、直したか、Issue にしたか、別の問題として残した指摘をいう。

| PR | `/code-review` の指摘 | うち本物 | `/code-review` だけの本物 | `/engineering:code-review` の指摘（すべて本物） | `/engineering:code-review` だけの本物 |
| --- | --- | --- | --- | --- | --- |
| #4265 | 0 | 0 | 0 | 1 | 1 |
| #4267 | 5 | 4 | 2 | 5 | 2 |
| #4276 | 2 | 2 | 1 | 2 | 1 |
| #4287 | 1 | 1 | 0 | 1 | 0 |
| #4290 | 4 | 4 | 3 | 4 | 3 |
| #4301 | 5 | 5 | 4 | 3 | 2 |
| #4307 | 2 | 2 | 1 | 1 | 0 |
| #4325 | 1 | 1 | 0 | 5 | 4 |
| #4336 | 1 | 1 | 0 | 4 | 3 |
| #4338 | 2 | 2 | 1 | 3 | 2 |
| 合計 | 23 | 22 | 12（6 本） | 29 | 18（8 本） |

- **残す基準を超えた。** `/code-review` だけの本物は 10 本のうち 6 本にあった。12 件のうち 4 件は利用者に届く動作（#4267 と #4290）、6 件はテストや検査の穴、2 件は受け入れテストの記録の誤りだった
- **置き換えの基準は満たさない。** `/engineering:code-review` だけの本物が 8 本にあり、多くは文書とコメントの古い記述だった。2 つは違うものを見つけている
- **外れが少ない。** 却下したのは 23 件のうち 1 件だった。最初の 10 本のあと、報告までに同じ HEAD に当てた 24 本でも、79 件のうち却下は 3 件だった
- **費用は受け入れられる。** 最初の 10 本では 1 回あたり平均 3 分半（88〜406 秒）、入力は平均約 220 万トークン（キャッシュ込み）、出力は平均約 2.2 万トークンだった

### 結果の限界

- 指摘が重なるかは、記録の行を読んで決めた
- #4307 は Minor を 1 件直したあとに、最初の差分へ当てていた。外して次の #4339 を入れても 5 本になり、結論は変わらない
- 試行が始まってから 2026-12-31 までに作られた、`packages/` を変える High の PR のうち、記録の `Reviewers:` にも行にも `/code-review` が無いものが 17 本ある（Dependabot、リリース、#4257 の移植を除く）。手順 8 の時点で High でなかったのか、当て忘れたのかは確かめていない。当て忘れを減らすため、試行中は `review.md` にだけあった手順を、`docs/process.md` の手順 8 にも書く

## 影響

- 試行のあいだだけ使った `engineering (same HEAD)` というレビュアーの名前は、もう使わない。過去の PR の記録には残る
- 試行の PR で `/code-review` と `/branch-review` の両方を当てるという決定（PR #4227）は、`/branch-review` を足す前に試行が終わったので、当たる PR が無くなった。`/branch-review` を試すか、何と比べるかは #3684 で決める。同じ HEAD に直す前に当てて、片方だけの本物がある PR を数える上の測り方は、そのまま使える

## 却下した案

- **Medium の PR にも当てる**: 試行のデータは High だけで、Medium で何が見つかるかは測っていない
- **手順 8 の回ごとに当てる**: 費用が回数の分だけ増える。直した箇所は 2 回目以降の `/engineering:code-review` が見る
- **`/engineering:code-review` を `/code-review` に置き換える**: 上の結果のとおり、文書の指摘を失う
- **`review-<N>` のセッションに頼む**: `review-<N>` がいない PR では、結局、実装しているセッションが当てる。fork で動けば、呼んだセッションのツールの記録と発言は渡らないので、実装しているセッションが呼んでよい
