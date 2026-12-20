---
id: ADR-4160
title: TPL のチェックリストのうちレビューでしか判定できない項目を REVIEW.md の規則にし、引用を検査で保つ
status: accepted
date: 2026-12-20
topic: testing
depends_on:
  - ADR-1192
  - ADR-3038
related_to:
  - ADR-3706
  - ADR-3286
  - ADR-3896
scope:
  packages: []
  concerns: [ci]
assumptions:
  - "file: REVIEW.md"
  - "file: .claude/rules/review-md.md"
  - "symbol: scripts/lint/review-md-refs.ts :: checklistItems"
  - "symbol: scripts/lint/review-md-refs.ts :: EXTERNAL_NAMES"
  - 'grep: package.json :: "lint:review-md-refs"'
  - "grep: .github/workflows/ci-skip.yml :: scripts/lint/review-md-refs\\.ts"
  - "grep: .github/workflows/at-check-coverage.yml :: scripts/lint/review-md-refs\\.test\\.ts"
  - "grep: .github/workflows/tpl-review.yml :: ## REVIEW.md rules"
---

# ADR-4160: TPL のチェックリストのうちレビューでしか判定できない項目を REVIEW.md の規則にし、引用を検査で保つ

- **日付**: 2026-12-20
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4160](https://github.com/kompiro/karasu/issues/4160)
  - 実装の PR [#4161](https://github.com/kompiro/karasu/pull/4161)（kompiro の答えは [コメント](https://github.com/kompiro/karasu/pull/4161#issuecomment-7888183266)）
  - [ADR-1192](1192-test-perspective-library.md)（TPL の運用）、[ADR-3038](3038-tpl-enforcement-status.md)（チェックリストの印）
  - [ADR-3706](3706-tpl-recall-keys-remeasured.md)（変更ファイルから TPL を引く）
  - [ADR-3286](3286-risk-based-review-tiers.md)（リスク段階、CodeRabbit の設定の置き場）、[ADR-3896](3896-review-decision-principles.md)（指摘への対応の原則）
  - ガードの候補: Issue [#4014](https://github.com/kompiro/karasu/issues/4014)

## 背景

TPL（`docs/test-perspectives/`）は 2026-12-19 の時点で 200 件、チェックリストの項目は 1079 件あり、どれも一度は出荷された失敗である。TPL は
思い出されたときにしか役に立たない。レビューする人に TPL を届ける経路は `/branch-review`（`tpl related --changed-files`）だけで、
GitHub の Claude Code Review、手元の `/code-review`、CodeRabbit は TPL を読んでいなかった。ガードが拾わない限り、既知の
失敗を繰り返す PR に指摘が付かなかった。

Claude Code Review と `/code-review` は、既定ブランチの `REVIEW.md`（ルートと、変更のあるディレクトリの `REVIEW.md`）を読む。
CodeRabbit も既定で `**/REVIEW.md` をコードのガイドラインとして読む。同じファイルの組が 3 つのレビューに届く。

## 決定

**TPL のチェックリストの項目のうち、レビューする人が差分と repo から判定でき、テスト・lint・型・CI では判定できないものを、
`REVIEW.md` の規則にする。規則は末尾に引いた TPL を持ち、`pnpm lint:review-md-refs` が引用と名前を CI で検査する。**

### 規則の置き場所と形

- ルートの `REVIEW.md` にはパッケージをまたぐ規則だけを置く。1 つのパッケージの規則はそのパッケージの `REVIEW.md` に置く。
  置き場所は TPL の `scope.packages` と、規則が名指すコードで決める。入れ子の `REVIEW.md` はその下の変更にしか効かないので、
  規則が見るファイルが別のディレクトリにあれば、ルートに置く（`paths:` と lefthook の `glob:` の規則、ロケールの規則）
- 12 ファイル・94 規則で始めた。中身（どの項目を規則にするか、どこに置くか）は #4160 で kompiro と決めた
- ルートの「Severity」が Important と Nit の線を引き、「Do not report」が CI の検査するもの・`[guard: …]` の項目・生成物を外す

### 検査（`scripts/lint/review-md-refs.ts`）

次のどれかで落ちる。

- 規則が TPL を引いていない。`REVIEW.md` が 1 つも無いか、規則の無い `REVIEW.md` がある
- 引いた TPL が無い、`active` でない、チェックリストが無い、または項目がすべて `[guard: …]`
- バッククォートで書いた名前が、パスとしても、追跡しているコードと設定の中にも見つからない。`docs/` と Markdown と
  この検査自身は探さない（名前が変わっても残るので、改名が見えなくなる）
- `EXTERNAL_NAMES`（`cloneElement` などのプラットフォームの API）に、どの `REVIEW.md` も書いていない名前がある

pre-push、`ci.yml`、docs だけの PR に走る `ci-skip.yml` で走る。`ci-skip.yml` は `pnpm install` をしないので、検査は
`@kompiro/tpl-tools` を import せず、チェックリストの読み方を写して持つ。写しが tpl-tools と食い違わないことは、すべての TPL
で比べるテストが見る。このテストは TPL だけを変える PR でも `at-check-coverage.yml` で走る。

### TPL を変えたとき

- TPL を足す PR と、チェックリストの項目や印を変える PR は、その TPL を引く `REVIEW.md` の行を同じ PR で見直す。規則は
  `.claude/rules/review-md.md` にあり、TPL か `REVIEW.md` を編集すると読み込まれる
- 月次の TPL の見直し（`tpl-review.yml`）が、TPL ごとに `REVIEW.md` へ規則を足すか外すかを問う

### `.coderabbit.yaml`

- `REVIEW.md` の規則と同じことを言う `path_instructions` を外した。残すのは CodeRabbit の振る舞いに固有の指示と、まだ TPL が
  裏付けていない指示である
- `filePatterns` のコメントを CodeRabbit の文書に合わせた。既定のパターンは `**/REVIEW.md`・`**/CLAUDE.md`・
  `**/.claude/rules/**/*.md`・ルートの `.claude/skills/*/SKILL.md` を読み、`filePatterns` は既定に足される。文書は
  `.claude/` 以外のドット始まりのフォルダに既定が届くと書いていないので、`.github/REVIEW.md` は明示して足す

### 実装の PR で kompiro が決めたこと（2026-12-20）

実装の PR で却下した 3 件を、kompiro は `/pr-verify` でそのまま却下とした。

1. **`REVIEW.md` だけを変える PR は Medium のまま。** レビュアーへの指示を変える点で `.coderabbit.yaml`（High）と同じだが、
   Medium でも kompiro が記録と変更を読む。段階の規則を変えるのは #4160 の範囲を超える（P1b）
2. **改名した名前がコメントやテスト名に残っていると、検査は通る。** コメントとコードを分けるには言語ごとのパーサーが要る（P1b）
3. **形の崩れた `[guard` の印も guard として数える。** `tpl:validate` が同じ CI で崩れた印を落とすので、そうした TPL は main に
   入らない（P1f）

## 理由

- **1 つのファイルの組が 3 つのレビューに届く。** `REVIEW.md` は Claude Code Review・`/code-review`・CodeRabbit が既定で読む。
  レビューの道具ごとに規則を書き分けずに済む
- **プログラムで判定できることは規則にしない。** 判定できるものはガード（#4014）に回す。レビューの規則にすると、守られたかを
  機械で確かめられず、ガードを作る理由も消える
- **規則が TPL を引くので、根拠と過去の直し方に辿り着ける。** 指摘を受けた人は TPL を開けば、失敗の形と前に効いた直し方を読める
- **引用を検査で保つと、TPL の変化に規則が遅れない。** TPL が deprecate されるか、項目がすべて `[guard: …]` になると、引いた
  規則が CI で落ちる。コードの改名も、規則が書いた名前を通して落ちる
- **置き場所を規則が効く場所にすると、関係の無い PR に規則が出ない。** ルートに全部を置くと、すべての PR でレビュアーが
  すべての規則を読む

## 却下した案

- **規則を `.coderabbit.yaml` の `path_instructions` に置く**: CodeRabbit にしか届かない
- **すべての規則をルートの `REVIEW.md` に置く**: 1 つのパッケージの規則が、ほかのパッケージの PR にも出る
- **検査が `@kompiro/tpl-tools` を import する**: `ci-skip.yml` は install しないので動かない。写しと tpl-tools の一致はテストで見る
- **名前を repo 全体から探す**: TPL・ADR・ガイドは改名の後も古い名前を持つので、改名しても検査が通る
- **Copilot・Codex・Cursor・Gemini 用のファイルも足す**: karasu はどれも使っていない。使い始めるときは `REVIEW.md` を正本にし、
  その道具のファイルから指す

## 残る限界

- **検査は、規則の文が TPL の項目と同じことを言っているかを見ない。** そこは TPL を変える PR のレビューと、月次の見直しが見る
- **改名した名前がコメントやテスト名に残っていると、検査は通る**（上の 2）
- **効果はまだ測っていない。** 過去の不具合の修正 PR で、`REVIEW.md` の有無による指摘の違いを `/eval-builder` で比べられる
- **#4014 でガードが入ると、規則が引く項目に `[guard: …]` が付く。** そのときは検査が落ちるか、`.claude/rules/review-md.md` に
  従って規則を外す
