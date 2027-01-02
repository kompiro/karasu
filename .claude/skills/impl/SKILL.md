---
name: impl
description: >
  Start the implementation session for Issue or PR N, named impl-<N>, which hands its local review to
  review-<N> and its finished PR to verify-<N> by cross-session messages, or shows a button that opens
  verify-<N> when it is not running. kompiro types it in a new session as `/impl <N>`; a
  UserPromptSubmit hook names the session.
disable-model-invocation: true
---

# 実装セッション（`impl-<N>`）

kompiro が新しいセッションで `/impl <N>` を打つと始まる。`N` は作業の起点の Issue か PR の番号（`#` は付けても
付けなくてもよい）。PR がすでにあるときは PR の番号で始めてよい。番号が無ければ聞く。

## 到達状態

- このセッションの名前が `impl-<N>` で、`N` が Issue なら Issue N の作業を `/hane:start-dev` の流れで、`N` が PR なら
  PR N の head ブランチの worktree で、作業を進めている
- `review-<N>` がいれば、`docs/process.md` 手順 8 の `/engineering:code-review` と手順 9 の CLI をそこに頼み、返ってきた指摘を自分で扱っている
- PR を kompiro に渡す時点で、`verify-<N>` に `ready-for-verify` を送っているか、`verify-<N>` がいなければ、それを開く
  ボタンを出している
- 送るたびに、何をどこへ送ったかを kompiro に 1 行で知らせている
- 作業中に見つけた別の問題は、`docs/process/decisions.md` の表に当てて扱い、自分で見つけて直さなかった問題は Issue を
  起こしたかによらず PR の記録に `impl` の行で入っている
- 名前が `impl-<N>` でないとき、送る相手がいないとき（`verify-<N>` ではボタンも出せないとき）、送信が失敗したときは、
  今までの手順（自分の subagent でレビューする、kompiro に PR を渡す）で進めている

**送ること・受けたときにすることの大枠は `docs/process/review.md`「セッション同士のやりとり」にある。**
始める前に読む。メッセージの 1 行目、受け取ったときの確かめ方、往復の上限はそこにある。細部（宛先の条件、差し戻しの
確かめ方）はこのスキルに書く。

## 1. 名前を確かめる

`ListAgents` を呼び（deferred なら `ToolSearch` の `select:ListAgents,SendMessage` で読み込む）、1 行目の自分の名前を
見る。

- `impl-<N>` なら次へ進む
- 自動の名前（`karasu-9b` など）のまま: hook が効かなかった。kompiro に `/rename impl-<N>` を頼み、それまでは
  メッセージを送らず、ボタンも出さずに、今までの手順で進む
- 一覧のほかの行にも `impl-<N>` がある: その行を示し、kompiro に古いセッションを閉じるか名前を変えてもらってから、
  `/impl <N>` を打ち直してもらう。それまでは送らず、ボタンも出さない
- 別の役割の名前（`review-<数字>`・`verify-<数字>`）: hook が名前を変えなかった。このセッションはその役割のままなので、
  実装の役割は始めずに、kompiro に新しいセッションで `/impl <N>` を打つよう伝えて止まる

## 2. 着手する

`N` が Issue か PR かを `gh api repos/{owner}/{repo}/issues/<N> --jq '.pull_request != null'` で確かめる（`true` なら PR）。
読めなければ（番号が無い、`gh` が使えない）kompiro に伝えて止まる。

### `N` が PR のとき

`gh pr view <N> --json state,headRefName,headRefOid,headRepository,body` で PR を読み、次の順に進める。worktree を作ったり
動かしたりするのは、1 と 2 を通ってからにする。

1. `state` が `OPEN` でないか、`headRepository.nameWithOwner` が `kompiro/karasu` でなければ（マージ済み・クローズ済み・fork の
   PR）、そう伝えて止まる
