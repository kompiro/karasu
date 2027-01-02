# ADR Topic: renderer

Solid nodes belong to `renderer`; gray dashed nodes are ghosts showing cross-topic references to help navigation.

Other topics: [overview](../graph.md).
```mermaid
flowchart TD
  subgraph renderer["renderer"]
    ADR_21["ADR-21<br/>2 レイヤレンダリングとドリルダウンナビゲーション"]
    ADR_22["ADR-22<br/>SVG エクスポートの 2 フェーズ実装（現在ビュー + Full View 単一ファイル）"]
    ADR_29["ADR-29<br/>Deployment 図の設計判断"]
    ADR_30["ADR-30<br/>アイコンモード — SVG アイコンによるノード表示切り替え"]
    ADR_105["ADR-105<br/>PNG エクスポートは実装しない"]
    ADR_131["ADR-131<br/>KarasuPreviewColumn からの SVG エクスポート責務分離"]
    ADR_328["ADR-328<br/>クロスシステム参照の Ghost System レンダリング"]
    ADR_351["ADR-351<br/>resource shape 自動推論とインフラノード Icon Mode 対応"]
    ADR_392["ADR-392<br/>Deploy 図レイアウト — 階層 DAG レイアウト（Longest Path Layer..."]
    ADR_395["ADR-395<br/>同レイヤー内コンテナ順序の Barycenter ヒューリスティックによる最適化"]
    ADR_458["ADR-458<br/>Architecture レイアウトへの Barycenter + Sub-row wrap ..."]
    ADR_649["ADR-649<br/>draw.io（mxGraph XML）エクスポート — レイアウトの逃げ道"]
    ADR_681["ADR-681<br/>トップレベル service / domain を `(Unassigned)` 擬似システム..."]
    ADR_702["ADR-702<br/>トップレベル infra ブロック（database / queue / storage）を ..."]
    ADR_833["ADR-833<br/>図の凡例（legend）構文をモデル側に追加する"]
    ADR_967["ADR-967<br/>アクター配置 — outgoing edge の最も浅い target に隣接する row へ..."]
    ADR_974["ADR-974<br/>Infra/external ノードを最深 consumer の直下行に引き上げる"]
    ADR_1000["ADR-1000<br/>Icon display mode 用の auto-layout gap 定数を別系統に分ける"]
    ADR_1061["ADR-1061<br/>usecase→resource edge を read/write で視覚的に区別する"]
    ADR_1479["ADR-1479<br/>SVG 図のライト / ダークテーマ対応（パレット引数 + 解決済み色の埋め込み）"]
    ADR_1513["ADR-1513<br/>ドリルダウン深度スコープによる凡例の完全一致切り替え"]
    ADR_1658["ADR-1658<br/>deploy view に service→infra 依存エッジを描く（導出は共有ヘルパーで..."]
    ADR_1724["ADR-1724<br/>system-view の dep ティアを infra 行と external 行に分割する"]
    ADR_1728["ADR-1728<br/>system-view の external サービスをサイド列に配置してエッジ交差を減らす"]
    ADR_1737["ADR-1737<br/>多すぎる兄弟ノードをバランス grid で畳む"]
    ADR_1738["ADR-1738<br/>deploy view は job-only container を専用の job 帯にまとめ..."]
    ADR_1805["ADR-1805<br/>karasu-nest の PNG ラスタライズに resvg-wasm を採用する"]
    ADR_1815["ADR-1815<br/>system view のコンテナをその場で展開する（in-place expansion /..."]
    ADR_1821["ADR-1821<br/>layer toggles — external/infra カテゴリの対話的 collaps..."]
    ADR_1858["ADR-1858<br/>system view を team（owns）軸でグループ化し、折り畳み可能な境界フレームで..."]
    ADR_1859["ADR-1859<br/>grouped system view のエッジを直交ルーティング・集約トランク・交差マークで..."]
    ADR_1872["ADR-1872<br/>category collapse は境界エッジを drop せず stub に re-tar..."]
    ADR_1884["ADR-1884<br/>multi-system root view でも Group by: team を効かせる（..."]
    ADR_1886["ADR-1886<br/>差分モードの Group by で除去ノードを元の team フレームに残し、集約エッジの d..."]
    ADR_1983["ADR-1983<br/>boundary grouping の drill-down 拡張 — 描画レベルとの交差によ..."]
    ADR_2048["ADR-2048<br/>エッジラベルの自動衝突回避 — レンダー後段の label placement post-pass"]
    ADR_2174["ADR-2174<br/>facet overlay — renderer に焼き、多重所属は同心リング、色は既知 fa..."]
    ADR_2200["ADR-2200<br/>未割当 `resource` の描画先は usecase ドリルダウンビューであり、domai..."]
    ADR_2330["ADR-2330<br/>グループ軸とルーティング能力を分離し、両モードを 1 本の候補列で経路づける"]
    ADR_2360["ADR-2360<br/>label placement の障害物にエッジ polyline を加える — 自分の線だけ..."]
    ADR_2366["ADR-2366<br/>node chrome は 1 本のコーナーレーンに畳み、色は色相表から導き、ポートは描画輪郭に置く"]
    ADR_2376["ADR-2376<br/>icon display mode は主導線から外し、移行先が出荷されるまで告知しない rem..."]
    ADR_2394["ADR-2394<br/>external のサイド振り分けは「跨いでいるか」で 2 つの regime に分ける"]
    ADR_2473["ADR-2473<br/>テキストの縦位置は `dominant-baseline` ではなく em 単位の `dy` ..."]
    ADR_2521["ADR-2521<br/>multi-system ルートビューは single-system パイプラインの計算に合わせる"]
    ADR_2593["ADR-2593<br/>キャンバスの空き空間を目的関数にして行幅予算を選ぶ"]
    ADR_2598["ADR-2598<br/>層間チャネルに容量を持たせ、配線の需要を配置へ返す"]
    ADR_2611["ADR-2611<br/>層をまたぐエッジは内部の列へ入り、列の無い行にだけ列を 1 本予約する"]
    ADR_2631["ADR-2631<br/>トランクの合流と分岐を本数で読ませ、交差マークを装飾で潰さない"]
    ADR_2632["ADR-2632<br/>エッジの hover affordance を identity から切り離し、描かれた全エッ..."]
    ADR_2714["ADR-2714<br/>deploy コンテナの id を injective に畳み、ノードとの突き合わせは別の i..."]
    ADR_2756["ADR-2756<br/>root view の各 system フレームは自分の子から導出したエッジ集合を持つ"]
    ADR_2761["ADR-2761<br/>行幅予算の候補ラダーの長さを計測して 8 段にする"]
    ADR_2802["ADR-2802<br/>組み込みアイコンは core が import 時に登録し、解決しない url() は値 va..."]
    ADR_2803["ADR-2803<br/>shape mode のカードデザインアイコンは、ピクトグラムだけを角に置き、テキストは共通ス..."]
    ADR_2823["ADR-2823<br/>ghost entity / ghost domain を外部ドメインごとの枠に入れて焦点の枠..."]
    ADR_2906["ADR-2906<br/>icon display mode は非推奨のまま据え置き、削除する major はまだ決めない"]
    ADR_2917["ADR-2917<br/>複数 system のルートビューは同名ノードを両方描き、要素の id は bare id の..."]
    ADR_2934["ADR-2934<br/>同名ノードの per-node Map は path をキーにし、bare id の見え方は勝..."]
    ADR_2956["ADR-2956<br/>交差ホップを同じ stroke の連続区間ごとに 1 本の `<path>` にまとめる"]
    ADR_2958["ADR-2958<br/>ガターを通るエッジを、共有する端ごとに 1 レーンへ束ねる"]
    ADR_3022["ADR-3022<br/>edge ラベルを段階的に開示する — canvas は置けるラベルだけを描き、全文は foc..."]
    ADR_3026["ADR-3026<br/>同じ行の 2 枚を結ぶエッジを、行の上下の行間チャネルで回す"]
    ADR_3027["ADR-3027<br/>見た目が同じ両方向の edge の組を、card を動かさずに両端に矢印のある 1 本の線で描く"]
    ADR_3034["ADR-3034<br/>エッジラベルの探索範囲は約 90px のまま広げない"]
    ADR_3035["ADR-3035<br/>カードの description は文字数でなく、カードの行に収まる分だけを描く"]
    ADR_3036["ADR-3036<br/>置けなかったラベルの分だけ、行間のチャネルと行内の隙間を開く（候補から選ぶ）"]
    ADR_3088["ADR-3088<br/>行間チャネルのレーンを、run がつながる縦線の向きで並べる"]
    ADR_3090["ADR-3090<br/>交差マーク（ホップ・junction chip・trunk band）をエッジの減光に追随させる"]
    ADR_3132["ADR-3132<br/>ドリルダウンの最上段の上と最下段の下のチャネルを、枠の内側で測る"]
    ADR_3133["ADR-3133<br/>側面列の端点へのエッジは、どの候補も成立しないとき、端点の間の空き列で通す"]
    ADR_3134["ADR-3134<br/>同じ行間チャネルに降りる corridor / mixed route を、チャネルの中で 1..."]
    ADR_3154["ADR-3154<br/>ドリルダウンのガターは枠の内側のカードで測り、足りない幅を枠の側面に予約する"]
    ADR_3155["ADR-3155<br/>ずらしたエッジラベルは既定位置と同じ側に留め、枠の線に掛けない"]
    ADR_3253["ADR-3253<br/>全レイヤー表示のエッジの hover は、アプリが iframe に規則を渡して実現する"]
    ADR_3309["ADR-3309<br/>同じ行の経路が stub の席の取り合いで拒否されたとき、最後の候補で席をカードの幅いっぱいま..."]
    ADR_4096["ADR-4096<br/>system が 2 つ以上ある図でも、どの system の service もその場で展開する"]
    ADR_4098["ADR-4098<br/>自分自身への edge は、ほかの線の経路が決まった後に、カードの角を回る輪で描く"]
    ADR_4135["ADR-4135<br/>ghost edge のラベルは自分の線のそばに置き、空きが無ければ枠の線、ほかの ghost..."]
    ADR_4237["ADR-4237<br/>team は organization から始まるパスで引き、チーム間の依存の表示名だけは重な..."]
    ADR_4286["ADR-4286<br/>書き出した SVG は、svgo の既定の設定を通してもリンクと表示が壊れない形にする"]
    ADR_4347["ADR-4347<br/>表示中のサービスを呼び、そこから呼ばれてもいる別システムのサービスは、左右に 1 枚ずつ描く"]
    ADR_4376["ADR-4376<br/>database・queue・storage は、キーワードを変えずに、user と同じメダリ..."]
    ADR_9005["ADR-9005<br/>SVGアイコンファイルの外部インポート方式"]
    ADR_9007["ADR-9007<br/>インタラクティブ SVG レンダリングと NodeDetailPanel"]
    ADR_9015["ADR-9015<br/>全ビュー統合バンドル SVG（buildAllViewsSvg）"]
  end
  ADR_121["ADR-121<br/>[cli] CLI `karasu render` コマンド"]
  ADR_177["ADR-177<br/>[navigation] ノードクリック UX — ドリルダウンと Cmd/Ctrl+Click エディタジャンプ"]
  ADR_218["ADR-218<br/>[vscode] VSCode Phase 3.5 — Webview ドリルダウンナビゲーション"]
  ADR_299["ADR-299<br/>[vscode] VSCode プレビュー Icon Mode トグル — Extension Host 管理 ..."]
  ADR_316["ADR-316<br/>[resolver] `database` / `queue` / `storage` を system 直下のファ..."]
  ADR_412["ADR-412<br/>[parser] トップレベル service の Named Import — スタブ補完 + エッジ参照によ..."]
  ADR_422["ADR-422<br/>[navigation] クロスナビゲーション時のアトミックなハイライト適用"]
  ADR_650["ADR-650<br/>[app-ui] グラフィカル diff ビューア"]
  ADR_1046["ADR-1046<br/>[parser] usecase 内 resource に CRUD operations プロパティを追加する"]
  ADR_1974["ADR-1974<br/>[parser] system view の意味的クラスタを宣言する `boundary` 構文と `bound..."]
  ADR_2036["ADR-2036<br/>[parser] boundary をスコープ内に宣言する — 「層ごとの関心事」としての boundary 再定義"]
  ADR_2065["ADR-2065<br/>[core-concepts] 語彙 register の確定 — tag / annotation をツール語彙に閉じ、fa..."]
  ADR_2120["ADR-2120<br/>[app-ui] bulk collapse は描画済みフレームの集合で駆動し、Group-by 軸の増加に無改..."]
  ADR_2173["ADR-2173<br/>[parser] facet の文法と model 層 — 診断は resolver 側、カタログには載せる、m..."]
  ADR_2269["ADR-2269<br/>[styling] team フレームの色は team カードと同じセレクタで指定する — `team` / `#..."]
  ADR_2550["ADR-2550<br/>[parser] nodePathIndex の多重判定を collect-then-decide にして宣言順..."]
  ADR_2818["ADR-2818<br/>[navigation] クロスナビゲーションのハイライトは、手渡す側が名指した 1 つの属性でノード id を突き合わせる"]
  ADR_2935["ADR-2935<br/>[navigation] 1 つのノードを指す受け渡しは id とパスを運び、カードとの突き合わせは app の 1 か..."]
  ADR_2995["ADR-2995<br/>[project] ギャラリーの公開投稿の OGP 画像を要求時に描き、保存せず edge のキャッシュに置く"]
  ADR_9008["ADR-9008<br/>[parser] AST 再構成 — Discriminated Union とプロパティブロック"]
  ADR_9009["ADR-9009<br/>[app-ui] ツールバーボタンはアイコン+テキストラベル必須"]
  ADR_9011["ADR-9011<br/>[app-ui] Editor 診断表示 — Monaco マーカー + Preview エラーオーバーレイ"]
  ADR_22 --> ADR_21
  ADR_22 --> ADR_9007
  ADR_22 --> ADR_9009
  ADR_131 --> ADR_22
  ADR_351 --> ADR_316
  ADR_351 --> ADR_30
  ADR_392 --> ADR_29
  ADR_395 --> ADR_392
  ADR_458 --> ADR_392
  ADR_458 --> ADR_395
  ADR_681 --> ADR_412
  ADR_702 --> ADR_681
  ADR_702 --> ADR_316
  ADR_1061 --> ADR_1046
  ADR_2174 --> ADR_2065
  ADR_2174 --> ADR_2173
  ADR_2611 --> ADR_2598
  ADR_2917 --> ADR_1884
  ADR_2917 --> ADR_2714
  ADR_2934 --> ADR_2917
  ADR_2934 --> ADR_2550
  ADR_2958 --> ADR_2631
  ADR_4237 --> ADR_2934
  ADR_9007 --> ADR_9008
  ADR_9007 --> ADR_21
  ADR_9015 --> ADR_22
  ADR_121 --> ADR_9015
  ADR_177 --> ADR_9007
  ADR_218 --> ADR_9007
  ADR_299 --> ADR_30
  ADR_422 --> ADR_9007
  ADR_650 --> ADR_21
  ADR_1974 --> ADR_1858
  ADR_2036 --> ADR_1974
  ADR_2036 --> ADR_1983
  ADR_2120 --> ADR_1858
  ADR_2120 --> ADR_1821
  ADR_2173 --> ADR_2065
  ADR_2269 --> ADR_1858
  ADR_2818 --> ADR_2714
  ADR_2935 --> ADR_2917
  ADR_2935 --> ADR_2818
  ADR_2995 --> ADR_1805
  ADR_9011 --> ADR_9007
  ADR_2906 -.supersedes.-> ADR_2376

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_21 accepted
  class ADR_22 accepted
  class ADR_29 accepted
  class ADR_30 accepted
  class ADR_105 not_adopted
  class ADR_131 accepted
  class ADR_328 accepted
  class ADR_351 accepted
  class ADR_392 accepted
  class ADR_395 accepted
  class ADR_458 accepted
  class ADR_649 accepted
  class ADR_681 accepted
  class ADR_702 accepted
  class ADR_833 accepted
  class ADR_967 accepted
  class ADR_974 accepted
  class ADR_1000 accepted
  class ADR_1061 accepted
  class ADR_1479 accepted
  class ADR_1513 accepted
  class ADR_1658 accepted
  class ADR_1724 accepted
  class ADR_1728 accepted
  class ADR_1737 accepted
  class ADR_1738 accepted
  class ADR_1805 accepted
  class ADR_1815 accepted
  class ADR_1821 accepted
  class ADR_1858 accepted
  class ADR_1859 accepted
  class ADR_1872 accepted
  class ADR_1884 accepted
  class ADR_1886 accepted
  class ADR_1983 accepted
  class ADR_2048 accepted
  class ADR_2174 accepted
  class ADR_2200 accepted
  class ADR_2330 accepted
  class ADR_2360 accepted
  class ADR_2366 accepted
  class ADR_2376 superseded
  class ADR_2394 accepted
  class ADR_2473 accepted
  class ADR_2521 accepted
  class ADR_2593 accepted
  class ADR_2598 accepted
  class ADR_2611 accepted
  class ADR_2631 accepted
  class ADR_2632 accepted
  class ADR_2714 accepted
  class ADR_2756 accepted
  class ADR_2761 accepted
  class ADR_2802 accepted
  class ADR_2803 accepted
  class ADR_2823 accepted
  class ADR_2906 accepted
  class ADR_2917 accepted
  class ADR_2934 accepted
  class ADR_2956 accepted
  class ADR_2958 accepted
  class ADR_3022 accepted
  class ADR_3026 accepted
  class ADR_3027 accepted
  class ADR_3034 not_adopted
  class ADR_3035 accepted
  class ADR_3036 accepted
  class ADR_3088 accepted
  class ADR_3090 accepted
  class ADR_3132 accepted
  class ADR_3133 accepted
  class ADR_3134 accepted
  class ADR_3154 accepted
  class ADR_3155 accepted
  class ADR_3253 accepted
  class ADR_3309 accepted
  class ADR_4096 accepted
  class ADR_4098 accepted
  class ADR_4135 accepted
  class ADR_4237 accepted
  class ADR_4286 accepted
  class ADR_4347 accepted
  class ADR_4376 accepted
  class ADR_9005 accepted
  class ADR_9007 accepted
  class ADR_9015 accepted
  class ADR_121 ghost
  class ADR_177 ghost
  class ADR_218 ghost
  class ADR_299 ghost
  class ADR_316 ghost
  class ADR_412 ghost
  class ADR_422 ghost
  class ADR_650 ghost
  class ADR_1046 ghost
  class ADR_1974 ghost
  class ADR_2036 ghost
  class ADR_2065 ghost
  class ADR_2120 ghost
  class ADR_2173 ghost
  class ADR_2269 ghost
  class ADR_2550 ghost
  class ADR_2818 ghost
  class ADR_2935 ghost
  class ADR_2995 ghost
  class ADR_9008 ghost
  class ADR_9009 ghost
  class ADR_9011 ghost
```
