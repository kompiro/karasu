---
id: ADR-3673
title: Low の PR は、main に固定した workflow が GitHub App の名義でマージする
status: accepted
date: 2026-12-12
topic: build
authors: [kompiro]
depends_on:
  - ADR-3286
related_to:
  - ADR-3416
  - ADR-3504
  - ADR-3342
  - ADR-2331
  - ADR-1370
  - ADR-3620
  - ADR-3240
  - ADR-4028
scope:
  packages: []
  concerns: [ci, security]
assumptions:
  - "file: .github/workflows/low-pr-merger.yml"
  - "grep: .github/workflows/low-pr-merger.yml :: environment: low-pr-merger"
  - "grep: .github/workflows/low-pr-merger.yml :: ref: main"
  - "symbol: scripts/review/low-pr-merger-flow.ts :: judgeChecks"
  - "symbol: scripts/review/low-pr-merger-flow.ts :: isRegenerationPr"
  - "symbol: scripts/review/low-pr-merger-notice.ts :: noticeFor"
  - "symbol: scripts/review/await-low-merge-flow.ts :: MERGER_LOGIN"
  - "file: scripts/ci/low-pr-merger-triggers.test.ts"
  - "grep: .claude/rules/adr.md :: ## ADR PR のマージ（Low PR merger）"
  - "The repository setting allow_auto_merge is false"
  - "The low-pr-merger environment deploys from main only and is the only place that holds the App key"
  - "The low-pr-merger App has Contents, Pull requests and Issues write, and no Workflows permission"
---

# ADR-3673: Low の PR は、main に固定した workflow が GitHub App の名義でマージする

