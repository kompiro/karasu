---
id: ADR-3684
title: 手順 8 の 1 回目は、どの段階の PR でも /engineering:code-review と /branch-review の両方を当てる
status: accepted
date: 2027-01-01
topic: build
authors: [kompiro]
refines: [ADR-3052]
related_to:
  - ADR-3286
  - ADR-3818
  - ADR-4160
  - ADR-4194
assumptions:
  - "file: .claude/skills/branch-review/SKILL.md"
  - "grep: docs/process.md :: /branch-review"
  - "grep: docs/process/review.md :: /branch-review <作業ブランチ名>"
---

# ADR-3684: 手順 8 の 1 回目は、どの段階の PR でも /engineering:code-review と /branch-review の両方を当てる

- **日付**: 2027-01-01
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3684](https://github.com/kompiro/karasu/issues/3684)（起点）、PR #3769（スキルを `main` に入れた）、PR #4535（試行の設計）、PR #4548（試行の結果と、kompiro の答え）
  - [ADR-3052](3052-review-branch-diff-before-draft-pr.md): 手順 8 を `/engineering:code-review` にした決定。本 ADR はその隣にレビュアーを 1 つ足す
  - [ADR-4194](4194-code-review-in-step-8.md): `packages/` を変える High の PR で `/code-review` も当てる決定。本 ADR はこれを変えない
  - [ADR-3286](3286-risk-based-review-tiers.md): 段階とローカルレビューの記録
  - [ADR-3818](3818-trial-pr-keeps-issue-open.md): 試験の前に基準を決める
  - [TPL-2658](../test-perspectives/TPL-2658-agent-write-scope-is-declared-not-prompted.md): 書き込みの範囲は prompt ではなく宣言で決める

## 背景

`/branch-review` は、変更した名前の利用者、日英の対、規則、TPL を差分の外までたどる、karasu 専用のレビュースキルである。PR #3769 で `main` に入ったが、手順 8 からは呼ばれていなかった。

#4194 の試行が済んだ PR を使い、指摘を直す前の同じコミットに `/branch-review` を当てて比べた。問いは「手順 8 の 1 回目の `/engineering:code-review` を `/branch-review` に置き換えるか」で、3 つ目のレビュアーとして足すことは考えないとしていた。基準は試行の前に次のとおり決めた。

- **置き換える**: `/engineering:code-review` だけの本物がある PR が 2 本以下、かつ `/branch-review` だけの本物がある PR が 3 本以上
- **それ以外**: やめて、スキルも消す

結果は前の条件だけを満たさず（5 本）、後の条件は大きく超えた（10 本）。基準に従えば、ほかの 2 つのレビュアーが出さなかった本物の指摘を 10 本で 21 件出したスキルを、消すことになる。kompiro は結果を見て、どちらも採らず、両方を当てることを選んだ。

## 決定

**手順 8 の 1 回目に、段階を問わずすべての PR で、`/engineering:code-review` と同じ HEAD に、指摘を直す前に、`/branch-review` を 1 回当てる。** `packages/` を変える High の PR では、ADR-4194 の `/code-review` も残し、3 つを当てる。2 回目以降（直した箇所の確認）は `/engineering:code-review` だけのままにする。

当て方と記録の書き方は `docs/process/review.md` が持つ。

## 理由

### 試行の結果

対象は #4194 の最初の 10 本で、どれも `packages/` を変える High の PR である。「だけ」は、ほかの 2 つのレビュアーが同じ問題を出していない本物の指摘をいう。

| PR | `/engineering:code-review` だけ | `/code-review` だけ | `/branch-review` だけ |
| --- | --- | --- | --- |
| #4265 | 1 | 0 | 4 |
| #4267 | 0 | 0 | 3 |
| #4276 | 0 | 1 | 1 |
| #4287 | 0 | 0 | 2 |
| #4290 | 2 | 2 | 1 |
| #4301 | 1 | 2 | 2 |
| #4307 | 0 | 1 | 1 |
| #4325 | 2 | 0 | 1 |
| #4336 | 0 | 0 | 2 |
| #4338 | 1 | 1 | 4 |
| 合計 | 7（5 本） | 7（5 本） | 21（10 本） |

`/code-review` だけの 7 件は、ADR-4194 の 12 件から、`/branch-review` も出した 5 件（#4267 の 2 件、#4290 の 1 件、#4301 の 2 件）を除いたものである。

| PR | 場所 | 内容 |
| --- | --- | --- |
| #4276 | `packages/core/src/builtins/reference-spec-sync.test.ts` | 2 つの表をまとめて調べるので、形の無いキーワードの行が通る |
| #4290 | `packages/core/src/renderer/anchor-ids.ts` | 2 つの organization のアンカーが重なると、動いていた古いリンクが、最上位を開くリンクに書き換わる |
| #4290 | `packages/app/src/hooks/history-hash.ts` | 新しい形を、非 ASCII の id でパーセントエンコードして渡すテストが無い |
| #4301 | `docs/acceptance/2593-canvas-space-objective.md` | 生成したモデルが測る対象に反応せず、計測の代わりにならない |
| #4301 | `scripts/acceptance/record-addresses.test.ts` | 足した行が種類だけを確かめ、一致した文字列を見ていない |
| #4307 | `scripts/ci/publishable-tarball-policy.test.ts` | 既定の 5 秒の制限の中で `pnpm` を 3 回起動する |
| #4338 | `lefthook.yml` | `docs/spec` の外のリンク先を改名か削除しても、リンクの検査が走らない |

- **どの 1 つを外しても、ほかの 2 つでは見つからない指摘を失う。** 「置き換えるか」という問いは、レビュアーを増やさないことを前提にしていた。結果は、その前提のもとではどちらを選んでも失うものがあることを示した
- **`/branch-review` は、ほかのレビュアーが最後まで出さない指摘を出す。** 21 件のうち 15 件は、2 回目以降や CodeRabbit を含むその PR の記録のどこにも無い。1 件は、診断を出さずに別の宣言の `label` を表示する不具合で、リリースされて残っていた（#4547）
- **外れが少ない。** 48 件の指摘のうち、本物でなかったのは 2 件だった
- **`/engineering:code-review` も残す理由がある。** `/branch-review` とだけ比べると、`/engineering:code-review` だけの本物は 8 件（5 本）あった。古い記述が 4 件、テストの範囲が 2 件、利用者に届く動作が 1 件、今は起きないものが 1 件である。上の表で 7 件なのは、利用者に届く動作の 1 件を `/code-review` も出したからである

### すべての段階で当てる理由

kompiro が選んだ。High 以外での効き目は測っていないが、Medium と Low では CodeRabbit が PR をレビューしないので、`/branch-review` を除くと、読むのは `/engineering:code-review` と CLI だけになる。段階で分けなければ、当てるかどうかの判定も要らない。

### 費用

`/branch-review` は 1 回あたり平均約 6 分（3 分 43 秒〜9 分 18 秒）、入力は平均約 370 万トークン（キャッシュ込み）、出力は平均約 3.2 万トークンだった。2026-12-02 から 2027-01-01 までに `main` へマージした PR のうち、手順 8 を通るもの（Dependabot、再生成、リリースを除く）は約 290 本で、High が 134 本、Medium が 61 本、Low が 60 本、Design が 31 本である。`/engineering:code-review` は並行して動かせるが、`/code-review` と `/branch-review` は 1 つずつ動くので、3 つを当てる PR の 1 回目は約 10 分になる。

### 結果の限界

- 本物かと、同じ問題かの判定は、試行を行った 1 つのセッションがした。各レビュアーを 1 回ずつしか当てていないので、片方だけの指摘のうち、どれだけが回ごとのぶれかは分からない
- 対象は `packages/` を変える High の PR だけで、ほかの段階では測っていない
- `/branch-review` は 10 本とも Claude Opus 5.6 で動いた（試行のセッションの記録で確かめた）。ほかのモデルでは測っていない
- 数え方と、`/engineering:code-review` だけの 8 件、`/branch-review` だけの 21 件の一覧、判定に迷ったものは、PR #4548 の時点の Design Doc（`c98de08c8` の `docs/design/branch-review-trial-on-past-prs.md`）にある。`/code-review` だけの 7 件はそこに無いので、上に一覧を置いた

## 影響

- `render` が書く既定の `Reviewers:` には `/branch-review` を入れない。入れると、当てていない PR でも当てたと書かれ、当て忘れが記録から見えなくなる。当てたレビュアーは `--reviewers` で渡し、記録を作り直すときは前の行を引き継ぐ
- `gh pr ready` のゲートと Review tier は、`/branch-review` を当てたかを検査しない。`/engineering:code-review` と同じく、手順書と記録の自己申告に任せる
- スキルを手順 8 で使えるように直した。呼んだセッションのフォルダによらず対象のブランチの worktree で読み、そこに未コミットの変更があれば報告する。`main` でない base を引数で受け取る。差分が空なら「指摘なし」と書かずに止まる。ほかの場所の `node_modules` をリンクして `pnpm` を走らせない（試行の前の 1 回で、`pnpm` がリンク先を入れ直そうとした）
- **fork のツールは絞らない。** 調べるのに Bash が要り、Bash を渡す限り、編集のツールを外しても書き込みは止まらない（TPL-2658 のいう境界にならない）。「読むだけで行う」は prompt の指示のままである。実装しているセッションと同じ worktree で動くので、書き換えがあれば `git status` に出る

## 却下した案

- **`/engineering:code-review` を `/branch-review` に置き換える**: 基準を満たさない。10 本の合計では、`/code-review` を当てない場合に失うのは 8 件、得るのは 26 件（当てる場合は 7 件と 21 件）で、得るほうが多い。それでも、両方を当てれば失わずに済む
- **やめて、スキルを消す**: 基準に従えばこうなる。基準は 2 つの条件を別々に見るので、失うものと得るものの差を表さない
- **`packages/` を変える High の PR だけで当てる**: 測った範囲と一致し、費用も小さい。ほかの段階では、レビュアーの少なさがそのまま残る
- **High と Medium だけで当てる**: どの段階で当てるかを kompiro に聞いたとき、Claude が勧めた案である。Medium は PR での CodeRabbit のレビューも `/code-review` も無いので効果が見込め、文書だけの Design と Low には当てない、という理由だった。1 か月に約 90 本ぶんの費用が減るが、CodeRabbit がレビューしない Low で、読むのが `/engineering:code-review` と CLI だけのまま残る。kompiro はすべての段階を選んだ
- **`/code-review` を外して 2 つにする**: 1 回あたり約 3 分半と入力約 220 万トークンを減らせるが、`/code-review` だけの 7 件を失う。利用者に届く動作が 1 件、テストや検査の穴が 5 件、受け入れテストの記録の誤りが 1 件だった
- **2 回目以降でも当てる**: 試行が比べたのは 1 回目だけで、直した箇所の確認で役に立つかは測っていない
