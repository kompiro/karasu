# AT: エディットペインのタブ切替キーボードショートカット

- **日付**: 2026-05-20
- **関連 Issue**: [#1462](https://github.com/kompiro/karasu/issues/1462)、[#3978](https://github.com/kompiro/karasu/issues/3978)（Chat タブの撤去）
- **対象ファイル**: `packages/app/src/components/EditTabShortcuts.tsx`
- **関連**: キーボードショートカット基盤 [ADR-1411](../adr/1411-app-keyboard-shortcuts.md) / TPL-1419

## 受け入れ条件

`packages/app/src/components/EditTabShortcuts.test.tsx` および
`packages/app/src/keyboard/chord.test.ts` でカバーされる。

- [x] `Ctrl/Cmd+Shift+1` でエディットペインのタブが Editor に切替わる

  > ✅ Automated — `packages/app/src/components/EditTabShortcuts.test.tsx` › `mod+shift+1 selects the "editor" tab`

- [x] `Ctrl/Cmd+Shift+2` では何も選ばれない（Chat タブは #3978 で撤去し、`Ctrl/Cmd+Shift+2` は別のタブに割り当て直さない）

  > ✅ Automated — `packages/app/src/components/EditTabShortcuts.test.tsx` › `mod+shift+2 selects nothing now that the Chat tab is gone (#3978)`

- [x] エディットペインのタブは Editor と Settings の 2 つだけ

  > ✅ Automated — `packages/app/src/components/EditTabBar.test.tsx` › `offers only the Editor and Settings tabs (the Chat tab was removed in #3978)`

- [x] Settings に AI の節と API キーの入力欄が無い

  > ✅ Automated — `packages/app/src/components/SettingsPane.test.tsx` › `has no AI section and no API key field`

- [x] テキスト入力／エディタにフォーカスがあるときもショートカットが発火する（`whenTextInputFocused: "allow"` / TPL-1419）

  > ✅ Automated — `packages/app/src/components/EditTabShortcuts.test.tsx` › `fires the shortcuts even while a text input is focused (TPL-1419)`

- [x] コンポーネントのアンマウントでコマンドが登録解除される（TPL-1419）

  > ✅ Automated — `packages/app/src/components/EditTabShortcuts.test.tsx` › `stops resolving the shortcuts after the component unmounts (TPL-1419)`

- [x] `Ctrl/Cmd+Shift+<数字>` の chord が `event.code` から正規化され、`shift` で記号化されない（TPL-1419）

  > ✅ Automated — `packages/app/src/keyboard/chord.test.ts` › `normalizes a digit-row key via `code`, so shift does not yield a symbol`

## 手動確認チェックリスト

`examples/ja/getting-started/index.krs` を Preview UI（Project モード）で開いて確認する。

- [x] Settings タブを開き、テキスト入力（プロジェクト名の rename 欄）にフォーカスを置いた状態で `Ctrl/Cmd+Shift+1` を押すと、Editor タブに戻る

  > ✅ Automated — `packages/e2e/tests/at-1462-edit-tab-shortcuts.spec.ts` › `Ctrl/Cmd+Shift+1 returns to the Editor while a text input holds focus`

- [x] すでにアクティブなタブのショートカットを押しても何も起きない（無害な no-op）

  > ✅ Automated — `packages/e2e/tests/at-1462-edit-tab-shortcuts.spec.ts` › `Ctrl/Cmd+Shift+1 returns to the Editor while a text input holds focus`

- [x] エディットペインのタブは Editor と Settings だけで、`Ctrl/Cmd+Shift+2` を押してもタブは変わらない

  > ✅ Automated — `packages/e2e/tests/at-1462-edit-tab-shortcuts.spec.ts` › `the edit pane offers only Editor and Settings, and Ctrl/Cmd+Shift+2 does nothing`

- [x] コマンドパレット（`Ctrl/Cmd+Shift+P`）に `Show Editor` が表示され、選択すると Editor タブに切替わる。`Show Chat` は表示されない

  > ✅ Automated — `packages/e2e/tests/at-1462-edit-tab-shortcuts.spec.ts` › `the palette's Show Editor switches tabs, and it offers no Show Chat`

- [x] Settings タブに API キーの入力欄が無い

  > ✅ Automated — `packages/e2e/tests/at-1462-edit-tab-shortcuts.spec.ts` › `Settings has no API key field`

- [x] `EditTabBar` のタブを直接クリックする従来の操作も引き続き動作する

  > ✅ Automated — `packages/e2e/tests/at-1462-edit-tab-shortcuts.spec.ts` › `clicking the edit tabs still switches them`
