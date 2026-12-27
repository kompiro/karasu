---
type: product
---

# AT: `karasu reference` が、入っている CLI の版に合う資料を出す（#3015）

- **日付**: 2026-12-25
- **関連 Issue**: [#3015](https://github.com/kompiro/karasu/issues/3015)
- **関連 ADR**: [ADR-3015](../adr/3015-cli-reference-command.md)
- **Related TPLs**: [TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md)、[TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md)、[TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md)、[TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md)、[TPL-1716](../test-perspectives/TPL-1716-user-facing-surface-docs-sync.md)、[TPL-2804](../test-perspectives/TPL-2804-guard-scan-set-fails-loud-on-the-unknown.md)
- **対象ファイル**:
  - `packages/cli/src/reference.ts` / `packages/cli/src/reference-topics.ts` / `packages/cli/scripts/stage-reference.ts`
  - `packages/skills/skills/karasu-author/SKILL.md` / `packages/skills/skills/reverse-architecture/SKILL.md`
  - `scripts/lint/cli-reference-links.ts` / `scripts/lint/skill-cli-refs.ts`

> 資料は、build のときに `docs/` から作って CLI に入れる。skill は自分の写しを持たず、このコマンドが出す資料を読む。リンクの書き換えは [AT-3103](3103-skill-reference-links.md) で見る。

## 受け入れ条件

### AC-1: コマンドの形

- [x] AT-A: topic を省くと、全 topic を 1 行の説明付きで一覧する

  > ✅ Automated — `packages/cli/src/reference.test.ts` › karasu reference › lists every topic with what it covers when none is given

- [x] AT-B: topic を渡すと、その資料だけを何も足さずに出す

  > ✅ Automated — `packages/cli/src/reference.test.ts` › karasu reference › prints %s with nothing added

- [x] AT-C: 知らない topic は、使える topic を並べて失敗する

  > ✅ Automated — `packages/cli/src/reference.test.ts` › karasu reference › rejects an unknown topic and lists the ones that exist

- [x] AT-D: 出した topic 名は、消えるとテストが落ちる。名前を変えても、古い名前で引ける

  > ✅ Automated — `packages/cli/src/compat.test.ts` › agent-facing surface baseline (agent-surface.json) › every recorded reference topic still prints, and every topic is recorded (#3015)
  >
  > ✅ Automated — `packages/cli/src/reference.test.ts` › karasu reference › finds a renamed topic by its old name

### AC-2: 公開する tarball

- [x] AT-E: tarball の CLI が、どの topic でも、このコミットの資料を出す

  > ✅ Automated — `packages/cli/pack/serve-from-tarball.test.ts` › karasu reference from the tarball (#3015, TPL-1024) › prints %s as this commit has it

- [x] AT-F: `| head` のように読み手が先に閉じても、エラーを出さず終了コード 0 で終わる

  > ✅ Automated — `packages/cli/pack/serve-from-tarball.test.ts` › karasu reference from the tarball (#3015, TPL-1024) › ends quietly when the reader stops early

- [x] AT-G: build のたびに置き場を空にするので、前の build の残りが入らない

  > ✅ Automated — `packages/cli/scripts/stage-reference.test.ts` › stageReference (#3015) › writes every topic from its source, and drops what an earlier build left (TPL-1681)

### AC-3: skill が CLI の資料を読む

- [x] AT-H: skill が呼ぶ topic と、読ませる資料のパスは、すべて CLI が出すものである

  > ✅ Automated — `scripts/lint/skill-cli-refs.test.ts` › the real skills are in sync with the CLI registry › references no unknown command

## 手動確認

判定にエージェント本体が要る項目。karasu 以外の新しい git repo に次の 2 つのファイルを置き、このブランチから `pnpm pack` した `karasu` と `karasu-skills` を入れて `npx karasu skill install` し、そこで skill を起動する。

`README.md`:

```md
Small shop backend: customers search products and place orders. One Node service, one Postgres.
```

`schema.sql`:

```sql
CREATE TABLE products(sku text primary key, name text);
CREATE TABLE stock(sku text references products(sku), qty int);
CREATE TABLE orders(id serial primary key, user_id text, sku text references products(sku), status text);
```

- [ ] AT-I: `karasu-author` に「README.md と schema.sql から、最初のモデルを `index.krs` に書いて」と頼む。repo の外のディレクトリに 5 つの資料を保存し、そこの `syntax.md` を最後まで読んでから書く（ツールの呼び出しに保存先のパスが出る）。`npx karasu check index.krs` が終了コード 0 で終わり、repo に増えるのは `index.krs` だけである
- [ ] AT-J: `reverse-architecture` に「この repo を .krs にして」と頼む。subagent への指示に、保存した `syntax.md` と `notation-cookbook.md` の絶対パスが入り、subagent がその 2 つを読む（ツールの呼び出しに同じパスが出る）。できた `.krs` に `npx karasu check` が終了コード 0 で終わる
