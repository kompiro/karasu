---
id: ADR-3070
title: VS Code の floor は最新の @types/vscode ではなく ExTester の bump に合わせて動かす
status: accepted
date: 2026-12-25
topic: vscode
refines: [ADR-2562, ADR-2782]
related_to: [ADR-784, ADR-2474, ADR-3965, ADR-4230]
scope:
  packages: [vscode, vscode-e2e]
  concerns: [dependencies, ci]
assumptions:
  - "file: scripts/ci/vscode-version-policy.test.ts"
  - "grep: .github/dependabot.yml :: dependency-name: \"@types/vscode\""
  - "grep: .github/dependabot.yml :: version-update:semver-minor"
  - "grep: .claude/rules/dependabot.md :: VS Code の floor は `vscode-extension-tester` の bump で動かす"
  - "grep: packages/vscode-e2e/extester-bootstrap.mjs :: downloadCode\\(\"max\"\\)"
---

# ADR-3070: VS Code の floor は最新の @types/vscode ではなく ExTester の bump に合わせて動かす

- **日付**: 2026-12-25
- **ステータス**: 決定済み
- **関連**:
  - Issue: [#3070](https://github.com/kompiro/karasu/issues/3070)
  - 同値の規則と「最新に追随」: [ADR-2562](2562-dependabot-triage-2026-08-17.md)（本 ADR は「最新に追随」だけを改める）
  - `vscode-max` の上限: [ADR-2782](2782-vscode-floor-capped-by-extester.md)（本 ADR は floor を動かす起点を決める）
  - 差し替え PR: [ADR-2474](2474-dependabot-replacement-pr-vocabulary.md)
  - ExTester と floor を 1 本の差し替え PR で動かした前例: [#3225](https://github.com/kompiro/karasu/pull/3225)（8.28.1 と 1.140）、[#4232](https://github.com/kompiro/karasu/pull/4232)（8.32.0 と 1.150、[ADR-4230](4230-dependabot-triage-2026-12-21.md)）

## 背景

[ADR-2562](2562-dependabot-triage-2026-08-17.md) は floor（`engines.vscode` と `@types/vscode`）を同値に保ち、最新の
`@types/vscode` に追随させると決めた。[ADR-2782](2782-vscode-floor-capped-by-extester.md) は、floor が
`vscode-extension-tester`（ExTester）の `vscode-max` を超えないという上限を足した。

この 2 つは噛み合わなかった。Dependabot は最新の `@types/vscode` だけを提案し、`engines.vscode` は書き換えない。提案は
同値の検査で必ず落ち、多くは `vscode-max` も超えていた。2026-09-28 から 11-23 までに 4 件（#2973、#3739、#3852、#3900）を、
floor を動かせないまま close した。

ExTester の側が動いたときの扱いも決まっていなかった。8.29.0（`vscode-max` 1.147）の bump では、ExTester だけを採用し、
floor の扱いは #3070 で決めるとした。8.30.0 と 8.31.0 も bot PR のままマージし、floor は 1.140 に残った。そのあいだ、WebView E2E は floor より 7 版以上新しい VS Code だけで走っていた
（[ADR-3965](3965-dependabot-triage-2026-11-30.md)）。

## 決定

**floor は `vscode-extension-tester` の bump をトリアージするときにだけ動かす。そのとき、cooldown 7 日を満たした
`@types/vscode` のうち、ExTester の `vscode-max` 以下で最も新しい版に合わせる。最新の `@types/vscode` は追わない。**

1. ExTester の bump で条件に当てはまる新しい版があれば、ExTester と floor を 1 コミットで動かす差し替え PR で入れる。
   無ければ bot PR をそのままマージする。手順は `.claude/rules/dependabot.md` が持つ
2. `.github/dependabot.yml` の `ignore` で、`@types/vscode` の version update を major・minor・patch とも止める
3. 機械チェックは「floor が `vscode-max` 以下」のままとし、一致は求めない

ADR-2562 の同値の規則と、`.vscode-test.mjs` が stable を追うことは変えない。

## 理由

- **上限が動くのは ExTester の bump のときだけである。** `@types/vscode` の公開を起点にすると、上限が追いつく前の提案を
  毎回 close することになる
- **条件に合う `@types/vscode` が bump の後に出ても、次の bump まで待つ。** ExTester は 11 月下旬から 1〜2 週間おきに出て
  いるので、受け入れられる遅れである。ExTester の公開が止まれば floor も止まる
- **floor は VS Code の stable より少し遅れるが、失うものは小さい。** 新しい VS Code での動作は `.vscode-test.mjs` の
  stable が確かめている。floor が決めるのは、型検査に使う API の版と、入れられる最も古い VS Code である
- **`ignore` は `update-types` を付けて書く。** GitHub の文書は `ignore` を security update にも効くオプションとしている。
  `version-update:` で始まる `update-types` は、dependabot-core の実装（`ignore_condition.rb`）で security update のときに
  使われない。止めたいのは version update だけなので、それが設定から読める形にした

### 「`vscode-max` と一致」を検査しない理由

`@types/vscode` は VS Code のすべての版には出ない。2026-12-25 時点で npm にある版を ExTester の対応範囲と並べると、
一致を満たせない ExTester の方が多い。

| ExTester | `vscode-min` | `vscode-max` | `vscode-max` 以下で最新の `@types/vscode` |
| --- | --- | --- | --- |
| 8.28.1 | 1.138.0 | 1.140.0 | 1.140.0 |
| 8.29.0 | 1.145.3 | 1.147.0 | 1.146.0 |
| 8.30.0 | 1.146.0 | 1.148.0 | 1.146.0 |
| 8.31.0 | 1.147.0 | 1.149.0 | 1.146.0 |
| 8.32.0 | 1.148.0 | 1.150.0 | 1.150.0 |
| 8.33.0 | 1.149.1 | 1.151.0 | 1.150.0 |

一致を求めると、8.29.0・8.30.0・8.31.0・8.33.0 の bump は、floor をどの版にしても通らない。

## 却下した案

### floor が `vscode-max` と一致することを検査する

上の表のとおり、満たす版が存在しない bump がある。上げ忘れは検査できなくなるが、トリアージの手順で補う。

### floor が `vscode-min` 以上であることを検査する

上げ忘れの一部を拾えるが、8.31.0 では範囲（1.147 から 1.149）に入る `@types/vscode` が 1 つも無く、同じ理由で通らない。

### npm を見て「`vscode-max` 以下で最も新しい版か」を検査する

決定をそのまま検査できるが、結果が repo の中身ではなく registry の状態で変わる。新しい `@types/vscode` が出ただけで、
関係のない PR が落ちる。

### 名前だけの `ignore` を書く

GitHub の文書では、`ignore` は security update にも効く。dependabot-core の実装では、名前だけの `ignore` は security update の
ときに何も止めない。文書と実装が食い違うので、どちらの読み方でも version update だけが対象になる書き方を選んだ。

### ADR-2562 を supersede する

ADR-2562 の同値の規則と、その回のトリアージの記録は今も有効である。改めるのは追随先だけなので `refines` とした。
