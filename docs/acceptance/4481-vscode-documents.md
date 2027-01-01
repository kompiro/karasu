---
type: product
---

# AT: VS Code のプレビューで、プロジェクト内の文書を開く（#4481）

- **日付**: 2026-12-31
- **関連 Issue**: [#4481](https://github.com/kompiro/karasu/issues/4481)、[#4447](https://github.com/kompiro/karasu/issues/4447)
- **Related TPLs**: [TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)（webview からの要求は信頼境界の入力）、[TPL-2996](../test-perspectives/TPL-2996-preview-reads-editor-buffers.md)（保存前のバッファから読む）、[TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)（ホストが、モデルの指すファイルを渡す）、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)（文書の変更がペインとカードに届く）
- **対象ファイル**: `packages/vscode/src/host-files.ts`、`packages/vscode/src/preview-panel.ts`、`packages/vscode/src/extension.ts`、`packages/vscode/src/disk-watcher.ts`、`packages/vscode/src/preview-files.ts`、`packages/app/src/viewer/vscode/host-fs.ts`、`packages/app/src/viewer/mount-viewer.tsx`、`packages/app/src/fs/observable-provider.ts`

> 文書を開いた後の動きは [AT-4479](4479-documents-beside-diagram.md) と同じ。ここでは、VS Code が文書を読む範囲と、変更が届くことだけを見る。

## 受け入れ条件

### AC-1: `link` された文書が開き、編集に追従する

- [x] AT-A: カードの 📖 で文書が開き、保存前の編集がペインに出る

  > ✅ Automated — `packages/vscode-e2e/tests/webview/at-2917-same-id-drill.test.ts` › `AT-4481 AT-A: a linked document opens, and an unsaved edit of it reaches the pane`

- [x] AT-B: ホストから変更の通知が届くと、ペインの中身が変わる。文書が消えると、見つからないことが出て 📖 も消える

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `opens a document the host hands over, and follows its changes (#4481)` ／ `packages/app/src/viewer/vscode/host-fs.test.ts` › `asks about a document again after any change, and names it on reset (#4481)`

- [x] AT-G: 文書の変更の通知は、プレビューが使っているものだけを届ける。symlink の先のファイルを変えたとき（消えて戻るときも）と、文書を含むフォルダが消えたり現れたりしたときも届く。`import` しているファイルも、この 2 つの場合に届く

  > ✅ Automated — `packages/vscode/src/preview-files.test.ts` › `finds what a change of %s affects`、`follows a document through a symlink while it is gone, and before it is there`、`finds the imports that a changed file or folder is behind`

### AC-2: 読めるのは、プロジェクトの中の `.md` だけ

- [x] AT-C: 範囲は、開いた `.krs` を含むワークスペースのフォルダ（入れ子なら内側）で、どれにも無ければそのファイルのフォルダになる

  > ✅ Automated — `packages/vscode/src/host-files.test.ts` › `documentRoot (#4481)`

- [x] AT-D: 範囲の外の文書は、外へ出る symlink を含めて読まない。範囲の外に文書があるかどうかも答えない。名前だけ `.md` で実体が別のファイルと、フォルダも読まない

  > ✅ Automated — `packages/vscode/src/host-files.test.ts` › `says %s of %s`、`reads an open editor's text that is not on disk, inside the project only`

- [x] AT-E: 有無の答えは、読むときと同じ判定で出す。権限が無くて読めない文書は「見つからない」と答えない。ホストが答えられないときも図は描かれる

  > ✅ Automated — `packages/vscode/src/host-files.test.ts` › `says %s of %s`、`does not call %s missing` ／ `packages/app/src/viewer/vscode/host-fs.test.ts` › `cannot tell about a document when the host fails (#4481)`

### AC-3: 書き込めるファイルは変わらない

- [x] AT-F: プレビューは `.md` に書き込めない

  > ✅ Automated — `packages/vscode/src/host-files.test.ts` › `refuses another extension: %s`

## 手動確認

VS Code がフォルダの変更を通知することは、ワークスペースを開かない ExTester では確かめられない。拡張を手元の checkout から起動して（F5）確かめる。

- [ ] ワークスペースの中の文書を開いたまま、その文書を含むフォルダをエクスプローラーで消すと、見つからないことが出る。元に戻すと、また表示される
