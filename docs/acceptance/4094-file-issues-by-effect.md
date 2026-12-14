---
type: process
---

# AT-4094: ふつうの使い方で困る問題だけを Issue にし、ほかは PR の記録に残す

- **日付**: 2026-12-14
- **関連 Issue**: [#4094](https://github.com/kompiro/karasu/issues/4094)
- **関連 ADR**: [ADR-3896](../adr/3896-review-decision-principles.md)（原則と `## Decided by Claude` 節。P1a〜P1c で使える対応をここで変える）、[ADR-4094](../adr/4094-file-issues-by-effect.md)
- **Related TPLs**: [TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md)（記録は最終の差分を覆い、読めない行や決まりに当たらない行は通さない）、[TPL-1480](../test-perspectives/TPL-1480-consistency-check-triggers-on-both-sides.md)（原則の表の照合を、文書とスクリプトのどちらの変更でも走らせる）
- **対象ファイル**:
  - `docs/process/decisions.md`（別の問題を Issue にするかを決める表）
  - `docs/process/review.md`（`impl` の行の書き方）
  - `scripts/review/principles.ts`（P1a〜P1c で使える対応）
  - `scripts/review/local-review-record.ts`（`impl` の行の検査）

> PR が持ち込んだのでも、直すための PR でもない問題は、`docs/process/decisions.md` の表で、この PR で直すか、Issue にするか、
> Issue にせず記録にだけ残すかを決める。レビューの指摘にも、Claude が作業中に自分で見つけた問題にも同じ表を使い、
> 直さなかったものはどちらも `## Decided by Claude` に並ぶ。

## 受け入れ条件

### AC-1: Issue を起こさずに残すことが、P1a〜P1c の対応として通る

- [ ] AT-1: `declined: <理由>` に `(P1a)`・`(P1b)`・`(P1c)` を付けた対応が通り、`→ #N` に付けた対応は、理由を添えても添えなくても通る

  > ✅ Automated — `scripts/review/principles.test.ts` › `principleError` › `lets a problem this PR did not bring in go without an Issue (#4094)` ／ `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `takes the reason a problem became an Issue, and lists it for kompiro (#4094)`

- [ ] AT-2: `docs/process/decisions.md` の表とスクリプトの表が、P1a〜P1c で同じ対応を挙げている

  > ✅ Automated — `scripts/review/principles.test.ts` › `docs/process/decisions.md` › `lists the same principles, at the same stage, with the same answers`

### AC-2: 作業中に見つけた問題も、レビューの指摘と同じ記録と一覧に出る

- [ ] AT-3: レビュアーが `impl` の行は、原則の ID の付いた後回しか却下なら通って `## Decided by Claude` に並ぶ。ID の無い後回しと
  却下は、どの段階の PR でも行を名指しして落ちる。直したものと、kompiro に聞いたものには ID を求めない

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `the section in the PR body` › `holds what Claude found while working to a principle, filed or not (#4094)`

- [ ] AT-4: Issue を起こさずに残した Minor の問題は、Low の PR を止めない

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `the section in the PR body` › `passes an unfiled problem on Low when it is Minor (#4094)`

## 手動確認

N/A — 自動テストですべて覆っている
