---
id: ADR-4542
title: Dependabot security alert 2027-01-01（minimatch は override の floor を上げ、glob は 14 系全体が別の advisory に入るので 15 へ移し、tar は lock だけで 8.2.2 に上げる）
status: accepted
date: 2027-01-01
topic: build
scope:
  packages: [vscode, vscode-e2e]
  concerns: [security, dependencies]
related_to: [ADR-3977, ADR-4164, ADR-2115, ADR-2628, ADR-1038]
assumptions:
  # 決定は glob の利用元を 15 系に乗せることで、floor の値ではない（ADR-2628）。
  # 親が新しい major に移って override のキーを外すときは、この ADR の frontmatter も合わせて直す。
  - "grep: pnpm-workspace.yaml :: glob@13: \\^15\\."
---

# ADR-4542: Dependabot security alert 2027-01-01（minimatch は override の floor を上げ、glob は 14 系全体が別の advisory に入るので 15 へ移し、tar は lock だけで 8.2.2 に上げる）

- **日付**: 2027-01-01
- **ステータス**: 決定済み
- **関連**:
  - トラッキング Issue: [#4542](https://github.com/kompiro/karasu/issues/4542)
  - 修正 PR: [#4543](https://github.com/kompiro/karasu/pull/4543)
  - `glob` と `minimatch` を major をまたいで override した回: [ADR-3977](./3977-dependabot-security-2026-12-03.md)（本 ADR が `glob` の行き先を 14 系から 15 系に変える）
  - 宣言レンジの中なら override を足さず lock だけで直す前例: [ADR-4164](./4164-dependabot-security-2026-12-20.md)
  - override キーのスコープ: [ADR-2115](./2115-dependabot-security-2026-07-22-second-batch.md)、assumptions の書き方: [ADR-2628](./2628-adr-assumption-version-policy.md)
  - security fix は cooldown を待たない: [ADR-1038](./1038-dependabot-security-2026-04-29.md)

## 背景

`state == open || auto_dismissed` で集めた alert は 9 件だった（#149 だけが `auto_dismissed`）。すべて transitive で、
Dependabot の security update PR は無かった。

| Alert | パッケージ | severity | advisory | 脆弱範囲 | 修正版 | main の解決版 |
| --- | --- | --- | --- | --- | --- | --- |
| #143 | `minimatch` | medium | GHSA-p9q2-3w37-w9wr / CVE-2026-162207 | `>= 11.0.0, < 11.0.25` | 11.0.25 | 11.0.10、11.0.12、11.0.13、11.0.21 |
| #151 | `minimatch` | medium | GHSA-69rp-mmxg-f33g / CVE-2026-162208 | `>= 11.0.0, <= 11.0.22` | 11.0.23 | 同上 |
| #150 | `@isaacs/nonrecursive-glob-match` | medium | GHSA-69rp-mmxg-f33g / CVE-2026-162208 | `>= 1.0.1, <= 1.1.10` | 1.1.11 | 1.1.0、1.1.9 |
| #149 | `minimatch` | medium | GHSA-x3pc-7mcg-p4r2 / CVE-2026-162209 | `>= 11.0.8, < 11.0.14` | 11.0.14 | 11.0.10、11.0.12、11.0.13 |
| #148 | `minimatch` | low | GHSA-49wm-jrhm-7jr8 / CVE-2026-162211 | `>= 11.0.3, <= 11.0.11` | 11.0.12 | 11.0.10 |
| #147 | `minimatch` | low | GHSA-2mvf-44v5-7m6v / CVE-2026-162249 | `>= 11.0.6, <= 11.0.10` | 11.0.11 | 11.0.10 |
| #146 | `glob` | medium | GHSA-c2rc-mfgr-7g6v / CVE-2026-162274 | `>= 14.0.0, < 14.0.9` | 14.0.9 | 14.0.6 |
| #145 | `glob` | medium | GHSA-hp5p-9wvv-f553 / CVE-2026-162277 | `>= 14.0.6, < 14.0.8` | 14.0.8 | 14.0.6 |
| #144 | `tar` | low | GHSA-q375-c72j-q2hj / CVE-2026-161970 | `<= 8.2.0` | 8.2.1 | 8.1.12 |

`minimatch` は `vscode-languageclient` 12 経由で VS Code 拡張に同梱される。ほかの経路は開発時の道具である。

宣言レンジと突き合わせると、`minimatch@9` / `@10` / `@11` の override（`^11.0.10`）と `glob@10` / `@13` の override
（`^14.0.6`）は、floor が脆弱範囲の内側にあった。`tar` と `@isaacs/nonrecursive-glob-match` には override も直接の宣言も無い。

### alert の修正版が、別の advisory に入っていた

上げる先の版を advisory データベースに問い合わせると、まだ alert になっていない advisory が 3 件あった。

| パッケージ | advisory | severity | 脆弱範囲 | 修正版 |
| --- | --- | --- | --- | --- |
| `tar` | GHSA-h4px-73qx-fmc4 / CVE-2026-161966 | low | `>= 8.2.0, <= 8.2.1` | 8.2.2 |
| `glob` | GHSA-ph72-6qx5-m2gq / CVE-2026-162270 | medium | `>= 10.4.0, <= 15.0.4` | 15.0.5 |
| `glob` | GHSA-w4g8-mp59-hhc3 / CVE-2026-162268 | low | `>= 9.2.0, < 15.0.14` | 15.0.14 |

- `tar` の 1 件は、main の 8.1.12 を含まず、alert の修正版 8.2.1 を含む。alert は main の解決版に対して出るので、上げる前には
  出ない
- `glob` の 2 件は、main の 14.0.6 も、alert の修正版 14.0.9 も含む。公開は 2026-12-30 と 12-31 で、対応した時点で alert は
  まだ無かった（理由は確かめていない）

alert を閉じるだけなら `tar` 8.2.1 と `glob` 14.0.9 で足りるが、どちらも別の advisory の脆弱範囲に入ったままになる。

## 決定

**alert の修正版ではなく、既知の advisory のどれにも入らない版へ上げる。** `minimatch` と `glob` は既存の override を書き換え、
`tar` は lock の更新だけで直す。

| パッケージ | 方法 | 解決版 |
| --- | --- | --- |
| `minimatch` | `minimatch@9` / `@10` / `@11` の floor を `^11.0.10` → `^11.0.25` | 11.0.26 |
| `@isaacs/nonrecursive-glob-match` | キーは足さない（`minimatch` に付いて上がる） | 1.1.13 |
| `glob` | `glob@10` / `glob@13` を `^14.0.6` → `^15.0.14`。ExTester の下の 15.0.9 も lock で同じ版にそろえる | 15.0.14 |
| `tar` | lock の更新だけ | 8.2.2 |

## 理由

- **`minimatch` の floor は 5 件の修正版のうちいちばん高い 11.0.25 にする。** 低い修正版に合わせると、floor が #143 の脆弱範囲の
  内側に残る。`@isaacs/nonrecursive-glob-match` を使うのは `minimatch` だけで、11.0.25 が `^1.1.13` を宣言しているので、
  専用のキーは要らない
- **`glob` は 14 系に留まれない。** 上の 2 件の advisory は 14 系全体を含み、14 系に修正版は無い。利用元（`mocha`、
  `test-exclude`、`@vscode/test-cli`）は `packages/vscode-e2e` の道具だけで、glob 15 が削除した stream API をどれも呼ばない
- **`tar` は利用元の宣言の中で直る。** `vscode-extension-tester`（ExTester）8.33.0 は `^8.1.8` を宣言し、8.2.2 はその中にある。
  override を足すと、外す作業だけが後に残る（ADR-4164）
- **供給元に不審な点は無い。** 新しく入る版はすべて SLSA provenance 付きで、ライセンスも変わらない。security fix なので
  7 日の cooldown は待たない（ADR-1038）

### 検証

- lock の依存エッジを peer suffix を落として修正前の `main` と比べ、動いたのは `minimatch`・`glob`・`tar` と、その依存の
  エッジだけだった。新しく入る版は、advisory データベースでどれも該当なしだった
- 拡張のビルドとテスト（227 件）、ドキュメントサイトのビルドが通り、`out/extension.js` に `minimatch` 11.0.26 が入った
- glob 15.0.14 で、`mocha`（実行、`--ignore`、`--watch`）と `test-exclude`（同期と非同期）が期待したファイルを集めた
- CI の VS Code E2E は 2 種類（extension host と ExTester）とも通った。**ただし、この CI は `tar` による VS Code の archive の展開を
  確かめていない。** ExTester の job はキャッシュから展開済みの VS Code を復元し、展開を飛ばした。#4543 の本文は CI がこの展開を
  確かめると書いているが、事実と違う
- archive の展開は、マージ前の検証で手元で確かめた。CI と同じ版（1.151.0）の VS Code の linux-arm64 の archive を `tar` 8.2.2、
  変更前の 8.1.12、システムの `tar` で展開し、3,418 エントリの内容と権限がすべて一致した
- マージ後、alert #143〜#151 は 9 件とも `fixed` になった

## 却下した案

### `glob` を 14.0.9 に上げる

#145 と #146 は閉じ、major もまたがない。しかし 14 系に修正版の無い advisory が 2 件残り、それが alert になれば 15 へ移す作業を
やり直すことになる。

### `tar` を 8.2.1 にする

#144 は閉じるが、8.2.1 は GHSA-h4px-73qx-fmc4 の脆弱範囲に入る。

### `tar` の override を足す

8.2.2 は利用元の宣言レンジの中にあり、override が無くても lock の更新で同じ解決になる。

## 影響

- 次の VS Code 拡張のリリースは `minimatch` 11.0.26 を同梱する（`karasu-vscode` の patch）
- ADR-3977 の `glob` の assumptions 2 行は、#4543 で `^15\.` に直した（frontmatter だけ）
- 次からの security alert でも、上げる先の版を advisory データベースに問い合わせてから版を決める
  （`gh api -X GET /advisories -f ecosystem=npm -f affects=<パッケージ>@<版>`）
- `glob@10` と `minimatch@9` のキーは、mocha 11 が lock から消えたので、いまは何にも当たらない。#4543 では floor だけを上げて
  残したので、外してよい。`glob@13` と `minimatch@10` は、利用元が新しい major を宣言したら外せる
