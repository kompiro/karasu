---
type: product
---

# AT: `karasu serve` で、モデルが `link` する文書を開く（#4480）

- **日付**: 2026-12-31
- **関連 Issue**: [#4480](https://github.com/kompiro/karasu/issues/4480)、[#4447](https://github.com/kompiro/karasu/issues/4447)
- **Related TPLs**: [TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)（配信ディレクトリの外を読まない）、[TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)（ホストが、モデルの指すファイルを渡す）、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)（文書の変更がペインとカードに届く）
- **対象ファイル**: `packages/cli/src/serve.ts`、`packages/cli/src/serve-documents.ts`、`packages/cli/src/watcher.ts`、`packages/app/src/fs/observable-provider.ts`、`packages/app/src/ServeModeApp.tsx`、`packages/app/src/utils/kept-documents.ts`

> 配信ディレクトリの `.krs` のどれかが `link` する `.md` だけを、プレビューに渡す。文書を開いた後の動きは [AT-4479](4479-documents-beside-diagram.md) と同じ。

## 受け入れ条件

### AC-1: `link` された文書が開き、ディスクの変更に追従する

- [x] AT-A: カードの 📖 で文書が開く。ファイルを変えると中身が変わる。モデルが書きかけで構文エラーになっても、開いた文書は残る。消すと、見つからないことが出て 📖 も消える。戻すと、どちらも戻る。その間、ページは再読み込みされない

  > ✅ Automated — `packages/e2e/tests/at-4480-serve-documents.spec.ts` › `a linked document opens, and follows the file on disk without a reload (AT-A)`

- [x] AT-F: ラベルを書かない `link` の文書は、配信ディレクトリからのパスで出る

  > ✅ Automated — `packages/e2e/tests/at-4480-serve-documents.spec.ts` › `a document without a label is named by its path in the directory (AT-F)`

### AC-2: `link` されていない文書は、本文も名前も届かない

- [x] AT-B: `/api/project` の応答に入らず、文書の中のリンクから開こうとしても見つからない

  > ✅ Automated — `packages/e2e/tests/at-4480-serve-documents.spec.ts` › `a document that no model links to does not reach the page (AT-B)` ／ `packages/cli/src/serve.test.ts` › `returns the .md files that a model links to, and no other`

- [x] AT-C: 変更の通知にも名前が出ない

  > ✅ Automated — `packages/cli/src/serve.e2e.test.ts` › `emits an SSE event for a linked .md, and none for another (#4480)` ／ `packages/cli/src/watcher.test.ts` › `.md events`

### AC-3: 配信ディレクトリの外は読まない

- [x] AT-D: `link` された `.md` が外へ出る symlink なら渡さない。`../` で外を指す `link` の文書も渡さない

  > ✅ Automated — `packages/cli/src/serve.test.ts` › `does not read a linked .md that is a symlink out of the served directory`、`does not take a link that leaves the directory for one inside it`、`returns the .md files that a model links to, and no other`

### AC-4: `--host` の警告が、読めるファイルを名指す

- [x] AT-E: loopback でないアドレスで待ち受けると、`.krs`・`.krs.style` と、`link` された `.md` を読めることを警告する

  > ✅ Automated — `packages/cli/src/serve.test.ts` › `warns that the directory is readable when listening on 0.0.0.0`

## 手動確認

N/A — 自動テストですべて覆っている。