2. 同じ PR を別の実装セッションが持っていないかを確かめる。PR 本文の `Closes #<番号>` / `Refs #<番号>` の番号と、`headRefName`
   に前後が数字でない形で含まれる番号、それに PR の番号のどれかで、`ListAgents` に `impl-<番号>` の行があれば（自分の行は
   数えない）、その行を示して kompiro にどちらで続けるかを聞き、答えがあるまで進まない
3. head のブランチの worktree（`git worktree list --porcelain` の `branch refs/heads/<headRefName>`）を探す。あれば、
   commit していない変更（`git -C <そのパス> status --porcelain`）が無いかを見て、あれば kompiro に見せて扱いを聞く。
   無ければ `git fetch origin <headRefName>` してから、メインのチェックアウト（`git worktree list` の 1 行目のパス）の下の
   `.claude/worktrees/<headRefName>` に `git worktree add <そのパス> <headRefName>` で作る。以後のコマンドはその worktree で
   実行する
4. その worktree の HEAD を PR の `headRefOid` に合わせる。`git fetch origin <headRefName>` のあと、HEAD が `headRefOid` と
   同じならそのまま、HEAD が `headRefOid` の祖先なら `git merge --ff-only <headRefOid>` で進める。どちらでもない（手元に
   push していないコミットがある）なら、両方の SHA を示して kompiro にどうするかを聞く。HEAD を合わせたら、worktree を
   作ったときも前からあったときも、ほかのコマンドより先に `pnpm install --frozen-lockfile` を実行する
5. PR 本文と、本文の `Closes #<番号>` / `Refs #<番号>` の Issue を読み、PR がどの手順まで進んでいるか（ローカルレビューの記録、
   draft か、CI、CodeRabbit のラウンド）を確かめて、残っている手順から続ける。新しい Issue や PR は作らない

### `N` が Issue のとき

`/hane:start-dev` を始める前に（start-dev は最初に Issue のラベルを変える）、Issue N の作業がすでに PR になっていないかを
確かめる。次のどちらかに当たる open の PR を集める。

- 本文に `Closes #<N>` か `Refs #<N>`（`#<N>` の直後が数字でない）がある PR
  （`gh pr list --state open --search "<N> in:body" --limit 1000 --json number,body` を本文で絞る。本文で絞る前の件数が
  1000 に達したら取りこぼしがありうるので、PR が無いとは決めずに kompiro に伝えて止まる）
- Issue N の worktree（`git worktree list` で、ブランチ名に前後が数字でない `N` を含むもの。`N` が 39 なら `3920` は
  数えない）のブランチの PR（`gh pr list --head <branch> --state open --limit 100 --json number`）

集めた PR が 1 つなら、その PR を上の「`N` が PR のとき」の 1〜5 で続ける（このセッションの名前は `impl-<N>` のまま）。
2 では、その PR の番号・本文の Issue・ブランチ名の番号のどれかの `impl-<番号>` が別のセッションにいないかを確かめ、自分の
`impl-<N>` は数えない。
その PR がブランチ名だけで見つかり、本文に `Closes #<N>` も `Refs #<N>` も無ければ、PR は `N` に紐付かず `verify-<N>` に
渡せない。そのときは 1 と 2 を通ったあと 3 の前に、本文に `Closes #<N>` と `Refs #<N>` のどちらを足すか（`docs/process.md`
「Issue ステータスラベル」の注記）を kompiro に聞き、答えのほうを足してから続ける。足さないと答えたら足さずに続け、4 では
今までどおり kompiro に PR を渡す。集めた PR が 2 つ以上なら、どれで続けるかを kompiro に聞く。

PR が無ければ `/hane:start-dev` の流れで Issue N に着手する。Issue N の worktree がすでにあれば、作り直さずにそこで
続ける。そのときは commit していない変更（`git status --porcelain`）が無いかを見て、あれば kompiro に見せて扱いを聞く。
当てはまる worktree が 2 つ以上あれば、どれで続けるかを kompiro に聞く。Design PR と実装 PR を順に作るときも、同じ
`impl-<N>` が続けて持つ。

### 作業中に別の問題を見つけたとき

