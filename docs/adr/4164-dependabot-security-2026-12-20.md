---
id: ADR-4164
title: Dependabot security alert 2026-12-20（semver は @vscode/test-electron の宣言レンジの中なので、override を足さず lock の解決し直しだけで 7.8.6 に上げる）
status: accepted
date: 2026-12-20
topic: build
scope:
  packages: [vscode-e2e]
  concerns: [security, dependencies]
related_to: [ADR-3586, ADR-4129, ADR-2401]
---

# ADR-4164: Dependabot security alert 2026-12-20（semver は @vscode/test-electron の宣言レンジの中なので、override を足さず lock の解決し直しだけで 7.8.6 に上げる）

- **日付**: 2026-12-20
- **ステータス**: 決定済み
- **関連**:
  - トラッキング Issue: [#4164](https://github.com/kompiro/karasu/issues/4164)
  - 修正 PR: [#4166](https://github.com/kompiro/karasu/pull/4166)
  - 同じ形（宣言レンジの中の lock 更新だけ）で直した前例: [ADR-3586](./3586-dependabot-security-2026-11-03.md) の #102
  - 直前の Dependabot トリアージ（alert #136 を本 ADR に回した回）: [ADR-4129](./4129-dependabot-triage-2026-12-14.md)
  - override の置き場: [ADR-2401](./2401-pnpm-11-migration.md)

## 背景

`state == open || auto_dismissed` で集めた alert は 1 件だった。

| Alert | パッケージ | severity | advisory | 関係 / scope | 脆弱範囲 | 修正版 | main の解決版 |
| ----- | ---------- | -------- | -------- | ------------ | -------- | ------ | ------------- |
| #136 | `semver` | medium | GHSA-rfgr-cjwv-66j6 / CVE-2026-137201（range の解析での ReDoS） | transitive / runtime | `>= 7.0.0, < 7.8.6` | 7.8.6 | 7.8.5（1 か所）と 7.8.6（12 か所） |

`pnpm-workspace.yaml` の `overrides:` に `semver` のキーは無く、root と `packages/*` のどの `package.json` も `semver` を
宣言していない。自分の pin が脆弱範囲の内側に残っている形は無い。

7.8.5 に解決していたのは `@vscode/test-electron@3.1.0`（`packages/vscode-e2e` の devDependency）だけだった。このパッケージは
`semver` を `^7.6.2` で宣言しており、7.8.6 はそのレンジに入る。lock が古い解決を持ち続けていただけである。

## 決定

**`pnpm update -r --depth Infinity semver` で lock の解決だけをし直し、`@vscode/test-electron` の `semver` を 7.8.5 から 7.8.6 に
上げる。** override も宣言の変更も足さない。

## 理由

- 修正版が利用元の宣言レンジの中にあるので、upstream が支える組み合わせのまま直せる。override は lock の解決を宣言の外へ
  曲げる道具で、ここでは要らない。足すと、親が先へ進んだ後に何にも当たらないキーとして残り、外す作業が後で要る
  （ADR-4129 で `tar@7` のキーを外したのと同じ形）
- lock の依存エッジを peer suffix を落として修正前の `main`（#4166 を作った時点）と比べ、動いたのは `@vscode/test-electron@3.1.0 → semver` の 7.8.5 → 7.8.6
  の 1 本だけだった。`grep -c "semver@7.8.5" pnpm-lock.yaml` は 0
- 7.8.6 は lock の 12 か所ですでに使われていた版で、グラフに新しく入る名前は無い。7.8.5 と 7.8.6 はどちらも GitHub Actions
  から SLSA provenance 付きで公開され、lifecycle script は無い。7.8.5 → 7.8.6 の差分で増えた `require` は
  `semver` 自身の `internal/trim-comparator-whitespace.js` と `./constants` だけで、advisory が挙げる修正（node-semver の
  PR 918）に当たる
- 悪用の条件は当方では満たされない。advisory の条件は、信頼できない range の文字列を range の解析 API に渡すこと。
  `packages/vscode-e2e/.vscode-test.mjs` は `version: "stable"` を指定するので、`@vscode/test-electron` の `download()` は
  `fetchTargetStableVersion` を通り、拡張の `engines.vscode` を読む `fetchTargetInferredVersion` には入らない。解析する range は
  `out/download.js` に書かれた定数 `'>= 1.85.0'`（`win32-archive` のときだけ）である。緊急度が低くても直したのは、
  直す手段が lock の更新だけで済み、壊れる経路が無いからである

## 却下した案

### `semver@7: ^7.8.6` を override で足す

これまでの security alert 対応の多くは override で直した。今回は修正版が宣言レンジの中にあり、override が無くても
lock の更新で同じ解決になる。override を足すと、利用元が先へ進んだ後も消し忘れのキーとして残る。

### `@vscode/test-electron` を 4.0.0 に上げる

4.0.0 は major で、alert とは別に Dependabot の version update として来る。security の修正に major の bump を混ぜると、
壊れたときの切り分けが難しくなる。

### alert を dismiss する

悪用の条件は満たされないが、修正版が宣言レンジの中にあって lock の更新だけで直せるので、dismiss の理由を書いて残すより
直すほうが安い。

## 影響

- CodeRabbit は `pnpm-lock.yaml` だけの PR をレビューしない。CodeRabbit の既定の除外（`!**/pnpm-lock.yaml`）と `.coderabbit.yaml`
  の path filter（`!pnpm-lock.yaml`）の両方が lock を外しており、PR のレビューは「Review skipped」、手元の CLI は
  「No files to review」で終わった。kompiro がレビューを別にトリガーしても、#4166 にはスキップの要約しか残らなかった。
  #4166 は、実装の文脈を持たないサブエージェントのレビュー（指摘 0 件）と CI で kompiro に渡した
- `@vscode/test-electron` を使う VS Code の E2E（ExTester と extension host）は #4166 の CI で通った
