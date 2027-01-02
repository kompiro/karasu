---
id: ADR-4167
title: モデルを指定しない subagent は Sonnet で動かし、レビューでは /security-review と /branch-review だけを除く
status: accepted
date: 2027-01-02
topic: build
authors: [kompiro]
related_to:
  - ADR-3052
  - ADR-3684
  - ADR-4194
assumptions:
  - "grep: .claude/settings.json :: \"CLAUDE_CODE_SUBAGENT_MODEL\": \"sonnet\""
  - "grep: .claude/skills/branch-review/SKILL.md :: model: inherit"
  - "grep: docs/process/review.md :: レビューの subagent のモデル"
---

# ADR-4167: モデルを指定しない subagent は Sonnet で動かし、レビューでは /security-review と /branch-review だけを除く

- **日付**: 2027-01-02
- **ステータス**: 決定済み
- **関連**:
  - PR [#4167](https://github.com/kompiro/karasu/pull/4167)（起点と実装。元になった Issue は無い）
  - [ADR-3052](3052-review-branch-diff-before-draft-pr.md): 手順 8 の `/engineering:code-review`。本 ADR で Sonnet に変わる
  - [ADR-4194](4194-code-review-in-step-8.md): `packages/` を変える High の PR で `/code-review` も当てる決定。当てることは変えず、動くモデルが Sonnet に変わる
  - [ADR-3684](3684-branch-review-beside-engineering-review.md): 手順 8 の `/branch-review`。動くモデルも変えない

## 背景

Claude Code の使用量のうち、`general-purpose` の subagent が 29% を占めていた。2026-12-20 に、手元に残っていたこのプロジェクトのログを集計したところ、`general-purpose` の起動 427 回のうち 425 回がモデルを指定しておらず、セッションのモデル（Opus）で動いていた。用途はほとんどがレビューで、差分・ADR・文書のレビューが 320 回、Design Doc との照合が 33 回、セキュリティのレビューが 24 回だった。

使用量を減らすために、どの subagent を Sonnet に移し、どれを Opus に残すかを決める必要があった。

## 決定

**モデルを指定しない subagent（組み込みの Explore・Plan と、Agent ツールの fork を除く）は、project の既定（`.claude/settings.json` の `CLAUDE_CODE_SUBAGENT_MODEL`）で Sonnet で動かす。組み込みの `/code-review` もこれに従う。`/security-review` は Opus で、`/branch-review` は呼んだセッションのモデルで動かす。**

起動のしかたは `docs/process/review.md`「レビューの subagent のモデル」が持つ。

## 理由

- **`general-purpose` の起動のほとんどがレビューだった（427 回のうち 377 回）。** 既定を変えれば、起動する側の手順を 1 つずつ直さなくても、モデルの指定を忘れた起動も含めて Sonnet になる
- **`/code-review` も Sonnet にすることは kompiro が選んだ。** この設定は組み込みの `/code-review` も Sonnet に変え、Opus の subagent の中から呼んでも変わらない。Sonnet でも同じだけ見つけるかが分からないことを示し、下の「却下した案」の初めの 2 つと並べて聞いた答えである
- **`/security-review` を Opus に残すことも kompiro が選んだ。** ほかのレビューと同じ既定に任せるかを聞いた答えである
- **`/branch-review` は、既定に従わせず、呼んだセッションのモデルのままにする。** ADR-3684 の試行は 10 本とも Opus 5.6 で動き、セッションはふだん Opus で動いている。ほかのモデルのセッションから呼べば、測っていないモデルで動く

### 動くモデルの確かめ方と結果

Claude Code 2.1.332 の headless のセッションで、設定を入れて起動し、使われたモデルの記録を読んだ。

| 起動 | 親のモデル | 動いたモデル |
| --- | --- | --- |
| Agent ツール、指定なし | Haiku 5.5 | Sonnet 5.5 |
| Agent ツール、`model: "opus"` | Opus 5.6 | Opus 5.6 |
| Agent ツール、`model: "opus"` | Haiku 5.5 | Opus 5.5 |
| fork するスキル、指定なし | Haiku 5.5 | Sonnet 5.5 |
| fork するスキル、`model: opus` | Opus 5.6 | Opus 5.5 |
| `/branch-review`、`model: inherit` | Haiku 5.5 | Haiku 5.5 |
| `/code-review high` | Opus 5.6 | Sonnet 5.5 |
| `/code-review high` を Opus の subagent の中で | Haiku 5.5 | Sonnet 5.5 |
| `/security-review` を Opus の subagent の中で | Haiku 5.5 | Opus 5.5。ただし、スキルが起動した 2 つの subagent は Sonnet 5.5 |
| 同じ。中の subagent にも `model: "opus"` を渡すよう prompt に書く（2 回） | Haiku 5.5 | すべて Opus 5.5 |

設定を入れないと、`/code-review high` は親のモデルで動いた。

ここから、例外の書き方が 2 つとも決まった。

- `/security-review` は、指摘を探す・ふるい分ける subagent を自分で起動し、そこにモデルを指定しない。外側の subagent を Opus で起動するだけでは、その部分が Sonnet で動く。だから prompt にも書く
- `/branch-review` は fork するスキルなので、モデルを書かないと Sonnet で動く。frontmatter は `model: opus` ではなく `model: inherit` にした。`opus` と書くと、Opus 5.6 のセッションから呼んでも Opus 5.5 で動き、試行のときより古いモデルになる

### 分かっていないこと

- `/engineering:code-review` と `/code-review` が Sonnet でどれだけ指摘を見つけるかは測っていない。Design Doc との照合が Sonnet でどれだけずれを見つけるかも同じである。ADR-4194 と ADR-3684 の試行の数字は、どのレビュアーも Opus で動いたときのものである
- 設定を入れたあとの使用量は、まだ見ていない

## 影響

- 手順 8 の `/engineering:code-review` と、Design Doc との照合は、Sonnet で動く
- レビュー以外の subagent（リバースの調査、翻訳や分類の一括処理など）も、指定しなければ Sonnet で動く。組み込みの Explore・Plan と、Agent ツールの fork は既定に従わない
- Claude Code 2.1.251 より前では、起動時の指定とスキルの `model` よりこの設定が優先される。古い版では `/security-review` も `/branch-review` も Sonnet で動く（公式ドキュメントの記述による。古い版では動かしていない）。最低の版は宣言しない
- この設定を足すか値を変えると、開いているセッションにも効く。セッションが読んでいるチェックアウトの `.claude/settings.json` が更新されると、その後に起動する subagent から変わる。**設定を消すだけでは、開いているセッションには効かず、開き直すまで Sonnet のままである。** PR #4167 を revert するときがこれに当たる。開いているセッションもすぐに戻したいときは、消さずに値を `inherit` にする（3 つとも公式ドキュメントにあり、2.1.332 の headless のセッションで確かめた）

## 却下した案

- **既定は変えず、Sonnet のレビュー用の agent を `.claude/agents/` に 1 つ置く**: 差分・ADR・文書のレビュー（多くは `/engineering:code-review`）と Design Doc との照合（427 回のうち 353 回）だけをそれで起動し、ほかは Opus のまま残す。Claude が勧めた案で、`/code-review` は測ったときのモデルのままになり、例外の説明も要らない。agent の指定を忘れると Opus で動き、翻訳やリバースの subagent の使用量は減らない。kompiro は既定を変えるほうを選んだ
- **既定を Sonnet にし、`/code-review` をやめる**: 使用量はさらに減る。ADR-3684 の試行では、`/code-review` だけが見つけた本物の指摘が 10 本の PR で 7 件あり、それを失う。ADR-4194 も覆すことになる
- **`/security-review` も Sonnet で動かす**: 例外が 1 つ減り、起動の指定も要らなくなる。CodeRabbit CLI、CodeRabbit のラウンド、検証のセッションと並ぶ確認の 1 つだから、という理由で Claude が勧めた案である。kompiro は Opus に残すことを選んだ
