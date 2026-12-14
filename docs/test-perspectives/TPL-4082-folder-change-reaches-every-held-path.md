---
id: TPL-4082
title: "フォルダの名前の変更と削除は、その下のパスを持つ状態すべてに効かせ、区切りごとに比べる"
status: active
date: 2026-12-14
applicable_to:
  - "フォルダなどの親を動かす・消す操作と、その下のパスを画面の状態として持つ箇所（開いているファイル、図の入口、比較の相手、開いているフォルダの集合など）"
  - "変更の通知で受けたパスと、手元のパスを比べて反応を決める箇所"
  - "ストアの変更のたびに一覧を読み直し、画面の状態を読み直した結果で置き換える箇所"
known_consumers:
  - file-tree
  - open-file-tracking
discovered_from:
  - issue: "#4082"
  - issue: "#4084"
  - root_cause_file: "packages/app/src/ProjectModeApp.tsx"
  - root_cause_file: "packages/app/src/components/FileTree.tsx"
related_to:
  - TPL-1535
  - TPL-4058
topic: app-ui
scope:
  packages:
    - app
---

# TPL-4082: フォルダの名前の変更と削除は、その下のパスを持つ状態すべてに効かせ、区切りごとに比べる

## 観点

ファイルの操作では、通知のパスと手元のパスが等しいかを見れば足りる。フォルダの操作では、通知に出るのはフォルダのパス
だけで、その下のファイルもすべて動くか消える。等しいかだけを見る箇所は、フォルダの操作を自分に関係ないものとして
見逃し、無くなったパスを持ち続ける。

持ち続けたパスが書き込み先（開いているファイル）なら、次の自動保存が元のフォルダとファイルを作り直す。読み取り先
（図の入口、比較の相手）なら、図や比較が空になる。どちらも例外は出ない。

文字列の前方一致で広げると、今度は名前の前半が同じ別のフォルダ（`src` に対する `src2`）まで巻き込む。比べるのは
`/` の区切りごとにする。

一覧の読み直しも、同じ種類の取りこぼしを起こす。読み直した結果で画面の状態を置き換えると、ストアに無い状態（開いて
いるフォルダ、入力途中の名前）が消える。

## 想定される失敗モード

- 開いている `src/a.krs` のフォルダを `lib` に変えて入力すると、`src/a.krs` が戻り、同じファイルが 2 つになる（#4082）
- フォルダを削除したあとに入力すると、消したはずのファイルが戻る（#4082）
- スタイルを開いているあいだに図の入口のフォルダの名前を変えると、図が空になる
- `src` を削除すると、`src2/a.krs` を開いているエディタまで空になる
- ファイルを保存するたびに、開いたフォルダがすべて閉じる（#4084）
- フォルダのコピーに時間がかかり、終わったときには、始めたときと別のファイルが開いている

## チェックリスト

パスを持つ状態か、パスを動かす・消す操作を足す・直すとき:

- [ ] その状態は、自分のパスだけでなく、上のどのフォルダが動いた・消えたときも付いていくか（開いているもの以外の状態も含む）
- [ ] パスの比較は区切りごとか。`src` の操作が `src2/a.krs` と `src.krs` に効かないことをテストで確かめたか
- [ ] 元のパスが無くなってから状態が移るまでの間に、元のパスへ書く処理が入らないか（通知は、読み直しなどの待ちより先に行う）
- [ ] 一覧を読み直すとき、ストアに無い画面の状態を引き継いでいるか。読み直しの途中で変わった状態を、古い結果で戻さないか
- [ ] テストが状態の値だけでなく、**そのあとの入力や保存が元のパスを作り直さないこと**を確かめているか

## 既知の対処パターン

- 比較と付け替えは `packages/app/src/utils/path-scope.ts` の `isAtOrBelow` / `pathAfterMove` を使い、その場で `startsWith` を書かない
- ファイルツリーの操作に付いていく状態は、`useOpenFileTracking` と reducer の `FILE_OR_FOLDER_MOVED` / `FILE_OR_FOLDER_DELETED` に集める。パスを持つ状態を足すときは、ここにも足す
- 開いているフォルダは、ツリーのデータとは別に集合で持ち、読み直しは集合を渡して行う（`loadTree`）。最後に始めた読み直しだけを画面に反映する（`FileTree`）

## 派生元 spec

なし（retrospective TPL。#4082 と #4084 の修正から抽出）。

## 関連テスト

- `packages/app/src/hooks/useOpenFileTracking.test.ts`（名前の変更と削除で、開いているファイル・図の入口・比較の相手が付いていく。`src2/a.krs` には効かない）
- `packages/app/src/utils/path-scope.test.ts`（区切りごとの比較と付け替え）
- `packages/app/src/hooks/useFileTreeOps.test.ts`（`useFileTreeOps order of the callback and the reload`: 通知が読み直しより先）
- `packages/app/src/components/FileTree.test.tsx`（`FileTree keeps its folders open (AT-0005 AC-10)`: 保存・作成・名前の変更・削除のあともフォルダが開いたまま）
- `packages/e2e/tests/at-0005-file-management-ui.spec.ts`（`Rename of a folder into itself is refused, and its open file follows a rename (AC-9 / AC-10)`: 実ブラウザの OPFS で、名前を変えたあとの編集が元のフォルダを作り直さない）
