---
type: product
---

# AT: サーバーを使わずに図を作る skill の ZIP（#4569）

- **日付**: 2027-01-02
- **関連 Issue**: [#4569](https://github.com/kompiro/karasu/issues/4569)、[#4525](https://github.com/kompiro/karasu/issues/4525)
- **Related TPLs**: [TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md)・[TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md)（できあがった ZIP を、リポジトリの外に展開して確かめる）、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)（渡すファイルの範囲と、他人のリポジトリから来た本文）、[TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md)（同梱する文書）
- **対象ファイル**: `packages/sandbox-skill/`、`packages/mcp/skill/`、`packages/mcp/scripts/assemble-skill.ts`、`packages/app/src/viewer/standalone/`、`packages/app/vite.standalone.config.ts`、`.github/workflows/sandbox-skill.yml`

> ZIP はまだ公開しない。公開の手順は #4570、利用者への案内は #4571 で扱う。

## 受け入れ条件

### AC-1: 展開した ZIP だけで、ネットワークなしに図まで作れる

- [x] AT-A: `check`・`translate`・`apply`・`fmt`・`coverage`・`reference` と `handover` が、ネットワークを使わずに動く。`apply` に渡した `domain` のブロックは、概要にある同じ `domain` と入れ替わる

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `draft, extend, check and format a model`、`fill the store and the service that the outline has, once each`

- [x] AT-B: 手順書は、同梱する CLI の版を名乗る

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `names the CLI version it carries, and has no mark left`

### AC-2: 渡す HTML は、どこへも通信せずに開く

- [x] AT-C: Claude がファイルを見せるときと同じ条件の枠（不透明な origin の iframe）で、ドメインの中まで入れて、📖 からノートを読める。外への通信とエラーは 0 件

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `drills down and opens a note, runs no text of the model, and asks for nothing`

- [x] AT-D: ラベル、ノートの本文、ファイル名に `</script>`、`<!--`、`$&` があっても、そのまま表示され、スクリプトは動かない

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `drills down and opens a note, runs no text of the model, and asks for nothing`

- [x] AT-E: HTML に、Claude が表示を拒む制御文字が生のまま入らない

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `the page has no raw control character, and neither file has the note nobody links to`

### AC-3: 渡すのは、モデルが使うファイルだけ

- [x] AT-F: `link` されていない `.md` は、HTML にも ZIP にも入らない

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `the page has no raw control character, and neither file has the note nobody links to`

- [x] AT-G: モデルがシンボリックリンク、フォルダの外のファイル、無いファイル、読めないファイルを使うと、その名前を出して失敗し、何も書かない

  > ✅ Automated — `packages/sandbox-skill/src/handover.test.ts` › `the files of a handover (#4569)` ／ `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `writes nothing and names the file when the model uses one that is not there`

- [x] AT-H: 渡した ZIP を app で取り込むと、`import` 先・スタイル・図形の SVG・ノートが同じ中身で戻る

  > ✅ Automated — `packages/sandbox-skill/src/handover.test.ts` › `gives the app every file back` ／ `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `the app imports the ZIP as the same project`

### AC-4: 古い skill だと伝え、確かめられなくても止まらない

- [x] AT-I: npm に新しい `karasu` があると、報告に足す 1 行を出す。同じ版、npm の失敗、応答なしでは何も出さずに進む。応答が無ければ 5 秒で打ち切る

  > ✅ Automated — `packages/sandbox-skill/pack/skill-from-zip.test.ts` › `has one line for the user when npm has a newer version`、`has none when npm fails, has the same version, or does not answer`

## 手動確認

N/A — 自動テストですべて覆っている。Claude の Web 版での確認は、ZIP を公開する条件として [#4525](https://github.com/kompiro/karasu/issues/4525) に記録する。
