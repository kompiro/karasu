---
type: process
---

# AT-3896: レビューの指摘を原則に従って Claude が決め、決めたことが PR に残る

- **日付**: 2026-12-13
- **関連 Issue**: [#3896](https://github.com/kompiro/karasu/issues/3896)
- **関連 ADR**: [ADR-3896](../adr/3896-review-decision-principles.md)
- **Related TPLs**: [TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md)（`## Decided by Claude` 節は記録から作り、記録と一致することを検査する。節だけが古い HEAD のものとして残らない）、[TPL-1480](../test-perspectives/TPL-1480-consistency-check-triggers-on-both-sides.md)（原則の表の照合を、文書とスクリプトのどちらの変更でも走らせる）
- **対象ファイル**:
  - `docs/process/decisions.md`（原則と委ね方の正本）
  - `scripts/review/principles.ts`（原則の ID・段階・使える対応）
  - `scripts/review/local-review-record.ts`（対応欄の ID と `## Decided by Claude` 節）
  - `scripts/review/tier.ts`（Review tier の検査）
  - `scripts/review/decision-agreement.ts`（原則ごとの一致の集計）

> Claude は、レビューの指摘への対応のうち段階が「委ねる」の原則（P1a〜P1f）に当たるものを自分で決める。決めたことには
> 原則の ID を付け、kompiro は `/pr-verify` で一覧を見て、違うと思ったものだけに答える。答えは原則ごとに数え、外れの
> 多い原則を「聞く」に戻す。

## 受け入れ条件

### AC-1: 対応欄の原則の ID は、決まった書式で、その対応に使えるものだけが通る

- [ ] AT-1: `→ #N (P1a)`・`→ <owner>/<repo>#N (P1c)`・`declined: <理由> (P1f)` は対応として通り、ID だけの対応と、
  `fixed in <sha>` に付いた ID は通らない

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `accepts an id on a finding that is deferred or declined, and counts it the same` ／ `does not take an id for a disposition, or accept one after a fix commit`

- [ ] AT-2: その対応に使えない ID（後回しの P1f など）、段階が「聞く」の ID（P1g・P2）、表に無い ID、書き方が違って
  読めない ID は、行を名指しして落ちる

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `the section in the PR body` › `names the row whose principle does not allow its answer` ／ `names a row whose id is misplaced or cannot be read`

- [ ] AT-3: `docs/process/decisions.md` の表とスクリプトの表が、同じ ID・段階・使える対応を持つ。どちらか片側だけを変える PR でも
  照合が走る（文書だけの PR では `reference-docs-check.yml` が走らせる）

  > ✅ Automated — `scripts/review/principles.test.ts` › `docs/process/decisions.md` › `lists the same principles, at the same stage, with the same answers`

### AC-2: `## Decided by Claude` 節は、記録の ID の付いた行とちょうど一致する

- [ ] AT-4: `render` は、ID の付いた却下と後回しだけを節に並べて記録の直前に置き、記録を作り直すと節も作り直し、当たる行が
  無くなれば節を取り除く。後から出た答えで 1 行の対応を変えても（`answer`）、節は記録に付いてくる

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `lists under Decided by Claude exactly the rows that name a principle` ／ `is written right before the record, replaced on a rerun, and removed when empty` ／ `is written by the render command, which fails on an id it refuses` ／ `follows a row that gets its answer later, and leaves the rest of the body alone`

- [ ] AT-5: 節が無い・古い・手で書き換えられている PR は落ち、原則の ID を使っていない PR（この仕組みより前の PR を含む）には
  節を求めない

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `the section in the PR body` › `fails when it is missing, stale or edited, and passes in the web editor's CRLF` ／ `asks nothing of a body written before the principles` ／ `is asked for by the check on every tier, with the record below High` ／ `cannot be skipped on High with a record that does not parse`

- [ ] AT-6: kompiro の答えを待つ問いが残る PR は、Low では落ちる（Low は答えを待たずにマージされる）

  > ✅ Automated — `scripts/review/local-review-record.test.ts` › `principle ids (#3896)` › `does not pass a question still waiting for an answer on Low, which merges without one`

### AC-3: kompiro の答えとの一致が、原則ごとに数えられる

- [ ] AT-7: `Decisions by kompiro` のコメントから、ID と `[agree]` / `[differ]` の付いた行だけを、PR・ID・問いの組ごとに
  いちばん新しいもので数える。ほかの人のコメントは数えず、読めない行は黙って落とさずに報告する

  > ✅ Automated — `scripts/review/decision-agreement.test.ts` › `readDecisions` › `counts a question once per PR and principle, by its newest record` ／ `reads only kompiro's comments with the record's first line` ／ `reports a row it cannot count instead of dropping it` ／ `reports a mark that is not at the end of its own row`

- [ ] AT-8: 直近 10 件の `differ` が 2 件以上の「委ねる」原則は「聞く」に戻す対象に、記録が 10 件あり `differ` が 1 件以下の
  「聞く」原則は委ねられる対象になる

  > ✅ Automated — `scripts/review/decision-agreement.test.ts` › `tally` › `takes a delegated principle back to asking at two differ in the last 10` ／ `lets a principle that asks be delegated only after 10 records with at most one differ`

## 手動確認

N/A — 自動テストですべて覆っている
