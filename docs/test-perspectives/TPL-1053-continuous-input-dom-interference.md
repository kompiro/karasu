---
id: TPL-1053
title: "ユーザーの連続操作中は DOM / state を破壊する別系統の処理を抑止する"
status: active
date: 2026-05-10
applicable_to:
  - "ユーザーの連続入力（IME composition / drag / touch / 長押し）を扱う UI コンポーネント"
  - "controlled component の値や DOM を、操作の境界を跨いで頻繁に書き換える処理"
known_consumers:
  - editor-pane
  - app-shell
discovered_from:
  - issue: "#1053"
  - root_cause_file: "packages/app/src/components/EditorPane.tsx:isComposingRef"
  - root_cause_file: "packages/app/src/hooks/useEditorDocument.ts:handleEditorChange"
related_to:
  - TPL-4100
topic: app-ui
scope:
  packages:
    - app
---

# TPL-1053: ユーザーの連続操作中は DOM / state を破壊する別系統の処理を抑止する

## 観点

ユーザーの操作には「単発（クリック・キー押下）」と「連続（IME composition、ドラッグ、タッチ、長押し）」の 2 種類がある。連続操作の **開始（compositionstart / pointerdown / touchstart）から終了（compositionend / pointerup / touchend）までの区間** は、ブラウザや OS が内部状態を保持している。この区間中に、別系統の処理（再描画・状態同期・controlled component の値更新など）が DOM を書き換えると、内部状態が壊れる。

#1053 では、エディタの値を毎キーストロークで親に伝搬し、parser → renderer パイプラインを起動して controlled `value` prop を更新していたため、IME composition 中の中間値で値が書き戻され、Google JP IME（Blink）で文字が落ちる / 重複する現象が起きた。

## 想定される失敗モード

- 日本語 / 中国語 / 韓国語など IME を使う環境でだけ、文字が落ちる・重複する・確定前の文字列が消える
- ドラッグ中にコンポーネントが再 mount されてポインタトラッキングが切れる
- アクセシビリティツール経由の入力で composition 状態が壊れる
- IME を使わない打鍵でも起きる: 親の state を経由した値が 1 打鍵ぶん遅れて戻り、その間に打った文字を消す。描画が打鍵に
  追いつかないとき（遅いマシン、速い打鍵）だけ起きるので、手元では気づきにくい
- 開発者の手元（英語キーボード・マウス）では再現せず、ユーザー報告でしか分からない

## チェックリスト

新機能の実装/修正時に、以下を確認する:

- [ ] ユーザーの連続操作（compositionstart→compositionend / pointerdown→pointerup / touchstart→touchend）が発生しうる UI かどうかが識別されているか [judgment]
- [ ] 連続操作の最中に DOM を操作する別系統の処理（再描画 / state 同期 / controlled value の書き戻し / debounce ベースの side effect）の有無が把握されているか [judgment]
- [ ] 走る場合、操作の境界を尊重するガードが入っているか（compositionEnd まで buffer する / `isComposingRef` でガードする / debounce のタイミングを境界後にずらす）
- [ ] IME（少なくとも日本語 IME on Blink）/ モバイルタッチ / スクリーンリーダーなど、開発環境で再現しにくい入力経路で動作確認されているか [judgment]

## 既知の対処パターン

- `isComposingRef` のような `useRef<boolean>` フラグを `onDidCompositionStart` / `onDidCompositionEnd` で立て下ろし、composition 中は `pendingRef` に値を貯めて compositionEnd で flush する（`packages/app/src/components/EditorPane.tsx` の現在の実装）
- 打鍵ごとの値は次の打鍵の前に描画まで終える（`EditorPane` の `renderChange` が `flushSync` を使う）。
  `@monaco-editor/react` は、渡された `value` がエディタの内容と違えばエディタを書き換える
- controlled component の prop を不要に頻繁に更新しない（必要なときだけ親 state を同期する）
- debounce / throttle を入れる場合、connection 単位（composition 開始〜終了）でリセットする

## 関連テスト

- `packages/app/src/components/EditorPane.test.tsx`（`EditorPane IME composition gating` / `EditorPane keeps the value in step with the keys`）
- `packages/app/src/components/PasteCompareDialog.test.tsx` — `controlled value during a simulated IME composition cycle is not rewritten`：compositionstart→compositionend の間に controlled な textarea の値が書き戻されないことを固定する（将来 composition 中に正規化や検証を足す退行を検出する）
- `packages/app/src/components/ProjectSelector.test.tsx` — `controlled rename input during a simulated IME composition cycle is not rewritten`：rename の入力でも同じく composition の最中に値が書き換えられないことを固定する
