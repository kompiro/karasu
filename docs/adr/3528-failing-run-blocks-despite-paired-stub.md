---
id: ADR-3528
title: paired stub が同名の check を success で報告しても、実 run の失敗はマージを止める（Playwright と Check で確認）
status: accepted
date: 2026-12-22
topic: build
related_to:
  - ADR-1866
  - ADR-953
scope:
  concerns:
    - ci
assumptions:
  - "grep: .github/workflows/e2e.yml :: name: Playwright"
  - "grep: .github/workflows/e2e-skip.yml :: name: Playwright"
  - "grep: .github/workflows/ci.yml :: name: Check"
  - "grep: .github/workflows/ci-skip.yml :: name: Check"
---

# ADR-3528: paired stub が同名の check を success で報告しても、実 run の失敗はマージを止める（Playwright と Check で確認）

- **日付**: 2026-12-22
- **ステータス**: 決定済み
- **関連**:
  - Issue #3528（確かめた結果は Issue のコメント issuecomment-7956716132 にある）
  - 使い捨ての PR #4198（`Playwright`）、#4200（`Check`）。どちらもマージせずに閉じた
  - [ADR-1866](1866-e2e-required-status-check.md)（`Playwright` を required にし、`e2e-skip.yml` で満たす。本 ADR が確かめた前提を置いた ADR）
  - [ADR-953](953-ci-docs-only-paired-stub-workflow.md)（`Check` を `ci-skip.yml` で満たす。2 つの workflow は片方だけが起動すると考えていた）

## 背景

ADR-1866 は、E2E の対象のパスとそれ以外のパスを混ぜた PR で `e2e.yml` と `e2e-skip.yml` が両方起動し、
`Playwright` が二重に報告されることを、既知のトレードオフとして受け入れた。そのとき置いた前提は
「同名の check は AND されるので、実 run の合否が支配する」である。ADR-953 の `Check`（`ci.yml` と `ci-skip.yml`）は、
2 つの workflow のどちらか片方だけが起動すると考えていた。しかし、混合の PR では両方が起動する。いまは `ci-skip.yml` の
コメントが、ADR-1866 と同じ前提（同名の check は AND される）を置いている。

この前提は、失敗する場合については確かめられていなかった。#3519（混合の PR）で確かめられたのは、両方が success のとき
`mergeStateStatus` が `CLEAN` になることだけである。GitHub が同名の check を「最新の run」か「どれか 1 つの success」で
判定するなら、E2E が失敗した混合の PR がマージできてしまう。これは TPL-1725 と ADR-1866 が塞ごうとした穴である。
CodeRabbit が #3519 でこれを指摘し、#3528 で確かめることにした。

## 決定

paired stub の形（実 workflow と、同じ名前の job を success で報告する stub）を、`Playwright` と `Check` の両方で
そのまま使い続ける。実 run が失敗すれば、stub の success があってもマージは止まることを確かめたためである。
Issue #3528 の Proposal 3（check ごとに 1 つの workflow を常に走らせ、関連するかを最初の step で決める形）は採らない。

## 理由

- 2 本の使い捨ての PR で確かめた。どちらも実 workflow のファイルと `docs/README.md` を変えた混合の PR で、実 workflow と
  stub の両方が同じ名前の check を報告した。実 job は checkout の直後に `exit 1` を実行する step でわざと失敗させた。

  | 組 | PR | 実 run | stub の run | `mergeStateStatus` |
  | --- | --- | --- | --- | --- |
  | `Playwright`（`e2e.yml` / `e2e-skip.yml`） | #4198 | failure | success、走り直しでも success | `BLOCKED` |
  | `Check`（`ci.yml` / `ci-skip.yml`） | #4200 | failure | success、走り直しでも success | `BLOCKED` |

- 順序を 2 通り確かめた。stub が先に success になり（`opened`）、後から実 run が失敗した（`ready_for_review`）ときも、
  その後に stub を走り直させ、head のコミットで最も新しい同名の run を stub の success にしたときも、`BLOCKED` で、
  rollup の state は `FAILURE` だった。head には draft のときに skip された実 job の run（`skipped`）もあり、同じ名前の
  run が 3 つ（success・skipped・failure）並んでいた（stub を走り直した後は stub の success が 2 つになり、4 つ）。1 つでも failure があれば、ほかの run の success では満たされない。
  「最新の run が勝つ」でも「どれか 1 つの success が勝つ」でもない
- 止めたのは、わざと落とした check だけである。両方の PR で、ほかの required check（`Check` か `Playwright`、`Validate`、
  `Reference docs`、`verify`）は success で、`mergeable` は `MERGEABLE` だった。同じ時刻に同じ ruleset の下で、
  required check がすべて success の #4197 は `CLEAN` だった。同名の check が重複してすべて success だった混合の #4191 は
  `BLOCKED` ではなかった
- `main` を守っているのは classic の branch protection ではなく、repository ruleset「protect default branch」の
  required status checks である。ADR-1866 と workflow のコメント（`e2e-skip.yml`・`ci-skip.yml`）にある「branch protection は同名 check を AND する」は、
  この ruleset の挙動を指している。今回確かめたのもこの ruleset である

## 却下した案

- **check ごとに 1 つの workflow を常に走らせる（#3528 の Proposal 3）**: 同じ名前の check が 1 回しか報告されなくなり、
  TPL-1480 の `paths` の同期も要らなくなる。しかし、塞ごうとした穴（失敗した混合の PR がマージできる）は無いと確かめた
  ので、ADR-1866・ADR-953 を置き換える理由が無い。常に走る workflow は、関連しない PR でも runner を起動して
  `pnpm install` までの費用を払う形になりやすい。ADR-953 はこの費用を理由に、常に走る CI を退けている
- **確かめずに前提のまま置く**: ADR-1866 は混合の PR の扱いを正しさの根拠にしている。確かめられていない前提のままでは、
  E2E の失敗がマージに漏れるかを誰も言えない
