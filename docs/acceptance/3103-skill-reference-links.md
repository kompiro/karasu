---
type: product
---

# AT: 配った資料のリンクが、読まれる場所で解決する（#3103）

- **日付**: 2026-10-17
- **関連 Issue**: [#3103](https://github.com/kompiro/karasu/issues/3103)
- **Related TPLs**: [TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md)
- **対象ファイル**: `packages/cli/scripts/stage-reference.ts`（`bundledContent`）、`scripts/lint/cli-reference-links.ts`

> 配った資料の相対リンクは、`docs/` の無いインストール先ですべて切れていた。資料を作るときにリンクを書き換える。#3015 で資料は skill の写しから CLI の `karasu reference` に移ったので、確かめる相手も CLI が出す資料になった。

## 受け入れ条件

### AC-1: 資料のリンクが、資料どうしか GitHub を指す

- [x] AT-A: CLI が出す資料の全リンクが、ほかの topic か、repo に実在するファイルの GitHub URL を指す

  > ✅ Automated — `scripts/lint/cli-reference-links.test.ts` › the docs karasu reference prints (#3015) › have a source and links that resolve in this repository

- [x] AT-B: ほかの topic の原本を指すリンクは `<topic>.md` へ、それ以外は `https://github.com/kompiro/karasu/blob/main/<path>` へ書き換わる。もともと隣のファイルとして読めるリンク、URL、`#anchor`、ルートからのパス、コードブロックの中、リンクの title は変わらない

  > ✅ Automated — `packages/cli/scripts/stage-reference.test.ts` › bundledContent() (#3103)

### AC-2: 原本やリンク先が消えたら落ちる

- [x] AT-C: `pnpm run lint:cli-reference-links` が、無くなった原本と、無くなったファイルへのリンクを報告する。docs だけの PR でも走る

  > ✅ Automated — `scripts/lint/cli-reference-links.test.ts` › report a source that is gone / report a link to a file that is gone, and pass one that exists

## 手動確認

N/A — 自動テストですべて覆っている
