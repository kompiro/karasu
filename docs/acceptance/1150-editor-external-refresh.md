---
type: product
---

# AT-1150: Editor buffer refresh on external file writes

- **日付**: 2026-05-07
- **関連 Issue**: [#1150](https://github.com/kompiro/karasu/issues/1150)（親 [#1076](https://github.com/kompiro/karasu/issues/1076) / [#1098](https://github.com/kompiro/karasu/issues/1098) / [#1144](https://github.com/kompiro/karasu/issues/1144)）
- **対象ファイル**:
  - `packages/app/src/hooks/useEditorExternalRefresh.ts`、`packages/app/src/hooks/useEditorExternalRefresh.test.ts`
  - `packages/app/src/hooks/useEditorDocument.ts`
  - `packages/app/src/state/app-reducer.ts`
  - `packages/app/src/fs/observable-provider.ts`
- **関連 Design Doc**: [`docs/adr/1150-editor-external-refresh.md`](../adr/1150-editor-external-refresh.md)
- **関連 ADR**: [ADR-1076](../adr/1076-gui-driven-style-editing.md)（cascade-tail-wins）、[ADR-1144](../adr/1144-krs-style-open-affordance.md)（`.krs.style` 直接編集の append target）
- **依存実装**: [#1151](https://github.com/kompiro/karasu/pull/1151)（`ObservableFileSystemProvider`）

## 受け入れ条件

- [x] AT-A: 開いている `.krs.style` への外部書き込み（GUI direction append など）が、Monaco buffer に即座に反映される（`UPDATE_FILE_CONTENT` を dispatch）
  > ✅ Automated — `packages/app/src/hooks/useEditorExternalRefresh.test.ts` › `useEditorExternalRefresh › dispatches UPDATE_FILE_CONTENT when an external write changes the open file`

- [x] AT-B: refresh 後に `onRefresh` callback（= `recompile`）が呼ばれ、Preview が新しい disk 内容に追従する
  > ✅ Automated — `useEditorExternalRefresh.test.ts › calls onRefresh after dispatch (recompile hook)`

- [x] AT-C: エディタ自身の onChange による `fs.writeFile` echo は `state.fileContent === disk` の差分検出で skip され、`UPDATE_FILE_CONTENT` が再 dispatch されない
  > ✅ Automated — `useEditorExternalRefresh.test.ts › suppresses echo writes when disk content matches state.fileContent`

- [x] AT-D: 開いていない別ファイルへの書き込みは editor を refresh しない
  > ✅ Automated — `useEditorExternalRefresh.test.ts › ignores writes to other files`

- [x] AT-E: `currentFilePath` 切替時に古い subscription が dispose され、旧ファイルへの書き込みは新 subscription を発火させない
  > ✅ Automated — `useEditorExternalRefresh.test.ts › disposes the previous subscription when currentFilePath changes`

- [x] AT-F: `currentFilePath` が `null` のとき hook は no-op で例外を出さない
  > ✅ Automated — `useEditorExternalRefresh.test.ts › does nothing when currentFilePath is null`

- [x] AT-G: 開いているファイルが delete されたとき hook は dispatch せず、stale read を行わない（delete event は無視）
  > ✅ Automated — `useEditorExternalRefresh.test.ts › does not throw on a delete event for the open file`

- [x] AT-H: `.krs.style` を開いた状態で Preview の edge を右クリックして方向を選ぶと、エディタの表示が選んだ方向の rule に変わる
  > ✅ Automated — `packages/e2e/tests/at-1150-editor-external-refresh.spec.ts` › `directions picked in the diagram reach the open style file, also one the editor wrote before (AT-H, AT-I)`

- [x] AT-I: 外から書かれた内容が、エディタが少し前に書いた内容と同じでも反映される（エディタで `down` と書き、図で `up`、`down` の順に選ぶと、エディタは `down` になる）。次の打鍵は、選んだ方向を取り消さない（[#4059](https://github.com/kompiro/karasu/issues/4059)）
  > ✅ Automated — `packages/e2e/tests/at-1150-editor-external-refresh.spec.ts` › `directions picked in the diagram reach the open style file, also one the editor wrote before (AT-H, AT-I)`
  > ✅ Automated — `packages/app/src/hooks/useEditorDocument.test.ts` › `shows an outside write of content the editor wrote a moment ago`

- [x] AT-J: 打鍵の途中の保存が後から届いても、エディタは古い内容に戻らない。外からの書き込みを読んでいるあいだの打鍵も消えない（[#1535](https://github.com/kompiro/karasu/issues/1535)、[#4059](https://github.com/kompiro/karasu/issues/4059)）
  > ✅ Automated — `packages/app/src/hooks/useEditorDocument.test.ts` › `never goes back to an older keystroke while its saves commit` / `keeps a keystroke that comes while an outside write is being read`

- [x] AT-K: 保存が失敗しても、打った文字はエディタに残り、次の打鍵で保存される。別のファイルを開いている途中に前のファイルへの書き込みや打鍵が届いても、新しく開いたファイルの内容は変わらない。新しく開いたファイルへの外からの書き込みは、開いている途中のものも、前のファイルの保存が失敗したときも、前のファイルへの書き込みと同じ内容でも、反映される
  > ✅ Automated — `packages/app/src/hooks/useEditorDocument.test.ts` › `keeps what was typed when its save fails` / `while the next file opens › does not show an outside write to the file that was open` / `while the next file opens › saves a last keystroke to the file it was typed in, and shows the next one` / `while the next file opens › shows an outside write to the next file while the last one's save fails` / `while the next file opens › shows an outside write that repeats one to the last file`
  > ✅ Automated — `packages/app/src/hooks/useFileSelection.test.ts` › `shows an outside write asked for while the file is being read`
  > ✅ Automated — `packages/app/src/state/app-reducer.test.ts` › `UPDATE_FILE_CONTENT (#4057) › leaves the open file alone when the content is for another one`

## 補足

- **echo loop 回避の根拠**: エディタの auto-save (`handleEditorChange`) が `dispatch(UPDATE_FILE_CONTENT)` → `fs.writeFile` の順で実行されるため、watch event が届く時点で `state.fileContent` は既に最新 = disk と一致 → 差分検出で skip される。打鍵が続いているときは、読み取りが先に頼んだ保存を待つこと（#4057）と、読み取りの途中に編集があれば捨てること（#4059）で、この一致が保たれる。詳細は Design Doc 「Conflict guard の取り扱い」節
- **同じタブの中の書き込みでは聞かない**: GUI append と editor 入力のレースは ADR-1076 の cascade-tail-wins で意味付けられているため、最後に disk に書かれた内容を buffer に反映する。タブの外での変更は通知が来ないので、保存の直前とフォーカスが戻ったときに内容を比べ、未保存の編集があれば聞く（[AT-4075](4075-file-changed-in-another-tab.md)、[#4075](https://github.com/kompiro/karasu/issues/4075)）
- **delete event の扱い**: 開いているファイルが消された場合の UX（"file disappeared" メッセージなど）は現状未整備。本 hook は delete event を無視するに留め、改善が必要なら別 issue 化
