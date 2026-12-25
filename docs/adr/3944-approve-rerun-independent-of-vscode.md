---
id: ADR-3944
title: release:approve は stage のジョブの結果だけで続け、タグが公開済みと示す拡張の版は出し直さない
status: accepted
date: 2026-12-12
topic: build
related_to:
  - ADR-2922
  - ADR-2939
  - ADR-3240
  - ADR-2940
  - ADR-4020
scope:
  packages: [cli, core, skills, vscode]
  concerns: [ci, deployment]
assumptions:
  - "symbol: scripts/release/train.mts :: releaseTagDecision"
  - "symbol: scripts/release/approve.mts :: stageOutcome"
  - "symbol: scripts/release/approve.mts :: runEnded"
  - "grep: .github/workflows/vscode-release.yml :: name: Check the release tag"
  - "grep: .github/workflows/vscode-release.yml :: needs.release.outputs.tagged == 'true'"
  - "file: scripts/release/vscode-release-workflow.test.ts"
  - "file: docs/test-perspectives/TPL-3944-redo-side-effect-by-own-record.md"
---

# ADR-3944: release:approve は stage のジョブの結果だけで続け、タグが公開済みと示す拡張の版は出し直さない

- **日付**: 2026-12-12
- **ステータス**: 決定済み
- **関連**:
  - Issue #3944（起点）。設計 PR #3948（本 ADR に集約し削除: `docs/design/approve-rerun-independent-of-vscode.md`）、実装 PR #3986
  - kompiro の決定: [#3986 のコメント](https://github.com/kompiro/karasu/pull/3986#issuecomment-7466795811)（2026-12-06。run の終わりを待つ 2 か所を残し、stage のジョブだけで決める案を詰めた点として本 ADR に記録する）
  - 問題が起きたトレイン: #3941（2026-11-29）
  - [ADR-2922](2922-monthly-release-train.md)（月次トレイン。**本 ADR はその決定 4（D1）の「`vsce show` の失敗で失敗させる」を、タグがビルド元のコミットを指す経路だけ改める**。ほかの判定は有効のまま）
  - [ADR-2939](2939-release-record-tags-and-github-release.md)（タグは公開の成功の記録）、[ADR-3240](3240-staged-npm-publishing.md)（グループごとの承認と `release.yml` の再実行）、[ADR-2940](2940-vscode-pre-release-channel.md)（pre-release の公開の判定。本 ADR の対象外）
  - TPL: [TPL-3944](../test-perspectives/TPL-3944-redo-side-effect-by-own-record.md)（本件から起こした）、[TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)、[TPL-3240](../test-perspectives/TPL-3240-exact-pinned-dependency-installable-after-its-target.md)
  - 手順: `docs/release.md`「リリースの流れ」の 6 と「VS Code 拡張のリリース」の 2

## 背景

`pnpm release:approve` は、承認したグループの次のグループを stage させるために、リリースコミットの `release.yml` の run を再実行する（ADR-3240）。再実行は全ジョブを走らせるので、VS Code 拡張を公開する `vscode` ジョブも走る。スクリプトは run 全体の成否（`gh run watch --exit-status`）で続けるかを決めていた。

2026-11-29 のトレイン（#3941）で、この 2 つが重なって承認が止まった。

1. 1 回目の attempt が拡張 0.6.0 を Marketplace に公開し、タグ `karasu-vscode@0.6.0` を打った。
2. 1 つ目のグループの承認の後の再実行で、`stage` ジョブは `karasu@0.11.0` を stage した。一方 `vscode` ジョブの `vsce show` は、公開から約 8 分たっても 0.6.0 を返さなかったので、公開をやり直して `already exists` で失敗した。
3. run が失敗したので `release:approve` は 2 つ目のグループの手前で止まった。`karasu-skills@0.3.0` が npm にあるのに `karasu@0.11.0` は承認待ちのまま残った。新しい版の CLI を前提にする skill は古い CLI では最初の確認（Step 0）で止まるので、この時間は短くしたい。

課題は 2 つある。

- **A. 承認が拡張に引きずられる。** 次のグループの stage に要るのは `pack` と `stage` だけなのに、拡張の公開がどんな理由で落ちても止まる。
- **B. 再実行が公開済みの拡張をもう一度出そうとする。** 公開済みかを、反映の遅れる Marketplace の一覧だけで判定している。人が「Re-run all jobs」をしたときも同じことが起きる。

`karasu` は `karasu-skills` を待つ（TPL-3240）ので、npm のグループはほぼ毎回 2 つになる。拡張の版が上がるトレインで、承認が Marketplace の反映より速ければ毎回起きる。

## 決定

**`release:approve` は再実行した attempt の `Pack` と `Stage on npm` の結果だけで次のグループへ進むかを決める。stable の拡張の公開は、タグ `karasu-vscode@<版>` がビルド元のコミットを指していれば、Marketplace に問い合わせずに公開済みとして飛ばす。**

### 承認は stage のジョブだけを見る（課題 A）

1. 再実行で始まった attempt を番号で指定してジョブを読み、`Pack` と `Stage on npm` が終わるのを待つ（`stageOutcome`）。`vscode` と `close-train` の結果は見ない。それらの失敗は今までどおり `close-train` が Issue にコメントする。
2. 2 つとも `success` なら次のグループの照合へ進む。どちらかが `success` 以外（skipped・cancelled を含む）で終わる、同じ名前のジョブが 2 つ以上ある、読めない、1 時間たっても終わらない、のどれかなら止まる（TPL-2786）。stage のジョブの失敗で止まるときと、下の 3 で止まるときは、再開の手順を表示する。

### run の終わりを待つのは 2 か所だけ

3. **再実行の前。** run の今の attempt が `vscode` と `close-train` まで終わるのを、1 時間を上限に待つ。終わらないか読めなければ止まる。GitHub は終わっていない run を再実行できないためである。
4. **最後に `release-confirm.yml` を起動する前。** 今の attempt が終わるのを 30 分を上限に待つ。終わらないか読めなければ、待つのをやめて起動する。`release-confirm.yml` は `vscode` ジョブの成功を見てトレインの Issue を閉じるので、終わる前に読むと Issue が開いたまま残る。そのときは毎日の run が後で閉じる。公開後のメタデータの照合で違いが見つかって起動するときは、Issue に早く知らせるため待たない。

### タグを公開済みの記録として使う（課題 B）

5. stable の経路だけ、`Check the Marketplace` の前にタグを見る（`Check the release tag`、判定は `releaseTagDecision`）。タグがビルド元のコミットを指していれば公開を飛ばし、`vsce show` を呼ばない。
6. タグが無いか、別のコミットを指していれば、タグでは決めず、今までどおり `vsce show` で判定する。別のコミットを指すタグは過去にある（`karasu-vscode@0.1.2`）ので、ここで失敗させると、拡張の版が動かないトレインまで赤くなる。
7. タグで公開を飛ばしたときも `record` ジョブは走らせる（`published` とは別の出力 `tagged`）。前の attempt でタグの push の後に Release の作成だけが失敗していても、Release が作り直される。作り直しは何度走っても同じ Release になる（ADR-2939 の決定 3）。

## 理由

- **2 つの案は別の課題を解くので、両方入れる。** タグの判定だけでは、拡張がほかの理由（Marketplace の障害、Entra の認証）で落ちたときに承認が止まる。stage のジョブだけを見る変更だけでは、run が赤いまま残り、`release-confirm.yml` が Issue を閉じず、人が「Re-run failed jobs」をすることになる。
- **タグはこのパイプライン自身が書いた記録で、反映を待たない。** `record` ジョブは公開の成功の後にしかタグを打たない（ADR-2939）。外部の一覧ではなく自分の記録で決める、という形を TPL-3944 にした。
- **決められないときは厳しい側に戻る。** タグが決め手にならなければ `vsce show` の判定に戻り、そこで `vsce show` が失敗すれば失敗させる（TPL-2786、ADR-2922 の D1）。
- **次のグループまでの時間を、できるだけ拡張から切り離す。** stage を待つあいだに拡張のジョブを待たないので、公開に時間がかかっても次のグループの承認に進める。

### Design Doc からずれた点

Design Doc は「run 全体の終わりは待たない」としていたが、実装では決定 3 と 4 の 2 か所で待つ。実装を Design Doc と突き合わせたレビューで、まったく待たないと 2 つの副作用があると分かったためである。

- npm のグループが 3 つ以上あるトレインでは、前の attempt の `vscode` か `close-train` が終わる前に次の再実行を頼むことになり、GitHub に拒まれる。2 つのときも、最初の run の拡張のジョブが別の拡張の run の後ろで待っていれば同じことが起きる。
- `release-confirm.yml` が、終わっていない `vscode` ジョブを読んで、トレインの Issue を毎日の run まで開いたままにする。

次のグループへ進むかは stage のジョブだけで決めるので、承認を拡張の失敗から切り離すという目的は変わらない。kompiro は #3986 で、両方の待ちを残す案を選んだ。比べたのは、`release-confirm.yml` の前の待ちだけをやめて毎日の run に任せる案と、両方やめて 3 つ目のグループの再実行が失敗するのを受け入れる案である。

### 受け入れた制約

- **再実行の前の待ちは、次のグループを遅らせうる。** 前の attempt はたいてい照合と承認のあいだに終わるが、拡張のジョブが別の拡張の run（週次の pre-release など）の後ろで待っていると、そのぶん遅れる。
- **手で打ったタグも公開済みとして扱う。** タグを守る ruleset は無い。Marketplace に無い版のタグを人がビルド元のコミットに打てば、公開しないままトレインが閉じうる。`docs/release.md` に、そのようなタグを手で打たないと書いた。タグを打てる主体を絞る ruleset は本 ADR の範囲に入れず、必要になれば別の Issue で扱う。
- **公開に成功し、タグの push だけ失敗した attempt の直後の、全ジョブの再実行は救えない。** `release:approve` の再実行でも人の「Re-run all jobs」でも、タグが無いので `vsce show` に戻り、反映が遅れていれば拡張のジョブは同じ失敗になる。npm の承認は止まらないが、run は赤くなる。反映が済んでいれば公開を飛ばして緑で終わるが、`record` が走らないので、タグと Release の拡張の節が無いまま残る（本件より前からある穴。#4020）。「Re-run failed jobs」なら公開のジョブは走らないので起きない。
- **最後の再実行の `close-train` が、承認済みの版を承認待ちとコメントすることがある。** 同じ一覧のコメントが既にあれば付かないので、起きるのはまれである。承認待ちかはタグで判定し、npm のタグは後で `release-confirm.yml` が打つためである。その `release-confirm.yml` がすぐ後に Issue を閉じるので、直さない（#3986 のローカルレビューで見送った）。
- **版が動かないトレインでも、前の版の Release を作り直す。** タグが前のリリースコミットを指しているので `record` が走る。中身は同じだが、Release の本文を手で直していれば戻る。

## 却下した案

- **`vsce publish` の「already exists」を成功として扱う。** タグが無い場合も拾えるが、メッセージの文言は約束されておらず、変わると黙って失敗に戻る。既にある版が stable か pre-release かも区別できないので、pre-release にしか無い版は失敗させるという ADR-2922 の判定を迂回しうる。
- **`release:approve` が `pack` ジョブだけを再実行する。** GitHub は依存するジョブも走らせるので、`vscode` を走らせないには `needs: stage` を外すことになり、ADR-2922 が決めた「npm の後で拡張」の並びが変わる。人の「Re-run all jobs」には効かないので、課題 B も残る。
- **どちらか一方の案だけを入れる。** 「理由」の 1 つ目のとおり、片方の課題が残る。

## 影響

- 受け入れテストは作らない。判定は `scripts/release/train.test.ts`（`releaseTagDecision`）と `scripts/release/approve.test.ts`（`stageOutcome`。2026-11-29 のトレインの attempt 2 の実際のジョブを使う）で、workflow の順序と `record` の条件は `scripts/release/vscode-release-workflow.test.ts` で固定した。
- 拡張の版が上がり npm のグループが 2 つあるトレインは、マージの後まだ走っていない。次にそのトレインが来たとき、kompiro が `docs/release.md` の手順 6 を実行する中で両方の経路を通る。
- 拡張の公開が失敗したときの直し方は変わらない（直して「Re-run failed jobs」）。
