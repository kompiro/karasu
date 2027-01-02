---
id: ADR-4558
title: Dependabot security alert 2027-01-01 の 2 回目（ws と js-yaml は override の floor を上げ、何にも当たらない glob@10 と minimatch@9 のキーを外す）
status: accepted
date: 2027-01-02
topic: build
scope:
  packages: [nest, vscode-e2e]
  concerns: [security, dependencies]
related_to: [ADR-4542, ADR-3977, ADR-2813, ADR-2401, ADR-2628, ADR-1038]
assumptions:
  # 決定は ws を 8 系の修正済みの版に保つことで、floor の値ではない（ADR-2628）。
  - "grep: pnpm-workspace.yaml :: ws: \\^8\\."
---

# ADR-4558: Dependabot security alert 2027-01-01 の 2 回目（ws と js-yaml は override の floor を上げ、何にも当たらない glob@10 と minimatch@9 のキーを外す）

- **日付**: 2027-01-02
- **ステータス**: 決定済み
- **関連**:
  - トラッキング Issue: [#4558](https://github.com/kompiro/karasu/issues/4558)
  - 修正 PR: [#4560](https://github.com/kompiro/karasu/pull/4560)
  - 同じ日の 1 回目: [ADR-4542](./4542-dependabot-security-2027-01-01.md)（上げる先の版を advisory データベースで調べる手順と、2 つのキーを外してよいという判断）
  - 外したキーを足した回: [ADR-3977](./3977-dependabot-security-2026-12-03.md)
  - `js-yaml@4` の floor の前回: [ADR-2813](./2813-dependabot-security-2026-09-12.md)
  - override の置き場と `minimumReleaseAge`: [ADR-2401](./2401-pnpm-11-migration.md)、assumptions の書き方: [ADR-2628](./2628-adr-assumption-version-policy.md)
  - security fix は cooldown を待たない: [ADR-1038](./1038-dependabot-security-2026-04-29.md)

## 背景

1 回目の修正（#4543）をマージした直後に、alert が 5 件開いた。すべて `open`・high・transitive で、`auto_dismissed` は無く、
Dependabot の security update PR も無かった。

| Alert | パッケージ | advisory | 内容 | 脆弱範囲 | 修正版 | main の解決版 |
| --- | --- | --- | --- | --- | --- | --- |
| #152 | `js-yaml` | GHSA-2xrw-5p2q-h55j / CVE-2026-162278 | 配列のキーの中で alias を繰り返すとメモリを使い切る | `>= 4.0.0, < 4.3.3` | 4.3.3 | 4.3.2 |
| #153 | `ws` | GHSA-rx28-c24h-x234 / CVE-2026-162253 | 断片ごとに大きなバッファが残り、メモリを使い切る | `>= 8.0.0, < 8.23.2` | 8.23.2 | 8.23.1、8.23.4 |
| #154 | `ws` | GHSA-w7p6-25gg-jppr / CVE-2026-162252 | 捕まえられない `TypeError` でプロセスが落ちる | `>= 8.0.0, < 8.23.2` | 8.23.2 | 同上 |
| #155 | `ws` | GHSA-25qv-j4h4-x525 / CVE-2026-162251 | 細かく分かれて届くデータでイベントループが止まる | `>= 8.0.0, < 8.23.4` | 8.23.4 | 同上 |
| #156 | `ws` | GHSA-8862-65x6-997w / CVE-2026-162250 | 上限を超えた後も展開が続く | `>= 8.0.0, < 8.23.4` | 8.23.4 | 同上 |

宣言レンジと突き合わせると、`ws: ^8.23.0` と `js-yaml@4: ^4.3.2` は、どちらも floor が脆弱範囲の内側にあった。直接の宣言は無い。
利用元はどれも開発・テスト・デプロイの道具で、公開物にも Worker にも入らない。`ws` は `miniflare`（`packages/nest` の `cf` と
`wrangler`）と `selenium-webdriver`（ExTester）、`js-yaml` 4 系は `@kompiro/adr-tools` と `@kompiro/tpl-tools` が使う。

## 決定

**2 つの floor を修正版へ上げ、何にも当たらない override のキーを 2 つ外す。**

| キー | 変更 | 解決版 |
| --- | --- | --- |
| `ws` | `^8.23.0` → `^8.23.4` | 8.23.4 |
| `js-yaml@4` | `^4.3.2` → `^4.3.3` | 4.3.3 |
| `glob@10` | 外す | （当たる利用元が無い） |
| `minimatch@9` | 外す | （当たる利用元が無い） |

## 理由

- **`ws` の floor は、4 件の修正版のうち高いほうの 8.23.4 にする。** 8.23.2 に合わせると、#155 と #156 の脆弱範囲の内側に残る
- **上げる先の 2 つの版は、GitHub の advisory データベースではどちらも該当なしだった**（ADR-4542 の手順で調べた）。ただし
  `js-yaml` 4.3.3 は、データベースにまだ無い upstream の advisory 3 件の範囲に入っている（「影響」）。#4560 では気づいておらず、
  この ADR のレビューで分かった
- **外したキーは major をまたぐ override だった。** 当たる利用元が無いあいだは何もせず、glob 10 か minimatch 9 を宣言する
  パッケージが後から入ると、確かめていない利用元を黙って新しい major に乗せる。キーが無ければ、古い版は alert として見える。
  同じ major の中の floor として残した `brace-expansion@2`（ADR-3977）とは、この点が違う
- **供給元に不審な点は無い。** publisher、ライセンス、依存は置き換えた版と同じだった。ソースの差分は、`js-yaml` では advisory の
  修正だけで、`ws` にはほかに 8.23.3 の handshake まわりの修正が入る。どちらの版も前から provenance は無い。security fix なので
  7 日の cooldown は待たない（ADR-1038）が、2 つとも公開から 7 日を過ぎていた

### 検証

- lock の依存エッジを peer suffix を落として比べ、動いたのは `miniflare` → `ws`、2 つの道具 → `js-yaml`、`js-yaml` → `argparse`
  の 4 本だけだった。キーを外すだけの段階では 1 本も動かなかった
- `miniflare` は `ws` を 8.23.1 に完全一致で固定しているので、override がその版を越えさせる。`miniflare` の WebSocket を通すテストは
  repo に無いため、手元で Worker への HTTP と WebSocket の往復、inspector の中継を動かして確かめた
- build と全テストが通り、どの build 出力にも `ws` は入っていない
- マージ後、alert #152〜#156 は 5 件とも `fixed` になり、マージで走った karasu-nest と karasu-mcp のデプロイも成功した

## 却下した案

### `glob@10` と `minimatch@9` を floor として残す

古い major が戻ったときに脆弱な版を防げる。しかし、戻ってきた利用元が新しい major で動くかは確かめていない。

### `js-yaml` を 4.4.0 にする

2027-01-01 に公開されたばかりで、`minimumReleaseAge`（1 日）が採らない。#152 は 4.3.3 で閉じる。4.4.0 も、翌日に公開された
advisory（GHSA-82pm-4f9v-ffh7）の範囲に入った。

## 影響

- 公開物とデプロイする Worker の中身は変わらない
- **`js-yaml` は、もう一度上げる必要がある（[#4566](https://github.com/kompiro/karasu/issues/4566)）。** upstream が 2027-01-01 と 01-02 に
  公開した 3 件（GHSA-crgq-37j7-w85h、GHSA-g2q5-q47w-mgwf、GHSA-82pm-4f9v-ffh7）は、4 系では 4.4.1 で直る。5 系の 2 つの版
  （`mocha` と ExTester）も前の 2 件の範囲に入り、5.7.0 で直る
- **ADR-4542 の問い合わせでは、パッケージの repo だけが公開した advisory は見えない。** そちらは
  `gh api repos/<owner>/<repo>/security-advisories` で読める
- **`cf`・`crossws`・`miniflare`・`playwright-core`・`vitest`・`wrangler` は、修正前の `ws` の写しを自分の bundle に持っている。** lock にも
  alert にも現れず、override も届かないので、各パッケージの更新で入れ替わるのを待つ（`vite` の写しは 8.23.4 だった）。
  `cf` と、`cf` が bundle のために呼ぶ `wrangler`、`wrangler` が読み込む `miniflare` は、karasu-nest の本番デプロイでも動く。デプロイする側の
  コマンドで、Worker には入らない。`crossws` は docs-site の依存（astro → unstorage → h3）で、h3 は型だけを読む。
  `playwright-core` と `vitest` はテストの道具である
- `glob@13` と `minimatch@10` は、利用元が新しい major を宣言したら外せる（ADR-4542 のまま）
