# プロジェクトの SVG ファイルを shape に使う

- **日付**: 2026-12-31
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4501](https://github.com/kompiro/karasu/issues/4501)
  - 関連 Issue: [#2816](https://github.com/kompiro/karasu/issues/2816)（`icon()` への綴り替え、見送り済み）、[#4479](https://github.com/kompiro/karasu/issues/4479)（プロジェクトの `.md` をホストが渡す仕組み）
  - 関連 ADR: [ADR-9005](../adr/9005-svg-icon-file-import.md)、[ADR-2802](../adr/2802-builtin-icon-registration.md)、[ADR-2803](../adr/2803-slotted-icon-card-text.md)、[ADR-4257](../adr/4257-core-stays-typescript-after-rust-spike.md)、[ADR-1314](../adr/1314-krs-spec-v1-freeze.md)、[ADR-1783](../adr/1783-karasu-nest-hosted-preview.md)
  - 関連 TPL: 「守る観点」の節
  - コード: `packages/core/src/renderer/svg-icon-loader.ts`、`packages/core/src/shapes/shape-registry.ts`、`packages/core/src/fs/import-resolver.ts`、`packages/core/src/style/value-validator.ts`、`packages/core/src/share/synthesize.ts`

## 背景・課題

`.krs` を書く人は、自分のアイコンをノードに使えない。`shape: url("...")` が受け取るのは登録済みアイコンの名前だけで、足せるのは core を組み込んでコードを書くホストだけである。自社や製品のアイコンでノードを見分けたい人に、手段が無い。

SVG ファイルを直接指せるようにするかを決める。主目的は、利用者がコードを書かずに自分のアイコンを使えることである。`registerShape()` の公開をやめやすくなること、アイコンをデータとして渡せるので wasm で扱いやすいことは、副次的な効果として扱う。

## 結論

**やる。** SVG の中身は図に展開せず、`<image>` のデータ URI として埋める。

| 問い | 推奨 |
| --- | --- |
| 1. 安全性 | `<image href="data:image/svg+xml,…">` で埋める。要素や属性の許可リストは持たない。リモート URL は拒む |
| 2. 読み込み | core の `ImportResolver` が、ホストの `FileSystemProvider` を通して読む。共有リンクには SVG をデータ URI にして含める |
| 3. パスの基準 | `url()` を書いたシートからの相対 |
| 4. 書き方 | `url()` のまま。末尾が `.svg` ならファイル、それ以外は今までどおり名前 |
| 5. 最初の範囲 | 組み込みアイコンと同じく、カードの左上に 20px で置く。inset と port の宣言は入れない |
| 6. `registerShape()` | 使える状態のまま `@deprecated` を付け、core の次の破壊的変更で公開をやめる |

```css
#Payment { shape: url("./icons/payment.svg"); }  /* ファイル（新しい） */
#Orders  { shape: url("database"); }             /* 登録済みの名前（今までどおり） */
```

## 現状

- `parseSvgIcon` は、ルートの `<svg>` の内側を文字列のまま取り出す。描画はそれを `<g>` に入れるだけで、無害化しない
- 今は、どの配布物でも、モデルの作者が SVG を渡す経路が無い。このため、現時点の脆弱性ではない
- SVG 文字列は、app と VS Code の webview では `innerHTML` で DOM に入る。`/render` は `image/svg+xml` として返す
- 名前のアイコンの登録先は、プロセスで 1 つのレジストリである
- テキストスロットの無いアイコンは、カードの中央に大きく描かれ、その上に文字が載る
- app の書き出しと全階層表示、共有リンクは、シートを 1 本の文字列にまとめて使う。どのファイルから来た宣言かは残らない
- シートのパスは、宣言した `.krs` からの相対で解決する。シートはほかのシートを `@import` できない

### 脅威の確認

「SVG の中身を展開する」今の方式と、「`<image>` のデータ URI にする」方式を比べた。悪意のある SVG 10 種類を karasu の実際の出力に入れ、Chromium と Firefox で開いた。各面の CSP と sandbox は、今のコードの値に合わせた。結果は 2 つのブラウザで同じだった。WebKit は、この環境で起動できず、確かめていない。

| 面 | 中身を展開 | `<image>` |
| --- | --- | --- |
| app のプレビュー（DOM へ注入） | **スクリプトが動く**。外部への要求、図の外の見た目の変更も起きる | 何も起きない |
| SVG を直接開く（`/render`、書き出したファイル） | **スクリプトが動く**。外部への要求も起きる | 何も起きない |
| nest の viewer（opaque origin） | **スクリプトが動く**（セッションの権限は無い）。外部への要求も起きる | 何も起きない |
| app の全階層表示（sandbox の iframe） | 外部への要求が起きる | 何も起きない |
| VS Code の webview | CSP がスクリプトと要求を止める。図の外の見た目は変えられる | 何も起きない |
| `<img>` での埋め込み（README など） | 何も起きない | 何も起きない |

- 動いたのは `<script>`（直接開いたときだけ）、`onerror`、`onbegin`、`foreignObject` の中の HTML と iframe、`javascript:` のリンク。外部への要求は `<image href="http…">` と CSS の `@import`
- 共有リンクは、開かせるだけで app の origin のスクリプトになる。その origin の OPFS には、利用者のプロジェクトが入っている
- 無害な SVG は、`<image>` でもすべての面で描かれた。PNG を作る resvg でも同じ大きさで描かれた。**例外は 1 つ**で、raw.githubusercontent.com と同じ CSP（`img-src` を許さない）で SVG を直接開くと、アイコンだけが出ない。同じファイルを `<img>` で埋めた場合は出る
- 閉じタグの足りない SVG を展開すると、図の XML 全体が壊れ、別のノードの文字までずれた。`<image>` では、その絵だけが欠けた

VS Code と nest は、CSP だけを当てたページで測った。拡張や Worker そのものは動かしていない。

## 制約・前提

- **ファイルを読むのはホスト**（ADR-9005）。core は渡された文字列だけを扱う
- **組み込みアイコンの名前は、どのホストでも同じものを指す**（ADR-2802）
- **言語は後方互換の追加に限る**（ADR-1314）。`url("<name>")` の意味は変えない
- core は DOM を持たない環境（CLI、Workers）でも動く
- PNG や JPEG、リモートの画像は範囲外

## 検討した選択肢

### やるか、やらないか

| 案 | 得られること | 払うもの |
| --- | --- | --- |
| **a. ファイルを読めるようにする（推奨）** | 利用者がシートに 1 行書けば、自分のアイコンが出る | core のほか、app、`serve`、VS Code、共有の対応。新しい入力を安全に扱い続ける責任 |
| b. やらない | 変更も新しいリスクも無い | 主目的を果たせない。`badge-icon` に絵文字を入れるか、core を組み込むしかない |
| c. 組み込みアイコンを増やす | 入力は安全なまま | 自社のアイコンは対象にできない。他社のロゴを同梱すると、商標とライセンスの確認も要る |
| d. データ URI だけを受け取る | ファイルを読まないので、ホストの対応が要らない | 手で書けず、シートが読めなくなる。アイコンを直すたびに変換が要る |

a を推す。最も重いと見ていた安全性の費用が、`<image>` で小さくなったためである。

利用者からの要望は、まだ記録に無い。**b を選ぶなら、「要望が来るまで待つ」が最も筋の通った理由になる。** 後から始めても失うものは無い。

### 問い 1: 安全性

| 案 | 評価 |
| --- | --- |
| **a. `<image>` のデータ URI にする（推奨）** | スクリプト、外部への要求、CSS の漏れを、ブラウザが画像の決まりとして止める。守る場所が描画の 1 か所になる。`<style>` やグラデーションを使う、デザインツールが書き出した SVG もそのまま描ける |
| b. 許可リストで無害化して展開する | ノードの `color` で塗れ、上の CSP の下でも出る。ただし DOM 無しで動く XML の解析器と許可リストを core が持ち、漏れが 1 つあれば脆弱性になる。`<style>` を落とすとロゴが黒くなり、残すと図全体に効く。`id` の衝突も自分で避ける必要がある |
| c. app の DOMPurify で図全体を無害化する | app にしか効かない。CLI の書き出しと `/render` が残る |
| d. 無害化せず、各面の CSP に任せる | 書き出したファイルに CSP は付かない |

a で失うものは 2 つある。

- ノードの `color` やテーマに合わせて、アイコンの色を変えられない
- raw.githubusercontent.com で SVG を直接開くと、アイコンが出ない

core が埋める前に確かめるのは、次の 4 つである。どれも、危険な要素を探すためではない。

- ルート要素が SVG の名前空間の `<svg>` であること。`logo.svg` という名前の symlink などで、無関係なファイルの中身を図に写さないためでもある
- 64 KiB 以下であること。同じアイコンを使うノードの数だけ、出力に繰り返し入る
- データ URI は `data:image/svg+xml` だけであること
- 受け取ったデータ URI は、復号して同じ検査を通し、core が符号化し直すこと。元の文字列を属性に写さない

**リモート URL は拒む。** 許すと、図を開いた人の情報が他人のサーバーに届き、同じモデルの絵が後から変わる。`karasu serve` や Workers が取りに行けば、SSRF の入口にもなる。

ホストが `registerIcon()` で足すアイコンは、ホスト自身が選んだものなので、今までどおり展開する。

### 問い 2: 読み込み

| 案 | 評価 |
| --- | --- |
| **a. `ImportResolver` がシートを読んだ直後に、参照されたファイルだけを `FileSystemProvider` で読む（推奨）** | `@import` と同じ経路に載る。`readFile` は文字列を返すので、新しいインターフェースは要らない |
| b. ホストが先に読み、`loadAndRegisterIcon` で登録する | レジストリはプロセスで共有なので、別のプロジェクトや、比較の前後の版の同じパスが混ざる。登録を忘れた面は box になる（#2802 と同じ形） |
| c. 描画のときに読む | 描画は同期で、ファイルを知らない |

読んだ SVG は**レジストリに入れず**、そのコンパイルのシートに持たせる。比較では、前と後のシートがそれぞれ自分の版を持つ。

| 面 | 読み方 |
| --- | --- |
| CLI `render`・`diff`・`check` | ディスクから読む。今の `NodeFileSystemProvider` のまま動く |
| `karasu serve` | `/api/project` に、どれかのシートが参照している `.svg` だけを足す。自分で walk して見つけたファイルとの共通部分に限る（#4479 の `.md` と同じ規則） |
| app | プロジェクトから読む。ZIP の取り込みで `.svg` を残し、ファイルツリーから `.svg` を追加できるようにする |
| app の書き出しと全階層表示 | シートを 1 本の文字列にして core に渡していて、ファイルを読めない。文字列にする前に、共有リンクと同じくデータ URI に置き換える（`useStyleSource`） |
| VS Code のプレビュー | 拡張が `.svg` の読み取りを許す。範囲はワークスペースのフォルダの中で、symlink を解決した後の位置で判定する |
| LSP・`karasu lint-style` | ファイルは読まず、書き方だけを検査する。`.svg` のパスに `style-unknown-icon` を出さない |
| 共有リンク（`#s=`、`/s`、`/render?s=`） | 参照を `url("data:image/svg+xml,…")` に置き換えたシートを入れる。受け取る側はファイルを要らず、形式も変わらない |
| リポジトリの固定リンク（`/<owner>/<repo>`） | GitHub から読み、共有リンクと同じ形にする |
| nest のギャラリー、ホスト型の MCP | `.krs` 1 本だけを受け取り、シートを持たない。変更なし |
| draw.io への書き出し | `shape` を使っていない。変更なし |

共有の URL は長くなる。`/s?s=` には、符号化した後で 8,000 文字の上限がある。組み込みの `database.svg`（520 バイト）は、単独で圧縮すると 378 文字になる。上限を超えたとき、app は今でも `#s=` のリンクに切り替える。固定リンクは 413 で開けなくなるので、**アイコンを省いて作り直し、それで収まれば開く**。省いたノードは box になり、下の警告が出る。

共有の別案は、`SharePayload` に `icons` の欄を足すことである。`compile()` に新しい引数が要り、`/render` や OGP などの呼び出し口すべてに通す必要があるので、採らない。

問題は、`url()` の位置に warning で出す。どれも box で描く。

| 診断 | 出るとき |
| --- | --- |
| `style-shape-file-not-found` | ファイルが無い。または、シートを文字列だけで受け取る入口で、パスを読めない |
| `style-shape-file-unusable` | SVG でない、大きすぎる、リモート URL、絶対パス、ほかの種類のデータ URI。理由を添える |

### 問い 3: パスの基準

| 案 | 評価 |
| --- | --- |
| **a. `url()` を書いたシートからの相対（推奨）** | CSS と同じで、シートとアイコンを組にして動かせる。`@import` の「宣言したファイルからの相対」とも同じ規則になる |
| b. シートを `@import` した `.krs` からの相対 | 1 枚のシートを別の場所の `.krs` から使うと、同じ行が違うファイルを指す |
| c. プロジェクトのルートから | CLI と VS Code では、単独のファイルを開いたときのルートが決まらない |

シートをまとめると、どのシートの宣言かが分からなくなる。そのため、まとめる前に解決する。`../` は `@import` と同じく書ける。どこまで読めるかはホストが決める。

### 問い 4: 書き方

| 案 | 例 | 評価 |
| --- | --- | --- |
| **a. 末尾が `.svg` ならファイル（推奨）** | `url("icons/pay.svg")` | 後方互換。文字列だけで決まるので、LSP も同じ答えを出せる |
| b. `./` か `../` で始まるときだけファイル | `url("./icons/pay.svg")` | `@import "theme.krs.style"` は `./` 無しで書けるので、揃わない。付け忘れは名前の間違いとして報告される |
| c. 登録済みの名前を先に探し、無ければファイル | `url("pay")` | ホストが何を登録したかで、同じ行の意味が変わる（TPL-2802） |
| d. 名前を `icon("…")` に移し、`url()` は住所だけにする | `icon("database")` | 言葉としては最も素直。ただし `url("<name>")` の非推奨期間が要る。#2816 は、次の破壊的な言語変更で見直すと決めている |

判定は上から順に、データ URI、スキーム付きか `//` で始まるもの（拒否）、末尾が `.svg`（大文字と小文字を区別しない）、名前とする。a を採っても、後で d に進める。そのとき移すのは名前だけである。

ホストが `.svg` で終わる名前を登録していると、意味が変わる。そのような例は知らないので、changeset に書くだけにする。

### 問い 5: 最初の範囲

今の規則のままではロゴと文字が重なって読めない。「拡大縮小したアイコンで足りるか」より先に、**どこに置くか**を決める必要がある。3 つの置き方の画像は PR に載せた。

| 案 | 評価 |
| --- | --- |
| **a. カードの左上に 20px（推奨）** | シェイプモードの `url("database")` と同じ置き方。カードの大きさも、エッジの付く場所も変わらない |
| b. 上辺の円（メダリオン）の中 | `user` や `cylinder` と同じ見た目。今の inset と port をそのまま使える。円に収めるので、絵は約 18px になる |
| c. カードの中央に大きく描き、文字を重ねる（今の規則） | 文字が読めない |
| d. SVG 自体をノードの外形にする | inset と port の宣言が要る。幅の違うカードに合わせると、角や線の太さがゆがむ |

a では、縦横比を保って 20×20 に収める。横長のロゴは小さくなる。アイコンモードでも同じ位置に置き、文字は組み込みアイコンと同じ場所に書く。

a と b では絵がカードの中に収まるので、**inset と port の宣言は要らない**。d を求める使い方が出てきたら、そのとき設計する。`krs-label` などのテキストスロットは、ファイルの SVG では読まない。中身のサンプル文字がそのまま絵に出ることを、仕様に書く。

### 問い 6: `registerShape()`

| 案 | 評価 |
| --- | --- |
| **a. `@deprecated` を付け、core の次の破壊的変更で公開をやめる（推奨）** | 使っている人に知らせる期間ができる。core の中では使い続ける |
| b. 公開したままにする | 費用はほぼ無い。描画関数を渡す形が公開面に残る |
| c. すぐに公開をやめる | npm の利用者が、予告なしに壊れる |

GitHub の公開コードを検索したが、karasu の外での利用は見つからなかった。非公開のコードは分からない。

**移行先になるのはアイコンだけで、大きさに応じて外形を描く使い方には移行先が無い。** `@deprecated` の説明にそう書き、Issue で知らせてもらう。`@deprecated` を付けるのは、ファイルの読み込みが出荷されるのと同じリリースにする（TPL-2175）。

`registerIcon()`、`loadAndRegisterIcon()`、`resolveIconManifest()` はデータを受け取るので、公開したまま残す。ADR-4257 の「core は TypeScript のまま」という決定も変わらない。

## 守る観点

- [TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)、[TPL-2993](../test-perspectives/TPL-2993-third-party-content-runs-outside-session-origin.md): 他人の SVG を DOM に展開しない。パスは解決した後の位置で判定する
- [TPL-2802](../test-perspectives/TPL-2802-core-registry-contents-do-not-depend-on-host.md)、[TPL-2879](../test-perspectives/TPL-2879-stateful-instance-not-shared-across-concurrent-calls.md): 読んだ SVG を共有のレジストリに入れない
- [TPL-1001](../test-perspectives/TPL-1001-display-mode-cross-surface.md): 2 つの表示モードと、すべてのビュー、書き出し、比較で同じアイコンが出る
- [TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md): `.svg` を実際の相対パスで渡し、変更したら描き直す
- [TPL-2996](../test-perspectives/TPL-2996-preview-reads-editor-buffers.md): VS Code では、`.svg` の未保存の編集も読む
- [TPL-2715](../test-perspectives/TPL-2715-source-position-carries-its-document.md): 診断の位置は、`.krs` でなくシートを指す
- [TPL-2259](../test-perspectives/TPL-2259-shared-budget-enforced-at-every-producer.md)、[TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md): 共有の上限をどの経路でも守り、アイコンを省いたら知らせる
- [TPL-1799](../test-perspectives/TPL-1799-raster-pipeline-glyph-coverage.md): PNG でもアイコンが出る
- [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md): 受け付けた書き方は、描くか警告する

## 現時点の方針

結論の表のとおり。以下は kompiro の合意を得てから確定する。

### スライス（実装ステップ）

| スライス | 前提 | 独立に出荷できる理由 |
| --- | --- | --- |
| **A** core、CLI、app、共有と固定リンク | #4479 のマージ（ZIP の取り込みとファイルの渡し方が重なる） | 他人のモデルを開く入口が、最初から `<image>` だけになる |
| **B** `karasu serve` と VS Code | A | A だけの間、この 2 つの面は「見つからない」という警告と box になる |

B の前にリリースすると、正しいパスに誤った警告が出る。**A と B は同じリリースに載せる。** `registerShape()` の `@deprecated` は A に入れる。

### 実装の指針

1. `url()` の引数の分類を 1 つの関数にし、値の検査、`ImportResolver`、スタイルの解決、共有で使う
2. `ImportResolver` で SVG を読んで検査し、シートに持たせる。シートを文字列で受け取る `compile()` でも、データ URI は同じ検査を通す
3. 解決後の `shape` に「画像」の形を足し、カードの左上に `<image>` で描く。データ URI は `encodeURIComponent` で作り、環境に依存しない
4. 同じアイコンを多くのノードで使うモデルの、出力の大きさを測る。問題になれば、定義を 1 つにして参照する
5. `useStyleSource` で、参照をデータ URI に置き換えてから連結する。app は ZIP の取り込み、ファイルの追加、描き直しの契機に `.svg` を足す。`serve` と VS Code は、渡す範囲と監視に足す
6. 上の脅威の確認で使った 10 種類の SVG を、E2E のテストにする。描いた図の中に作者の SVG の要素が 1 つも現れないことは、core のテストで確かめる
7. proactive TPL を 1 本起こす: 「作者が持ち込む画像は、図の要素に展開せず画像として埋める」
8. AT: ファイルの指定、画面と書き出し 3 種で同じアイコンが出ること、シートからの相対、無いファイル、壊れた SVG、共有リンクを開いた側での表示、`serve` と VS Code での描き直し、比較で前後の絵が違うこと
9. `docs/spec/style.md` と `docs/spec/diagnostics.md` を、日英とも更新する。Reference の `shape` の説明も直す
10. すべてのスライスを終えたら `docs/adr/4501-svg-file-as-shape.md` に昇格し、本ファイルを同じ PR で消す

### 影響範囲・マイグレーション

- 既存のモデル: `url("<name>")` の描画は変わらない。今 `url("x.svg")` と書いて box になっているノードは、ファイルがあればアイコンが出る
- npm の利用者: `registerShape()` に `@deprecated` が付く。動作は変わらない
- 公開: `@karasu-tools/core`、`karasu`、`karasu-vscode` の minor

## 決めないこと

- PNG や JPEG を使うこと
- アイコンの大きさや位置を変えるプロパティ
- アイコンの色をノードやテーマに合わせること。必要になったら、問い 1 の案 b を一色のアイコンに限って検討する
- `icon("<name>")` への綴り替え（#2816）
- `.krs` の中にアイコンを直接書くこと
