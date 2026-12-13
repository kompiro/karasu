---
id: TPL-4058
title: "利用者が付けた名前へ書き込む操作は、先にその名前が空いているかを確かめ、黙って置き換えない"
status: active
date: 2026-12-13
applicable_to:
  - "利用者が入力した名前で、ファイル・フォルダ・プロジェクトなどを作る、または名前を変える操作"
  - "無ければ作り、あれば置き換える書き込み API（`writeFile`、再帰コピー、Map や storage への set）で「新規作成」を実装する箇所"
  - "名前の変更を「新しい場所へ書いて古い場所を消す」の組み合わせで実装する箇所"
known_consumers:
  - file-tree
discovered_from:
  - issue: "#4058"
  - root_cause_file: "packages/app/src/hooks/useFileTreeOps.ts"
related_to:
  - TPL-1530
  - TPL-1535
topic: app-ui
scope:
  packages:
    - app
---

# TPL-4058: 利用者が付けた名前へ書き込む操作は、先にその名前が空いているかを確かめ、黙って置き換えない

## 観点

`writeFile` のような書き込み API は、行き先が無ければ作り、あれば置き換える。保存にはこれで正しいが、「新規作成」と
「名前の変更」をこの API で書くと、行き先がすでにあるときに別のファイルを消す操作になる。例外も警告も出ず、呼んだ側には
成功に見える。

フォルダでは失敗の形が変わる。再帰コピーは既存のフォルダに中身を足すので、2 つのフォルダが混ざり、同じ名前のファイルだけが
置き換わる。そのあと元のフォルダを消すので、手で分け直すこともできない。

確かめるのは、書き込む直前の、実際に書く名前に対してである。拡張子を補う、空白を除くなど、入力から名前を作る処理があれば、
その後の名前で確かめる。

## 想定される失敗モード

- ファイルツリーの [+File] で `index` と入力すると、既存の `index.krs` が空になる（#4058）
- ファイルの名前を別のファイルの名前に変えると、そのファイルの中身が置き換わり、元の中身はどこにも残らない
- フォルダの名前を別のフォルダの名前に変えると中身が混ざり、同じ名前のファイルが置き換わる
- 入力した文字列（`index`）で確かめて、補った後の名前（`index.krs`）を確かめず、上のとおりになる
- 前の操作が書き込む前に次の名前を確かめ、どちらも空いていると判断して、後の書き込みが前の中身を置き換える
- 断ったことを伝えずに入力欄だけを閉じ、利用者は作られたと思う

## チェックリスト

利用者の付けた名前で作る・名前を変える操作を実装・修正するとき:

- [ ] 書き込みの前に、補正を済ませた名前で行き先の有無を確かめ、あれば何も書かずに断っているか
- [ ] 行き先がファイルの場合とフォルダの場合の両方を確かめているか。フォルダの名前の変更が、既存のフォルダと混ざらないか
- [ ] 確かめてから書くまでの間に、同じ画面の別の操作が同じ名前へ書けないか（確認と書き込みを 1 つの処理として順に行う）
- [ ] 断ったときに、どの名前がふさがっているかを伝え、入力した名前を直して続けられるか
- [ ] テストが戻り値やメッセージだけでなく、**行き先と元の両方の中身が変わっていないこと**を確かめているか

## 既知の対処パターン

- 操作の関数が、行き先があれば書き込む前に「断った名前」を返し、UI は入力欄を開いたままメッセージを出す（`useFileTreeOps` の `NameTaken`）。確認と書き込みは `SerialQueue` で 1 つの処理にまとめる
- 置き換えない作成を API に頼めるならそれを使う（VS Code の `WorkspaceEdit.createFile` の `overwrite: false`。`packages/vscode/src/preview-panel.ts`）。確かめてから書くまでのすき間も無くなる
- 名前がふさがっていても作成を続けてよい操作（プロジェクトの取り込みなど）では、番号を付けて空いた名前にする（`packages/app/src/utils/import-project-zip.ts` の `disambiguateName`）

## 派生元 spec

なし（retrospective TPL。#4058 の修正から抽出）。

## 関連テスト

- `packages/app/src/hooks/useFileTreeOps.test.ts`（`useFileTreeOps with a name that already exists (#4058)`: 作成と名前の変更を、行き先がファイルの場合とフォルダの場合で断り、両方の中身が変わらない）
- `packages/app/src/components/FileTree.test.tsx`（`FileTree inline input with a name that exists (AT-0005 AC-8)`: 入力欄が開いたままメッセージが出て、別の名前で続けられる）
- `packages/e2e/tests/at-0005-file-management-ui.spec.ts`（`+File with a taken name keeps the file and the input (AC-8)` / `Rename onto a taken name keeps both files, and both folders (AC-8)`: 実ブラウザの OPFS で中身が変わらない）
