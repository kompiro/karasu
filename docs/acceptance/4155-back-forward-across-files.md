---
type: product
---

# AT: 別のファイルの entry へ Back / Forward すると、その entry のビューが開き、Forward の履歴が残る（#4155）

- **日付**: 2026-12-20
- **関連 Issue**: [#4155](https://github.com/kompiro/karasu/issues/4155) / [#4145](https://github.com/kompiro/karasu/issues/4145)（開いているファイルの index を待つ移動）
- **Related TPLs**: [TPL-1842](../test-perspectives/TPL-1842-restore-state-survive-later-reset.md)
- **対象ファイル**: `packages/app/src/hooks/useHistoryNavigation.ts`（`popstate` の handler、`pendingMoveRef` を解決する effect、effect ③）

> Project mode で、`index.krs` で service に drill し、`other.krs` を開いてから Back すると、`index.krs` が system view の root で開き、その root が新しい entry として push されて Forward で `other.krs` に戻れなかった。別のファイルの `SELECT_FILE` が view を reset するので、entry のタブ・highlight・drill をそのファイルが開いて index が揃うまで待たせ、待つあいだは entry に何も書かない。

## 受け入れ条件

### AC-1: Back / Forward で別のファイルの entry が名指すビューが開き、entry は増えない

- [x] AT-A: 実アプリで `index.krs` の service に drill し、`other.krs` を開いて Back すると、`index.krs` の drill 先が開き、hash がその entry を指す。続けて Forward すると `other.krs` に戻り、もう一度 Back すると drill 先に戻る

  > ✅ Automated — `packages/e2e/tests/at-4155-back-forward-across-files.spec.ts` › `Back and Forward across files open the view each entry names, and add no entry`

- [x] AT-B: 実 reducer で、system の drill・org の drill・root の highlight・deploy の highlight の entry へ別のファイルから戻ると、ファイルが入って index が揃ってからタブ・drill・highlight が当たり、`pushState` が 0 回で、次の訪問者の操作は push される。index がファイルと同じ render で埋まる場合と、遅れる場合の両方。待つあいだは、開いたままのファイルの compile があっても待ち続け、entry に何も書かない

  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `%s opens the entry once the file and its index are in, and adds no entry`
  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `writes nothing over the entry while the file's index compiles`

### AC-2: 待っているあいだに訪問者が動いたとき・ファイルが開かないときは、移動を捨てる

- [x] AT-C: entry のファイルが読めないときは、開いているファイルのまま、entry をそのファイルの状態で置き換え、push しない

  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `stays on the open file when the entry's file does not open`

- [x] AT-D: entry のファイルが入る前に訪問者が別のファイルを開いたとき、入った後に元のファイルへ戻ったとき、drill と同じ commit で別のファイルを開いたときは、entry のビューを当てず、そのファイルを push し、その後の操作も push される

  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `does not apply the entry to a file the visitor opens before it lands`
  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `ends the move when the visitor goes back to the file they left`
  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `pushes a file the visitor opens in the commit the drill lands in`

- [x] AT-E: drill と同じ commit で別の dispatch（ビューの自動切り替え）が path を上書きしても、移動はその commit で終わり、次の操作は push される

  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › `Back or Forward to an entry in another file (#4155)` › `ends the move when a later dispatch of its commit takes the drill`

## 手動確認

N/A — 自動テストですべて覆っている
