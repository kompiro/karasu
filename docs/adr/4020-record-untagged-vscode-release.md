---
id: ADR-4020
title: 公開済みなのにタグが無い拡張の版は、再実行の record がタグを打つ
status: accepted
date: 2026-12-25
topic: build
related_to:
  - ADR-3944
  - ADR-2939
  - ADR-2922
scope:
  packages: [vscode]
  concerns: [ci, deployment]
assumptions:
  - "symbol: scripts/release/train.mts :: releaseTagDecision"
  - "grep: scripts/release/train.mts :: tagged-elsewhere"
  - "grep: .github/workflows/vscode-release.yml :: needs.release.outputs.unrecorded == 'true'"
  - "file: scripts/release/vscode-release-workflow.test.ts"
---

# ADR-4020: 公開済みなのにタグが無い拡張の版は、再実行の record がタグを打つ

- **日付**: 2026-12-25
- **ステータス**: 決定済み
- **関連**:
  - Issue #4020（起点）、実装 PR #4305
  - [ADR-3944](3944-approve-rerun-independent-of-vscode.md)（タグを公開済みの記録として使う。**本 ADR は、その「受け入れた制約」にある「タグの push だけ失敗した attempt の直後の、全ジョブの再実行は救えない」のうち、Marketplace への反映が済んでいる場合を埋める**。決定は変えない）
  - [ADR-2939](2939-release-record-tags-and-github-release.md)（タグは公開の成功の記録）、[ADR-2922](2922-monthly-release-train.md)（月次トレイン）
  - TPL: [TPL-3944](../test-perspectives/TPL-3944-redo-side-effect-by-own-record.md)、[TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)
  - 手順: `docs/release.md`「VS Code 拡張のリリース」の 2

## 背景

`vscode-release.yml` は、拡張を Marketplace に公開した後の `record` ジョブで、タグ `karasu-vscode@<版>` を打ち、GitHub Release に拡張の節を加える。公開に成功し、タグの push だけが失敗すると、全ジョブの再実行は `vsce show` で版を見つけて公開を飛ばし、`record` も走らせずに緑で終わっていた。タグと Release の節は無いまま残り、失敗の知らせも無かった。実際に起きたのではなく、コードを読んで見つけた穴である。

ADR-3944 はこの穴を前からあるものとして記録し、#4020 に分けた。

## 決定

**stable の版が Marketplace にあり、タグがどのコミットにも無ければ、再実行の `record` ジョブがビルド元のコミットにタグを打ち、Release の節を作る。`main` 以外の ref では失敗させる。**

1. `releaseTagDecision` は、タグが無い場合（`untagged`）と、別のコミットを指す場合（`tagged-elsewhere`）を分けて返す。どちらも、公開するかは ADR-3944 のとおり `vsce show` で決める。
2. `untagged` で `vsce show` が stable と答えたときだけ、`release` ジョブの出力 `unrecorded` を立て、`record` を走らせる。
3. `tagged-elsewhere` では何も記録しない。別のコミットを指す古いタグ（`karasu-vscode@0.1.2`）は動かさない。
4. 2 の経路は、`main` 以外の ref では失敗させる。

## 理由

- **欠けた記録は、気づいた再実行がその場で書く。** 必要な値（版とビルド元のコミット）は再実行がすべて持っている。`record` は何度走っても同じ結果になる（ADR-2939）。
- **タグが無いことと、別のコミットにあることは意味が違う。** 前者は記録の書き漏れで、後者は過去の記録である。同じに扱うと、古いタグを動かすか、書き漏れを見逃すかになる。
- **`main` に限るのは、この経路に Entra のログインが無いためである。** ふだんの公開は `main` だけを信頼するログインを通るので、ほかの ref は公開の前に止まる。公開しないこの経路にはその歯止めが無く、`main` に無いコミットへタグを打ちうる。

### 受け入れた制約

- **反映が遅れているあいだの再実行は、今までどおり失敗する。** タグも一覧も無いので公開をやり直し、`already exists` で落ちる。run は赤くなるので見逃さない。反映の後にもう一度走らせれば、この経路でタグが付く。
- **このパイプラインの外で公開した版も、ビルド元のコミットから出したものとして記録する。** 別のコミットから手で公開した版だと、タグは実際と違うソースを指す。

## 却下した案

- **タグが無いことを見つけたら失敗させ、人がタグを打つ。** 見逃しは防げるが、人が正しいコミットを選んで手で打つことになり、Release の節も別に作る必要がある。
- **タグが別のコミットを指すときも失敗させるか、打ち直す。** 拡張の版が動かないトレインまで赤くなるか、過去の記録が変わる（ADR-3944 の決定 6 と同じ理由）。

## 影響

- 受け入れテストは作らない。判定は `scripts/release/train.test.ts`、workflow の条件は `scripts/release/vscode-release-workflow.test.ts` で固定した。
- この経路は実際の workflow ではまだ走っていない。実装のときに、変えた 2 つの step のシェルを Marketplace の代役で動かして確かめた。
- 変更は 2026-12-27 のリリースより前にマージした。
