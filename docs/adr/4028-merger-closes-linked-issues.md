---
id: ADR-4028
title: Low PR merger の App に Issues の書き込み権限を足し、マージした PR の Closes で Issue が閉じるようにする
status: accepted
date: 2026-12-13
topic: build
authors: [kompiro]
depends_on:
  - ADR-3673
related_to:
  - ADR-3271
  - ADR-3818
scope:
  packages: []
  concerns: [ci, security]
assumptions:
  - "grep: .github/workflows/low-pr-merger.yml :: permission-issues: write"
  - "grep: scripts/ci/low-pr-merger-triggers.test.ts :: permission-issues: write"
  - "symbol: scripts/review/await-low-merge-flow.ts :: openIssues"
  - "grep: .claude/rules/adr.md :: openIssues"
  - "The low-pr-merger App has Issues write, approved on its kompiro/karasu installation"
---

# ADR-4028: Low PR merger の App に Issues の書き込み権限を足し、マージした PR の Closes で Issue が閉じるようにする

- **日付**: 2026-12-13
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4028](https://github.com/kompiro/karasu/issues/4028)、設計 PR [#4037](https://github.com/kompiro/karasu/pull/4037)（本 ADR に集約し削除: `docs/design/merger-closes-linked-issues.md`）、実装 PR [#4040](https://github.com/kompiro/karasu/pull/4040)
  - [ADR-3673](3673-low-pr-merger-workflow.md)（merger と App。**accepted のまま、App の権限だけを本 ADR が改める**）
  - [ADR-3271](3271-close-issue-with-pr.md)（実装 PR は `Closes #N` で Issue を閉じる）、[ADR-3818](3818-trial-pr-keeps-issue-open.md)（`Refs #N` で Issue を残す PR）
  - 関連 TPL: [TPL-3673](../test-perspectives/TPL-3673-privileged-workflow-treats-pr-as-data.md)（実装 PR で観点を 1 つ足した）、[TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)

## 背景

Low の PR #4026 は本文に `Closes #3673` を持ち、GitHub も #3673 を閉じる Issue として認識していた（`closingIssuesReferences`）。それでも、Low PR merger が 2026-12-12 にマージした後、#3673 は open のまま残り、手で閉じた。エラーはどこにも出なかった。

ADR-3271 は、PR と Issue が同時に閉じることで Issue の open / closed がそのまま作業の残りを表す、としている。merger がマージした PR では、これが黙って破れていた。

ADR-3673 は App の権限を Contents と Pull requests の write だけにしていた。人がマージした PR では同じ書き方の `Closes` が効いていたので、Issue を閉じる操作がマージした名義の権限で行われ、App にその権限が無いことが原因だと見立てた。GitHub の公式文書には、マージする側に要る権限の記載を見つけられなかった。同じ症状が Issues の write を足して直ったという利用者の報告はあった（2019 年、GitHub の community。#4028 のコメントに引いた）。

## 決定

**App `low-pr-merger` に Issues の write を足し、merge job のトークンで `permission-issues: write` を求める。Issue を閉じるのは GitHub に任せ、`await-low-merge.ts` は閉じなかった Issue を知らせるだけにする。**

1. **App の権限は Contents・Pull requests・Issues の write の 3 つにする。** ADR-3673 の「Contents と Pull requests の write だけ」を改める。Workflows を渡さないこと、install 先、鍵の置き場所は変えない。トークンが求める権限がこの 3 つちょうどであることは `scripts/ci/low-pr-merger-triggers.test.ts` が見る
2. **`await-low-merge.ts` の `merged-by-merger` に `openIssues` を足す。** PR が閉じるはずの Issue のうち open のものを `owner/repo#N` の形で並べる。マージの直後は GitHub が閉じる前のことがあるので、open があれば 30 秒後に 1 回だけ読み直す。読めなければ `null` とし、空とは分ける（TPL-2786）
3. **スクリプトは読み取りだけのままにする。** 空でなければ、Low の PR を作ったセッションが手で閉じて kompiro に知らせる。手順の正本は `.claude/rules/adr.md`「ADR PR のマージ（Low PR merger）」

### 戻し方

実装 PR（#4040）を revert してから、App の権限を外す。`create-github-app-token` は App に無い権限を求めるとトークンを作れないので、逆の順では merge job が失敗し、Low の PR が 1 本もマージされなくなる。

## 理由

- **足すものが権限 1 つで済む。** 閉じる処理と、その重複・失敗・再実行の扱いを自分で持たない。Issue には、人がマージしたときと同じく、どの PR で閉じたかが残る
- **セッションが終わっていても閉じる。** マージをセッションに依存させないという ADR-3673 の目的に沿う
- **鍵で増える範囲は、今の範囲に比べて小さい。** いまの鍵でも、ファイルを commit して PR を開き、required check が通れば `main` にマージできる（ADR-3673「代償」）。#4022 が狭めようとしている deploy の secret に届く経路は、Issues の権限では増えない

### 代償

- **鍵が漏れたとき、Issue の書き換えから Claude のセッションを誘導する経路ができる。** Issues の write があれば、既にある Issue の本文・コメント・ラベルを書き換えられる。セッションは Issue を作業の依頼として読み、kompiro の認証情報で動く。次の理由で、知ったうえで受け入れる
  - 鍵を持つ者は、いまでもセッションが従う `CLAUDE.md` や `.claude/` を変えて `main` に入れられるので、届く先は増えない
  - `issues` や `issue_comment` で起動する workflow は無い。**足すときは、この点を評価し直す**
  - ラベルや本文を読む仕組み（`bug` ラベルでテストを求める Review tier、`release` ラベルの Issue があると止まるリリース準備、その Issue の本文から release のブランチを選ぶ `release-confirm.yml` など）は誤らせられるが、鍵がいま直接できることは超えない
- **閉じなかったことに気づけるのは、待っているセッションがあるときだけである。** 権限が外れたときは merge job が失敗するので run で分かるが、GitHub がほかの理由で閉じないときはエラーが出ない
- **別の repo の Issue を指す `Closes` は、閉じないと見ている。** App は `kompiro/karasu` にしか入っていない。Low の PR にはまだ例が無く、試してはいない。`openIssues` には出るので、セッションが手で閉じる
- **`Closes` がコミットメッセージにだけある PR は、`openIssues` に出ない。** `closingIssuesReferences` に入らないためである。PR の本文に書くのが決まり（ADR-3271）なので対象にしない

## 却下した案

- **マージの後に、`GITHUB_TOKEN` で Issue を閉じる job を足す**: App の鍵は何も得ず、閉じられなければ run が失敗する。ただし GitHub が自動で行うことをスクリプトとテストで持ち続けることになり、マージの後に run が止まると、次の run はマージ済みの PR を見ないので Issue が残る（PR の close で起動する `pull_request_target: closed` の workflow にすれば避けられるが、スクリプトを持ち続けることは変わらない）。権限を足しても閉じなかったときの行き先として残していたが、下のとおり閉じたので使わなかった
- **手順で確かめて手で閉じる**: 権限は増えないが、PR を作ったセッションが終わっていれば誰も閉じない。ADR-3673 の目的から戻る
- **Low の PR では `Closes` を使わない**: ADR-3271 に反する。Low の PR だけで終わる Issue が毎回 open のまま残る

## 確かめたこと

見立ては本番で確かめた。#4040 のマージの後、`Closes` を持つ Low の PR を merger が初めてマージしたのは #4073（`Closes #3896`）である。

| | #4026（権限なし、2026-12-12） | #4073（権限あり、2026-12-13） |
| --- | --- | --- |
| `permission-issues: write` | 求めていない | 求めた（run 49119489508） |
| Issue | #3673 は open のまま残り、kompiro の名義で手で閉じた | #3896 は、マージの約 1 秒後に `low-pr-merger[bot]` の名義で、#4073 によって閉じた |

#4073 では、squash commit のメッセージにも `Closes #3896` があった（#4026 の commit は `Refs #3673` だけ）。それでも PR の本文の `Closes` が効いたと判断したのは、GitHub が #3896 を閉じたものを commit ではなく PR #4073 と記録しているからである。commit にだけ書いて閉じた過去の Issue（#2513 など）では、commit と記録されている。本 ADR の PR は `Closes #4028` を本文にだけ書き、commit には書かない。

`await-low-merge.ts 4073 --once` は `merged-by-merger` と `openIssues: []` を返した。`openIssues` に Issue が載る場合と `null` になる場合は、本番では見ておらず、ユニットテストだけで固定している。

受け入れテスト（AT）は作らなかった。変わるのは開発の運用だけで、vitest と上の本番の例で確かめた。

## Issue を閉じる時点の例外

実装 PR（#4040）は `Refs #4028` とし、本 ADR の PR が `Closes #4028` で閉じる。実装 PR で閉じる ADR-3271 と、ADR-3818 の書き方から外れる例外である。見立てが本番で確かめられるまで #4028 が直ったとは言えず、外れていれば同じ Issue で別の案を進めるため、そうした。ほかの PR の先例にはしない。

## Design Doc とのずれ

- **本番での確認**: Design Doc は、先に例が現れなければ ADR の PR の `Closes #4028` で確かめるとしていた。実際には #4073 が先に現れたので、本 ADR は確認の結果を持って昇格した
