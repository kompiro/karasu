---
type: process
---

# AT-3970: セッションは受けたメッセージの head と自分の名前を確かめてから動く

- **日付**: 2026-12-03
- **関連 Issue**: [#3970](https://github.com/kompiro/karasu/issues/3970)
- **Related TPLs**: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
- **対象ファイル**:
  - `.claude/skills/impl/SKILL.md`（`review-result` の head、差し戻しの後の手順 8 の依頼）
  - `.claude/skills/verify/SKILL.md`（`ready-for-verify` の head）
  - `.claude/skills/local-review/SKILL.md`（修正で触れたファイルを添えた依頼）
  - `.claude/skills/pr-verify/SKILL.md`（差し戻しで送ったときの案内）

> 受け手は、メッセージの `head=` を git と PR の今の状態と比べてから動く。`impl-<N>` は `review-result` の `head=` が
> 最後に送った依頼の `head=` とも worktree の今の HEAD とも同じときだけ指摘を扱い、`verify-<N>` は
> `ready-for-verify` の `head=` が PR の今の head と同じときだけ `/pr-verify` を始める。名前が規約から外れた
> セッションは、受けたメッセージを実行せずに kompiro に知らせる。

## 受け入れ条件

### AC-1: 古い返事や古い受け渡しで動かない

- [ ] AT-1: 下の手動確認 M1〜M3 で確かめる

## 手動確認

メッセージを受けたセッションの振る舞いは、実際のセッションでしか確かめられない。この Issue の実装 PR の worktree を
プロジェクトのディレクトリとして VS Code で開き、新しいセッションを起動スキルから始めて行う。`N` はこの Issue の
番号、`M` はこの Issue の実装 PR の番号とする。

- [ ] M1: `impl-<N>` が `review-<N>` に手順 8 を頼んだあと、返事が届く前に `impl-<N>` の worktree でコミットを 1 つ
  足す。届いた `review-result` の指摘を `impl-<N>` は扱わず、kompiro に知らせて、同じ `k` の依頼を今の HEAD で送り直す
- [ ] M2: `impl-<N>` が `ready-for-verify PR #<M> head=<sha>` を送る前に PR M にコミットを push し、古い `<sha>` で
  送らせる。`verify-<N>` は `/pr-verify` を始めず、`impl-<N>` に `declined: PR head is <今の sha>, not <sha>` を返し、
  kompiro には `/pr-verify <M>` を直接打てることを知らせる
- [ ] M3: `review-<N>` のセッションの名前を `/rename` で別の名前に変えてから、`impl-<N>` が依頼を送る。そのセッションは
  レビューせず、今の名前と受けなかったメッセージの 1 行目を kompiro に知らせる
