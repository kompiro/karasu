---
type: process
---

# AT-3923: 実装セッションが検証セッションを開くボタンを出す

- **日付**: 2026-12-13
- **関連 Issue**: [#3923](https://github.com/kompiro/karasu/issues/3923)
- **Related TPLs**: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
- **対象ファイル**:
  - `scripts/session/name-from-prompt.sh` / `scripts/session/name-from-prompt.test.ts`（名前を付ける hook）
  - `.claude/skills/impl/SKILL.md`（4 節「渡し方」「ボタンを出す」）
  - `.claude/skills/verify/SKILL.md`（3 節「ボタンから開いたとき」）
  - `.claude/skills/coderabbit-converge/SKILL.md`（検証セッションに渡す）
  - `docs/process/review.md`（「検証セッションを開くボタン」）

> `impl-<N>` が仕上がった PR を渡すときに `verify-<N>` がいなければ、VS Code のチャットにボタンを出す。kompiro が 1 回
> 押すと `verify-<N>` が開き、渡された PR の紐付きと head を確かめてから `/pr-verify` を始める。

## 受け入れ条件

### AC-1: ボタンの 2 行の prompt が、検証セッションの名前とスキルの呼び出しになる

- [ ] AT-1: hook は、prompt が `/verify <N>` と `ready-for-verify PR #<M> head=<40 桁の sha>` の 2 行だけのとき、`verify-<N>` と、
  ほかのことより先に `verify` スキルを呼ぶよう伝える `additionalContext` を返す。別の役割の名前が付いたセッションには
  何も返さない

  > ✅ Automated — `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `the two-line prompt of the button that hands a PR over (#3923)` › `names the session and tells Claude to call the verify skill first`
  >
  > ✅ Automated — `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `the two-line prompt of the button that hands a PR over (#3923)` › `drops the editor context in front of it`
  >
  > ✅ Automated — `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `the two-line prompt of the button that hands a PR over (#3923)` › `does not move a session that carries another role's name`

- [ ] AT-2: 手で打った 1 行の起動スキルには名前だけを返す

  > ✅ Automated — `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `the two-line prompt of the button that hands a PR over (#3923)` › `adds no context to a start skill typed by hand`

- [ ] AT-3: 2 行目の形が違う（`head=` が 40 桁でないものを含む）、3 行目がある、`/impl`・`/local-review` に 2 行目がある、の
  どれにも何も返さない

  > ✅ Automated — `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `the two-line prompt of the button that hands a PR over (#3923)` › `sets no name for another shape: %j`

## 手動確認

ボタンから開いたセッションでスキルが動くこと、セッションの一覧でボタンを出すかを決めることは、実際のセッションでしか
確かめられない。この Issue の実装 PR の worktree をプロジェクトのディレクトリとして VS Code で開いたウィンドウで行う
（ルートのチェックアウトで開くと、PR の変更が入っていない `main` の hook と起動スキルを読む）。項目に断りが無ければ、
`verify-<N>` のいない状態で行う。

`M` は、ブランチ名に Issue の番号を含まず、本文に `Closes` も `Refs` も無い使い捨ての PR の番号で、`impl-<M>` を
`/impl <M>` で始める（PR の番号で始めるので、`N` は `M` と同じになる）。`impl-<M>` には、作業が残っていないものとして
「渡し方」の手順だけを行うよう kompiro が直接頼む。同じ PR でボタンを出し直すときは、新しい受け渡しだと伝えて頼む
（1 回の受け渡しで出すボタンは 1 つなので、伝えないと出さない）。使い捨ての PR は、すべての項目を終えてから閉じる。

- [ ] M1: `impl-<M>` が PR を渡すとボタンが出る。押すと `verify-<M>` が開き、`/pr-verify` より先に `verify` スキルが動いて、
  名前・紐付き・head を確かめてから `/pr-verify <M>` を始める。本文に `Closes #<Issue>` か `Refs #<Issue>` のある PR を
  その Issue の番号の `impl-<Issue>` が渡したときも、`verify-<Issue>` が開いて同じように始まる
- [ ] M2: ボタンを出したあとに PR `M` の head を進めてから押すと、`/pr-verify` を始めずに、両方の SHA を kompiro に知らせる
- [ ] M3: `/verify <M>` の行に、`M` に紐付かない別の PR とその今の head の行を続けた prompt を、`suggestSession` に直接渡して
  ボタンを出す（`impl-<M>` は紐付きを先に確かめるので、こういうボタンを出さない）。押すと、`/pr-verify` を始めずに、紐付いて
  いないことを kompiro に知らせる
- [ ] M4: `verify-<M>` がすでに開いていれば、`impl-<M>` はボタンを出さず、`ready-for-verify` が届く
- [ ] M5: ボタンが出たあと、押す前に別のセッションで `/verify <M>` を打っておく。ボタンを押すと、開いたセッションは同じ名前の
  行を示して止まる。先に開いたほうを閉じたと伝えると、`/verify <M>` を打ち直さずに検証が始まる
- [ ] M6: High の PR（この Issue の実装 PR でよい）で `/coderabbit-converge` が「ボタンを出した」と書いて終わったあと、
  `/impl` が 2 つ目のボタンを出さない
- [ ] M7: 端末のセッションで動く `impl-<M>` は、ボタンを出さずに kompiro に PR を渡す
- [ ] M8: ふつうのセッションで「PR #<M> を検証して」と頼むと、`verify` ではなく `pr-verify` が動く