- **日付**: 2026-12-12
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3673](https://github.com/kompiro/karasu/issues/3673)、設計 PR [#3676](https://github.com/kompiro/karasu/pull/3676)（本 ADR に集約し削除: `docs/design/low-pr-merger-workflow.md`）
  - 鍵の置き場所の spike: [#3678](https://github.com/kompiro/karasu/issues/3678)
  - 実装 PR: [#3695](https://github.com/kompiro/karasu/pull/3695)（判定だけ）、[#3696](https://github.com/kompiro/karasu/pull/3696)（マージ・コメント・報告）、[#3759](https://github.com/kompiro/karasu/pull/3759)・[#3783](https://github.com/kompiro/karasu/pull/3783)（マージを待つスクリプト）、[#3890](https://github.com/kompiro/karasu/pull/3890)・[#3893](https://github.com/kompiro/karasu/pull/3893)（手順から auto-merge を外す）、`kompiro/hane` の PR 114（`start-dev` スキル）
  - マージ後の確認: [#3694](https://github.com/kompiro/karasu/issues/3694)（判定）、[#3698](https://github.com/kompiro/karasu/issues/3698)（マージ）
  - [ADR-3286](3286-risk-based-review-tiers.md)（リスク段階）、[ADR-3504](3504-low-adr-pr-without-draft.md)（Low の ADR の PR は draft を経ずに作る）、[ADR-3416](3416-regenerate-adr-index-daily-pr.md)（毎日の再生成の PR）。**どれも accepted のまま、一部を本 ADR が変える**（下の「既存の ADR で変わる部分」）
  - [ADR-3342](3342-ready-gate-local-review.md)（CLI レビューが済むまで ready と create を拒否するゲート。変えない）、[ADR-2331](2331-adr-automerge-scope.md)（人を通さないマージは差分の性質で判定する）、[ADR-1370](1370-release-flow-actions-driven.md)（Actions の PR 作成は OFF のまま）、[ADR-3620](3620-promotion-swap-sibling-link-and-label.md)（昇格の PR が Low になる条件）
  - 関連 TPL: [TPL-3673](../test-perspectives/TPL-3673-privileged-workflow-treats-pr-as-data.md)（設計 PR で起こした）、[TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md)、[TPL-2658](../test-perspectives/TPL-2658-agent-write-scope-is-declared-not-prompted.md)、[TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)、[TPL-2643](../test-perspectives/TPL-2643-skip-reports-success-without-running.md)、[TPL-1725](../test-perspectives/TPL-1725-gated-test-suite-detection-gap.md)
  - 残る作業: [#3364](https://github.com/kompiro/karasu/issues/3364)（`Review tier` を required にする）、[#4022](https://github.com/kompiro/karasu/issues/4022)（書き込み権限から届く deploy の secret を狭める）

## 背景

PR の段階は機械が決めていた（ADR-3286 の `scripts/review/tier.ts`）が、Low の PR をマージまで運ぶのは Claude のセッションだった。3 つの問題があった。

- **マージが、セッションの振る舞いと auto mode の分類器に依存していた。** 手元に残る記録では、`gh pr merge --auto` の 128 回のうち 3 回が拒否された。#3529 は作成の 6 秒後に拒否され、マージまで約 7 時間かかった
- **native の auto-merge は ruleset の required check しか待たない。** `Review tier` は required ではないので（#3364）、落ちていてもマージされうる。実際に #3386 は、`Review tier` が失敗した 16 秒後にマージされた
- **`Review tier` は PR 側の workflow ファイルで動く**（#3363）。workflow を変えた PR は Low にならないが、その PR に auto-merge を使わないことを守っていたのは手順だった

ふだんの流れは速かった（作成からマージまでの中央値は 1.2 分）。解きたかったのは速さではなく、マージがセッションに依存していることである。

既存の決定のうち、ADR-3416 は「新しい鍵を足さない」ことを利点の 1 つに挙げていた。`GITHUB_TOKEN` の名義でマージすると `main` への push の workflow（`deploy.yml`、`pages.yml` など）が起動しないので、Actions からマージするには別の名義、つまり新しい鍵が要る。本 ADR は、Low のマージについてこの利点を手放すかを判断するものでもあった。

## 決定

**`main` に固定した workflow（`.github/workflows/low-pr-merger.yml`、以下 merger）が open な `risk: low` の PR を判定し、条件がそろった PR を、判定した head の SHA を固定して GitHub App の名義（`low-pr-merger[bot]`）でマージする。Claude は `risk: low` を付けて PR を作るだけにし、native の auto-merge は repo の設定（`allow_auto_merge: false`）で閉じる。**

`risk: low` のラベルは「条件がそろったらマージしてよい」という依頼になる。Low 以外の PR は、これまでどおり kompiro が判断してマージする。

### マージの条件

同じ head の SHA に対して、次をすべて満たすこと。

1. open で、draft でなく、base が `main` で、head が同じ repo にある。毎日の再生成の PR ではない
2. `risk:` のラベルが、ちょうど `risk: low` の 1 つである
3. `main` の `tier.ts check` がその head で通る。差分が Low であること、作成者が信頼リストにいること、ローカルレビューの記録が head を覆っていることは、ここで確かめる
4. ruleset の required check を出すすべての workflow で、最新の結果が `success` である
   - 最新の結果は workflow のファイルとイベントごとに 1 つ取り、新旧は run の id で決める。`Check` は 3 つの workflow が出すので、名前だけで最新を取ると本物の失敗が隠れる。開始時刻は前後することがある（#3472）
   - `skipped`・`cancelled`・`neutral` は通さず、待ちにする。本物の workflow が `skipped` で終わり、skip 用の stub だけが `success` を出している PR があるためである（TPL-2643）
   - どの workflow の run か分からない check run があれば、その名前は数えず「結論なし」にする
5. GitHub が `mergeable` を true と答える

### 判定の結果

| 結果 | 例 | 動き |
| --- | --- | --- |
| 対象外 | draft、base が `main` でない、fork、再生成の PR | 何もしない |
| 待ち | check が走っている、`mergeable` が未計算、判定中に push が入った | 何もしない。30 分動きが無ければ 1 回コメントする |
| 拒否 | check の失敗、差分が Low でない、記録が古い、段階のラベルが 2 つ、コンフリクト | 理由を 1 回コメントする。run は成功 |
| 結論なし | GitHub の API の失敗、required check を読めない | マージせず、run を失敗にする（TPL-2786） |

拒否は待ちと結論なしに優先する。コンフリクトした PR では `pull_request` の workflow が走らないので、待ちを優先すると条件 4 で待ち続ける。1 つの PR で結論が出なくても、残りの PR の判定とマージは続ける。

### workflow の形

- **起動**: required check か `Review tier` を出す workflow の完了（`workflow_run`）と、保険の 10 分ごとの cron。手動の `workflow_dispatch` もあり、これだけは `main` 以外のブランチを選んで起動できるが、鍵は environment の制限で使えない見込みである（dispatch では試していない）。イベントの中身は読まず、どの起動でも open な Low の PR をすべて読み直す。対象の workflow の一覧に漏れが無いことは `scripts/ci/low-pr-merger-triggers.test.ts` が見る。パスの filter は付けない（TPL-1725）
- **judge**: 読み取りだけの `GITHUB_TOKEN`。`main` を checkout し、PR の head は git の object として fetch するだけで、展開も install も実行もしない（TPL-3673）
- **merge**: App の鍵を持つ唯一の job。repo のコードを checkout せず、状態・ラベル・head を読み直してから、REST に `sha` を付けてマージする。判定の後に push があれば GitHub が拒否する。マージに失敗したら PR をもう一度読み、head・状態・ラベルのどれかが変わっていれば次の run に任せ、変わっていなければ run を失敗にする
- **notify**: 鍵なし。`main` を checkout してスクリプトを動かす。PR が書いた文は使わず、理由コードから決まった文面でコメントする。同じ head と理由には 1 回だけ
- **report**: judge・merge・notify のどれかが終わらなかったか、結論の出なかった PR があれば、run を失敗にする

### 鍵

- App の鍵は、`main` からしか使えない environment `low-pr-merger` にだけ置く。repository secret は同じ repo のブランチの `pull_request` の workflow から読めるので使わない。ブランチの workflow が `pull_request` でも `push` でも拒否されることは、同じく `main` に絞った environment `github-pages` を使う spike（#3678）で確かめた
- App の権限は Contents と Pull requests の write だけで、Workflows は渡さない。install 先は `kompiro/karasu` だけにする。App は非公開で、`gh api /apps/low-pr-merger` では読めないので、権限は App の設定画面で確かめる。environment の制限は次のコマンドで確かめる（`main` だけが出る）

  ```
  gh api repos/kompiro/karasu/environments/low-pr-merger/deployment-branch-policies --jq '[.branch_policies[].name]'
  ```

### Claude の手順

- Low の PR を作ったセッションは `scripts/review/await-low-merge.ts <N>` を背景で走らせ、出た `outcome` に従う。このスクリプトは merger と同じ判定をその PR に当てて待つだけで、GitHub には何も書かない。手順の正本は `.claude/rules/adr.md`「ADR PR のマージ（Low PR merger）」
- `gh pr merge` は `--auto` を付けても打たない。`allow_auto_merge` が false でも、required check がそろってすぐマージできる PR では、gh は `--auto` の指定を無視して直接マージするためである。`Review tier` だけが落ちている PR もこれに当たる

### 再生成の PR と #3363（2026-12-12 の kompiro の判断）

- **merger は毎日の再生成の PR をマージしない。** ADR-3416 の routine が引き続きマージする（#3682 は not planned）
- **`Review tier` を `main` に固定した required workflow にする案（#3363）は取りやめる。** 塞ぎたかったのは、PR が書き換えた workflow で判定されて無人でマージされる経路だった。native の auto-merge は閉じており、merger は `main` のコードで判定する

## 止め方

- **1 つの PR を止める**: `risk: low` を外すか、draft に戻す。merge job がラベルを読み直した後に外しても、そのマージは止まらない（`sha` が固定するのは head だけである）
- **全体を止める**: `gh workflow disable low-pr-merger.yml` と、動いている run の `gh run cancel`。disable だけでは、動いている run は止まらない。止めた後に、その間にマージされた PR が無いかを確かめる。Low の PR は open のまま残るだけで、何も壊れない

## 理由

- **マージがセッションに依存しなくなる。** PR を作った後にセッションが終わっても、条件がそろえばマージされる。auto mode の分類器に拒否されることのあったマージの操作も、手順から無くなる
- **判定した差分だけがマージされる。** 判定とマージが同じ SHA を指すので、間に push が入れば失敗する（TPL-3286）
- **段階と記録の判定（条件 3）を、PR が書き換えられない。** 判定のコードも workflow も `main` のものを使うので、`Review tier` が required でないこと（#3364）にも、PR 側のファイルで動くことにも左右されない。条件 4 には下の「代償」の限界がある
- **鍵を足す代わりに、届く経路を 1 つの job に絞った。** 鍵を持つ job は repo のコードを実行しない。トークンは run ごとに作られ 1 時間で切れる
- **App の名義なので、merger のマージを人や routine のマージと見分けられる。** `await-low-merge.ts` も Low の計測（#3380）も、`merged_by` を見るだけで済む

### 代償

- **鍵が 1 つ増える。** 漏れたときに届く範囲は Low に限らない。範囲は設定と workflow からの推論で、試してはいない
  - Contents と Pull requests の write があれば、workflow 以外のファイルを commit して PR を開き、required check が通ればマージできる（approval は 0）
  - たとえば `deploy.yml` は、repo のコードをビルドする job で `CLOUDFLARE_API_TOKEN` を受け取るので、この secret にも届く
  - `CLOUDFLARE_API_TOKEN` には、`spike/**` への push で動く `spike-preview.yml` などからマージなしでも届く。マージすれば、`nest-deploy.yml` の `CLOUDFLARE_NEST_API_TOKEN` と、VS Code 拡張の公開にも届く。公開は、`main` の先端から毎週作る pre-release と、版を上げて `CHANGELOG.md` を変えた push で `release.yml` が出す stable の両方で、どちらも承認を挟まない。npm は stage までしか進まず、公開に kompiro の承認が要る（ADR-3240）
  - kompiro は、`deploy.yml` までの範囲を示した設計 PR（#3676）をマージして App を作った。`spike/**`・nest・pre-release の範囲は昇格のときに気づいたもので、受け入れずに狭めると決めた（[#4022](https://github.com/kompiro/karasu/issues/4022)）。stable の公開はその判断の後に見つけ、同じ Issue に足した
- **条件 4 は、書き込み権限を持つ人が check の結果を偽ることまでは防がない。** 同じ repo のブランチの workflow は `checks: write` を要求して、別の commit に check run を作れるという前提を置いている（試してはいない）。ruleset の required check も同じ前提で動いているので、本決定で弱くなるわけではない
- **auto mode の分類器の確認が 1 つ減る。** Claude が Low の差分で PR を作れば、誰も読まずに `main` に入る。経路は以前の auto-merge と同じだが、拒否されて止まる機会が無くなった。この経路の幅は `tier.ts` の Low の規則で決まるので、**Low の範囲を広げるときはこの点を評価し直す**
- **保証するのは条件で、変更の品質ではない。** ローカルレビューの記録は自己申告のままで、確かめるのは形式と鮮度だけである（ADR-3286）
- **`gh pr merge --squash` の直接のマージは閉じていない。** `Review tier` が required でないあいだは、条件 3 を通らずにマージできる。止めているのは手順と auto mode の分類器で、ruleset で止めるのは #3364 の役目である。ただし #3363 を取りやめたので、#3364 の後も、`review-tier.yml` を書き換えて check を通した PR の直接のマージは ruleset では止まらない。そこは手順と kompiro の確認に頼る

## 却下した案

- **workflow が native の auto-merge を有効にする**: 判定は有効にした時点の 1 回だけで、マージの時点で GitHub が見るのは required check だけになる。有効にした後の push の扱いも GitHub 任せになる。App の鍵が要ることは変わらない
- **Claude の auto-merge を残し、#3364・#3363 を片付けて権限の allow ルールを足す**: 鍵は要らないが、マージがセッションに依存したまま残る。`gh pr merge` を広く allow すると Low 以外のマージも許すことになり、絞るには gh のラッパーに同じ判定をもう 1 つ持つことになる
- **Claude の routine を短い周期で回してマージする**: 鍵は要らないが、解きたい問題である LLM の実行が経路に残る。依存を install する無人の実行も増える
- **名義を fine-grained PAT にする**: 期限が切れると止まり、人のマージと見分けられない。漏れたときに届く範囲は App と同じ
- **名義を `GITHUB_TOKEN` にし、必要な workflow を `workflow_dispatch` で起動する**: 鍵は要らないが、push の workflow を足すたびに一覧へ書き足す必要があり、漏れに気づけない
- **cron だけで起動する**: 約 1 分だったマージが平均 5 分以上になり、schedule の遅れもそのまま乗る

## 既存の ADR で変わる部分

次の 3 本は accepted のまま残る。決定の中心は有効で、変わるのは Low のマージの経路だけなので supersede しない。

- **ADR-3286**: Low の通す条件「記録と CI が通れば auto-merge」は「記録と CI が通れば merger がマージする」になる。`Review tier` の「Low でないのに auto-merge が有効なら落とす」規則は、有効にできなくなったので外した。導入時に残っていた穴の 2 つ目（#3363）は取りやめ、1 つ目（#3364）は残る
- **ADR-3504**: 「続けて auto-merge を有効にする」は無くなり、`risk: low` を付けた create で手順が終わる。draft を経ないことと、ゲートが通す create の形は変わらない
- **ADR-3416**: 「新しい鍵も bypass も足さない」のうち鍵について、Low のマージではこの利点を手放した。bypass は足していない。再生成の PR の仕組みは変わらない

## 確かめたこと

- **判定（#3694）**: Low の PR 5 本で、merger の判定と期待が一致した。`GITHUB_TOKEN` で ruleset の required check を読めた
- **マージ（#3698）**: `workflow_run` と `schedule` のどちらの run も environment に入れた。App のマージで push の workflow が起動し、ブランチは `delete_branch_on_merge` で消えた。approval は求められず、`.github/workflows/**` を変えた `main` を取り込んだ PR も、Workflows の権限なしでマージできた。commit の author は PR の作成者のままである
- **運用の実績（2026-11-13 から、2026-12-12 の #4011 のマージまで）**: 起点は、App の鍵を登録し直して merger が動き始めた日である。マージされた Low の PR 25 本のうち、19 本を merger が、6 本を routine（すべて再生成の PR）がマージした。merger の 19 本の作成からマージまでの中央値は 1.7 分。30 分を超えたのは 3 本で、#3845 はコンフリクト、#3885 は作成時の段階が Medium、#4011 は required check の失敗が理由だった。#3885 は、`risk: low` に付け替えた 34 秒後にマージされた
- **失敗が run に出ること**: App の鍵の登録を誤っていたとき（2026-11-11 と 11-13 の 5 回。うち 1 回は、登録し直した後の再実行で成功した）と、GitHub の API の応答が途中で切れたとき（2026-11-23）に、run が失敗になった
- **本番では見ていないもの**: 30 分動きが無い PR へのコメントは、notify job を入れてからは該当する PR が無く、ユニットテストだけで固定している（30 分動きが無いという判定そのものは、入れる前の #3728 で出た）。#3698 を閉じたコメントは draft の PR の除外も未観測としているが、実際には #3836 が draft のあいだに対象外と判定されていた（2026-11-15 の run 43723642835）

受け入れテスト（AT）は作らなかった。判定は vitest で固定し、実環境の確認は上の 2 つの Issue で行った。

## Design Doc とのずれ

- **マージを待つスクリプトを足した**: Design Doc が決めていたのは、確認の期間に 30 分待って `--auto` に戻すことだけで、ふだんセッションがマージを待つ手順は無かった。文章で書いた手順はレビューのたびに抜けが見つかったので、merger の判定を再利用するスクリプト（`await-low-merge.ts`）にし、ルールにはコマンドと `outcome` の表だけを残した（#3759）
- **`--auto` に戻す逃げ道を無くした**: 確認の期間は、30 分入らなければ `--auto` に戻す手順だった。手順から auto-merge を外した後は、PR の側に問題が無いのにマージされないとき（`fallback`）、merger の run を読んで kompiro に知らせて止まる（#3890）
- **コミットを足す前の `--disable-auto`**: Design Doc は要らなくなるとしていたが、`allow_auto_merge` を切るまでは古いセッションの auto-merge が残りうるので、#3890 では条件付きで残し、切った後の #3893 で外した
- **`gh pr merge` を打たない指示は残した**: Design Doc は、`allow_auto_merge` を切れば `--auto` はエラーになるとしていた。実際には、すぐマージできる PR では直接マージするので、指示と理由をルールに残した（#3893）
- **再生成の PR と #3363（スライス D）**: Design Doc は判断を後に回していた。上の「再生成の PR と #3363」のとおり、どちらも行わないと決めた
- **notify job は `main` を checkout する**: Design Doc は checkout なしとしていた。コメントの文面を組み立てるスクリプトをテストできる形で repo に置いたためで、PR のコードは展開しない（#3696）
