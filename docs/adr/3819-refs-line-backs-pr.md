---
id: ADR-3819
title: Design Doc のパスを書いた Refs の行でも、合意済みの Design Doc が PR を裏付ける
status: accepted
date: 2026-12-29
topic: build
authors: [kompiro]
refines:
  - ADR-3542
related_to:
  - ADR-3818
  - ADR-3286
scope:
  packages: []
  concerns:
    - ci
assumptions:
  - "symbol: scripts/review/test-changes.ts :: refsLines"
  - "symbol: scripts/review/tier.ts :: backingDesignDoc"
  - "grep: scripts/review/tier.ts :: --refs"
  - "grep: docs/process/review.md :: 同じ行に Design Doc のパスを書く"
---

# ADR-3819: Design Doc のパスを書いた Refs の行でも、合意済みの Design Doc が PR を裏付ける

- **日付**: 2026-12-29
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3819](https://github.com/kompiro/karasu/issues/3819)（選択肢と kompiro の答えはコメントにある）、実装の PR [#4418](https://github.com/kompiro/karasu/pull/4418)
  - [ADR-3542](3542-high-pr-review-scope.md): 裏付けの Design Doc を決める条件。本 ADR はそのうち、Issue から Design Doc を探す入り口だけを広げる
  - [ADR-3818](3818-trial-pr-keeps-issue-open.md): 途中の段だけを終える PR は `Refs #N` にする
  - TPL: [TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md)

## 背景

ADR-3542 は、裏付けの Design Doc を PR が閉じる Issue（`Closes #N`）からだけ探すと決めた。その後 ADR-3818 が、試験導入など
Issue の Plan の途中の段だけを終える PR は `Refs #N` にして Issue を残し、Design Doc を試験より前に置くと決めた。
このため、設計が合意済みでも `Refs #N` の PR には裏付けが付かず、kompiro は High の表をすべて読むことになった。

`Refs #N` は、同じセッションで扱っただけの Issue など、文脈を示すだけの言及にも使われる。そのまま紐付けとして読むと、
関係の無い Design Doc が PR を裏付ける。

## 決定

**行頭が `Refs #N` で、同じ行に Design Doc のパスがあるとき、その Design Doc を PR の裏付けの候補にする**
（kompiro の決定、2026-12-27）。

```
Refs #4048 (slice B of `docs/design/same-id-arrival.md`)
```

- `Closes` を先に読む。閉じる Issue を「引き金 Issue」の行に挙げた Design Doc が 1 本も無いときだけ、`Refs` の行を読む
- 本文は GitHub が描画した後の HTML で読む。`Related:` の行、文の途中の `Refs #N`、引用・表・コード・アラート・取り消し線・
  チェックリストの項目・`<details>` の中の行は数えない
- パスの無い `Refs #N` は裏付けにならない。その Issue を挙げた Design Doc があれば、Review tier の summary が足すべきパスを知らせる
- ADR-3542 のほかの条件は変えない。その Issue を挙げた Design Doc がちょうど 1 本であること、PR がそれを変えていないこと、
  `main` の先頭と同じ blob であること、履歴が Design の段階の変更だけであること、読む範囲を絞るには `design` の行を含む
  記録が要ることは、`Refs` の行で裏付ける PR にも当てはまる

## 理由

- パスが、計画の 1 段を終える PR と文脈だけの言及を分ける。書き手が根拠を名指すので、Review tier が意図を推測しなくてよい
- #4418 を作った時点（2026-12-27）で、2026-09-08 以降にマージされ、本文に `Refs` と `docs/design/` のパスの両方がある
  PR は 205 本あり、この形の行を持つのは 22 本だった。どれもその Design Doc の段か、ADR への昇格（Design Doc を変えるので裏付けは付かない）で、文脈だけの言及は無かった
- 書き忘れても厳しい側に倒れる。裏付けが付かず、kompiro が High の表を読むだけである

## 却下した案

- **行頭の `Refs #N` をすべて数える**: 書き足すものは無いが、`Refs #4300 (worked on in the same session)` のような行でも
  裏付けが付く。その Issue に Design Doc があれば、関係の無い PR の読む範囲が狭まる
- **`Closes` だけのままにする**: ADR-3818 に従って Design Doc を先に置いた試験導入の PR で、合意済みの内容を kompiro が読み直す

## 影響

- 試験導入やスライスの PR の書き手は、`Refs` の行に Design Doc のパスを書く。PR を作る前は
  `tier.ts classify --refs <N>=<Design Doc のパス>` で同じ判定を試せる
- ADR-3542 が、裏付けを PR が閉じる Issue と git の履歴だけで決めるとした記述と、ADR-3818 の「影響」にある「#3819 で決める」は、本 ADR で読み替える
