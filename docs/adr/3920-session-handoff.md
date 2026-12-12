---
id: ADR-3920
title: 実装・レビュー・検証のセッションが名前で宛先を決めて直接やりとりする
status: superseded
superseded_by: ADR-3969
date: 2026-12-03
topic: build
related_to:
  - ADR-3286
  - ADR-3342
scope:
  concerns: [ci]
assumptions:
  - "file: scripts/session/name-from-prompt.sh"
  - "file: .claude/skills/impl/SKILL.md"
  - "file: .claude/skills/local-review/SKILL.md"
  - "file: .claude/skills/verify/SKILL.md"
  - "grep: .claude/settings.json :: name-from-prompt\\.sh"
  - "grep: docs/process/review.md :: セッション同士のやりとり"
  - "grep: .claude/skills/pr-verify/SKILL.md :: Hand-back by /pr-verify"
---

# ADR-3920: 実装・レビュー・検証のセッションが名前で宛先を決めて直接やりとりする

- **日付**: 2026-12-03
- **ステータス**: Superseded by [ADR-3969](3969-session-handoff-issue-or-pr.md)（`N` に PR の番号を許し、受け手の head の確かめを足した。ほかの決定は引き継がれている）
- **関連**:
  - Issue [#3920](https://github.com/kompiro/karasu/issues/3920)
  - Design PR [#3921](https://github.com/kompiro/karasu/pull/3921)（2026-11-28 の `Decisions by kompiro` で未解決の問い 5 つに答えた）、実装 PR [#3939](https://github.com/kompiro/karasu/pull/3939)
  - 関連 ADR: [ADR-3286](3286-risk-based-review-tiers.md)（判断の根拠を PR に残す）、[ADR-3342](3342-ready-gate-local-review.md)（CLI のレビューが済んでいない PR を ready にさせない）
  - 関連 TPL: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)、TPL-3385、TPL-2909
  - 受け入れテスト: [AT-3920](../acceptance/3920-session-handoff.md)
  - 後続: [#3923](https://github.com/kompiro/karasu/issues/3923)（PR のイベントからセッションを開く）

## 背景

`/pr-verify` は、PR に実装セッションの作業が残っていると分かると、実装セッションに貼る英語の依頼文を
kompiro に渡して終わっていた。kompiro はその文を実装セッションに貼り、直し終わるのを待って `/pr-verify` を
もう一度実行する。この往復で kompiro がしていたのは、同じマシンの Claude Code セッションのあいだで文を運ぶ
ことだけで、判断はしていない。

kompiro は 1 つの Issue を、実装・PR を作る前のローカルレビュー・マージ前の検証の 3 つのセッションで進めたい。
Claude Code には同じマシンのセッション同士がメッセージを送り合う仕組み（`ListAgents` / `SendMessage`）があり、
宛先はセッションの名前で指す。名前に役割と Issue 番号が入っていれば、どのセッションに送るかが名前だけで決まる。

## 決定

起動スキル `/impl <N>`・`/local-review <N>`・`/verify <N>`（`N` は作業の起点の Issue 番号）を打つと
UserPromptSubmit の hook がセッションに `impl-<N>`・`review-<N>`・`verify-<N>` の名前を付け、セッション同士は
この名前の規約で宛先を決めて、決まった 1 行目のメッセージで依頼と差し戻しを送る。

## 決定の中身

メッセージは相手を起こす合図にだけ使い、依頼の中身と往復の回数は PR に残す。規則の本文は
`docs/process/review.md`「セッション同士のやりとり」にあり、各セッションの手順の細部は起動スキルと
`.claude/skills/pr-verify/SKILL.md`・`.claude/skills/coderabbit-converge/SKILL.md` にある。

### 名前と起動

- hook（`scripts/session/name-from-prompt.sh`、`.claude/settings.json` の UserPromptSubmit）は、prompt の前後の
  空白と改行を除いた全体が `/(impl|local-review|verify) #?<数字>` のときだけ、`sessionTitle` で名前を返す。
  ほかの prompt では何も返さない。ネットワークは使わない
- レビューの起動スキルだけ名前が役割と違う（`/local-review` で `review-<N>`）。`/review` は組み込みの
  `/code-review` の別名だからである
- 今の名前がすでに別の役割の規約の名前なら、hook は名前を変えない
- 起動スキルは最初に `ListAgents` の 1 行目で自分の名前を確かめる。規約の名前でなければ送らない
  （hook が効かなければ kompiro に `/rename <役割>-<N>` を頼む）
- 宛先は送る直前に `ListAgents` で確かめ、その名前の行がちょうど 1 つあるときだけ送る。行が無い、2 つある、
  送信が失敗した、のどれかなら、今までの手順（実装セッションが自分でレビューする、依頼文を kompiro に渡す）で進める
- 名前が規約に合わないセッションは送らず、受けた依頼も実行しない

### メッセージ

| 1 行目 | 送り手 → 受け手 | 受け手がすること |
| --- | --- | --- |
| `review-request step8 k=<k> head=<sha>` | `impl-<N>` → `review-<N>` | 手順 8 の k 回目を当てて返す |
| `review-request cli head=<sha>` | `impl-<N>` → `review-<N>` | 手順 9 の CLI を当てて返す |
| `review-result head=<sha>` | `review-<N>` → `impl-<N>` | 指摘を扱う |
| `ready-for-verify PR #<M> head=<sha>` | `impl-<N>` → `verify-<N>` | `/pr-verify <M>` を始める |
| `hand-back PR #<M> <コメントの URL>` | `verify-<N>` → `impl-<N>` | コメントの点を直す |
| `declined: <理由>` | どれからでも、依頼の送り手へ | 何もせず、kompiro に知らせて止まる |

- 受け手は受けるたびに自分の名前を確かめ直し、`from` が規約の相手かを確かめる。状態はメッセージの文ではなく
  git と PR から読み直し、HEAD や作業ブランチが食い違えば `declined: <理由>` を返す
- `notify_when_idle` は使わない。待機状態は「作業を終えた」以外（kompiro への質問、rate limit 待ち）でも起きる
- 送ったセッションは毎回 kompiro に、何をどこへ送ったかを 1 行で知らせる（承認待ちで消えたメッセージに
  送り手は気づけないため）

### ローカルレビュー

`impl-<N>` は手順 8 の各回を、手順 8 を終えてから手順 9 の CLI を `review-<N>` に頼む。`review-<N>` はその
worktree で手順 8 には毎回新しい subagent で `/engineering:code-review` を、CLI には
`coderabbit review --agent --deep --base origin/main --committed` を当て、`{reviewer, sev, where, finding}` の配列を
返す。ファイルを書き換えず、対応も決めない。対応と記録、回数の上限、Design Doc との照合、`/security-review` は
`impl-<N>` が持つ。`review-<N>` が当てた CLI のレビューも `gh pr ready` のゲート（ADR-3342）は済みと数える。

### 検証への受け渡しと差し戻し

- `impl-<N>` は、自分の作業が残っていない状態で kompiro に PR を渡すとき、Review tier を走り直させて終わるのを
  待ってから `verify-<N>` に `ready-for-verify` を送る。High は `/coderabbit-converge` が「人間に渡せる」で
  終わるとき、Medium は手順 12 と 14 を終えたとき、Design はさらに kompiro への問いを待つ thread が無いとき。
  Low は送らない。`verify-<N>` は受けたら `/pr-verify` を始める（Design PR の問い 1 の答え）
- `/pr-verify` が依頼文を kompiro に渡して終わるところでは、PR がマージされておらず、PR 本文に `Closes #<N>` か
  `Refs #<N>`（`#<N>` の直後が数字でない）があり、`impl-<N>` がいれば、依頼を PR に 1 行目が
  `Hand-back by /pr-verify head=<sha>:` のコメントで残し、その URL を `hand-back` で送る
- そのコメントは kompiro のアカウントで書かれるので、`cr-comment:v1:` で始まる文字列も `@coderabbitai` も書かない
- `impl-<N>` は、コメントの作者が kompiro であること、PR の head のリポジトリが `kompiro/karasu` であること
  （fork からの PR は対象外）、head のブランチが自分の作業ブランチであることを確かめてから直す
- 往復の上限は PR ごとに 3 回（Design PR の問い 2 の答え）。作者が kompiro の `Hand-back by /pr-verify` の
  コメントを数え、HEAD が変わらない差し戻しも 1 件と数える

### #3896（kompiro に届く問いを減らす）との関係

Design PR の問い 3 の答えで、[#3896](https://github.com/kompiro/karasu/issues/3896) の Design PR（#3914）を
先にマージし、次のことを決めた。#3896 の実装はこの ADR の時点でまだマージされていないので、下の 3 つは
その実装が入ったときに効く。P1g などの原則の ID は #3896 の Design Doc が定める。

- #3914 の一覧で kompiro が変更を求めた項目も、依頼文を kompiro に渡して終わるところに入り、差し戻しになる
- `Hand-back by /pr-verify` のコメントは `Decisions by kompiro` ではないので、#3914 が原則ごとに数える
  `agree` / `differ` の集計に入らない
- CodeRabbit の thread かコメントから出た P1g の問い（直すのに 50 行を超える修正）が答えを待っているあいだは、
  converge が「人間の判断待ち」で止まり、`verify-<N>` に送らない。ローカルレビューから出た P1g の問いは
  `## For Reviewers` に載るので送ってよく、`/pr-verify` で kompiro が答え、変更が選ばれれば差し戻しとして戻る

### 前提の設定と範囲

- どのセッションも auto mode で動かし（`bypassPermissions` にしない）、`crossSessionInbound` を `accept` にする。
  起動していない役割は、今までの手順で動く
- あるセッションで拒否された操作を、別のセッションに頼まない（Claude Code 自体の決まり）。頼むのはレビューと
  PR の修正だけである
- 同じマシンのセッションに限る。別のマシンやクラウドのセッションは範囲の外（Remote Control が要り、返事が届く
  保証も無い）
- hane（`/hane:start-dev` など）には広げない。karasu の skill・hook と `docs/process/review.md` で試す

## 理由

- 名前を役割と Issue 番号で決めると、3 つの役割のどの向きにも宛先が規約だけで決まり、kompiro が
  `/pr-verify` を直接打ったときも差し戻せる。自動の名前のように別のセッションへ使い回されない
- kompiro が打つのは起動スキルだけで、名前を別に付ける手間が無い。VS Code のパネルでも端末でも同じに動く
- メッセージは後から読み返せず、セッションが終われば消える（TPL-3920）。差し戻しの中身を PR のコメントに置けば、
  判断の根拠を PR に残すと決めた ADR-3286 と同じ扱いになる
- 宛先が見つからないときは今までの手順に戻るので、メッセージが使えないことで今より悪くはならない。
  hook の `sessionTitle` はドキュメントに無い振る舞いだが、効かなくなっても名前が自動のままになるだけで、
  同じく今までの手順に戻る（Design PR の問い 5 の答え: 頼ってよい）

## 実装で Design Doc から変わったこと

#3939 の実装で、Design Doc に無かった、または Design Doc と違う細部が入った。kompiro は #3939 の
`Decisions by kompiro`（2026-11-28・11-29・11-30）で、すべてを受け入れてこの ADR に記録すると答えた。

### hook と起動スキル

- VS Code 拡張は、ファイルを開いているとき最初の prompt の前に `<ide_opened_file>` / `<ide_selection>` を付ける。
  hook は照合の前に、prompt の先頭にあるこれらのブロックを除く（手動確認 M1 で見つかった）
- hook は今の名前を、hook の入力の `session_title`（ドキュメントに無い）から先に読み、無ければ transcript の
  行頭から始まる `custom-title` の記録から読む
- 番号の前の空白はちょうど 1 つ。同じ役割で別の番号の起動スキルを打つと、名前を変える（`impl-3920` で
  `/impl 3921` を打つと `impl-3921`）。そのセッションは 3921 の作業をしているので、古い名前は送り手を誤らせる
- hook は bash と jq のスクリプトで、timeout は 10 秒、読めない入力では何も出さずに 0 で終わる
- 別の役割の名前をすでに持つセッションで起動スキルを打つと、今までの手順で進まずに止まる
- 起動スキルは `N` が無ければ kompiro に聞き、`disable-model-invocation: true` で kompiro だけが起動できる。
  番号の無い `/impl` は自動の名前のまま
- `/impl` は、ブランチ名に `N` を含む（前後が数字でない）worktree があれば作り直さずに使い、2 つ以上あれば
  kompiro に聞く
- `review-<N>` の返す `reviewer` の値（`engineering`・`cli`）、HEAD が食い違うときの `declined` の文、CLI を
  使えないとみなす条件を決めた

### 受け渡し

- `ready-for-verify` を送る前に、`impl-<N>` と converge も PR 本文の `Closes` / `Refs #<N>` を確かめる
  （Design Doc では検証側だけが確かめていた）
- converge は Review tier の走り直しが終わってから `ready-for-verify` を送り、送ったことを最後のメッセージに書く

### 差し戻し

- `impl-<N>` は、差し戻しのコメントが PR M にあり、kompiro の最新の `Hand-back` で、その `head=` が PR の今の
  head であることも確かめる。違えば `declined: stale hand-back` を返す
- 送信に失敗したら、コメントを `Hand-back (not delivered)` に書き換える。上限の数とやり直しの確認はこれを数えない
- `Hand-back` の `head=` は `fix` を出した gate の `headSha`（6b の 4 と NO では手順 1 の gate）で、本文には kompiro が
  待つことを選んだ `[change]` の答えも載せる
- 到達状態の「実装セッションに送った」は到達状態の一覧の後の段落に書き、差し戻す箇所はすべて 1 つの節を指す

### やり直しの `/pr-verify` が何を確かめるか

Design Doc は「やり直しでは最新の `Hand-back` に挙げた点が直っているかを確かめる」としていた。kompiro は #3939 の
2 回目の差し戻しとセッションで、記録を `Decisions by kompiro` の 1 本にすると決めた（1eaa672a0）。

- `Hand-back` はメッセージを運ぶためのもので、やり直しはその点を読まない。gate の理由は `gate.sh` が読み直し、
  kompiro が選んだ変更は `Decisions by kompiro` の `[change]` の行として差分で確かめる
- NO で直す点を挙げたときは、`pr-verify` がまず点ごとに `[change]` の行を持つ `Decisions by kompiro` のコメントを書く
- 6b には 3 つ目の答え「入っている」（PR 本文では「it is in」）を足し、`[keep]` で記録する。後の回は
  その `head=` から差分を見て戻されていないかを確かめ、差分の起点はそこへ進む
- 前の答えを変える `Decisions` の行は、前の問いの文をそのまま写す。手順 3 はそれを同じ問いとして読み、
  新しい答えが勝つ
- 差し戻しを直すとき、`impl-<N>` はもう入っている点をやり直さない

### 受け入れテスト

ファイル名はリポジトリの規約に合わせて `docs/acceptance/3920-session-handoff.md` にし、自動の AT-1・AT-2 と
手動の M1〜M13 に分けた。M8 は、gate の理由を `gate.sh` が読み直し、選ばれた変更と NO の点を `Decisions` の
`[change]` として確かめる、と書く。

### 参考

`crossSessionInbound` を設定しなくても、送り手と受け手の権限モードの種類が同じなら届くので、どのセッションも
auto mode なら設定なしで届く。規則の本文は混ざったモードも覆うために `accept` を求めたままにした。

## 却下した案

### 名前の付け方

- **kompiro が `/rename` か `claude -n` で付ける:** ドキュメントにある方法だけで済むが、Issue ごとに 3 回名前を
  打つことになる。hook が効かないときの戻り先として残した
- **実装セッションがほかのセッションを `claude --bg -n` で起動する:** 起動したセッションは VS Code のパネルに
  出ず、動いているあいだはパネルで開けないので、kompiro が様子を見にくい。kompiro に問いを出す検証セッションには
  向かない（Design PR の問い 4 の答え）
- **実装セッションが URI で VS Code にパネルを開かせる:** 3 つともパネルで見えるが、URI の届け方（IPC ソケット）が
  ドキュメントに無い。PR のイベントからセッションを開く #3923 で決める（同じく問い 4 の答え）

### 宛先の決め方

- **実装セッションの名前を PR に書いておく:** 自動の名前は再開や再起動で同じになる保証が無く、後から別の
  セッションに付く。PR にセッションという関係の無い情報が残る
- **検証セッションが自分の名前を手元のファイルに残す:** `.git` の中への書き込みは auto mode でも承認を求められ
  うる。検証から実装への宛先は `from` に頼るので、kompiro が `/pr-verify` を直接打ったときは返せない
- **検証セッションだけに `karasu-review` という決まった名前を付ける:** 上と同じく直接打ったときに返せず、
  レビューのセッションを分けられない
- **PR のコメントだけでやりとりする:** 記録は残るが、ポーリングで待ち時間が長くなり、PR を作る前のローカル
  レビューに使えない
- **レビューも検証も実装セッションの subagent で済ませる:** `pr-verify` は kompiro の答えを受けてマージする
  skill なので、kompiro が見ているセッションで動く必要がある