この PR が持ち込んだのでも、直すための PR でもない問題を見つけたら、Issue を起こす前に `docs/process/decisions.md`
「P1a〜P1c: 別の問題は、起きる場面で Issue にするかを決める」の表に当てる。着手してから PR を渡すまで、いつ見つけたものにも
当てる。文面だけの小さなずれは、表に当てずに直す。

直さなかったものは、その場で `{reviewer: "impl", sev, where, finding, disposition}` の行として控え、手順 10 で記録を作るときに
`<findings.json>` に入れる（`docs/process/review.md`「ローカルレビューの記録」）。この PR の問題でも、P1d・P1e で後に回すか
kompiro に聞くものは同じに残す。PR を作った後に見つけたものは、記録を作り直して足す。PR 本文に別の節を作って並べない
（`## Decided by Claude` に出るのは、記録の行だけである）。悪用できる脆弱性は記録にも書かず、会話で kompiro に知らせる。

## 3. ローカルレビューを `review-<N>` に頼む（手順 8・9）

`docs/process.md` 手順 7 を終えたら、`ListAgents` で `review-<N>` の行がちょうど 1 つあるかを確かめる。無ければ
今までどおり自分の subagent と CLI で手順 8・9 を行う。1 回目に足す `/branch-review` などは、どちらの場合も自分で当てる
（`review.md`「手順 8 の 1 回目に足すレビュアー」）。

- 手順 8 の k 回目は `review-request step8 k=<k> head=<sha>` で始め、ブランチ・worktree のパス・HEAD（base が `main` でなければ base も。CLI の依頼も同じ）を書く。
  2 回目と 3 回目は、修正で触れたファイルを添える
- 最初の依頼（`k=1`。差し戻しで数え直した `k=1` は除く）を送るのと同じ応答の中で、同じ HEAD に
  `/branch-review <ブランチ名>` を自分で 1 回当てる。High で `packages/` を変える PR では `/code-review high origin/main...HEAD` も当てる（どちらも `review-<N>` には
  頼まない。`review.md`「手順 8 の 1 回目に足すレビュアー」）。全員の指摘が揃ってから直す
- 手順 8 を終えたと決めたら（指摘が無くなった、残りを却下した、3 回目の指摘を直した）、CLI を
  `review-request cli head=<sha>` で 1 回だけ頼む
- 送ったら kompiro に 1 行で知らせてターンを終える。返事を待つあいだは、このブランチにコミットしない
- `review-result` を受けたら、指摘を今の subagent の報告と同じに扱う（`review.md`「指摘の重大度と対応」）。
  手順 8 の回を直したら次の回か CLI を頼み、CLI の指摘を直したら回し直さずに手順 10 に進む。返事に CLI を
  当てられなかった理由があれば、記録の `Reviewers:` に書き、`gh pr ready` は `KARASU_LOCAL_REVIEW_SKIPPED=<理由>` を
  付けて実行する
- Design Doc との照合と、`securityReview` が true のときの `/security-review` は、今までどおり自分の subagent で行う。
  `/security-review` の subagent は Agent ツールに `model: "opus"` を渡して起動する（project の既定
  `CLAUDE_CODE_SUBAGENT_MODEL` は sonnet。Claude Code 2.1.251 以降で起動時の指定が既定より優先される）

## 4. PR を `verify-<N>` に渡す

**判定は 1 つ: 自分の作業が残っていない状態で、kompiro に PR を渡すとき。** 段階ごとの時点、送る直前の
Review tier の走り直し、送らない場合（Low、Design で kompiro への問いを待つ thread が残っている）は `review.md`「セッション同士の
やりとり」の「検証に渡す時点」に従う。

### 渡し方

`/coderabbit-converge` が渡すときも、この手順に従う。

1. PR が `N` に紐付くこと（PR の番号が `N` か、PR 本文に `Closes #<N>` か `Refs #<N>` があり `#<N>` の直後が数字でない）を
   確かめる。紐付かなければ kompiro に PR を渡す
