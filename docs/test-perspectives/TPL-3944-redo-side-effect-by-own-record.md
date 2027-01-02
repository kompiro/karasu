---
id: TPL-3944
title: "再実行で外部への副作用をやり直すかは、反映の遅れる外部の一覧ではなく、成功の後で自分が書いた記録で決める"
status: active
date: 2026-12-06
applicable_to:
  - "再実行（GitHub Actions の Re-run、スクリプトのやり直し、リトライ）で、前の回が済ませた外部への副作用（公開・送信・作成）をもう一度行いうるジョブ"
  - "「もう済んでいるか」を外部サービスの一覧・検索 API で判定していて、その一覧が書き込みより遅れて反映されうる仕組み（Marketplace の一覧、検索インデックス、CDN の裏のメタデータ）"
  - "複数の段に分かれた流れのうち、ある段の再実行が無関係な段の結果まで成否に含めてしまう呼び出し（run 全体の `--exit-status` で待つ、など）"
known_consumers:
  - vscode-release
  - release-approve
discovered_from:
  - issue: "#3944"
  - root_cause_adr: "ADR-2922"
  - root_cause_file: ".github/workflows/vscode-release.yml:Check the Marketplace"
related_to:
  - TPL-2786
  - TPL-3240
topic: build
scope:
  packages: []
  paths:
    - ".github/workflows/*.yml"
    - "scripts/release/**"
---

# TPL-3944: 再実行で外部への副作用をやり直すかは、反映の遅れる外部の一覧ではなく、成功の後で自分が書いた記録で決める

## 観点

再実行は前の回と同じ手順をもう一度走らせるので、前の回が済ませた外部への副作用（公開・送信・作成）を
もう一度しようとする。それを止める判定を**外部サービスの一覧**で行うと、一覧が書き込みより遅れて反映
される間は「まだ無い」と読めてしまい、やり直した副作用が「既にある」で拒否されて失敗する。

「済んでいるか」は、**副作用が成功した後で自分が書いた記録**（タグ、自分の状態ファイル、DB の行）で
まず決める。自分の記録は自分の書き込みと同時に読めるので、外部の反映の遅れに左右されない。自分の記録が
無い・食い違うときだけ外部の一覧に戻り、そこでも判定できなければ失敗させる（TPL-2786）。

あわせて、再実行を呼ぶ側は**自分が要る段の結果だけ**で続けるかを決める。run 全体の成否で決めると、
やり直しの対象でない段の失敗（上の拒否もその 1 つ）で、本来の目的まで止まる。

## 想定される失敗モード

- 再実行で、前の回が公開した版を外部の一覧がまだ返さず、公開をやり直して「already exists」で失敗する。
  2026-11-29 のトレインでは、`release:approve` が次の npm グループを stage するために `release.yml` を
  再実行し、`vsce show` が公開から 8 分たっても 0.6.0 を返さなかったため、拡張の公開をやり直して失敗した（#3944）
- その失敗で、再実行を呼んだ側（`gh run watch --exit-status`）が止まり、依存先だけが公開された状態が
  長引く（TPL-3240 が短くしたい時間）
- 外部の一覧が追いつくと同じ再実行は通るので、時間を置いて「Re-run failed jobs」をすると直ったように
  見え、原因が反映の遅れだと気づかれにくい
- 前の回が副作用のあと記録を書く前に落ちると、再実行は外部の一覧で「済み」と読んで副作用も記録も飛ばし、
  記録が無いまま成功で終わる。自分の記録を正とする後段（Release、Issue を閉じる判定）には何も伝わらない（#4020）
- 記録を「公開の前」に書くと、記録があるのに外部には無い状態ができ、記録で判定すると副作用を一度も
  起こさずに成功扱いになる

## チェックリスト

再実行されうるジョブに、外部への副作用と「済んでいるか」の判定を足すとき:

- [ ] 「済んでいるか」を最初に決めるのは、副作用の成功の後でだけ書く自分の記録である。外部の一覧はその記録が無いときの代わりにする [judgment]
- [ ] 自分の記録が無い・別のものを指すときは、より厳しい判定（外部の一覧、それも判定できなければ失敗）に戻し、通過扱いにしない [judgment]
- [ ] 記録で「済んでいる」と決めたときも、副作用の後段の冪等な記録処理（Release の作り直しなど）は走らせ、前の回で後段だけが落ちた状態を直せる
- [ ] 自分の記録が無く、外部の一覧で「済んでいる」と決めたときは、欠けた記録をその場で書くか、欠けていることを失敗で知らせる。別のものを指す記録は書き換えない
- [ ] 再実行を呼ぶ側が待つのは、自分が要る段のジョブだけで、それ以外の段の失敗はその段の報告経路（Issue のコメント、run の赤）に任せる [judgment]
- [ ] 待つ段が成功以外（skipped・cancelled を含む）で終わったか、結果が読めないときは止まる

## 既知の対処パターン

- `.github/workflows/vscode-release.yml` の `Check the release tag`: stable の版のタグ
  `karasu-vscode@<版>` がビルド元のコミットを指していれば、`vsce show` を呼ばずに公開を飛ばし、`record`
  ジョブ（タグはそのまま、GitHub Release を作り直す）は走らせる。判定は `scripts/release/train.mts` の
  `releaseTagDecision`。タグは公開の成功の後でしか打たない（ADR-2939）。タグが無く、Marketplace に stable として
  あるときは、`unrecorded` で `record` ジョブを走らせて欠けたタグと Release の節を作る（#4020）
- `scripts/release/approve.mts` の `stageOutcome`: `release:approve` は再実行した attempt を番号で
  読み、`Pack` と `Stage on npm` の結論だけで次のグループへ進むかを決める

## 関連テスト

- `scripts/release/train.test.ts`（`releaseTagDecision`: タグがビルド元のコミットなら公開済み、無い・別のコミットは区別して `vsce show` に戻す）
- `scripts/release/vscode-release-workflow.test.ts`（stable でタグの判定が `vsce show` より先にあり、合うときと、タグが無く Marketplace に stable としてあるときは `record` が走る）
- `scripts/release/approve.test.ts`（`stageOutcome`: 拡張のジョブの失敗では止まらず、stage の段が成功以外なら止まる）
