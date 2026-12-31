---
type: product
---

# AT-0005: ファイル管理 UI

- **日付**: 2026-03-18
- **関連ADR**: なし
- **対象**: `packages/app/src/components/FileTree.tsx`、`packages/app/src/hooks/useOpenFileTracking.ts`、`packages/app/src/ProjectModeApp.tsx`、`packages/app/src/styles/components/navigation.css` — FileTree のファイル操作機能（作成・リネーム・削除）

## 概要

FileTree コンポーネントにファイル管理機能を追加する。ヘッダーのアクションボタンと右クリックコンテキストメニューにより、ファイル・ディレクトリの作成・リネーム・削除が可能になる。

## 受け入れ条件

### AC-1: ヘッダーアクションボタン

> 🟡 Partially automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `header +File button creates a new .krs file (AC-1)` / `header +Dir button creates a new directory (AC-1)` / `Esc cancels the inline input without creating an entry (AC-1)`（エディタへの自動選択や入力欄の見え方などライブ UI の細部は手動）

- [ ] FileTree ヘッダーに [+File] と [+Dir] ボタンが表示される
- [ ] [+File] クリックでルートディレクトリにインライン入力欄が表示される
- [ ] Enter で空の `.krs` ファイルが作成され、エディタに自動選択される
- [ ] 拡張子なしの名前入力時に `.krs` が自動付与される
- [x] `.krs.style` 拡張子はそのまま維持される

> ✅ Automated — `packages/app/src/hooks/useFileTreeOps.test.ts` › `keeps the name as-is when it ends with .krs or .krs.style`

- [ ] [+Dir] クリックでインライン入力欄が表示され、Enter でディレクトリが作成される
- [ ] Esc でインライン入力がキャンセルされる
- [x] 空文字列の入力は無視される

> ✅ Automated — `packages/app/src/hooks/useFileTreeOps.test.ts` › `does nothing when the name is blank`

### AC-2: コンテキストメニュー

- [x] ファイルを右クリックで Rename / Delete メニューが表示される

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `file context menu offers only Rename/Delete`

- [x] ディレクトリを右クリックで New File / New Folder / Rename / Delete メニューが表示される

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `directory context menu offers New File/New Folder/Rename/Delete`

- [x] メニュー外クリックでメニューが閉じる

> ✅ Automated — `packages/e2e/tests/at-0005-context-menu-dismiss.spec.ts` › `clicking outside closes the context menu (AC-2)`

- [x] Esc キーでメニューが閉じる

> ✅ Automated — `packages/e2e/tests/at-0005-context-menu-dismiss.spec.ts` › `Esc closes the context menu (AC-2)`。
> 手動に残していた理由は「document レベルのリスナーは jsdom で安定再現できない」（`.claude/rules/testing.md`）というもので、これは jsdom の制約であって挙動の性質ではない。実ブラウザでは通常のイベントであり、かつこのメニューは Radix ではなく `FileTree.tsx` が `window` に自前で張ったリスナーなので「保証は Radix 側」という理由も当たらない。
> 併せて `the menu closes without performing a destructive action` が、閉じたのが Delete 等の発火の副作用ではないこと（ファイルが残り、rename 入力も開かない）を assert する。

### AC-3: リネーム

- [x] Rename でインライン入力欄に現在の名前が表示される

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `Rename flow renames the file and re-selects it`（インライン入力が現在名で pre-fill されることを含めて検証）

- [x] Enter で名前が変更される（ファイル内容は保持される）

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `Rename flow renames the file and re-selects it`

- [x] ディレクトリのリネームで中身が再帰的にコピーされる

> ✅ Automated — `packages/app/src/hooks/useFileTreeOps.test.ts` › `renames a directory by copying recursively and deleting the source`

