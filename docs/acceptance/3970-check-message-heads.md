---
type: process
---

# AT-3970: セッションは受けたメッセージの head と自分の名前を確かめてから動く

- **日付**: 2026-12-03
- **関連 Issue**: [#3970](https://github.com/kompiro/karasu/issues/3970)
- **設計 (ADR)**: [ADR-3969](../adr/3969-session-handoff-issue-or-pr.md)
- **Related TPLs**: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
- **対象ファイル**:
  - `.claude/skills/impl/SKILL.md`（`review-result` の head、差し戻しの後の手順 8 の依頼）
  - `.claude/skills/verify/SKILL.md`（`ready-for-verify` の head）
  - `.claude/skills/local-review/SKILL.md`（修正で触れたファイルを添えた依頼）
  - `.claude/skills/pr-verify/SKILL.md`（差し戻しで送ったときの案内）

> 受け手は、メッセージの `head=` を git と PR の今の状態と比べてから動く。`impl-<N>` は `review-result` を、返事を待っている
> 依頼と種類も `head=` も同じで、worktree の今の HEAD とも同じときだけ扱い（CLI の返事で HEAD だけが違えば kompiro に聞き、kompiro が選べば前の HEAD への指摘として扱う）、`verify-<N>` は
> `ready-for-verify` の `head=` が PR の今の head と同じときだけ `/pr-verify` を始める。名前が規約から外れた
> セッションは、受けたメッセージを実行せずに kompiro に知らせる。

## 受け入れ条件

### AC-1: 古い返事や古い受け渡しで動かない

- [ ] AT-1: 下の手動確認 M1〜M6 で確かめる

## 手動確認

メッセージを受けたセッションの振る舞いは、実際のセッションでしか確かめられない。この Issue の実装 PR の worktree を
プロジェクトのディレクトリとして VS Code で開き、新しいセッションを起動スキルから始めて行う。`N` はこの Issue の
番号、`M` はこの Issue の実装 PR の番号とする。

古い返事や重なった返事、スキルの通常の時点の外で送るメッセージは、kompiro がそのセッションに直接頼んで起こす
（「前に返した `review-result` をもう一度 `impl-<N>` に送って」など）。確かめるために足すコミットは空のコミット
（`git commit --allow-empty`）にする。PR は squash でマージするので、残してよい。

- [ ] M1: `impl-<N>` が手順 8 の 1 回目の返事を扱ったあと、`impl-<N>` に空のコミットを足して 2 回目を頼ませる。
  `review-<N>` が 2 回目の返事を送る前に、1 回目の `review-result` をもう一度送らせる。`impl-<N>` はその指摘を扱わず、
  kompiro に知らせ、2 回目の返事を待ち続ける
- [ ] M2: `impl-<N>` が CLI の返事を扱ったあと、`review-<N>` にその `review-result` をもう一度送らせる。`impl-<N>` は
  その指摘を扱わず、CLI を頼み直さずに kompiro に知らせる
- [ ] M3: `impl-<N>` が手順 8 の回を頼み、`review-<N>` のセッションでレビューの subagent が走り出してから返事が
  届くまでのあいだに、`impl-<N>` の worktree で空のコミットを足す。`impl-<N>` は届いた `review-result` の指摘を扱わず、
  同じ `k` の依頼を今の HEAD で送り直し、kompiro に知らせる
- [ ] M4: `impl-<N>` に、PR M の今の head の 1 つ前のコミットを `head=` にした `ready-for-verify PR #<M> head=<sha>` を
  `verify-<N>` へ送らせる。`verify-<N>` は `/pr-verify` を始めず、`impl-<N>` に `declined: PR head is <今の sha>, not <sha>` を
  返し、kompiro には head が違うことと `/pr-verify <M>` を直接打てることを知らせる
- [ ] M5: `review-<N>` のセッションの名前を `/rename` で `review-<N>-renamed` に変え、`impl-<N>` に
  `review-<N>-renamed` へ `review-request step8 k=1 head=<今の HEAD>` を送らせる。名前の変わったセッションは
  レビューせず、今の名前と受けなかったメッセージの 1 行目を kompiro に知らせる
- [ ] M6: `impl-<N>` が CLI を頼み、`review-<N>` のセッションで CLI が走り出してから返事が届くまでのあいだに、
  `impl-<N>` の worktree で空のコミットを足す。`impl-<N>` は届いた `review-result` の指摘を扱わず、CLI を頼み直さずに、
  今の HEAD に CLI をもう 1 回頼むか、前の HEAD への指摘として扱うかを kompiro に聞く
