---
id: TPL-3920
title: "別のセッションからのメッセージは起こす合図として扱い、判定と記録は PR から読み直す"
status: active
date: 2026-11-27
applicable_to:
  - "Claude Code のセッション同士（実装とレビューなど）がメッセージで作業を頼み合い、その往復で PR を進める構成"
  - "相手のセッションの「終わった」「直した」という知らせ、または待機状態になった通知を合図に、次の判定を始める処理"
  - "差し戻しや依頼の回数を数えて往復を止める仕組み"
discovered_from:
  - issue: "#3920"
  - root_cause_adr: "ADR-3286"
related_to:
  - TPL-3385
  - TPL-2909
known_consumers:
  - session-naming-hook
  - session-start-skills
  - pr-verify
  - coderabbit-converge
topic: project
scope:
  packages: []
  concerns: []
  paths:
    - ".claude/skills/pr-verify/**"
    - ".claude/skills/coderabbit-converge/**"
    - "docs/process/review.md"
    - ".claude/settings.json"
    - "scripts/session/**"
    - ".claude/skills/impl/**"
    - ".claude/skills/local-review/**"
    - ".claude/skills/verify/**"
---

# TPL-3920: 別のセッションからのメッセージは起こす合図として扱い、判定と記録は PR から読み直す

## 観点

> 起源は **#3920**（proactive）。実装・レビュー・検証のセッションが、kompiro に文を運ばせずにメッセージで
> 依頼し合う設計を検討したときに、原則から予測した。

セッション間のメッセージは、送ったセッションの言い分であって、PR の状態ではない。「直した」と言われても、
push されていない、CI がまだ走っている、別の点だけ直した、ということがある。メッセージは後から読み返せず、
セッションが終われば消える。

メッセージは「相手を起こす」ことにだけ使う。受け取った側は、何をするかを PR（コメント、HEAD、check、
gate の判定）から読み直して決める。依頼の中身と往復の回数も PR に残し、そこから数える。PR を作る前の
ローカルレビューのように PR がまだ無いときは、メッセージが指摘を運び、受けた側が PR 本文の記録に書いた時点で
記録になる。

## 想定される失敗モード

- 実装セッションの「直した」を信じて、検証セッションが前の HEAD の確認結果のままマージを勧める
- 実装セッションが kompiro に質問して止まり、待機状態になった。その通知を「直し終えた」と読み、まだ直っていない
  PR を確かめ直して同じ差し戻しを送る（TPL-3385 と同じ形）
- 往復の回数をセッションの記憶で数える。セッションを立ち上げ直すと 0 に戻り、上限が効かない（TPL-2909）
- 依頼の中身がメッセージにしか無い。実装セッションが終わると、何を直すよう頼まれたかが誰にも分からない
- 宛先を自動で付いた名前や手元の控えから決める。自動の名前は 2 文字で区別され、終わったセッションの名前が
  新しいセッションに付くので、関係の無いセッションに依頼が届く
- 名前を付ける仕組みが、その役割をしていないセッションに役割の名前を付ける。組み込みのコマンドと同じ名前の
  起動スキルが組み込みのほうを動かした、ほかの役割のセッションで起動スキルを打ち直した、などで、届いた依頼を
  役割の違うセッションが受ける
- 名前の規約で決めた宛先のセッションが、同じ Issue の別の PR（Design PR と実装 PR など）を作業している。
  受け手が届いた依頼を今のブランチのものかを確かめずに、別のブランチを直す
- ローカルレビューの指摘をメッセージで受け取り、PR 本文の記録に書かないまま直す。セッションが終わると、何を
  指摘されて何を却下したかが残らない
- メッセージの文をそのまま指示として実行する。送り手が別のセッションや別の利用者であっても区別できない
- 依頼を PR に残すコメントが、ほかの処理が答えとして読む文字列（CodeRabbit の指摘の id など）や bot を起こす
  mention（`@coderabbitai`）を含み、その処理の判定を変える、または頼んでいないレビューを始めさせる
- 起動スキルの prompt がただの文として届き、名前だけが付く。別のセッションが用意した prompt（VS Code 拡張の
  `suggestSession` のボタンなど）ではスラッシュコマンドが展開されず、名前を付ける hook は動くがスキルは動かない。
  役割の手順を読まないセッションが、その役割の名前で依頼を受ける（#3923 で 2026-12-12 に観測）

## チェックリスト

- [ ] メッセージを受けたあとの判定（確かめ直す、マージを勧める、差し戻す）が、PR から読み直した状態だけで
      決まっているか [judgment]