- [x] リネーム対象がエディタで開かれている場合、新パスで再選択される。フォルダをリネームしたときは、その下の開いているファイルが新しいフォルダの下で再選択され、続けて編集しても元のフォルダは戻らない（[#4082](https://github.com/kompiro/karasu/issues/4082)）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `context menu Rename moves the open file and re-selects it (AC-3 / AC-6)`（開いている `index.krs` をリネームし、新パスの項目が選択状態になりエディタに同じ内容が出ること、OPFS の旧パスが消え新パスに内容があることを実ブラウザで検証）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `Rename of a folder into itself is refused, and its open file follows a rename (AC-9 / AC-10)`

> ✅ Automated — `packages/app/src/hooks/useOpenFileTracking.test.ts` › `moves the open file along with its folder, at any depth` / `leaves the open %s alone when src is renamed or deleted` / `follows the file that is open when the rename ends, not when it started` / `moves the diagram's entry and the compared file while another file is open`

- [x] 名前の変更（フォルダのコピー）に時間がかかっているあいだに、開いているファイルへ入力した内容は、終わったあともエディタに残り、新しいパスに保存される。入力したあとで別のファイルへ移っていても同じ。そのあいだに選んだファイルは、新しいパスで開く

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `text typed while the folder is being renamed is kept and saved (AC-3)`（コピーを止めたまま入力を始め、打ち続けているあいだに終わらせる）

> ✅ Automated — `packages/app/src/hooks/useOpenFileTracking.test.ts` › `keeps what was typed during the copy, in the editor and on disk` / `keeps what was typed during the copy in a file left for another one` / `keeps what was typed during the copy in a file left and opened again` / `waits for the save of a file left for another one` / `drops no key typed around the end of a rename of %s` / `saves the text as it was before an edit that was undone` / `writes nothing over the moved file when nothing was typed meanwhile` / `opens it under the new name when its folder was renamed` / `keeps what was typed in a file that %s` / `opens a file in the half-made copy once the copy has ended, with the edit` / `keeps the open file when the copy of the one being opened fails`

### AC-4: 削除

- [x] Delete で確認ダイアログが表示される

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `Delete confirms then removes and clears the editor`（`window.confirm` がファイル名入りメッセージで呼ばれることを検証。ダイアログの表示自体はブラウザ標準機能）
> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `context menu Delete removes the file once the confirm is accepted (AC-4 / AC-6)` / `context menu Delete keeps the file when the confirm is dismissed (AC-4)`（実ブラウザの `dialog` がファイル名入りで出ること、accept で削除・dismiss で残ることを検証）

- [x] 確認後にファイル/ディレクトリが削除される

> 🟡 Partially automated — `packages/app/src/components/FileTree.test.tsx` › `Delete confirms then removes and clears the editor` と `packages/app/src/hooks/useFileTreeOps.test.ts` › `deletes and fires onFileDeleted when confirmed` / `skips deletion when the confirm hook returns false`（ファイル削除を fence）。ディレクトリ削除は `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `Delete of a folder clears the editor when the open file was in it (AC-4)` が、ファイル削除は `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `context menu Delete removes the file once the confirm is accepted (AC-4 / AC-6)` がツリーと OPFS から消えることまで実ブラウザで検証

- [x] 削除対象がエディタで開かれていた場合、エディタがクリアされる。削除したフォルダの下のファイルを開いていた場合も同じ（[#4082](https://github.com/kompiro/karasu/issues/4082)）。名前の前半が同じ別のフォルダ（`src` に対する `src2`）のファイルには効かない

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `context menu Delete removes the file once the confirm is accepted (AC-4 / AC-6)`（開いていた `index.krs` を削除するとエディタから内容が消えることを実ブラウザで検証）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `Delete of a folder clears the editor when the open file was in it (AC-4)`

> ✅ Automated — `packages/app/src/hooks/useOpenFileTracking.test.ts` › `clears the editor when the folder of the open file is deleted` / `leaves the open %s alone when src is renamed or deleted`

### AC-5: ディレクトリ操作

- [x] コンテキストメニューの New File でサブディレクトリにファイルが作成される

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `New File in a subdirectory creates the file there`

- [x] コンテキストメニューの New Folder でサブディレクトリが作成される

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `New Folder in a subdirectory creates the directory there`

- [x] 閉じているフォルダで New File / New Folder を選ぶと、フォルダが開いて入力欄が出る

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `opens a closed folder for the name input of New File and New Folder`

### AC-6: ProjectModeApp 統合

- [x] ファイル作成後にエディタが新規ファイルを自動選択する（`onFileCreated`）

> 🟡 Partially automated — `packages/app/src/components/FileTree.test.tsx` › `New File in a subdirectory creates the file there`（作成パスでの `onFileCreated` 発火まで fence。ProjectModeApp 側の自動選択の実挙動は手動）

- [x] ファイル削除後にエディタがクリアされる（`onFileDeleted`、削除対象が開かれていた場合）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `context menu Delete removes the file once the confirm is accepted (AC-4 / AC-6)`

- [x] ファイルリネーム後にエディタが新パスで再選択される（`onFileRenamed`、リネーム対象が開かれていた場合）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `context menu Rename moves the open file and re-selects it (AC-3 / AC-6)`

### AC-7: 保存が終わっていない編集（[#3626](https://github.com/kompiro/karasu/issues/3626)、[#4057](https://github.com/kompiro/karasu/issues/4057)）

- [x] 開いているファイルをツリーでもう一度クリックしても、保存が終わっていない編集がエディタに残り、続けて入力した内容と一緒に保存される。ビューは、ほかのファイルを選んだときと同じく初期化される。別のタブで変わった内容は、クリックではなく、ウィンドウにフォーカスが戻ったときに読み直す（[AT-4075](4075-file-changed-in-another-tab.md)）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `clicking the open file keeps an edit that is still being saved (AC-7)`（OPFS の書き込みの完了を止めたままクリックする）

> ✅ Automated — `packages/app/src/hooks/useFileSelection.test.ts` › `keeps an edit whose save has not committed, in the buffer and on disk` / `still resets the view, and a click on another file reads it`

- [x] 編集した直後に別のファイルへ移り、保存が終わる前に元のファイルへ戻っても、直前の編集が入った内容で開く。保存が終わるまでは、移った先のファイルが開いたままになる。保存が終わる前に名前を変えたときも、編集は新しい名前のファイルに残る

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `a file left a moment ago opens with the edit that is still being saved (AC-7)`

> ✅ Automated — `packages/app/src/hooks/useFileSelection.test.ts` › `opens a file left a moment ago with the edit its save has not committed (#4057)` / `renames the open file with the edit its save has not committed`

### AC-8: すでにある名前（[#4058](https://github.com/kompiro/karasu/issues/4058)）

- [x] [+File] や New File ですでにある名前を入力すると作成されず、入力欄が開いたまま `"<名前>" already exists. Choose another name.` が出る。既存のファイルの中身は変わらない。別の名前に直すと作成される

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `+File with a taken name keeps the file and the input (AC-8)`

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `keeps the input open with a message, then takes another name`

- [x] Rename ですでにあるファイルやフォルダの名前を入力しても同じように断られ、どちらの中身も変わらない。フォルダどうしでも中身は混ざらない

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `Rename onto a taken name keeps both files, and both folders (AC-8)`

> ✅ Automated — `packages/app/src/hooks/useFileTreeOps.test.ts` › `does not rename a file onto %s` / `does not rename a folder onto %s` / `does not create a folder over %s` / `refuses a name that an operation still under way is about to take`

- [x] 入力欄から離れると、その時点の名前で確定する。断られたときは、フォーカスが入力欄に戻る（ダイアログが開いていて戻せないときは閉じる）。確定した名前を確かめている途中でも、Esc で入力欄は閉じる（名前が空いていれば、確定したとおりに作られる）。断られた名前のまま離れるか Esc を押すと、何も作らずに閉じ、離れるために押したファイル（タップも含む）がそのまま開く。断られた後に開いた入力欄には、前の名前もメッセージも残らない

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `+File with a taken name keeps the file and the input (AC-8)` / `a name refused behind the command palette does not stay open (AC-8)` / `a tap that leaves a refused name opens the file it was on (AC-8)`

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `keeps a rename open over another file, and Esc gives up on it` / `closes when the visitor leaves it with the refused name, and their click still lands` / `puts the visitor back in the input when leaving it submitted a taken name` / `shows a second refusal that arrives after the visitor left` / `leaves the next input open when the release comes after it opened` / `submits a name on the press that leaves the input, not on its release` / `closes at once when a press outside the tree leaves the refused name` / `does not carry a refusal over to the input opened next` / `closes on Esc while the name is still being checked, and stays closed`

### AC-9: 自分の中への移動（[#4081](https://github.com/kompiro/karasu/issues/4081)）

- [x] Rename で、そのフォルダ自身の中になるパス（`src` に `src/x`）を入力すると、何も書かれず、入力欄が開いたまま `"src" cannot be moved into itself. Choose another name.` が出る。`src2` や `lib/src` のような、外への移動はこれまでどおりできる

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `Rename of a folder into itself is refused, and its open file follows a rename (AC-9 / AC-10)`

> ✅ Automated — `packages/app/src/hooks/useFileTreeOps.test.ts` › `does not rename %s to %s` / `still renames src to %s`

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `FileTree rename into the folder itself (AT-0005 AC-9)` › `keeps the input open with a message, then takes another name`

### AC-10: フォルダの開閉（[#4084](https://github.com/kompiro/karasu/issues/4084)）

- [x] 開いたフォルダは、ファイルの保存・作成・名前の変更・削除でツリーが読み直されても開いたままで、中の入力欄と入力途中の名前も残る。名前を変えたフォルダは新しい名前で開いたままになる

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `Rename of a folder into itself is refused, and its open file follows a rename (AC-9 / AC-10)`

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `when a file in them is saved` / `when a file is created, renamed or deleted in them` / `when one of them is renamed, under its new name` / `and forgets one that was deleted` / `and opens no file on a path that a $op is removing` / `keeps a name input open in them while a file is saved`

- [x] 読み直しの途中で閉じたフォルダは、閉じたままになる

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `leaves a folder closed that was closed while the tree was being read`

### AC-11: ストアの失敗（[#4091](https://github.com/kompiro/karasu/issues/4091)）

- [x] 作成・名前の変更・削除の途中でストアが失敗すると、何をできなかったかが画面上部のバナー（`⚠ Failed to create "<名前>": <原因>` など）に出る。入力欄は閉じる。作成と、名前の変更のコピーの途中での失敗では、その名前の作りかけを消すので、同じ名前でやり直せる（消すことにも失敗したときは残り、ツリーに出る）。コピーが終わったあとの失敗では、元のものと新しいものの両方が残る。削除に失敗すると、ファイルはツリーに残る（開いていたときはエディタが空になるので、選び直す）

> ✅ Automated — `packages/e2e/tests/at-0005-file-management-ui.spec.ts` › `a store that fails says so, and keeps the name free for a retry (AC-11)`

> ✅ Automated — `packages/app/src/components/FileTree.test.tsx` › `closes and reports it when the store fails at %s, and the next name still works` / `reports a failed rename and a failed delete, and keeps the file` / `shows what a failed operation left behind, as it takes the name`

> ✅ Automated — `packages/app/src/utils/file-tree-fs.test.ts` › `leaves %s, and nothing at %s, when the copy fails`

> ✅ Automated — `packages/app/src/hooks/useOpenFileTracking.test.ts` › `keeps the old folder when the last keys cannot be saved to the new one`

> ✅ Automated — `packages/app/src/hooks/useFileTreeOps.test.ts` › `leaves no entry behind, so the name is free for a retry`

## 検証方法

```bash
# ビルド
npm run build                # 成功

# 全テスト
npx vitest run               # 159テスト全通過

# 手動検証（ブラウザ）
# 1. アプリを開く
# 2. [+File] ボタンで新規 .krs ファイル作成 → エディタに表示される
# 3. [+Dir] ボタンで新規ディレクトリ作成 → ツリーに表示される
# 4. ファイル右クリック → Rename → 名前変更 → エディタのパスも更新される
# 5. ファイル右クリック → Delete → 確認後削除 → エディタがクリアされる
# 6. ディレクトリ右クリック → New File → サブディレクトリにファイル作成
# 7. ディレクトリ右クリック → New Folder → サブディレクトリ作成
# 8. Esc でインライン入力がキャンセルされる
```
