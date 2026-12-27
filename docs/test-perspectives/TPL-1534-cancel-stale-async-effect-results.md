---
id: TPL-1534
title: "非同期 effect は入力変化・unmount で in-flight 結果を破棄してから publish する"
status: active
date: 2026-06-13
applicable_to:
  - "useEffect の中で await した結果を setState / dispatch する hook（debounce 付きコンパイル、fetch、ファイル read など）"
  - "依存配列が頻繁に変わる入力（entryPath / viewPath / 選択中アイテム）で再実行される非同期 effect"
known_consumers:
  - view-compile-hooks
discovered_from:
  - issue: "#1534"
  - issue: "#1540"
  - issue: "#4289"
  - root_cause_file: "packages/app/src/hooks/useDebouncedCompile.ts"
related_to:
  - TPL-1032
  - TPL-1535
topic: app-ui
scope:
  packages:
    - app
---

# TPL-1534: 非同期 effect は入力変化・unmount で in-flight 結果を破棄してから publish する

## 観点

`useEffect` 内で `await` した結果を `setState` する hook は、await 中に依存が変わる（別のファイル/ビューに切り替わる、unmount する）と、**古い実行の遅延結果が新しい実行の state を上書き**しうる。とくに **diff モードや重いコンパイルは遅い**ため、後発の高速な実行が先に publish した後で先発の遅い結果が後着し、画面が前のファイル/ビューに化ける。

`clearTimeout` で debounce タイマーを止めても、**すでに発火して await 中の処理は止まらない**。await の後・setState の前に「この実行はまだ最新か」を確認する必要がある。#1534 では `useSystemView` / `useDeployView` / `useOrgView` がいずれも cancel チェックを持たず、高速なファイル/ビュー切替で stale 結果を表示しうる状態だった（#1540 で共有 `useDebouncedCompile` に集約して修正）。

### 残した結果を読む側も、どの入力の結果かを確かめる（#4289）

古い結果を捨てても、新しい結果が届くまでは前の入力の結果が state に残る（図が消えないように残している）。そのあいだに
新しい入力についての判断をすると、前の入力の値で判断する。#4289 では、開くファイルを切り替えた直後に、前のファイルの
「organization だけ」というフラグを読んで Org タブへ移り、`system` のあるファイルが空のタブで開いた。前の値を表示に使うのは
よいが、**一度だけ起きる操作（タブの切り替え、drill の解決、一覧を開くかの決定）は、結果がどの入力から来たかを
結果と一緒に持ち、今の入力と同じになるまで待つ**。名前（パス）だけでは足りない。同じパスで中身が変わる（消して作り直す、
外で書き換える）ので、何回目に開いたものかも持つ。

## 想定される失敗モード

- ファイル/ビューを素早く切り替えると、一瞬前のファイル/ビューの内容が表示される（後着した stale 結果）
- diff モード（`Promise.all` で base + diff）が plain compile より遅く、その後着で平常表示が崩れる
- 切り替えた直後に、前のファイルの結果を見て、新しいファイルのタブや選択を決める（#4289）
- unmount 後に setState され、React の警告や（古い React では）リークになる
- ハッピーパス（単一コンパイル）のテストは緑。並行・高速切替でしか出ない

## チェックリスト

非同期 effect を実装・修正するとき:

- [ ] effect の cleanup で `let cancelled = false` を `true` にし、**await の直後・各 setState の前に `if (cancelled) return`** しているか（成功経路と catch 経路の両方）
- [ ] `clearTimeout` だけで満足していないか（タイマーは止まるが発火済みの非同期処理は止まらない）
- [ ] 「遅い先発実行 → 速い後発実行 → 先発が後着」で **後発が勝つ** ことを検証する negative test があるか（deferred promise を逆順に resolve する等）
- [ ] publish 経路は 1 箇所に集約されているか（TPL-1032）。集約先に cancel チェックを置けば全消費者が守られる
- [ ] 結果を読んで一度だけの操作をする effect は、結果が今の入力から来たことを確かめてから動くか。前の入力の結果が残っているあいだに動かないことを、切り替えの途中の state も見るテストで検証しているか

## 既知の対処パターン

- effect スコープに `let cancelled = false;` を置き、`return () => { cancelled = true; ... }`。await 後に `if (cancelled) return;`（`useDebouncedCompile` の実装）
- AbortController が使える I/O（fetch 等）は signal も渡して**実処理自体も中断**する。CPU バウンドな compile は中断できないので、最低限「結果を捨てる」cancel チェックで stale publish を防ぐ
- 結果と一緒に、それを作った入力の名前を publish する（`useSystemView` / `useOrgView` の `compiledEntryPath`、開いた回を表す `useSystemView` の `compiledOpening`）。compile が例外で終わると前の値が残るので、「落ち着いた入力」（`settledEntryPath`）とは別に持つ
- debounce + 非同期 + publish を**共有 hook に集約**し、cancel・fingerprint dedup・keep-stale をまとめて一箇所で正す（#1540）

## 派生元 spec

なし（retrospective TPL — #1534 / #1540 から抽出）。

## 関連テスト

- `packages/app/src/hooks/useAppViews.test.tsx`（`switches on each opening of a file with only the %s view`: 表示したタブをすべて記録し、`system` のあるファイルを開く途中で前のファイルのタブへ移らないことを確かめる）
- `packages/app/src/hooks/useSystemView.test.tsx`（`keeps naming the entry its model came from when the next one cannot compile`）
- `packages/app/src/components/first-run/FirstRunExperience.test.tsx`（`drops an Understand the visitor chose the editor over while reading (TPL-1534)`: 照合の読み取りのあいだに別の選択をしたらガイドを始めない）
- `packages/app/src/hooks/useDebouncedCompile.test.tsx`（dep 変化で in-flight 結果を破棄 / error→recovery で再 publish）
- `packages/app/src/hooks/useDeployView.test.tsx`（error→同一内容 recovery で diagnostics が解除される — #1540）
- `packages/app/src/hooks/useFileSelection.test.ts`（`lets the latest selection win when reads resolve out of order`: 遅い先発 read が後着しても後発の選択が勝つ negative test。cancel フラグではなくシーケンストークン方式）
