---
paths:
  - "packages/core/**/*.ts"
  - "packages/core/**/*.tsx"
  - "packages/cli/**/*.ts"
  - "packages/vscode/**/*.ts"
  - "packages/vscode/**/*.tsx"
  - "packages/i18n/**/*.ts"
  - "packages/skills/**"
---

# Changeset Rules

**到達状態**: 版管理対象パッケージ（`karasu` CLI / `@karasu-tools/core` /
`karasu-vscode` / `karasu-skills`）の利用者から見える変更を含む PR には `.changeset/<name>.md` が
含まれ、`pnpm changeset status --since=main` が意図したパッケージと bump レベルを
表示する。PR を出す前にこのコマンドで確認する。

changeset はマージしても自動生成されない — 開発者が PR の中で `pnpm changeset` を
実行して `.changeset/<name>.md` を作り、PR に含める。付け忘れると次のリリースで
bump されず公開されない（実例: #1754 で 7 PR 分を遡って backfill した）。
背景は [ADR-1315](../../docs/adr/1315-release-automation-changesets.md)（changesets 採用）と
`docs/release.md`。

## changeset が必要な変更

版管理対象パッケージの**利用者から見える**変更を入れる PR:

- 新しい構文・タグ・アノテーション、診断（diagnostic）の追加・変更
- レンダリング／レイアウト／スタイル解決の挙動変更（見た目が変わるもの）
- CLI のコマンド・出力・公開 API の変更
- VS Code 拡張固有の挙動・UI 変更
- 利用者に影響するバグ修正

## changeset が不要な変更

- 内部リファクタ・テストのみ・コメント／docs のみ
- 版管理対象外パッケージのみの変更（`@karasu-tools/app` / `lsp` / `e2e` /
  `vscode-e2e` — `.changeset/config.json` の `ignore`）

> `@karasu-tools/i18n` も `ignore` だが、**judgement は「利用者から見えるか」で行う**。
> ignore されたパッケージは bump もカスケードもしないので、そこでの挙動変更は
> `karasu` / `karasu-vscode` を**手で名指し**しないと永久に公開されない。i18n の
> 変更で changeset が要るのはこのため（#2535 で取りこぼしかけた）。
- ADR / Design Doc のみ（`docs/**`）
- `docs/spec/` と `docs/guide/notation-cookbook.md` の文面だけの変更。`karasu reference` が出す
  資料は CLI の build が `docs/` から作るので、次の `karasu` のリリースに自動で入る（#3015）

## 書き方 — どのパッケージを名指すか

```
pnpm changeset
```

依存の **cascade 非対称性**に注意（実測・詳細は
[ADR-1758](../../docs/adr/1758-vscode-changeset-versioning.md)）。changesets は `dependencies` の
dependent は版 bump するが、`devDependencies` は範囲更新のみで bump しない:

| 変更箇所 | 名指すパッケージ | 自動 cascade |
| --- | --- | --- |
| `packages/core`（利用者向け） | **`@karasu-tools/core` と `karasu` の両方** | core → `karasu-vscode` に patch |
| `packages/cli` 固有 | `karasu` | なし |
| `packages/vscode` 固有 | `karasu-vscode` | なし |
| `packages/skills`（skill 本文） | `karasu-skills` | skills → `karasu` に patch |
| skill が前提にする CLI の挙動（コマンド・フラグ・出力・診断） | `karasu` **と** `karasu-skills`（skill 本文も同じ PR で直す） | skills → `karasu` に patch |

> core の変更を `"karasu"` だけに付けると、core を実 dependency に持つ
> `karasu-vscode` が bump されず、拡張に core 変更が乗っても版が上がらない取り
> こぼしになる。CLI は core を `devDependency`（esbuild バンドル）にしているため
> `@karasu-tools/core` の bump が CLI に cascade せず、`karasu` の明示が別途要る。

> CLI は `karasu-skills` を実 dependency に持つ（`karasu skill install` が同梱の skill を
> コピーするため、#2912）。そのため skill だけの変更でも `karasu` が patch で一緒に出る。
> 名指すのは `karasu-skills` だけでよい。

> skill が前提にする CLI の挙動を変えたのに `karasu-skills` を名指さないと、CLI だけが
> 公開され、利用者の手元の skill は古い手順のまま残る。skill は SKILL.md の Step 0 で
> CLI の版の**下限**しか照合しないので、この食い違いは利用者側では検出されない
> （[ADR-2901](../../docs/adr/2901-karasu-authoring-skill.md)、#2932）。

`.changeset/*.md` の frontmatter 例（core 変更）:

```markdown
---
"@karasu-tools/core": minor
"karasu": minor
---

<利用者目線で何が変わったかを1〜2文。関連 Issue/PR/ADR を参照>
```

bump レベルの目安:

| 変更 | レベル |
| --- | --- |
| 新機能・新構文・挙動追加（`feat`） | `minor` |
| バグ修正・表示微修正（`fix`） | `patch` |
| 破壊的変更（v1.0 前は原則避ける） | `major` |

同じパッケージに複数 changeset がある場合は**最上位**の bump が採用される。

## 確認

```
pnpm changeset status          # 未リリースの bump 対象を表示
pnpm changeset status --since=main   # ブランチに changeset が含まれるか
```

## リリースとの関係

changeset を**溜める**のが PR の責務、**消費**するのはリリース時
（`release-prepare.yml` の `changeset version`）。リリース手順は
`docs/release.md`「リリースの流れ」を参照。

> 将来 changeset-bot（GitHub App）を導入すれば、PR への付け忘れを
> 自動でコメント検出できる（`docs/release.md` 末尾の TODO）。
