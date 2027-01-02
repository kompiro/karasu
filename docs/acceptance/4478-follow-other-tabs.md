---
type: product
---

# AT: 別のタブの書き込みに、ファイルツリー・図・プロジェクトの一覧も追従する（#4478）

- **日付**: 2026-12-31
- **関連 Issue**: [#4478](https://github.com/kompiro/karasu/issues/4478)、[#4075](https://github.com/kompiro/karasu/issues/4075)
- **設計 (ADR)**: [ADR-4478](../adr/4478-follow-other-tabs.md)
- **関連 ADR**: [ADR-1148](../adr/1148-observable-fs-provider.md)、[ADR-4075](../adr/4075-ask-about-file-changed-in-another-tab.md)
- **Related TPLs**: [TPL-1535](../test-perspectives/TPL-1535-edit-and-watch-same-store.md)、[TPL-1534](../test-perspectives/TPL-1534-cancel-stale-async-effect-results.md)、[TPL-1530](../test-perspectives/TPL-1530-persistent-store-init-and-mutation-resilience.md)
- **対象ファイル**: `packages/app/src/fs/`（`tab-channel.ts`・`tab-store.ts`・`observable-provider.ts`・`project-manager.ts`）、`packages/app/src/hooks/`（`useFollowOtherTabs.ts`・`useTreeRefresh.ts`・`useEditorSaves.ts`・`useTrackedSaves.ts`・`useOutsideChange.ts`・`useOpenFileTracking.ts`・`useFileTreeOps.ts`）、`packages/app/src/utils/file-tree-fs.ts`、`packages/app/src/state/app-reducer.ts`

> app を 2 つのタブで開くと、もう一方のタブで変えたファイルが、ツリーにも図にも出なかった。消したファイルや名前を変えた
> ファイルは、次の打鍵で元の名前のまま作り直された。

## 前提

2 つのタブで同じプロジェクトを開いている。「ここ」は手前のタブ、「外」はもう一方のタブを指す。断りがなければ、ここでは
何も操作しない。

## 受け入れ条件

### AC-1: 外の書き込みが、触らなくてもここに出る

- [x] AT-A: 外でファイルを作ると、ここのツリーに出る。消すと、ツリーから無くなる。開いているファイルは変わらない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the tree shows a file made and deleted in the other tab (AT-A)`

- [x] AT-B: 外で `import` 先の `.krs` と `@import` 先のスタイルを編集すると、ここの図が変わる

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the diagram follows an imported file and a style sheet (AT-B)`

- [x] AT-L: 外でプロジェクトを作る・名前を変える・消すと、ここの一覧が変わる。開いているものが消えれば、質問が出ていても残りの先頭に移る。最後の 1 つが消えた後は、次に作られたものを開く

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the project list follows (AT-L)` ／ `the open project is deleted: its question closes and the next one opens (AT-L)` ／ `the last project is deleted, and the next one made is opened (AT-L)`

- [x] AT-M: 知らせを出さずに保存先へ書かれたものは、タブに戻ったときに、ツリー・図・一覧に出る

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `writes that no tab told of show on coming back (AT-M)`

- [x] AT-N: 図の横に開いているドキュメント（#4479）が、外で変わると新しい内容に、消えると見つからない表示になる。エディタのファイルはそのままである

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the document beside the diagram follows, and the editor keeps its file (AT-N)` ／ `packages/app/src/components/DocumentPane.test.tsx` › `shows what another tab does to it as it happens (#4478)`

### AC-2: 外で名前が変わったファイルに付いていく

- [x] AT-C: 開いているファイルか、その親のフォルダの名前が変わると付いていく。続けて打った内容は新しい名前だけに残り、元の名前のファイルはできない。続けて 2 回変わっても、途中の名前で止まらない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the editor goes along when ${what} is renamed (AT-C)` ／ `packages/app/src/hooks/useFollowOtherTabs.test.tsx` › `does not stop at a name in between` ／ `packages/app/src/fs/observable-provider.tabs.test.ts` › `has saves that wait write under the new name, in order, before later ones`

- [x] AT-D: 外で編集してすぐに名前を変えても、外の編集はここの内容で上書きされない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `an edit right before the rename is loaded, not written over (AT-D)` ／ `packages/app/src/fs/observable-provider.tabs.test.ts` › `reports what the file has under the new name instead of writing over it`

- [x] AT-E: 質問が出ているあいだに外で名前が変わると、新しい名前のファイルとの差分で聞き直される。答えても、元の名前のファイルはできない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `an open question goes along with a rename (AT-E)`

### AC-3: 名前の変更の途中にされた編集を失わない

- [x] AT-F: 外で名前の変更が終わる前（写している途中と、質問の答えを待っているあいだ）に、ここで同じフォルダのファイルに打った内容が、新しい名前の側に残る。知らせを出さずに書かれた内容でも同じである

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `what is ${how} while the other tab renames the folder is kept (AT-F)` ／ `edits and deletions here while the rename waits for an answer (AT-F, AT-K)`

- [x] AT-G: 名前の変更が終わる前に、元のファイルと写した先のファイルが別々に編集されると、両方が残り、名前の変更の失敗が知らされる。元のファイルを読めないときも、両方が残る

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `a file changed under both names stays under both (AT-G)` ／ `a file changed under both names while the rename waits for an answer (AT-G)` ／ `packages/app/src/utils/file-tree-fs.test.ts` › `fails for a file changed at the old name and %s at the new` ／ `writes nothing when one of the files is in conflict` ／ `fails, with both names kept, when the old file cannot be read`

- [x] AT-K: 外で名前の変更が終わる前に、ここで同じフォルダのファイルを消すと、新しい名前の側にも残らない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `a file deleted here during the rename is gone under the new name too (AT-K)` ／ `edits and deletions here while the rename waits for an answer (AT-F, AT-K)`

### AC-4: 外で消えたファイルを作り直さない

- [x] AT-H: 開いているファイルか、その親のフォルダが消えると閉じ、ファイルは作り直されない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the editor closes when ${what} is deleted (AT-H)`

- [x] AT-I: 質問が出ているあいだに外で消えても、エディタは閉じない。答えると、ここの内容でファイルが残る。閉じてよいかを確かめているあいだに打っても閉じない

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `a deletion waits for an open question, "${name}" (AT-I)` ／ `packages/app/src/hooks/useFollowOtherTabs.test.tsx` › `looks again when a key was pressed while it looked`

- [x] AT-J: 図の入口が消えると、図は `index.krs` に戻る。比較の相手が消えると、比較の無い表示になる。どちらも名前が変わっただけなら、同じファイルの図と比較が続く

  > ✅ Automated — `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts` › `the editor closes when ${what} is deleted (AT-H)` ／ `the compared file is followed, and let go (AT-J)` ／ `the diagram stays on its file when that is renamed (AT-J)`

## 手動確認

N/A — 自動テストですべて覆っている

## 対象外

- 言語やテーマなど、設定のタブの間での同期
- 2 つのタブが同じ数 ms の間に書いたときの競合（ADR-4075 と同じ）
