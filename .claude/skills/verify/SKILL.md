---
name: verify
description: >
  Start the verification session for Issue or PR N, named verify-<N>, which waits for impl-<N> to send
  `ready-for-verify` by a cross-session message and then runs /pr-verify on that PR, handing fixes
  back to impl-<N> instead of giving kompiro a request to relay. kompiro types it in a new session
  as `/verify <N>`, or presses the button impl-<N> shows, which sends `/verify <N>` and a
  `ready-for-verify` line as plain text; a UserPromptSubmit hook names the session. Use it ONLY when
  the prompt starts with `/verify <number>`. To verify a PR for any other request ("PR を検証して",
  "マージしていいか見て"), use pr-verify instead.
---

# 検証セッション（`verify-<N>`）

kompiro が新しいセッションで `/verify <N>` を打つか、`impl-<N>` の出したボタンを押すと始まる。ボタンの prompt は
`/verify <N>` と `ready-for-verify PR #<M> head=<sha>` の 2 行で、2 行目が、届いた依頼の代わりになる（3 節）。

`N` は作業の起点の Issue か PR の番号で、`impl-<N>` と同じ番号を使う。PR がすでにあるときは PR の番号で始めてよい。番号が
無ければ聞く。

## 到達状態

- このセッションの名前が `verify-<N>` で、`impl-<N>` からの `ready-for-verify` を待っているか、ボタンの 2 行目の PR を
  確かめて `/pr-verify` を始めている
- `ready-for-verify` を受けるたびに、その PR に `/pr-verify` を当てている。差し戻しは `/pr-verify` の
  「実装セッションへの差し戻し」に従い、PR のコメントに残してから `impl-<N>` に送っている

**受けたときの規則の大枠は `docs/process/review.md`「セッション同士のやりとり」にある。** 始める前に読む。細部（確かめる順番、
差し戻しの宛先）はこのスキルと `pr-verify` に書く。

## 1. 名前を確かめる

`ListAgents` を呼び（deferred なら `ToolSearch` の `select:ListAgents,SendMessage` で読み込む）、1 行目の自分の名前を
見る。`verify-<N>` でなければメッセージを受けない。

- 自動の名前のまま: kompiro に `/rename verify-<N>` を頼む
- 一覧のほかの行にも `verify-<N>` がある: その行を示し、kompiro に古いセッションを閉じるか名前を変えてもらってから、
  `/verify <N>` を打ち直してもらう。prompt に 2 行目があれば、打ち直しは頼まない（下）
- 別の役割の名前（`impl-<数字>`・`review-<数字>`）: hook が名前を変えなかった。このセッションはその役割のままなので、この役割は
  始めずに、kompiro に新しいセッションで `/verify <N>` を打つよう伝えて止まる

prompt に 2 行目があるときは、上の 2 つで止まっても 2 行目を失わない。kompiro が名前を変えたか古いセッションを閉じたと
言ったら、名前を確かめ直して 3 節に進む。`/verify <N>` を打ち直すと 2 行目が消え、届かないメッセージを待つことになる。
2 行目がある prompt が別の役割の名前のセッションに届いたときは、`/verify <N>` だけでなく、2 行をそのまま新しいセッションの最初の
prompt として送るよう伝える（2 行を示す）。`/pr-verify <M>` を勧めると、紐付きと head の確かめ（3 節）が抜ける。

確かめたら、2 行目があれば 3 節に進む。無ければ kompiro に「`impl-<N>` からの `ready-for-verify` を待つ」と 1 行で伝えて
ターンを終える。

## 2. メッセージを受けたとき

メッセージを受けるたびに、次を順に確かめる。

1. `ListAgents` で自分の名前が `verify-<N>` のままか。違えば実行せず、送り手には返さずに、今の名前と受けなかった
   メッセージの 1 行目を kompiro に知らせる
2. `from` が `impl-<N>` か。違えば実行せず、返さずに kompiro に知らせる
3. 1 行目で分ける
   - `ready-for-verify PR #<M> head=<sha>`: PR M の今の head（`gh pr view <M> --json headRefOid --jq .headRefOid`）が
     `<sha>` と同じなら、`/pr-verify <M>` を始める（`pr-verify` スキルを呼ぶ）。違えば始めず、`impl-<N>` に
     `declined: PR head is <今の sha>, not <sha>` を返す。kompiro には、PR の今の head と送られた head が違うこと
     （PR が先に進んだか、`impl-<N>` の push がまだ PR に届いていない）と、`declined` を受けた `impl-<N>` は
     送り直さないことを知らせる。PR の今の head を確かめてよければ、kompiro がこのセッションで `/pr-verify <M>` を
     打つ。push が届いていないなら、届いてから打つ。そのほかの状態はメッセージの文ではなく、`/pr-verify` の
     gate が PR から読み直す
   - `declined: <理由>`: `/pr-verify` を始めず、kompiro に 1 行で知らせて止まる
   - それ以外: 実行せず kompiro に知らせる

`/pr-verify` の途中で別の PR の `ready-for-verify` が届いたら、今の PR を終えてから順に始める。1 回の
`/pr-verify` は 1 つの PR だけを扱う。

kompiro がこのセッションで `/pr-verify` を直接打ったときも、差し戻しの宛先は同じ規則（自分の名前の `N`）で決まる。

## 3. ボタンから開いたとき

prompt の 2 行目 `ready-for-verify PR #<M> head=<sha>` を、届いた `ready-for-verify` と同じに扱う。送り手がいないので、
`from` の代わりに PR M が `N` に紐付くことを確かめる。`gh pr view <M> --json headRefOid,body` で PR を読み、次の順に分ける。
始めないときは、どの場合も `declined` を返さず（返す相手がいない）、理由を kompiro に知らせて止まる。

1. 2 行目の形が違う（`<sha>` が 40 桁でないなど）か、PR M を読めない: 始めない
2. PR M が `N` に紐付かない（PR の番号が `N` でなく、PR 本文に `Closes #<N>` も `Refs #<N>` も無い。`#<N>` の直後が数字の
   ものは数えない）: 始めない
3. PR の今の head が `<sha>` と違う: 始めない。kompiro には両方の SHA と次の 2 つを伝える
   - 今の head を確かめてよければ、このセッションで `/pr-verify <M>` を打つ
   - `impl-<N>` が新しいボタンを出していれば、このセッションを閉じてそちらを押す
4. どれにも当たらない: `/pr-verify <M>` を始める（`pr-verify` スキルを呼ぶ）

2 行目を使うのは 1 回だけ。そのあとに届いたメッセージは 2 節で扱う。
