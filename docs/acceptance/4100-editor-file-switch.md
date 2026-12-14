---
type: product
---

# AT-4100: エディタが 1 つのファイルについて持つものは、別のファイルに入らない

- **日付**: 2026-12-14
- **関連 Issue**: [#4100](https://github.com/kompiro/karasu/issues/4100)、[#4101](https://github.com/kompiro/karasu/issues/4101)
- **関連 AT**: [AT-1053](./1053-ime-composition-stable.md)（変換中の入力）
- **対象**: `packages/app/src/components/EditorPane.tsx`

## 概要

ファイルを開くと、エディタの undo の履歴と変換中の文字列も、そのファイルのものになる。前のファイルの内容が、開いた
ファイルとして保存されることはない。打った文字も、打鍵の速さによらずそのまま保存される。

## 受け入れ条件

### AC-1: undo が効くのは、開いているファイルの中だけ

- [ ] AT-A: ファイルを開いた直後に undo しても内容は変わらず、保存される内容にも前のファイルのものが入らない

  > ✅ Automated — `packages/e2e/tests/at-4100-editor-file-switch.spec.ts` › `undo after opening a file reaches neither the last file's content nor its edits (AT-A, AT-B)`

- [ ] AT-B: 別のファイルを開いて戻ると、undo は自分が打った分を戻し、そこで止まる

  > ✅ Automated — `packages/e2e/tests/at-4100-editor-file-switch.spec.ts` › `undo after opening a file reaches neither the last file's content nor its edits (AT-A, AT-B)`

- [ ] AT-C: 名前を変えたファイルで undo しても内容は変わらない。空いた名前で作ったファイルにも、前の内容は戻らない

  > ✅ Automated — `packages/e2e/tests/at-4100-editor-file-switch.spec.ts` › `undo does not bring back the content a renamed or deleted file had (AT-C, AT-D)`

- [ ] AT-D: 消したファイルと同じ名前で作り直したファイルで undo しても、消したファイルの内容は戻らない

  > ✅ Automated — `packages/e2e/tests/at-4100-editor-file-switch.spec.ts` › `undo does not bring back the content a renamed or deleted file had (AT-C, AT-D)`

AT-C と AT-D には例外が 1 つある。同じ名前で開いたファイルの内容が、前のファイルを離れたときの内容とまったく同じとき
（中身を空にしてから消し、空のファイルを作り直したときなど）は、同じファイルと区別できず、undo で前の内容に戻る。

### AC-2: 変換中の文字列は、打ったファイルに残る

- [ ] AT-E: 次のファイルの読み込みを待つ間に変換を始め、変換中に次のファイルが開いても、次のファイルに前のファイルの内容は入らない

  > ✅ Automated — `packages/e2e/tests/at-4100-editor-file-switch.spec.ts` › `a composition open while the next file opens stays in the file it was typed in (AT-E, AT-F)` / `a composition stays in its file where Monaco types into a textarea (AT-E, AT-F)`

- [ ] AT-F: そのとき変換中だった文字列は、打っていたファイルに保存される。そのあと次のファイルに打った内容も保存される

  > ✅ Automated — `packages/e2e/tests/at-4100-editor-file-switch.spec.ts` › `a composition open while the next file opens stays in the file it was typed in (AT-E, AT-F)` / `a composition stays in its file where Monaco types into a textarea (AT-E, AT-F)` ／ `packages/app/src/components/EditorPane.test.tsx` › `hands a composition that another file cut short to the file it was typed in` / `ends a composition that the switch dropped without an event`

### AC-3: 速く打っても文字が落ちない

- [ ] AT-G: 打った内容は、変換の確定も含めて、次の打鍵が届く前にエディタへ渡す値に反映される

  > ✅ Automated — `packages/app/src/components/EditorPane.test.tsx` › `has applied an edit before the next key can come` ／ `has applied a composition by the time its microtask ends`

## 手動確認

N/A — 自動テストですべて覆っている
