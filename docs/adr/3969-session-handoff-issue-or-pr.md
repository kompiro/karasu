---
id: ADR-3969
title: セッション同士の受け渡しは Issue か PR の番号で宛先を決め、受け手は head を確かめてから動く
status: accepted
date: 2026-12-12
topic: build
supersedes:
  - ADR-3920
related_to:
  - ADR-3286
  - ADR-3342
  - ADR-3923
scope:
  concerns: [ci]
assumptions:
  - "file: scripts/session/name-from-prompt.sh"
  - "file: .claude/skills/impl/SKILL.md"
  - "file: .claude/skills/local-review/SKILL.md"
  - "file: .claude/skills/verify/SKILL.md"
  - "grep: .claude/settings.json :: name-from-prompt\\.sh"
  - "grep: docs/process/review.md :: セッション同士のやりとり"
  - "grep: docs/process/review.md :: に紐付くとは"
  - "grep: .claude/skills/verify/SKILL.md :: declined: PR head is"
  - "grep: .claude/skills/pr-verify/SKILL.md :: Hand-back by /pr-verify"
---

# ADR-3969: セッション同士の受け渡しは Issue か PR の番号で宛先を決め、受け手は head を確かめてから動く

- **日付**: 2026-12-12
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3969](https://github.com/kompiro/karasu/issues/3969)（PR の番号でも始める）、[#3970](https://github.com/kompiro/karasu/issues/3970)（受け手が head を確かめる）
  - 実装 PR [#3971](https://github.com/kompiro/karasu/pull/3971)、[#3982](https://github.com/kompiro/karasu/pull/3982)
  - supersede する ADR: [ADR-3920](3920-session-handoff.md)
  - 関連 ADR: [ADR-3286](3286-risk-based-review-tiers.md)（判断の根拠を PR に残す）、[ADR-3342](3342-ready-gate-local-review.md)（CLI のレビューが済んでいない PR を ready にさせない）
  - 関連 TPL: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
  - 受け入れテスト: [AT-3969](../acceptance/3969-start-skills-take-pr.md)、[AT-3970](../acceptance/3970-check-message-heads.md)、[AT-3920](../acceptance/3920-session-handoff.md)

## 背景

ADR-3920 は、実装・ローカルレビュー・検証の 3 つのセッションが名前で宛先を決めて直接やりとりする仕組みを決めた。
名前に入れる `N` は、作業の起点の Issue の番号に限っていた。その後、足りない点が 2 つ見つかった。
1 つ目は kompiro が使ってみて、2 つ目は 1 つ目を直す PR（#3971）のローカルレビューで見つかった。

- **PR がすでにあるときに始められない（#3969）。** PR のブランチ名に Issue の番号が無ければ、`/impl <N>` は worktree を
  見つけられない。PR がどの Issue にも紐付いていなければ、`/verify`・`/pr-verify`・`/coderabbit-converge` は PR 本文の
  `Closes #<N>` / `Refs #<N>` を探すので、相手が見つからない
- **返事の head を確かめていない（#3970）。** `impl-<N>` は `review-result` を送り手だけで受け入れていた。前の回の返事や
  重ねて届いた返事が、別のコミットへの指摘として扱われうる

どちらも同じ受け渡しの規則を変えるので、kompiro は 1 本の ADR にまとめ、ADR-3920 を置き換えると決めた
（#3971 と #3982 の `## For Reviewers`）。この ADR は変えた点だけでなく、規則の全体を書く。

## 決定

起動スキルの `N` は Issue の番号でも PR の番号でもよいものとし、セッション同士は `<役割>-<N>` の名前で宛先を決めて
決まった 1 行目のメッセージで依頼と差し戻しを送り、受け手は自分の名前・送り手・head を git と PR の今の状態と
比べてから動く。

## 決定の中身

メッセージは相手を起こす合図にだけ使い、差し戻しの中身と往復の回数は PR に残す。規則の本文は
`docs/process/review.md`「セッション同士のやりとり」にあり、各セッションの手順の細部は起動スキル（`/impl`・
`/local-review`・`/verify`）と、`pr-verify`・`coderabbit-converge` の SKILL.md にある。

「ADR-3920 から」と書いた節は、ADR-3920 とその実装 PR [#3939](https://github.com/kompiro/karasu/pull/3939) で決めたことで、
有効なものはここに書き直してある。ADR-3920 を読み直すのは、経緯と、名前の付け方・宛先の決め方の却下案を知りたいときだけで
よい。「手順 8」のように番号だけで書いた手順は、`docs/process.md`「PR ワークフロー」の手順を指す。

### `N` と紐付き（#3969 で変えた）

- `N` は作業の起点の Issue か PR の番号。GitHub は Issue と PR に同じ並びの番号を振るので、番号だけでどちらかが決まる。
  1 つの作業の 3 つのセッションは同じ番号で始める
- hook は番号のまま名前を付け、ネットワークを使わない。Issue か PR かは `/impl` が GitHub に聞く
  （`gh api repos/{owner}/{repo}/issues/<N>` に `pull_request` があるか）
- **PR が `N` に紐付く**とは、PR の番号が `N` であるか、PR 本文に `Closes #<N>` か `Refs #<N>`（`#<N>` の直後が
  数字でない）があることをいう。`/impl`・`/pr-verify`・`/coderabbit-converge` は、`ready-for-verify` と `hand-back` を
  送る前にこの 1 つの規則で確かめる。PR を作る前に送る `review-request` では確かめない

### `/impl <N>` の始め方（#3969 で変えた）

- **`N` が PR のとき:** 新しい Issue も PR も作らず、PR の head ブランチの worktree で、残っている手順から続ける。
  worktree が無ければ作る。worktree に触る前に、次のどれかなら止まるか kompiro に聞く
  - PR が open でない、または head のリポジトリが `kompiro/karasu` でない（止まる）
  - 同じ PR を別の `impl-<番号>` が持っている。PR の番号、本文の `Closes` / `Refs` の番号、head のブランチ名の番号の
    どれかで判定する（kompiro に聞く）
- worktree を PR の head に合わせてから依存を入れる。commit していない変更や、push していないコミットがあれば
  kompiro に聞く
- **`N` が Issue のとき:** `/hane:start-dev` が Issue のラベルを変える前に、その Issue の open の PR を PR 本文と worktree の
  ブランチ名から探す。1 つあれば、上と同じ形でその PR を続ける（名前は `impl-<N>` のまま）。2 つ以上なら
  kompiro に聞き、無ければ今までどおり `/hane:start-dev` で着手する。ブランチ名に `N` を含む（前後が数字でない）worktree が
  あれば作り直さずに続け、2 つ以上あれば kompiro に聞く（ADR-3920 から）。#3969 が求めたのは PR の番号で始めることだけ
  だったが、同じ PR を Issue の番号で始めると 2 本目のブランチと PR ができるので、kompiro は #3971 で、
  Issue の番号からでも open の PR を続ける動きを残すと決めた
- ブランチ名だけで見つかった PR は `N` に紐付いていないので、`Closes` と `Refs` のどちらを本文に足すかを kompiro に聞く。
  足さなければ、`verify-<N>` には渡さずに kompiro に渡す

### 名前と起動（ADR-3920 から）

- 起動スキル `/impl <N>`・`/local-review <N>`・`/verify <N>` を打つと、UserPromptSubmit の hook
  （`scripts/session/name-from-prompt.sh`）が `impl-<N>`・`review-<N>`・`verify-<N>` の名前を付ける。prompt の全体が
  起動スキルのときだけ名前を返し、ほかの prompt では何も返さない。VS Code 拡張が先頭に付ける `<ide_opened_file>` と
  `<ide_selection>` は除いてから比べる。番号の前の空白はちょうど 1 つで、`#` は付けても付けなくてもよい
- レビューの起動スキルだけ名前が役割と違うのは、`/review` が組み込みの `/code-review` の別名だからである
- hook は bash と jq のスクリプトで、timeout は 10 秒。読めない入力では何も出さずに 0 で終わり、prompt を止めない。今の名前は
  hook の入力の `session_title`（ドキュメントに無い）から先に読み、無ければ transcript の行頭から始まる `custom-title` の
  記録から読む
- hook が名前を返す `sessionTitle` はドキュメントに無い振る舞いだが、頼ってよい。効かなくなっても名前が自動のままになるだけで、
  セッションを分けないときの手順に戻る
- 今の名前が別の役割の規約の名前なら、hook は名前を変えない。同じ役割で別の番号なら変える
- 起動スキルは kompiro だけが起動でき、番号が無ければ聞く。始めに `ListAgents` で自分の名前を確かめる。自動の名前の
  ままなら `/rename` を頼み、それまでは送らない。別の役割の名前なら止まる
- 宛先は送る直前に `ListAgents` で確かめ、その名前の行がちょうど 1 つあるときだけ送る。行が無い、2 つある、送信が
  失敗した、のどれかなら、セッションを分けないときの手順で進める
- 送ったセッションは毎回 kompiro に、何をどこへ送ったかを 1 行で知らせる

### メッセージ（ADR-3920 から）

| 1 行目 | 送り手 → 受け手 | 受け手がすること |
| --- | --- | --- |
| `review-request step8 k=<k> head=<sha>` | `impl-<N>` → `review-<N>` | 手順 8 の k 回目を当てて返す |
| `review-request cli head=<sha>` | `impl-<N>` → `review-<N>` | 手順 9 の CLI を当てて返す |
| `review-result head=<sha>` | `review-<N>` → `impl-<N>` | 指摘を扱う |
| `ready-for-verify PR #<M> head=<sha>` | `impl-<N>` → `verify-<N>` | `/pr-verify <M>` を始める |
| `hand-back PR #<M> <コメントの URL>` | `verify-<N>` → `impl-<N>` | コメントの点を直す |
| `declined: <理由>` | どれからでも、依頼の送り手へ | 何もせず、kompiro に知らせて止まる |

ほかの 1 行目のメッセージは実行せず、kompiro に知らせる。`notify_when_idle` は使わない（待機状態は、作業を終えたとき
以外にも起きる）。

### 受け手が動く前に確かめること（#3970 で変えた）

- **自分の名前:** 受けるたびに `ListAgents` で確かめ直す。規約の名前から外れていれば、実行せず、送り手にも返さずに、
  今の名前と受けなかったメッセージの 1 行目を kompiro に知らせる
- **送り手:** `from` が規約の相手でなければ、実行せず、返さずに kompiro に知らせる
- **依頼の head:** 食い違えば作業せず、依頼の送り手に `declined: <理由>` を返す。`review-<N>` は worktree の HEAD と、
  `verify-<N>` は PR の今の head と比べる。`declined` を受けたセッションは依頼をやり直さない。`verify-<N>` は、kompiro が
  `/pr-verify <M>` を直接打てることも伝える
- **返事（`review-result`）の head:** `impl-<N>` は、返事を待っている依頼と種類も `head=` も同じで、worktree の今の HEAD とも
  同じときだけ指摘を扱う。種類は、本文に CLI を当てたこと、または当てなかった理由が書いてあれば CLI、無ければ手順 8 とする。手順 8 を
  終えた HEAD のまま CLI を頼むと `head=` が同じになるので、head だけでは見分けられない。`review-<N>` は依頼を
  送らないので、どの場合も `declined` は返さない

| 届いた `review-result` | `impl-<N>` がすること |
| --- | --- |
| 待っている依頼が無い（もう扱った、再開や要約で分からなくなった） | 扱わず、頼み直さずに kompiro に知らせる |
| 待っている依頼と種類か `head=` が違う | 扱わず、kompiro に知らせて待ち続ける |
| 依頼とは同じで、待つあいだに HEAD が進んだ（手順 8） | 扱わず、同じ `k` を今の HEAD で頼み直して kompiro に知らせる |
| 依頼とは同じで、待つあいだに HEAD が進んだ（CLI） | 頼み直さず、CLI をもう 1 回頼むか、前の HEAD への指摘として扱うかを kompiro に聞く |
| 依頼とも今の HEAD とも同じ | 指摘を扱う |

CLI を自動で頼み直さないのは、手順 9 が CLI を 1 回だけ当てると決めているからである。

同じ HEAD で頼み直した手順 8 の依頼に、前の返事が遅れて重なって届くと、新しい返事と見分けられない。kompiro は #3982 で、
この場合を直さないことを受け入れた。

### ローカルレビュー（ADR-3920 から、差し戻しの後だけ #3970 で変えた）

- `impl-<N>` は手順 8 の各回を、手順 8 を終えてから手順 9 の CLI を `review-<N>` に頼み、返事を待つあいだはブランチに
  コミットしない
- `review-<N>` はその worktree で、手順 8 には毎回新しい subagent で `/engineering:code-review` を、CLI には
  `coderabbit review --agent --deep --base origin/main --committed` を当て、`{reviewer, sev, where, finding}` の配列を返す。
  `reviewer` は手順 8 なら `engineering`、CLI なら `cli` と書く。CLI が使えない（未インストール・未認証・枠切れ）なら当てずに
  理由を返し、`impl-<N>` はその理由を `KARASU_LOCAL_REVIEW_SKIPPED` に付けて ready にする。
  ファイルを書き換えず、対応も決めない。依頼に修正で触れたファイルが添えてあれば、`k` に関わらずそのファイル全体に当てる
- 対応と記録、回数の上限、Design Doc との照合、`/security-review` は `impl-<N>` が持つ。`review-<N>` が当てた CLI の
  レビューも、`gh pr ready` のゲート（ADR-3342）は済みと数える
- 差し戻しを直した後の確認は、`k` を差し戻しごとに 1 から数えて 3 回までとし、修正で触れたファイルを添えて頼む。
  CLI は頼まない

### 検証への受け渡しと差し戻し（ADR-3920 から、紐付きと head の確かめは上のとおり）

- `impl-<N>` は、自分の作業が残っていない状態で kompiro に PR を渡すとき、Review tier を走り直させて終わるのを待ってから
  `verify-<N>` に `ready-for-verify` を送る。High は `/coderabbit-converge` が「人間に渡せる」で終わるとき、Medium は手順 12 と
  14 を終えたとき、Design はさらに CodeRabbit のレビューに答え終え、kompiro への問いを待つ thread が無いとき。
  Low は送らない
- converge は Review tier の走り直しが終わってから `ready-for-verify` を送り、送ったことを最後のメッセージに書く。「人間の
  判断待ち」で止まったときは送らない
- `/pr-verify` が依頼文を kompiro に渡して終わるところでは、PR がマージされておらず、PR が `N` に紐付き、`impl-<N>` がいれば、
  依頼を PR に 1 行目が `Hand-back by /pr-verify head=<sha>:` のコメントで残し、その URL を `hand-back` で送る。送信に
  失敗したら 1 行目を `Hand-back (not delivered)` に書き換えて、依頼文を kompiro に渡す。
  `head=` は `fix` を出した gate の `headSha` で、変更を選ぶ答えか NO から差し戻すときは `/pr-verify` の手順 1 の gate のものにする。本文には、
  gate の理由のほかに kompiro が選んだ変更と、kompiro が待つことを選んだ `[change]` の答えも載せる
- そのコメントは kompiro のアカウントで書かれるので、`cr-comment:v1:` で始まる文字列も `@coderabbitai` も書かない
- `impl-<N>` は、コメントが PR M にあり、作者が kompiro で、最新の `Hand-back` で、`head=` が PR の今の head と同じであること、
  PR の head のリポジトリが `kompiro/karasu` で、head のブランチが自分の作業ブランチであることを確かめてから直す。
  どれかが違えば直さず、`declined: <理由>`（古い差し戻しなら `declined: stale hand-back`）を返して kompiro に知らせる。
  もう入っている点はやり直さない
- 往復の上限は PR ごとに 3 回。作者が kompiro の `Hand-back by /pr-verify` のコメントを数え、HEAD が変わらない差し戻しも
  1 件と数える
- `Hand-back` はメッセージを運ぶためのもので、やり直しの `/pr-verify` はその点を読まない。gate の理由は `gate.sh` が
  読み直し、kompiro が選んだ変更は `Decisions by kompiro` の `[change]` の行として差分で確かめる。
  kompiro がマージに NO と答えて直す点を挙げたときも、先にその点を `[change]` の行にした `Decisions by kompiro` の
  コメントを書く。kompiro が変更は「入っている」と答えたら `[keep]` で記録し、後の回は戻されていないかを差分で確かめる。
  前の答えを変える行は前の問いの文をそのまま写し、新しい答えが勝つ
- `/pr-verify` は、依頼文を kompiro に渡したときだけ、直したあとにもう一度実行するよう伝える。差し戻しで送ったときに
  伝えると、`impl-<N>` が直す前に打ち直されて、往復の 1 件に数えられる（#3970 で変えた）

### #3896 との関係（ADR-3920 から）

[#3896](https://github.com/kompiro/karasu/issues/3896)（kompiro に届く問いを減らす）の実装は、この ADR の時点でもまだマージされて
いない。ADR-3920「#3896（kompiro に届く問いを減らす）との関係」の 3 つは、その実装が入ったときにそのまま効く。

- #3896 の一覧で kompiro が変更を求めた項目も、差し戻しになる
- `Hand-back by /pr-verify` のコメントは、原則ごとの `agree` / `differ` の集計に入らない
- CodeRabbit の thread かコメントから出た P1g の問い（直すのに 50 行を超える修正）が答えを待つあいだは、
  `verify-<N>` に送らない。ローカルレビューから出た P1g の問いは `## For Reviewers` に載るので送ってよい

### 前提の設定と範囲（ADR-3920 から）

- どのセッションも auto mode で動かし（`bypassPermissions` にしない）、`crossSessionInbound` を `accept` にする。送り手と
  受け手の権限モードの種類が同じなら設定が無くても届くが、混ざったときのために求めている
- あるセッションで拒否された操作を、別のセッションに頼まない（Claude Code 自体の決まり）。頼むのは、上の表にある
  レビュー・検証・PR の修正だけである
- 同じマシンのセッションに限る。hane には広げない

## 理由

- 番号の並びが 1 つなので、PR の番号を許しても名前の形と hook は変わらず、宛先は今までどおり名前だけで決まる
- 紐付きの規則を 1 つにして 3 つのスキルで使えば、片方だけが相手を見つけられる組み合わせができない
- PR の番号が `N` であることも紐付きに数えると、どの Issue にも紐付かない PR でも 3 つのセッションを使える
- メッセージは後から読み返せず、状態の記録にならない（TPL-3920）。前の回の返事が遅れて、または重ねて届くこともある（#3970）。
  動く前に head を git と PR から読めば、古いメッセージで別のコミットに手を入れることが無い
- 確かめた結果が食い違ったときは、その依頼や指摘を扱わず、必ず kompiro に知らせる。最悪でも、kompiro が文を運んでいた
  前の形に戻るだけで済む

## 却下した案

- **PR の番号から Issue を引き、セッションの名前を Issue の番号にする:** hook がネットワーク越しに `gh` を呼ぶことになり、
  Issue に紐付かない PR は扱えないまま残る
- **PR 用に別の書き方と名前を作る（`/verify pr 3948` で `verify-pr3948`）:** hook のパターンと名前の規則が増える。Issue で
  始めたセッションと PR で始めたセッションは、どのみち出会わない
- **#3970 を別の ADR-3970 にする:** 同じ受け渡しの規則が 2 本の ADR に分かれる。kompiro は #3982 で、この ADR に入れると答えた

名前の付け方（kompiro が `/rename` で付ける、実装セッションがほかを起動する）と宛先の決め方（PR に名前を書く、手元の
ファイルに残す、PR のコメントだけでやりとりする、subagent で済ませる）の却下案は、ADR-3920「却下した案」のとおりで
変わらない。
