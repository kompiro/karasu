---
id: ADR-4532
title: entity のパネルは対応するテーブルの文書も開き、エンティティビューは import を解決したモデルから描く
status: accepted
date: 2027-01-02
topic: app-ui
authors: [kompiro]
related_to: [ADR-607, ADR-1870, ADR-1911, ADR-2366]
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/compile/entity-view.ts :: compileEntityView"
  - "symbol: packages/core/src/view/mapped-table.ts :: mappedTablesOf"
  - "symbol: packages/app/src/hooks/useEntityView.ts :: useHasEntityView"
  - "symbol: packages/app/src/hooks/useEntityView.ts :: useIsEntityViewDrawn"
  - "symbol: packages/app/src/hooks/useNodeDetailsRequest.ts :: useEntityViewForDetails"
  - "symbol: packages/app/src/utils/node-card.ts :: isEntityCard"
---

# ADR-4532: entity のパネルは対応するテーブルの文書も開き、エンティティビューは import を解決したモデルから描く

- **日付**: 2027-01-02
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4532](https://github.com/kompiro/karasu/issues/4532)（パネル）、[#4533](https://github.com/kompiro/karasu/issues/4533)（`import` の解決）。親は [#4447](https://github.com/kompiro/karasu/issues/4447)
  - PR: [#4536](https://github.com/kompiro/karasu/pull/4536)（設計）、[#4538](https://github.com/kompiro/karasu/pull/4538)、[#4546](https://github.com/kompiro/karasu/pull/4546)
  - [ADR-607](607-single-detail-panel-at-a-time.md)（パネルは同時に 1 枚）、[ADR-1870](1870-domain-entity-modeling.md)（entity は属性を持たない）、[ADR-1911](1911-cross-domain-ghost-entities.md)（他ドメインの entity の ghost）、[ADR-2366](2366-node-chrome-and-ports.md)（カードの右上のレーンとポート）
  - 関連 TPL: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md)、[TPL-1882](../test-perspectives/TPL-1882-entity-carries-no-attributes.md)、[TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md)、[TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)

## 背景

リバースの結果に、テーブル定義を Markdown で添えることにした（#4482）。カラムと型は `.krs` に入れず、`database` の `table` から文書へ `link` する。読む人がその定義を見たくなるのは、多くの場合 entity を見ているときである。ところが entity のカードは押しても何も開かず、entity に文書を `link` すると警告（KRS111）になった。

土台にも問題があった。エンティティビューは、開いているファイル 1 本の文字列だけから描いていた。リバースは大きなモデルを複数のファイルに分けて書くので、`import` したファイルのドメインには切り替えボタンが出ず、別のファイルの entity への関連は警告も無く消え、別のファイルの `table` にもたどり着けなかった。

## 決定

**entity のカードは、ほかのノードと同じ詳細パネルを開く。パネルには対応するテーブルの節があり、`table` に書いた文書をそこから開ける。エンティティビューは、`import` を解決したプロジェクトのコンパイル結果として描く。**

### 1. エンティティビューはコンパイル結果の一部

- `viewPath` が entity を持つドメインを指すとき、`compile` と `compileProject` の system の結果に `entityView`（SVG、診断、メタデータ）が入る。usecase ビューと同じモデルから作るので、2 つの図が食い違わない。
- 階層を移ってから次の結果が届くまでは、前の階層の図を残す。
- エラーがある間は、その階層で最後に描けた図を残す。無ければ空にする。診断は図と一緒に残さず、いつも最新のものを出す。
- エンティティビューの診断は、プロジェクト全体の診断に、この図を描いて出たものを足した、そのまま出せる一覧とする。usecase ビューだけの警告は含めない。app では 2 つの一覧をつなげない。
- 切り替えボタンと共有リンクは、画面の図がまだ前の階層のものなら、モデルで決める（ドメインが entity を持つか）。画面が今の階層のものになったら、コンパイル結果にエンティティビューがあるかで決める。エラーのためにまだ一度も描けていない階層では、図が空でもボタンを出す。
- **すでに usecase ビューを描いた階層で、エラーと同時に最初の entity が入ったとき**は、エラーが消えるまで usecase ビューの図を残し、切り替えボタンを出さない。残している図にはエンティティビューが無く、切り替えても見せるものが無いためである。
- **リンクなどで階層と切り替えが同時に変わるとき**は、次の階層の図ができるまで、ペインに出すビューを変えない。先に切り替えると、前の階層の別の図が一瞬挟まる。
- 比較モードでは「後」の側の図を、差分の色を付けずに出す。

### 2. 押したときに開くもの

| 押す場所 | 動き |
| --- | --- |
| entity のカード | 詳細パネルを開く |
| ⓘ、🔗、📖 | ほかの図と同じ |
| 関連の線 | 関連のパネルを開く。関連に書いた文書もそこで開ける |
| ghost のカード | その entity のいるドメインへ移る。ghost の ⓘ と 📖 は、移らずにパネルか文書を開く |
| Outline の「詳細を表示」 | entity のいるドメインのエンティティビューを開き、パネルを出す。次の 2 つは例外 |

- **その entity が ghost としてすでに画面に出ているとき**は、移らずに ghost の場所でパネルを開く。ほかの図も、画面にある ghost で答える。パネルの中身は同じである。
- **「全レイヤー」を表示しているとき**は、ハイライトだけをする。ほかのノードもそこではパネルを開かない。

usecase ビューの `resource` は、entity と同じ id と同じパスを持つことがある。Outline、コマンドパレット、文書の中の id は、カードの種類（`data-node-kind`）で 2 つを区別する。メタデータの地図もビューごとに分ける。

### 3. テーブルの節

- 出すのは、参照（`OrderDB.orders`）、ラベル、テーブルの `link` だけとする。カラムと説明文は出さない。
- `table` を書いていなければ節を出さない。指す先が無ければ、参照に「モデルに見つからない」と添える。`[external]` の entity では、モデルの外にあると作者が書いているので、添えない。
- entity とテーブルが同じ文書を `link` していれば、entity の側にだけ出す。
- 同じテーブルが複数の場所で宣言されていれば、全部の宣言の `link` を 1 回ずつ出す。
- `queue` の項目と `bucket` も同じ扱いで、見出しの種類だけが変わる。

### 4. カードの印

- 📖 は、entity 自身の文書と対応するテーブルの文書の両方を数える。同じファイルは 1 本とする。開ける文書が 1 本なら直接開き、2 本以上ならパネルを開く。
- ⓘ は、テーブルに文書があるときにも出す。`table` の対応があるだけでは出さない。ほとんどの entity に対応があるので、全部のカードに印が付いて意味を失う。
- 🔗 の数は、entity 自身の URL だけを数える。

### 5. 文書の `link` を受理する範囲

entity と、entity の中に書いた関連で受理する。organization、team、member、boundary は KRS111 のままとする。開くパネルが無いものには書かせない。

## 理由

- **`link` は `table` に 1 回書けばよい。** リバースの出力が長くならず、片方だけが古くなることもない
- **どちらのものかが節の見出しで分かる。** 論理（entity）と物理（テーブル）を分けたまま、行き来だけを足せる
- **印が無いと、文書があることに気づけない。** テーブル定義は `table` にしか `link` しないので、📖 が数えなければ、いちばん多い使い方で印が出ない
- **コンパイルを 1 回にまとめると、2 つの図が同じ編集を映す。** `import` の解決と文書の確認も 1 回で済む
- **Outline の経路は、キーボードのために要る。** 説明も `link` も文書も無い entity のカードにはボタンが無く、フォーカスが止まる場所が無い

## 却下した案

- **エンティティビューだけをコンパイルする関数を別に作る。** 編集のたびに `import` の解決が 2 回走り、2 つの図が別の編集を映す間ができる
- **図は今のまま、メタデータだけをプロジェクトから作る。** `import` したドメインの切り替えボタンも、消えた関連も直らない
- **entity と `table` の両方に同じ `link` を書く。** 二重に書くので、片方が古くなる
- **テーブルの文書を entity 自身の `link` に混ぜる。** entity の作者が書いたものか、物理テーブルの説明かが分からない
- **entity からテーブルのカードへ移動させる。** 読むたびに、見ていた図を離れることになる

## 影響

- `import` を使うモデルでは、これまで無かった切り替えボタンと ghost が出る
- プロジェクトにエラーがあると、エンティティビューも最後の図を残すか空になる。以前は、`import` のエラーがあっても開いているファイルだけで描いていた
- entity に相対パスの `.md` を `link` しているモデルは、KRS111 の代わりに、文書が開けるか `link-file-not-found` が出る
- ドリルダウンや全ビューをまとめた app の書き出しと「全レイヤー」は、今も開いているファイルだけから作る。`table` が別のファイルにあると、それらの図にはその文書の印の場所が空かず、線の経路が画面の図と変わることがある。「Export SVG」は画面の図を、draw.io の書き出しは `import` を解決したモデルを使う

## 決めていないこと

- ドリルダウンや全ビューをまとめた app の書き出しと「全レイヤー」の `import` 対応
- usecase ビューの `resource` から、entity の文書を開くこと
- パネルから `database` の図へ移るボタン
- organization、team、member の文書。先にパネルが要る
