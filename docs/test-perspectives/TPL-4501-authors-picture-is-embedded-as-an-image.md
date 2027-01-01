---
id: TPL-4501
title: "作者が持ち込む絵は、図の要素に展開せず、画像として埋める"
status: active
date: 2027-01-01
applicable_to:
  - "作者のファイルや文字列を、図の SVG の一部にする変更"
  - "共有リンクや固定リンクの中身を、サーバーで描く変更"
known_consumers:
  - node-card
  - share-render
discovered_from:
  - issue: "#4501"
  - root_cause_file: "packages/core/src/renderer/corner-pictogram.ts"
related_to:
  - TPL-168
  - TPL-2993
  - TPL-2802
topic: renderer
scope:
  packages:
    - core
    - app
---

# TPL-4501: 作者が持ち込む絵は、図の要素に展開せず、画像として埋める

## 観点

図の SVG は、app の画面、書き出したファイル、共有リンクの 3 か所で文書として開かれる。作者の SVG を
要素として入れると、スクリプト、外への要求、`<style>` が、図を開いた人の側で動く。`<image>` の
データ URI なら、ブラウザが画像の決まりとして止める。

- **どの経路でも**、作者の SVG は `<image href="data:image/svg+xml,…">` の中にしか現れない。カードは、文書に 1 つだけ置いたその画像を `<use>` で指す
- **データ URI は**、復号して検査し、core が符号化し直したものだけを書く。受け取った文字列を属性に写さない
- **サーバーは**、作者の SVG を描かない。`<image>` は計算量を止めないので、数 KB の SVG で秒単位の時間を使わせられる

## 想定される失敗モード

- 色を変えたいという理由で SVG の中身を展開し、`onload` や `<foreignObject>` が app の origin で動く
- 「データ URI なら安全」と見て作者の文字列をそのまま属性に書き、引用符で属性を抜けられる
- `.svg` という名前だけで読み、SVG でないファイルの中身が図に写る
- 新しいラスタライズの入口（PNG、PDF、サムネイル）を足し、絵を省く処理を通し忘れる
- カードごと、または階層ごとに絵のデータを書き、同じファイルを使うカードの数だけ書き出しが膨らむ
- 絵をプロセス共有のレジストリに入れ、別のプロジェクトの同じパスの絵が出る（TPL-2802）

## チェックリスト

- [ ] 害のある SVG の一覧を描いて、作者の要素が図に 1 つも現れないか [guard: `packages/core/src/compile/svg-file-shape.test.ts`]
- [ ] 同じ一覧が、画面、全ビューの書き出し、全階層の表示、共有リンクのどれでも動かないことを、ブラウザで確かめているか [guard: `packages/e2e/tests/at-4501-svg-file-shape.spec.ts`]
- [ ] 一覧に足した SVG が、単独で開けば動くことも確かめているか。動かない SVG では何も守れない [guard: `packages/e2e/tests/at-4501-svg-file-shape.spec.ts`]
- [ ] サーバーで画像にする入口を足したとき、`withoutPictures` を通しているか

## 既知の対処パターン

- 絵が解決後のスタイルに入る場所を 1 つにする（`packages/core/src/shapes/url-shape.ts`）。書く場所も 1 つにする（`packages/core/src/renderer/corner-pictogram.ts`）
- 害のある SVG を 1 つのモジュールに置き、core のテストと E2E の両方で使う（`packages/core/src/testing/hostile-svgs.ts`）

## 関連テスト

- `packages/core/src/shapes/svg-picture.test.ts`: ルート要素、大きさ、データ URI の検査
- `packages/app/src/render/share-render.test.ts`: 共有リンクの PNG が絵を省くこと。ほかの入口は見ない

## 派生元

- [#4501](https://github.com/kompiro/karasu/issues/4501) の設計での脅威の確認。記法の仕様は [style.md § An SVG file of your own](../spec/style.md#an-svg-file-of-your-own-experimental)