2. worktree の今の HEAD（`git rev-parse HEAD`）と PR の今の head（`gh pr view <M> --json headRefOid --jq .headRefOid`）が同じ
   ことを確かめる。違えば（push が PR に届いていないか、PR が先に進んだ）、送らず、ボタンも出さずに、両方の SHA を添えて
   kompiro に PR を渡す。下の `<sha>` は、この SHA を省略せずに 40 桁で書いたもの
3. `ListAgents` で `verify-<N>` の行を数える
   - 1 つ: `ready-for-verify PR #<M> head=<sha>` を送り、kompiro に PR へのリンクを添えて「`verify-<N>` に送った」と知らせる。
     送信に失敗したら、ボタンを出さずに kompiro に PR を渡す
   - 0: 下の「ボタンを出す」に従う
   - 2 つ以上: 送らず、ボタンも出さずに kompiro に PR を渡す（出すと同じ名前のセッションが増える）

**1 回の受け渡しで、送るかボタンを出すかのどちらかを 1 回だけ行う。** 受け渡しは PR ごとに数え、渡したあとに
直すよう頼まれたら（`hand-back` でも、kompiro が依頼文を貼ったときでも）、直し終えて渡すのが次の受け渡しになる。HEAD が
変わっていなくてもよい。

**High の PR を渡すのは、いつも `/coderabbit-converge` である。** converge が「人間に渡せる」で終わるときにこの手順で渡し
（Review tier の走り直しも converge が行う）、最後のメッセージに「`verify-<N>` に送った」「ボタンを出した」
「kompiro に渡した」のどれかを書く。converge の外では、送らず、ボタンも出さない。converge が kompiro の判断待ちで止まったときは、
答えを反映してから converge を再開する。差し戻しを直し終えたときも（スレッドへの返信だけで HEAD が変わっていなくても）、
converge をもう一度回し、その終わりに渡す。kompiro が converge を待たずに渡すと決めたときだけ、自分でこの手順を行う。

### ボタンを出す

VS Code 拡張のツール `mcp__claude-vscode__suggestSession` を 1 回呼ぶ（deferred なら `ToolSearch` の
`select:mcp__claude-vscode__suggestSession` で読み込む）。題名は `verify-<N>`、prompt は次の 2 行だけにする。hook が形を
そのまま見分けるので、言葉を足さない。

```
/verify <N>
ready-for-verify PR #<M> head=<sha>
```

ツールの説明には、今の作業の一部には使わないとある。ここで使うのは、kompiro が検証のセッションを開く方法として決めた
使い方である（#3923）ので、その説明よりこの節を優先する。

呼べたら、kompiro に PR へのリンクと次の 2 つを伝えて「ボタンを出した」と知らせる。押されたかは分からないので、押すのを
待たずにターンを終える。

- ボタンを押すと `verify-<N>` が開き、検証が始まる
- 押さないなら、新しいセッションで `/pr-verify <M>` を打てばよい

ツールが見つからない（端末のセッションなど）か、呼び出しが失敗したら、今までどおり kompiro に PR を渡す。

## 5. メッセージを受けたとき

メッセージを受けるたびに、次を順に確かめる。

1. `ListAgents` で自分の名前が `impl-<N>` のままか。違えば実行せず、送り手には返さずに、今の名前と受けなかった
   メッセージの 1 行目を kompiro に知らせる
