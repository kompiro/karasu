---
type: product
---

# AT: 別のタブで変わったファイルを、上書きせずに読み直すか聞く（#4075）

- **日付**: 2026-12-30
- **関連 Issue**: [#4075](https://github.com/kompiro/karasu/issues/4075)
- **関連 ADR**: [ADR-1148](../adr/1148-observable-fs-provider.md)、[ADR-1150](../adr/1150-editor-external-refresh.md)、[ADR-4075](../adr/4075-ask-about-file-changed-in-another-tab.md)
- **Related TPLs**: [TPL-1535](../test-perspectives/TPL-1535-edit-and-watch-same-store.md)
- **対象ファイル**: `packages/app/src/fs/`（`observable-provider.ts`・`editor-store.ts`）、`packages/app/src/hooks/`（`useEditorDocument.ts`・`usePersistEdit.ts`・`useEditorExternalRefresh.ts`・`useOutsideChange.ts`・`useOpenFileTracking.ts`・`useEdgeDirectionWriter.ts`・`useSettleBeforeMove.ts`・`useActionError.ts`）、`packages/app/src/components/`（`OutsideChangeDialog.tsx`・`EditorPane.tsx`・`use-buffer-value.ts`・`replace-changed-range.ts`）

> app を 2 つのタブで開いて同じファイルを編集すると、片方の編集が何の知らせもなく消えた。

## 前提

2 つのタブで、同じプロジェクトの `index.krs` を開いている。「ここ」は手前のタブ、「外」はもう一方のタブを指す。

## 受け入れ条件

### AC-1: 未保存の編集が無ければ、聞かずに読み直す

- [x] AT-A: 外で編集してからここに戻ると、聞かれずに新しい内容がエディタに出る。続けて打つと、両方の編集がファイルに残る。カーソルは、読み直しても元の場所にある

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `the other tab's edit is there on coming back, and typing on keeps both (AT-A)`、`the cursor stays where it was when the other tab's edit is loaded (AT-A)`、`the cursor stays also when the new line ends in another way (AT-A)` ／ `packages/app/src/hooks/useOutsideChange.test.ts` › `is loaded without a question when the window gets the focus`

- [x] AT-H: このタブだけで打ち続けても、図から辺の向きを選んでも、一度も聞かれない

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `types on while the saves take their time, and gets the focus in between` ／ `picks a direction in the open style file, and types after it`

- [x] AT-N: 変換を取り消すなどして、保存しようとした内容が元のままなら、聞かれずに読み直す

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `is loaded without a question when what was typed is taken back`

- [x] AT-I: 日本語などの変換中は読み直さず、変換中の文字が消えない

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `is not loaded while text is being composed`

### AC-2: 未保存の編集と食い違えば、差分を見せて聞く

- [x] AT-B: 外で編集した後、戻った直後の確認が終わる前に打つと、ダイアログが出る。「✎ Overwrite with mine」ではここの内容、「↻ Load the other」では外の内容が、ファイルとエディタの両方に残る。閉じるとフォーカスがエディタに戻り、続けて打てる

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `an edit that meets the other tab's asks, and "${name}" decides (AT-B)` ／ `packages/app/src/hooks/useOutsideChange.test.ts` › `is asked about when an edit comes first, and %s ends up on the disk and in the editor`

- [x] AT-C: 「↻ Load the other」の後に 1 回 Undo すると、ここで打った内容に戻る

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `one undo after loading the other brings back what was typed here (AT-C)`

- [x] AT-D: ダイアログの左にここの内容、右に外での変更が出る。字下げだけの違いも変更として出て、変わっていない行は畳まれている

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `the dialog shows both contents, and a change of indentation only (AT-D)`

- [x] AT-E: 文字、Enter、Space、Esc、Backspace では答えが決まらず、差分の中を押した後でも同じである。Tab で 2 つのボタンへ進み、そこで押した Enter だけが答えになる

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `no key answers, also from inside the difference (AT-E)`

- [x] AT-F: ダイアログを出している間に外でもう一度編集すると、どちらのボタンも答えにならず、新しい差分で聞き直される。ダブルクリックの 2 回目も答えにならない

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `"${name}" asks again when the other tab went on (AT-F)` ／ `packages/app/src/hooks/useOutsideChange.test.ts` › `is new: it is shown, and asked about again`

- [x] AT-G: 読み書きに失敗してもダイアログが残り、「⧉ Copy mine」でここの内容の全文がクリップボードに入る

  > ✅ Automated — `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts` › `a failed write keeps the dialog, and what was typed can be copied (AT-G)` ／ `packages/app/src/hooks/useOutsideChange.test.ts` › `cannot be used: %s stays a question when %s fails`

- [x] AT-J: 答えるまでは、タブを閉じようとするとブラウザの確認が出る

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `holds the tab open until the answer`

### AC-3: 打った直後に別の操作をしても、選んだ内容が残る

- [x] AT-K: 打った直後に別のファイルを開くと、元のファイルについて聞かれ、開いたファイルには影響しない。削除すると、聞かれずに消える

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `another file is opened, %s is kept` ／ `the file is deleted: nothing is asked`

- [x] AT-L: 打った直後に名前を変えると、答えを待ってから、選んだ内容が新しい名前のファイルに移る。名前を変えた後に外で変わったファイルにも気づく

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `the file is renamed, %s is kept` ／ `is noticed under the new name after a rename`

- [x] AT-M: 打った直後に図から辺の向きを選ぶと、答えを待つ。外の内容を選んだときは、向きの指定もやめる

  > ✅ Automated — `packages/app/src/hooks/useOutsideChange.test.ts` › `a direction is picked, %s is kept` ／ `gives up a direction for a style file that is there, with the edit`

## 手動確認

N/A — 自動テストですべて覆っている

## 対象外

- 開いていないファイル（ファイルツリー、`@import` 先）の追従は [#4478](https://github.com/kompiro/karasu/issues/4478) で扱う
- 別のタブでの削除と名前の変更。開いたままのタブで次に打つと、元の名前で作り直される