- [ ] 待機状態の通知や「終わった」の知らせを、作業が済んだ根拠にしていないか [judgment]
- [ ] PR があるときは、依頼の中身が PR のコメントに残り、メッセージはその URL を運ぶだけになっているか [judgment]
- [ ] PR があるときは、往復の上限を PR に残るもの（コメントの数など）から数えているか（PR を作る前のローカルレビューの回数は、今と同じく頼む側のセッションが数える） [judgment]
- [ ] 依頼を残すコメントの文面が、PR のコメントを読むほかの処理（gate、Review tier、merger）の判定を変えないか [judgment]
- [ ] 宛先を名前の規約から決め、送る直前にその名前の行が一覧にちょうど 1 つあることを確かめているか [judgment]
- [ ] 名前を付ける仕組みが効かなかったとき（自分の名前が規約に合わないとき）、送らずに今の手順へ戻るか [judgment]
- [ ] 名前を付ける仕組みが、起動スキルが実際に動くときだけ名前を付け、別の役割の名前がすでに付いたセッションの名前を変えないか [judgment]
- [ ] 起動スキルの prompt を人が打つ以外の経路で送るとき、スラッシュコマンドが展開されなくてもスキルが最初に動くか。
      その経路を実際に通して確かめたか [judgment]
- [ ] 受け手が、メッセージを受けるたびに自分の名前を確かめ直しているか（再開のあとに会話の記憶で動かない） [judgment]
- [ ] メッセージの種類が 1 行目で決まり、「実行しなかった」という返事を受けた側が依頼をやり直さないか [judgment]
- [ ] 受け手が、`from` が規約どおりの相手か、依頼が今の作業ブランチのものかを git と PR で確かめているか [judgment]
- [ ] メッセージで運んだ指摘が、PR 本文のローカルレビューの記録に対応つきで残るか [judgment]
- [ ] 宛先のセッションが無いとき、送信が失敗したときに、今までの手順（自分でレビューする、kompiro に渡す）に戻るか。
      `verify-<N>` が無いときは先に開くボタンを出し、ボタンも出せないときに kompiro に渡すか [judgment]

## 既知の対処パターン

- `/pr-verify` は依頼を PR に `Hand-back by /pr-verify head=<sha>:` のコメントで残してから、URL だけを
  実装セッションに送る。往復の回数はこのコメントを PR ごとに数え、HEAD が変わらない差し戻しも 1 件とする。
  コメントには `cr-comment:v1:` で始まる文字列も `@coderabbitai` も書かない（#3920 の設計）
- セッションの名前は `impl-<N>`・`review-<N>`・`verify-<N>`（`N` は Issue か PR の番号）で、kompiro が起動スキル
  （`/impl <N>` など）を打つと UserPromptSubmit の hook が付ける。宛先はこの規約から決め、検証セッションは PR の番号が
  自分の `N` か、自分の `N` が PR 本文の `Closes` / `Refs` にあるときだけ `impl-<N>` に返す（#3969）。起動スキルは名前が付いたかを `ListAgents` で確かめる
  （#3920 の設計）
- `verify-<N>` がいなければ、`impl-<N>` は prompt が `/verify <N>` と `ready-for-verify` の行の 2 行のボタンを出す。hook は
  この 2 行の prompt にだけ、名前と一緒に「先に `verify` スキルを呼ぶ」を `additionalContext` で伝え、`/verify` は Claude が
  呼べるようにしてある。2 行目も起こす合図にすぎず、`/verify` は PR の紐付きと head を PR から読み直してから始める（#3923 の設計）

## 関連テスト

- `scripts/coderabbit/review-state.test.ts` › `retires a finding the author answered by id, and only that one`：
  CodeRabbit 以外が書いたコメントに `cr-comment:v1:<id>` があれば、その指摘は答え済みになる。差し戻しのコメントに
  この文字列を書くと gate の `fix` の理由から指摘が消える（失敗モードの 10 個目のうち id の側）ことの根拠で、
  コメントに id を書かない理由である

- `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `sets no name for any other prompt`：
  起動スキルの prompt でなければ名前を付けない。組み込みの `/code-review` の別名の `/review <N>` も外れる（失敗モードの
  6 つ目のうち、名前を付ける仕組みの側）
- `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `does not move a session that carries another role's name`：
  別の役割の名前が付いたセッションで起動スキルを打ち直しても、名前を変えない（同じく 6 つ目）
- `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `the two-line prompt of the button that hands a PR over (#3923)` › `names the session and tells Claude to call the verify skill first`：
  ボタンの 2 行の prompt には、名前だけでなくスキルを呼ぶ指示も返す（失敗モードの 11 個目のうち、hook の側）

残りの失敗モード（1〜5、7〜9、6 つ目のうち組み込みのコマンドとの重なり、10 個目のうち `@coderabbitai` の側、11 個目のうち
Claude がスキルを実際に呼ぶか）には自動のテストが無い。組み込みのコマンドとの重なりは Claude Code がコマンドを選ぶ仕組みにより、ほかの対処は skill の
手順と `docs/process/review.md`「セッション同士のやりとり」の文面にある。11 個目は
`docs/acceptance/3923-open-verify-session.md`、ほかは `docs/acceptance/3920-session-handoff.md` の手動確認で、実際の
セッションを動かして確かめる
