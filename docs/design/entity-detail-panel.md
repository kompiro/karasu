# entity を押して、自分の文書と対応するテーブルの文書を開く

- **日付**: 2027-01-01
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4532](https://github.com/kompiro/karasu/issues/4532)（スライス F）、[#4533](https://github.com/kompiro/karasu/issues/4533)（スライス G）。親は [#4447](https://github.com/kompiro/karasu/issues/4447)
  - 親の設計: [architecture-notes-beside-diagram.md](architecture-notes-beside-diagram.md)
  - 関連 ADR: [ADR-607](../adr/607-single-detail-panel-at-a-time.md)、[ADR-1870](../adr/1870-domain-entity-modeling.md)、[ADR-1911](../adr/1911-cross-domain-ghost-entities.md)、[ADR-2366](../adr/2366-node-chrome-and-ports.md)
  - 関連 TPL: 「Related TPLs」節
  - コード: `packages/core/src/compile/compile.ts`、`packages/core/src/view/entity-relations.ts`、`packages/core/src/renderer/corner-buttons.ts`、`packages/core/src/parser/block-contents.ts`、`packages/app/src/hooks/useViewSvg.ts`、`packages/app/src/components/PreviewColumn.tsx`

## 背景・課題

リバースの結果に、テーブル定義を Markdown で添えることにした（#4482）。カラムと型は `.krs` に入れず、`database` の `table` から `link` する。読む人がその定義を見たくなるのは、多くの場合 entity を見ているときである。entity は `table OrderDB.orders` で対応するテーブルを指しているのに、そこから先へ進む手段が無い。

- **entity のカードを押しても何も開かない。** 説明文も `link` も、書いてあるのに読めない
- **entity に文書を `link` すると警告になる。** 開くパネルが無いので、親の設計の D1 が対象から外した（KRS111）

調べる途中で、土台にも問題が見つかった。**エンティティビューは、開いているファイル 1 本の文字列だけから描いている。** リバースは大きなモデルをサービスごとのファイルに分けて書くので、次のことが起きる（`866c5895f` で確認）。

- `import` したファイルのドメインには、エンティティビューへの切り替えボタンが出ない
- 別のファイルの entity への関連は、ghost も警告も無く図から消える
- `database` を別のファイルに書くと、entity から `table` の定義にたどり着けない

このため、パネルだけを作ってもリバースの結果では役に立たない。

## 現状（インベントリ）

| 観点 | 現状 |
| --- | --- |
| エンティティビューの生成 | app の `useViewSvg.ts` が core の `renderEntityView(文字列, …)` を呼ぶ。1 本を parse するだけで、`import` の解決も、文書の有無の確認（`documentStatus`）も通らない |
| ほかのキャンバス | `compileProject` が、`import` を解決したモデルから SVG とメタデータを返す。例外は app の「全レイヤー」の表示と、ドリルダウンや全ビューをまとめた app の書き出しで、これらも開いているファイルだけから作る |
| ペイン | `PreviewColumn` が `PreviewPane` に空の `nodeMetadata` を渡す。usecase ビューの地図を渡すと、`resource Order` と entity `Order` が同じ id と同じパスを持つので、別のノードのパネルが開くため |
| カード | `data-node-path` を持つ。押下はパネルを開く処理まで届き、メタデータが無いので何も出ない。`nodeControls` を渡していないので、ⓘ、🔗、📖 は押せるボタンにならない |
| 関連の線 | SVG が説明と `link` を持ち、線を押すと `EdgeDetailPanel` が読む。**パネルはすでにある。** spec の「関連の `link` を出すパネルは無い」という説明は、実態と合わない |
| ghost | `data-source-node-path` を持ち、押すとその entity のいるドメインへ移る（#4366） |
| 対応するテーブル | `EntityNode.tableRef` が `{ parent, child }` を持つ。`spec/infra-index.ts` が有無とラベルと種類を答えるが、`link` は返さない |
| Outline | 「詳細を表示」は、entity の行ではハイライトするだけで、パネルを開かない（`useOutline.ts`） |

## 制約・前提

- entity に属性は持たせない（TPL-1882）。カラムは文書の中にだけ置き、パネルの項目にもしない
- `.krs` の文法は変えない。変わるのは、entity とその関連で文書の `link` を受理することだけ
- 文書とリンクの範囲、読める範囲、ペイン、安全性は親の設計の D1〜D6 に従い、ここで新しい規則を作らない
- `import` も文書の `link` も無いモデルでは、`render`、`check` と複数のビューをまとめる書き出しの結果を変えない
- パネルは同時に 1 枚だけ（ADR-607）
- organization、team、member の文書は対象外のまま

## 検討した選択肢

### エンティティビューの材料

#### 案1: `compileProject` の結果にエンティティビューを足す（採用）

ドメインの階層をコンパイルするとき、そのドメインが entity を持てば、SVG、診断、メタデータを `entityView` として一緒に返す。

- usecase ビューと同じモデルから作るので、2 つの図が食い違わない
- `import` の解決と文書の確認を 2 回走らせない
- 今もドメインの階層にいる間は編集のたびに両方を描いている。描く回数は増えず、parse が 1 回減る

#### 案2: `renderEntityViewProject` を別に作る（却下）

呼び出し側が選べるが、編集のたびに `import` の解決と文書の確認が 2 回走る。終わる時点がずれ、2 つの図が別の編集を映す間もできる。

#### 案3: 今の図のまま、メタデータだけをプロジェクトから作る（却下）

変更は小さいが、`import` したドメインの切り替えボタンも、消えた関連も直らない。図に無い entity のメタデータができる。

### テーブルの文書への行き方

#### 案A: entity のパネルに、対応するテーブルの節を出す（採用）

`link` は `table` に 1 回だけ書けばよい。どちらのものかは節の見出しで分かる。

#### 案B: 両方に同じ `link` を書く（却下）

仕組みは要らないが、二重に書くので片方が古くなる。リバースの出力も長くなる。

#### 案C: テーブルの文書を entity 自身の `link` に混ぜる（却下）

一覧は 1 つで済むが、entity の作者が書いたものか、物理テーブルの説明かが分からない。論理と物理を分けるという karasu の考え方に反する。

#### 案D: entity からテーブルのカードへ移動させる（却下）

`database` のキャンバスで開けば文書に届く。ただし、読むたびに見ていた図を離れることになる。

## Related TPLs

- [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md): 文書の `link` の受理と、それを開くパネルを同じ PR で出す
- [TPL-1882](../test-perspectives/TPL-1882-entity-carries-no-attributes.md): テーブルの節に出すのは名前と `link` だけで、カラムを出さない
- [TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)、[TPL-2032](../test-perspectives/TPL-2032-reference-existence-validated-on-merged-space.md): `tableRef` も ghost も、`import` を解決した後のモデルで引く
- [TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md): usecase ビューの `resource Order` と entity `Order` は、id だけでなく `data-node-path` も同じになる。メタデータの地図をビューごとに分け、1 つにまとめない
- [TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md): エンティティビューの SVG、診断、メタデータを、コンパイル結果の変化の判定に含める
- [TPL-2800](../test-perspectives/TPL-2800-diagram-pane-shared-viewer-affordances.md): 共有の `PreviewPane` と `NodeDetailPanel` を使い、entity 専用のパネルを作らない
- [TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md): キーボードだけでパネルを開ける経路を持たせる
- [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md): 文書を開けない面でも、名前とパスはパネルで読める

新しい TPL は起こさない。今回の設計が破りうる原則は、上の既存の観点に入っている。

## 現時点の方針

**案1 と案A を採用する。** 先にエンティティビューを `import` 解決後のモデルから描くようにし（スライス G）、その上にパネルを載せる（スライス F）。

### D1. エンティティビューをコンパイル結果に含める

- `compileProject` と `compile` の system の結果に `entityView` を足す。`viewPath` が、entity を持つドメインを指すときだけ入る。中身は SVG、診断、id とパスで引く 2 つのメタデータ
- `groupBy`、facet、表示モード、テーマは、同じコンパイルの値を使う。**カテゴリとグループの折り畳みは渡さない。** 今のエンティティビューと同じで、枠だけを描く
- **条件を 2 つに分ける。** 今は `hasEntityView` の 1 つで、ペインの図とボタンの両方を決めている

  | 決めること | 条件 |
  | --- | --- |
  | ペインにエンティティビューを出すか | 切り替えが入っていて、**画面に出している結果**に `entityView` の図がある |
  | 切り替えボタン、共有リンク、`AppShell.tsx` の判定 | コンパイル結果の `systems` で、**今の `viewPath`** のドメインが entity を持つ。または、エラーのために、**今の `viewPath` で**覚えておいたエンティティビューを出している。次の結果を待つ間に残る前の階層の図は、ここに数えない |

- **図は、コンパイル結果を 1 組として切り替える。** 階層を移ってから次の結果が届くまでは、usecase ビューと同じく、前の結果の図をそのまま残す。今のエンティティビューは移った瞬間に描き直すが、これからはコンパイルを待つ。待つ間に usecase ビューへ切り替えると、ghost を押すたびに別の図が挟まるので、そうしない。ボタンと共有リンクはモデルで決めるので、ghost で entity を持つドメインへ移るときは、待つ間も消えない
- エンティティビューを開いたままにする状態は、今と同じく階層を移っても保つ
- **コンパイルにエラーがある間は、usecase ビューと同じ規則に従う。** その階層で最後に描けた図があれば残し、無ければ空にする。構文エラーだけでなく、`import` 先が見つからないなどのエラーも含む。`useDebouncedCompile.ts` が最後の図として覚えるのは今は SVG 1 つなので、`entityView` の SVG とメタデータも一緒に覚える。エラーで entity がモデルから消えても、usecase ビューへ戻さない
- **診断は覚えず、いつも最新のコンパイルのものを出す。** `entityView` があればその一覧、無ければ system の結果の一覧を使う（この場合だけは、usecase ビューの警告も混ざる）。コンパイル自体が失敗したとき（`useSystemView.ts` の `onError`）は、図を残したまま、一覧をその失敗に替える。`entityView` の一覧は、そのまま出せる完成したものにする。プロジェクトの構文、`import`、スタイルの診断に、エンティティビューを描いて出たものを足し、usecase ビューだけの警告（枠に入れられなかった boundary など）は含めない。app では 2 つの一覧をつなげない
- 比較モードでは、差分の色の無い「後」の側の図を出す。usecase ビューのメタデータと同じコンパイルから取る。前と後を入れ替えたときは、今は開いているファイルの図のままだが、後の側の図に変わる。前の側だけにエラーがあるときは、後の側の図を出す
- 文字列を受け取る `renderEntityView` は、公開 API なので残す。app は使うのをやめる

### D2. 押したときに開くもの

| 押す場所 | 動き |
| --- | --- |
| entity のカード | 詳細パネルを開く。entity は中に入る階層を持たないので、ほかの末端のノードと同じ |
| ⓘ、🔗、📖 | ほかのキャンバスと同じ。`nodeControls` を渡す |
| 関連の線 | 今と同じく `EdgeDetailPanel`。文書の `link` もそこで開ける |
| Cmd/Ctrl+クリック、パネルの「エディタへ」 | ほかのキャンバスと同じく、entity の宣言へ移る |
| ghost のカード | 今と同じく、その entity のいるドメインへ移る。ghost の ⓘ と 📖 は、移動せずにその entity のパネルか文書を開く |
| Outline の「詳細を表示」 | entity のいるドメインのエンティティビューを開き、パネルを出す |

Outline の経路は、キーボードのために要る。パスだけでは `resource` と区別できないので、詳細の依頼に、どちらのビューで答えるかを持たせる。usecase ビューが開いていれば、エンティティビューへ切り替えてから答える。
説明も `link` も文書も無い entity のカードにはボタンが無く、Tab で止まる場所が無いためである。

### D3. パネルの中身

`NodeDetailPanel` をそのまま使い、対応するテーブルの節を 1 つ足す。

1. ラベル、説明、entity 自身の `link`、タグなど、今のパネルが出す項目
2. **対応するテーブル**: 参照（`OrderDB.orders`）、ラベル、そのテーブルの `link`（文書と URL の両方）

| 場合 | テーブルの節 |
| --- | --- |
| `table` を書いていない | 節を出さない |
| `table` の指す先が無い | 参照を書いたとおりに出し、「モデルに見つからない」と添える。診断 `unresolved-table-ref` は今のまま |
| 指す先が client のストレージ | 見つからない場合と同じ。entity の `table` は client のストレージを指せない（`syntax.md`） |
| entity が `[external]` で、指す先が無い | 参照だけを出し、「見つからない」とは書かない。モデルの外にあると作者が書いているため |
| 指す先に `link` が無い | 参照とラベルだけ |
| entity とテーブルが同じ文書を `link` している | entity 側にだけ出す。同じファイルかは、解決後のパスで判定する |
| 指す先が `queue` の項目か `bucket` | 同じ扱いにする。見出しの種類だけが変わる |

テーブルの説明文は出さない。テーブル自身のパネルで読めるもので、`translate` の出力では畳んだ子テーブルの名前が並び、長くなる。

同じ id の `database` が 2 つあるときは、entity の診断と同じ索引（`infra-index.ts` の infra の側）の答えを使う。パネルで別の選び方をしない。

### D4. カードの印

- **📖 は、自分の文書と対応するテーブルの文書の両方を数える。** 親の設計の試作で「印が無いと気づけない」と分かった。テーブル定義は `table` にしか `link` しないので、数えないと、いちばん多い使い方で印が出ない
- 合わせて 1 本なら直接開き、2 本以上ならパネルを開く。同じファイルは 1 本と数える。ツールチップに名前を並べる
- ⓘ は、今の条件（説明、`link`、文書など）に、テーブルの文書があることを足す。**`table` の対応があるだけでは出さない。** ほとんどの entity に対応があるので、全部のカードに印が付いて意味を失う
- 🔗 の数は、entity 自身の URL だけを数える。今は entity に書いた相対パスの `.md` も数えているが、文書になるので外れる
- ボタンの場所は、描かない面でも常に数える（ADR-2366）。複数のビューをまとめる書き出しでも、`table` が同じファイルにあれば線の経路が app と変わらない。`table` が別のファイルにあると、app の書き出しはそれを読まないので、場所も空かない

### D5. 文書の `link` の受理

- entity と、entity の中に書いた関連で、文書の `link` を受理する。KRS111 は出なくなり、ファイルが無ければ `link-file-not-found` が出る
- `documentLinksOf` はモデルの全ノードを歩くので、確認、ZIP、`karasu serve` の配信、VS Code の監視は、受理するだけで entity の文書も対象になる
- organization、team、member、boundary は KRS111 のまま

### スライス（実装ステップ）

| スライス | 前提 | 独立に出荷できる理由 |
| --- | --- | --- |
| **G** `import` 解決後のモデルからエンティティビューを描く（#4533） | なし | それだけで、複数ファイルのモデルの不具合が直る。1 ファイルのモデルの図は変わらない |
| **F** パネル、テーブルの節、📖、文書の受理（#4532） | G。親の設計のスライス A〜C も要るが、どれもマージ済み | G が無いと、文書の有無が分からず 📖 が出ない。別ファイルの `table` にも届かない |

できるようになること、まだできないことは、親 Issue [#4447](https://github.com/kompiro/karasu/issues/4447) の `## Slice status` に置く。

[#2728](https://github.com/kompiro/karasu/issues/2728) の設計（[#4534](https://github.com/kompiro/karasu/pull/4534)、レビュー前）は、エンティティビューの外部ドメインの枠を畳む状態を `useViewSvg.ts` から `renderEntityView` へ渡すとしている。G を先に入れれば、その状態は usecase ビューの折り畳みと同じ経路でコンパイルに渡せる。逆の順なら、G がその状態も移す。

### 実装の指針

1. **G の core**: `compile-types.ts` の system の結果に `entityView` を足す。`drill-down-svg.ts` の `renderEntityView` を、parse 済みのモデルと用意済みのスタイルシートを受け取る部分に分け、`_compileFromPreparedInput` から呼ぶ。診断の一覧は、`validateProjectEdgeIdUniqueness` の直後、`extractView` と `assignEdgeCanonicalIds` より前に写しておき、それにエンティティビューの診断を足す。後で写すと usecase ビューの線の警告が混ざる
2. **G の app**: `useSystemView.ts` が `entityView` を状態と `result-fingerprint.ts` に含める。`useViewSvg.ts` からエンティティビューを外す。書き出しと「全レイヤー」は残る。`hasEntityView` を D1 の 2 つの条件に分け、ペインは前者、`PreviewViewControls`、`useShareDialog`、`AppShell` は後者を使う。`useDebouncedCompile.ts` が最後の `entityView` の SVG とメタデータも覚える
3. **F の core**: `block-contents.ts` の 3 か所の `kind !== "entity"` を外す。`infra-index.ts` の葉の索引に `link` を足し、`entityView` のメタデータに `mappedTable`（参照、種類、ラベル、`link`、見つかったか）を付ける。ghost の entity もパスで引く地図に入れ、`mappedTable` も付ける。`extractEntityView` がカードごとの文書の一覧を渡し、`corner-buttons.ts` は 📖 と場所の計算でその一覧を見る
4. **F の app**: `PreviewColumn` のエンティティビューのペインに `entityView` のメタデータと、今は渡していない `viewPath`、`svgViewPath`、`systemIds`、`detailsRequest`、`onJumpToEditor` を渡す。`NodeDetailPanel` にテーブルの節を足し、`link` は `LinkList` で出す。`useCardButton.ts` の 1 本か 2 本以上かの判定に、テーブルの文書を含める。Outline の依頼には答えるビューを持たせ、今それを止めている 3 か所を直す: entity の行を除く `useOutline.ts`、依頼で階層が開くとエンティティビューを閉じる `AppShell.tsx`、サブモードの間は依頼を終わらせる `PreviewColumn.tsx`（`useEndUnanswerable`）。文言は i18n に置く
5. **spec**: `syntax.md` / `syntax.ja.md` の「Documents of the project」から entity と関連の例外を外し、`entity` の節に対応するテーブルの文書のことを書く。`docs/tools/` の app の説明も直す
6. **AT**: `docs/acceptance/` に G と F で 1 本ずつ。どれも自動テストで判定する
   - G: `import` したファイルのドメインで切り替えボタンが出て、entity が描かれる
   - G: 別のファイルの entity への関連に ghost が出る。1 ファイルのモデルでは、今と同じ図になる
   - G: `#krs-entity-…` の共有リンクを、複数ファイルのモデルで開ける
   - G: エンティティビューで ghost を押して移る間に、usecase ビューが挟まらず、切り替えボタンも消えない
   - G: エンティティビューからサービスの階層へ、またその逆へ移っても、別の図や空の図が挟まらない
   - G: 構文エラーを入れても最後の図が残り、エラーがエンティティビューの一覧に出る。ドメインに entity が残っていれば、usecase ビューだけの警告は出ない
   - F: entity を押すとパネルが開き、別のファイルに書いた `table` の文書を図の横に開ける
   - F: entity と、関連に書いた文書が開く。無いファイルは `link-file-not-found` になり、📖 が出ない
   - F: 同じ id の `resource` と entity が、それぞれ自分のパネルを開く
   - F: entity とテーブルが同じ文書を `link` すると、📖 は 1 本として直接開く
   - F: `table` が無い、指す先が無い、`link` が無い、の 3 つで、D3 の表のとおりになる
   - F: ghost の本体を押すと移動し、📖 を押すと移動せずに文書が開く
   - F: 同じ id の `resource` がある usecase ビューから、Outline でキーボードだけを使って entity のパネルを開き、閉じると元の場所へ戻る
   - F: `karasu serve` と VS Code のプレビューでも開く
   - F: 「Export SVG」で書き出した図に、ⓘ と 📖 が残らない
7. **ADR 昇格**: F と G を終えたら `docs/adr/4532-entity-detail-panel.md` とし、本ファイルを同じ PR で消す

### 影響範囲・マイグレーション

- `import` を使うモデルでは、これまで無かった切り替えボタンと ghost が出る
- エラーのあるプロジェクトでは、エンティティビューも usecase ビューと同じく、最後の図を残すか空になる。今は `import` のエラーがあっても、開いているファイルだけで描いている
- 比較モードで前と後を入れ替えると、エンティティビューも後の側の図になる
- エンティティビューのカードに、app、`serve`、VS Code で ⓘ、🔗、📖 のボタンが出る。場所は今も空けてあるので、文書の無い図のカードの大きさと線の経路は変わらない
- entity に相対パスの `.md` を `link` しているモデルは、KRS111 の代わりに、文書が開けるか `link-file-not-found` が出る。🔗 の数からも外れる

## 未解決の問い / 決めないこと

- **app の書き出しと「全レイヤー」の `import` 対応。** どちらも、開いているファイルだけから作っている。対象がすべてのビューに及ぶので、ここでは扱わない
- **usecase ビューの `resource Order` から entity の文書を開くこと。** 論理参照なので意味は通るが、まず entity 側を出してから要るかを見る
- **パネルから `database` のキャンバスへ移るボタン。** 文書に届くことが目的なので、今回は足さない
- **organization、team、member の文書。** 親の設計と同じく、先にパネルが要る
