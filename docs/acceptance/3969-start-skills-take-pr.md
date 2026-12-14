---
type: process
---

# AT-3969: 起動スキルが PR の番号でも始められる

- **日付**: 2026-12-02
- **関連 Issue**: [#3969](https://github.com/kompiro/karasu/issues/3969)
- **設計 (ADR)**: [ADR-3969](../adr/3969-session-handoff-issue-or-pr.md)
- **Related TPLs**: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
- **対象ファイル**:
  - `.claude/skills/impl/SKILL.md`・`.claude/skills/local-review/SKILL.md`・`.claude/skills/verify/SKILL.md`（起動スキル）
  - `.claude/skills/pr-verify/SKILL.md`・`.claude/skills/coderabbit-converge/SKILL.md`（PR が `N` に紐付くかの確かめ）
  - `docs/process/review.md`（「セッション同士のやりとり」）
  - `scripts/session/name-from-prompt.sh` / `scripts/session/name-from-prompt.test.ts`（名前を付ける hook）

> `/impl <N>`・`/local-review <N>`・`/verify <N>` の `N` は、Issue の番号でも PR の番号でもよい。GitHub は Issue と PR に
> 同じ並びの番号を振るので、hook は番号のまま名前を付け、起動スキルが GitHub に聞いてどちらかを決める。PR の番号で
> 始めたセッションは、その PR の head ブランチで作業し、PR の番号が `N` であることを「PR が `N` に紐付く」と数える。

## 受け入れ条件

### AC-1: PR の番号でも同じ名前が付く

- [ ] AT-1: hook は PR の番号の prompt（`/impl #3948`・`/local-review 3948`・`/verify 3948`）にも、Issue の番号のときと
  同じく `impl-3948`・`review-3948`・`verify-3948` を返す

  > ✅ Automated — `scripts/session/name-from-prompt.test.ts` › `name-from-prompt hook (#3920)` › `names a session after a PR number the same way as after an Issue number (#3969)`

## 手動確認

起動スキルが番号を Issue か PR かで分けること、セッション同士の受け渡しは、実際のセッションでしか確かめられない。
この Issue の実装 PR（以下 PR）の worktree をプロジェクトのディレクトリとして VS Code で開き、新しいセッションを起動
スキルから始めて行う。`M` は、ブランチ名に Issue の番号を含まず、本文に `Closes` も `Refs` も無い使い捨ての draft PR の
番号で、`/pr-verify` が `fix` を出すように、main と競合させておく（main で、ある行が変わったコミットより前からブランチを切り、
その行を別の内容に書き換える。今の main から切ったブランチでは競合しない）。
kompiro のレビュースレッドを残しても `fix` にはならない（`gate.sh` が `fix` の理由に数えるのは CodeRabbit のスレッドだけで、
draft の PR を CodeRabbit は自動でレビューしない）。終わったら閉じる。

`impl-<M>` はスキルのとおりなら、`ready-for-verify` を送る前に main を取り込んで競合を解消する。そうさせないために、`M` の
本文に `Keep the conflict for a manual check. Do not merge main.` と書いておく（`/impl` は始めに PR 本文を読む）。M1 のあと、
`/verify <M>` を始めてから（`verify-<M>` がいなければ `impl-<M>` は送らず、それを開くボタンを出す）、kompiro が `impl-<M>` に、Review tier の
走り直しを待たずに `ready-for-verify` を送るよう直接頼む（競合している PR では Review tier が始まらない）。

- [ ] M1: `/impl <M>` で始めたセッションが、名前が `impl-<M>` になり、`M` を PR と判定して、PR `M` の head ブランチの
  worktree で続ける（無ければ `.claude/worktrees/<head のブランチ>` に作る）。新しい Issue も PR も作らない
- [ ] M2: `/verify <M>` で始めた `verify-<M>` に `impl-<M>` が `ready-for-verify PR #<M> head=<sha>` を送り、`verify-<M>` が
  `/pr-verify <M>` を始める
- [ ] M3: `verify-<M>` の `/pr-verify <M>` が main との競合を理由に `fix` を出し、PR `M` に `Hand-back by /pr-verify` の
  コメントが付いて、PR 本文に `Closes` / `Refs` が無くても、そのコメントの URL が `impl-<M>` に届く
- [ ] M4: 紐付く open の PR が無い Issue の番号で `/impl` を始めたときは、今までどおり `/hane:start-dev` の流れで着手する
- [ ] M5: `Refs #<Issue>` を本文に書いた open の PR がある Issue の番号で `/impl <Issue>` を始めると、新しいブランチを作らずに
  その PR の head ブランチの worktree で続ける