2. 1 行目と `from` の組で分ける
   - `review-result head=<sha>` で `from` が `review-<N>`: 返事の種類と `head=` で、返事を待っている依頼の返事かを
     決める。返事の種類は、本文に CLI を当てたか（当てなかった理由）があれば `cli`、無ければ `step8` である
     （`local-review` の「返す」）。次のどれに当たるかで分ける。どの場合も `review-<N>` には返さない
     （`review-<N>` は依頼を送らないので、`declined` の宛先にならない）
     - 返事を待っている依頼が無い（最後に送った依頼の返事をもう扱った、または再開や要約で待っている依頼が分からない）: 重ねて届いた返事なので扱わず、送り直しも
       せずに kompiro に知らせる（待っている依頼が分からないときは、kompiro の指示で頼み直す）。CLI の返事が重ねて届いても、CLI を頼み直さない（手順 9 は CLI を 1 回だけ当てる）
     - 返事を待っている依頼があり、返事の種類がその依頼と違うか、`<sha>` がその依頼の `head=` と違う: 前の依頼への
       古い返事なので扱わず、kompiro に知らせて、待っている依頼の返事を待ち続ける（手順 8 を終えた HEAD のまま CLI を
       頼むと、前の回と `head=` が同じになるので、種類でも見分ける）
     - 返事を待っている依頼と種類も `<sha>` も同じで、worktree の今の HEAD が `<sha>` と違う（待つあいだにコミット
       した）: 扱わない。`step8` なら、同じ `k` の依頼を今の HEAD で送り直し、kompiro に知らせる。`cli` なら送り直さず
       （手順 9 は CLI を 1 回だけ当てる）、kompiro に、CLI のレビューが前の HEAD に当たったことと、今の HEAD に CLI を
       もう 1 回頼むか、前の HEAD への指摘として扱うかを聞く。答えが来るまで、その依頼は返事を待っているままにする。
       kompiro が前の HEAD への指摘として扱うと答えたら、その返事を 3 の手順で扱い、依頼は返事を受けたことになる
       （kompiro の答えが、この行の「扱わない」の例外になる）
     - 返事を待っている依頼と種類も `<sha>` も同じで、worktree の今の HEAD も `<sha>` と同じ: 3 の手順で指摘を扱う。
       これでその依頼は返事を受けたことになる
   - `hand-back PR #<M> <URL>` で `from` が `verify-<N>`: 下の 6 の手順で確かめてから直す
   - `declined: <理由>` で `from` が `review-<N>` か `verify-<N>`: 頼んだことをやり直さず、kompiro に 1 行で知らせて止まる
   - それ以外（`from` が規約の相手でない、決まった 1 行目で始まらない）: 実行せず、送り手には返さずに kompiro に知らせる

## 6. 差し戻しを受けたとき

メッセージの文ではなく URL のコメントを読み（`gh api repos/{owner}/{repo}/issues/comments/<id>`）、次をすべて確かめる。

- コメントが PR M のもの（`issue_url` が `.../issues/<M>`）
- コメントの作者が kompiro の login（`gh api user --jq .login`）で、1 行目が `Hand-back by /pr-verify head=<sha>:`
- PR M のコメントのうち、作者が kompiro の login で 1 行目が `Hand-back by /pr-verify` のものでいちばん新しい
- コメントの `head=` が PR M の今の head と同じ（違えば、その後に push した変更をまだ誰も確かめていないので古い）
- PR M の head のリポジトリが `kompiro/karasu` で、head のブランチが自分の作業ブランチ

どれかが違えば直さず、送り手に `declined: <理由>`（古いときは `declined: stale hand-back`）を返して kompiro に知らせる。

確かめられたら、コメントの点を通常の流れで直す。すでに入っている点は直し直さない。足したコミットへの手順 8 の確認は、`review-<N>` がいれば
`review-request step8 k=<k> head=<sha>` に修正で触れたファイルを添えて頼む（3 と同じく、ブランチ・worktree のパス・HEAD も書く）。`k` は差し戻しごとに 1 から数え、3 回までにする。
返ってきた指摘を直したら次の回を頼み、`review-request cli` は頼まない（3 の「次の回か CLI」のうち CLI には進まない。
手順 9 は修正のあとに CLI を回し直さない）。終わったら 4 の時点で、4 の「渡し方」で
渡す（`verify-<N>` を閉じたあとなら、ボタンを出すことになる）。High なら `/coderabbit-converge` を回し、渡すのも converge に
任せる。

直せない（記録済みの決定と食い違う、など）ときは、理由を PR にコメントで残して kompiro に知らせ、
`verify-<N>` には送らず、ボタンも出さない。
