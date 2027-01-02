---
id: ADR-4258
title: Dependabot security alert 2026-12-24（domutils の 6 件は、svgo が求める css-select 6 を override で 7 に上げ、domutils 4 系の修正版に乗せる）
status: accepted
date: 2026-12-24
topic: build
scope:
  packages: [cli, docs-site]
  concerns: [security, dependencies]
related_to: [ADR-3077, ADR-2115, ADR-2401, ADR-2628, ADR-4164, ADR-4230]
assumptions:
  # 決定は css-select 6 の利用元を 7 系に乗せることで、floor の値ではない（ADR-2628）
  - "grep: pnpm-workspace.yaml :: css-select@6: \\^7\\."
---

# ADR-4258: Dependabot security alert 2026-12-24（domutils の 6 件は、svgo が求める css-select 6 を override で 7 に上げ、domutils 4 系の修正版に乗せる）

- **日付**: 2026-12-24
- **ステータス**: 決定済み
- **関連**:
  - トラッキング Issue: [#4258](https://github.com/kompiro/karasu/issues/4258)
  - 修正 PR: [#4259](https://github.com/kompiro/karasu/pull/4259)
  - 利用元ごと上げた前例（`postcss-nested@6`）: [ADR-3077](./3077-dependabot-security-2026-10-06.md)
  - override を足さずに直した前例: [ADR-4164](./4164-dependabot-security-2026-12-20.md)
  - alert を見つけたトリアージ: [ADR-4230](./4230-dependabot-triage-2026-12-21.md)
  - override の置き場: [ADR-2401](./2401-pnpm-11-migration.md)、キーのスコープ: [ADR-2115](./2115-dependabot-security-2026-07-22-second-batch.md)
  - assumptions の書き方: [ADR-2628](./2628-adr-assumption-version-policy.md)

## 背景

`open` と `auto_dismissed` の alert は 6 件で、すべて `domutils` だった。どれも transitive / runtime で、修正版は 4.1.0、
main の解決版は 3.2.2 だった。

| Alert | severity | advisory | 影響する関数 | 脆弱範囲 |
| ----- | -------- | -------- | ------------ | -------- |
| #142 | high | GHSA-67qx-9g9r-35qr / CVE-2026-145164 | `getFeed()` | `>= 2.8.0, <= 4.0.2` |
| #141 | high | GHSA-42h4-gpjh-8xhf / CVE-2026-145165 | `removeSubsets()` | `>= 1.3.0, <= 4.0.2` |
| #140 | medium | GHSA-qx47-vpjg-465w / CVE-2026-145168 | `find()`・`findAll()` | `>= 3.1.0, <= 4.0.2` |
| #139 | medium | GHSA-f3vc-4w2g-4762 / CVE-2026-145167 | テキストの取り出し | `>= 1.1.0, <= 4.0.2` |
| #138 | medium | GHSA-5pwf-qwq7-cwxj / CVE-2026-145166 | `findOne()`・`existsOne()`・`getElementById()` | `>= 1.0.0, <= 4.0.2` |
| #137 | medium | GHSA-pvqx-4ghw-x6gp / CVE-2026-145158 | ノードの位置の比較 | `>= 1.5.0, <= 4.0.2` |

どれも、深く入れ子になった文書や非常に大きい文書を渡すと、処理が極端に遅くなる、スタックがあふれる、メモリを
使い切る、のどれかが起きる問題（DoS）である。

経路は `svgo@4.1.0` → `css-select@6.0.0` → `domutils@3.2.2` の 1 本だった。`svgo` に届くのは devDependencies だけで、
`packages/cli` のテストと、`packages/docs-site` の `astro` が使う。

`pnpm-workspace.yaml` の `overrides:` にも、どの `package.json` にも `domutils` と `css-select` は無く、自分の pin が脆弱範囲の
内側に残っている形は無かった。

## 決定

**`pnpm-workspace.yaml` に override `css-select@6: ^7.0.0` を足す。** `css-select` は 6.0.0 から 7.0.0 に、`domutils` は 3.2.2 から
4.1.2 に上がる。`domutils` 自身のキーは足さない。

## 理由

- **普通の更新では届かない。** `svgo` は最新の 4.1.0 でも `css-select: ^6.0.0` を宣言し、`css-select` 6 系の最後は 6.0.0、
  `domutils` 3 系には修正版が無い
- **利用元ごと上げれば、`css-select` と `domutils` の組み合わせは上流が宣言したものになる。** `css-select` 7 は
  `domutils: ^4.0.2` を宣言している。この override で新しく宣言の外に出るのは `svgo` → `css-select` だけである。`css-what` は
  既存の override（`css-what@7: ^8.1.0`）で 8.1.0 に上げてあり、`css-select` 7 は `css-what: ^8.0.0` を宣言するので、
  `css-select` → `css-what` は宣言の中に戻った
- **キーは `@6` にスコープする。** `svgo` が `css-select` 7 を宣言したら効かなくなり、そのとき外せる
- **`css-select` 7 の破壊的変更は当方の使い方に当たらない。** ESM だけになったこと、Node 20.19 以上を求めること、非推奨の
  export と `./package.json` の export の削除、`:enabled` がフォーム部品だけに一致するようになったことである。`svgo` は
  削除された export を使っていない。当方は Node 22.12 以上を宣言しており、
  `svgo` の CJS 版が行う `require("css-select")` も、手元の Node 24 で動いた
- **供給元に不審な点は無い。** 新しく入る 7 つの版はすべて GitHub Actions から provenance 付きで公開され、install script は無い。
  いちばん新しい `domutils` 4.1.2 は 2026-12-04 の公開である
- **悪用の余地は小さかった。** `svgo` は `css-select` に自前の adapter を渡すので、影響する `domutils` の関数を呼ばない。
  渡す SVG も当方のものである。それでも直したのは、override 1 行で済み、出力が変わらないことを確かめられたからである

### 検証

`svgo` 4.1.0 のまま、変更の前後を比べた。

| 確かめたもの | 結果 |
| --- | --- |
| `svgo` v4.1.0 のプラグインのテストデータ 375 件（ESM 版と CJS 版） | 前後とも、すべて期待した出力と一致 |
| SVG 451 個（repo の 59 個と、`examples/` から描画した 392 個）を 3 通りの設定で処理した 1,353 件 | 前後ですべて同じ |
| ドキュメントサイトのビルド結果 220 ファイル | 前後ですべて同じ |

- ドキュメントサイトは `astro` の `svgo` による最適化を有効にしていない。`svgo` の動作の根拠は上の 2 行で、3 行目はほかの部分が
  動いていないことを示す
- lock の依存エッジを peer suffix を落として修正前の `main` と比べ、動いたのは `css-select` とその下だけだった
- マージ後、alert #137〜#142 は 6 件とも `fixed` になった

## 却下した案

### `domutils: ^4.1.0` を override で足す

`domutils: ^3` を宣言する `css-select` 6 の下に 4 系を押し込むことになり、上流が宣言していない組み合わせを lock に固定する。

### `css-select@6` に加えて `domutils` の floor も足す

`css-select` 7 の宣言 `^4.0.2` は脆弱な 4.0.2 を許すので、floor を保証しているのは override ではなく lock の 4.1.2 である。
ただ、4.0.2 に戻るのは lock を意図して下げたときだけで、戻れば alert がまた開く。キーを増やすと外す作業も増えるので足さない。

### alert を dismiss する

悪用の余地は小さいが、直す手段があり、出力が変わらないことも確かめられた。dismiss は修正手段が無いときの選択肢に残す。

## 影響

- 公開パッケージの依存は変わらないので、changeset は付けていない
- `svgo` が `css-select` 7 を宣言する版に上がったら、`css-select@6` のキーは何にも当たらなくなるので外す
