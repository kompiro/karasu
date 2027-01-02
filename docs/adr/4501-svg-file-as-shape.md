---
id: ADR-4501
title: プロジェクトの SVG ファイルを、画像としてノードの shape に使えるようにする
status: accepted
date: 2027-01-02
topic: styling
authors: [kompiro]
related_to:
  - ADR-1314
  - ADR-1783
  - ADR-2802
  - ADR-2803
  - ADR-4257
  - ADR-9005
scope:
  packages: [core, app, cli, lsp, vscode]
  concerns: [security]
assumptions:
  - "symbol: packages/core/src/style/url-argument.ts :: classifyUrlArgument"
  - "symbol: packages/core/src/fs/shape-files.ts :: withShapePictures"
  - "symbol: packages/core/src/shapes/svg-picture.ts :: pictureOfDataUri"
  - "grep: packages/core/src/types/warnings.ts :: style-shape-file-unusable"
  - "file: packages/e2e/tests/at-4501-svg-file-shape.spec.ts"
  - "file: docs/test-perspectives/TPL-4501-authors-picture-is-embedded-as-an-image.md"
---

# ADR-4501: プロジェクトの SVG ファイルを、画像としてノードの shape に使えるようにする

- **日付**: 2027-01-02
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4501](https://github.com/kompiro/karasu/issues/4501)
  - 実装: [#4544](https://github.com/kompiro/karasu/pull/4544)（`karasu serve` と VS Code がファイルを渡す）、[#4561](https://github.com/kompiro/karasu/pull/4561)（core、CLI、app、共有）
  - [ADR-9005](9005-svg-icon-file-import.md): ファイルを読むのはホストで、core は渡された文字列だけを扱う。この ADR も従う
  - [ADR-2802](2802-builtin-icon-registration.md): アイコンの名前は、どのホストでも同じものを指す。作者の SVG はレジストリに入れない
  - [ADR-2803](2803-slotted-icon-card-text.md): テキストスロット。ファイルの SVG では読まない
  - [ADR-1314](1314-krs-spec-v1-freeze.md): 言語は後方互換の追加に限る。下の「ADR-1314 の例外」
  - [ADR-4257](4257-core-stays-typescript-after-rust-spike.md): core は TypeScript のまま。変わらない
  - [ADR-1783](1783-karasu-nest-hosted-preview.md): nest のギャラリーはシートを受け取らないので、対象にならない
  - AT: [4501](../acceptance/4501-svg-file-as-shape.md)、TPL: [TPL-4501](../test-perspectives/TPL-4501-authors-picture-is-embedded-as-an-image.md)、仕様: [style.md](../spec/style.md)

## 背景

`.krs` を書く人は、自分のアイコンをノードに使えなかった。`shape: url("...")` が受け取るのは登録済みアイコンの名前だけで、
足せるのは core を組み込んでコードを書くホストだけだった。

SVG はスクリプトや外部への要求を持てる。作者の SVG を、組み込みアイコンと同じように図の要素として展開したときと、
`<image>` のデータ URI にしたときを、悪意のある SVG 10 種類で比べた（Chromium と Firefox。WebKit は確かめていない）。

| 面                                               | 展開                                   | `<image>`    |
| ------------------------------------------------ | -------------------------------------- | ------------ |
| app のプレビュー、直接開いた SVG、nest の viewer | スクリプトが動き、外部への要求も起きる | 何も起きない |
| app の全階層表示                                 | 外部への要求が起きる                   | 何も起きない |
| VS Code の webview                               | 図の外の見た目を変えられる             | 何も起きない |

共有リンクは、開かせるだけで app の origin のスクリプトになる。その origin には利用者のプロジェクトが保存されている。

## 決定

**シートの `shape: url("./icons/payment.svg")` で、プロジェクトの SVG ファイルをノードのカードに描く。SVG は図の要素に展開せず、`<image>` のデータ URI として埋める。**

- **書き方**: 末尾が `.svg`（大文字と小文字を区別しない）ならファイル、それ以外は今までどおり登録済みの名前。文字列だけで決まる。
  パスは `url()` を書いたシートからの相対。experimental の記法とし、言語の版は v2.0 のままにする
- **描き方**: カードの左上に、縦横比を保って 20×20px に収める。カードの大きさとエッジの付く場所は変わらない。
  絵の定義は 1 つの文書に 1 つだけ置き、各カードは `<use>` で指す
- **検査**: ルートが SVG の名前空間の `<svg>` であること、64 KiB 以下であることだけを見る。危険な要素は探さない。作者が書いたデータ URI も、
  復号して同じ検査を通し、core が符号化し直す
- **拒むもの**: リモート URL、絶対パス、SVG 以外のデータ URI。ノードは `box` で描き、宣言の位置に `style-shape-file-unusable` を出す。
  ファイルが無ければ `style-shape-file-not-found` を出す
- **読み込み**: `ImportResolver` が、ホストの `FileSystemProvider` を通して読む。読んだ絵はそのコンパイルのシートに持たせ、共有のレジストリには入れない
- **共有**: 共有リンクには、参照をデータ URI に置き換えたシートを入れる。リポジトリの固定リンクは、絵のせいで収まらないときは絵をすべて省いて開く
- **サーバーが描く PNG**: 共有リンクのプレビュー画像では、作者の SVG を省く。カードと文字は描く
- **比較**: 絵だけの変更には印を付けず、後の版の絵を描く
- **`registerShape()`**: `@deprecated` を付け、core の次の破壊的変更で公開をやめる。大きさに応じて外形を描く使い方には、移行先が無い

### ADR-1314 の例外

core を組み込んだホストが `.svg` で終わる名前を登録していると、`url()` のその名前は登録したアイコンではなくファイルを指すようになる。
既存ファイルの意味が変わるので、ADR-1314 が許す「追加」には厳密には当たらない。karasu が配るホストはそのような名前を登録しないので、例外として認めた。

`brand:logo` や `brand:logo.svg` のように、スキーム付きの住所に見える名前は変わらない。ホストが登録していれば、そのアイコンを描く。

### 引用符の無い `url()`

`url(./database)` のように引用符を付けずに書いたパスは、書いたとおりに読む。以前はレキサーが `.` と `/` を落とし、
`url(../icons/pay.svg)` を `iconspay.svg` と読んでいた。Tidy Style は、その壊れた名前を書き戻していた。
この修正で、たまたま `database` のアイコンが出ていた `url(./database)` は、`box` と `style-unknown-icon` の警告になる。kompiro が、
[この変更を受け入れると決めた](https://github.com/kompiro/karasu/pull/4544#issuecomment-8293144348)。

## 実装で決めたこと

最初の 3 つは、[kompiro が #4561 で決めた](https://github.com/kompiro/karasu/pull/4561#issuecomment-8300401813)。

1. **住所に見える登録済みの名前は、描き続ける。** 上の `brand:logo` のこと
2. **固定リンクは、40 ファイルを読んだ後の SVG を取りに行かない。** そのノードは `box` になる。アイコンのために、モデルの読み込みに使う要求の数を使い切らないためである。
   モデル全体のアイコンを省く案は採らなかった
3. **ルートより下の XML が壊れた SVG には警告しない。** ファイルは文字列として検査し、XML としては読まない。絵は出ないことがある。仕様に書き、後続の作業も起こさない
4. **SVG は、すべてのシートを読んだ後に読む。** 設計では、シートを 1 枚読むたびにその SVG を読む予定だった。図は同じで、2 の上限に当たるモデルで、アイコンがシートの分の要求を使わずに済む
5. **絵の定義を 1 つにした。** 設計では、各カードに `<image>` を置き、大きさが問題になれば 1 つにまとめるとしていた。測ると問題だった。
   100 個の service が同じファイルを使うモデルの出力（KB）は次のとおり

| ファイル | 1 つのビュー | 全ビュー | 全ビュー、カードごとに埋めた最初の版 |
| -------- | ------------ | -------- | ------------------------------------ |
| 無し     | 41           | 214      |                                      |
| 520 B    | 48           | 221      |                                      |
| 4 KB     | 54           | 227      |                                      |
| 65 KB    | 145          | 318      | 約 8,800                             |

64 KiB の上限は残した。設計で挙げた「使うノードの数だけ出力に繰り返し入る」という理由は当てはまらなくなったが、出力と共有リンクには今も 1 つ分が丸ごと入る。

## 理由

- `<image>` なら、スクリプト、外部への要求、CSS の漏れを、ブラウザが画像の決まりとして止める。守る場所が描画の 1 か所で済み、許可リストを持たずに済む
- デザインツールが書き出した、`<style>` やグラデーションを使う SVG も、そのまま描ける
- リモート URL を許すと、図を開いた人の情報が他人のサーバーに届き、同じモデルの絵が後から変わる
- `<image>` は計算量を止めない。重いフィルターを 200 個並べた 6 KB の SVG 1 つで、PNG を描くのに約 3.5 秒かかった。誰でも送れる共有リンクをサーバーで描くので、そこでは省く

## 却下した案

- **許可リストで無害化して、図の要素に展開する。** ノードの色で塗れる。しかし、DOM 無しで動く XML の解析器と許可リストを core が持ち、漏れが 1 つあれば脆弱性になる
- **app の DOMPurify か、各面の CSP に任せる。** 書き出したファイルや `/render` に効かない
- **組み込みアイコンを増やす。** 自社のアイコンは対象にできない
- **データ URI だけを受け取る。** 手で書けず、アイコンを直すたびに変換が要る
- **登録済みの名前を先に探し、無ければファイルとして読む。** 同じ行の意味がホストによって変わり、言語サーバは判定できない
- **`./` か `../` で始まるときだけファイルとする。** `@import "theme.krs.style"` は `./` 無しで書けるので、揃わない
- **名前を `icon("…")` に移し、`url()` を住所だけにする。** `url("<name>")` の非推奨期間が要る。[#2816](https://github.com/kompiro/karasu/issues/2816) のとおり、次の破壊的な言語変更で見直す。今回の決定の後でも進められる
- **ホストが先に読み、レジストリに登録する。** レジストリはプロセスで共有なので、別のプロジェクトの同じパスと混ざる
- **SVG をカードの中央に大きく描く、またはノードの外形にする。** 前者は文字が読めず、後者は inset と port の宣言が要り、カードの幅に合わせると絵がゆがむ

## 既知の限界

- ノードの色やテーマに合わせて、絵の色を変えられない
- 書き出した SVG を raw.githubusercontent.com で直接開くと、絵だけが出ない。`<img>` で埋めれば出る
- アイコンモードで、組み込みのアイコンの規則より詳細度が高くない規則、組織ビューのチームとメンバー、枠として描かれる system には効かない。名前を書いたときと同じである
- CLI は、`import` と同じく `../` でプロジェクトの外の `.svg` も読む
- PNG や JPEG、絵の大きさや位置を変えるプロパティは、この決定の範囲外である
