# ADR Topic: app-ui

Solid nodes belong to `app-ui`; gray dashed nodes are ghosts showing cross-topic references to help navigation.

Other topics: [overview](../graph.md).
```mermaid
flowchart TD
  subgraph app-ui["app-ui"]
    ADR_104["ADR-104<br/>system セレクタUIを採用しない"]
    ADR_164["ADR-164<br/>ツールバーボタンの表示ルール"]
    ADR_307["ADR-307<br/>ツールバーボタンの actionable 修飾クラス"]
    ADR_357["ADR-357<br/>ProjectSelector の Rename 操作 — インライン入力欄パターン"]
    ADR_455["ADR-455<br/>EditPaneToolbar — LeftPane アクションボタンの専用ツールバーへの集約"]
    ADR_465["ADR-465<br/>`EditArea` コンポーネント新設と sidebar-toggle のサイドバーエリアへの移動"]
    ADR_607["ADR-607<br/>DetailPanel は常に1つだけ表示する"]
    ADR_650["ADR-650<br/>グラフィカル diff ビューア"]
    ADR_706["ADR-706<br/>`KarasuPreviewColumn` を `PreviewColumn` にリネーム"]
    ADR_739["ADR-739<br/>Diff ペースト入力の UI 配置とストレージ方式"]
    ADR_766["ADR-766<br/>空ビューを避けるための自動タブ切替（system > deploy > org）"]
    ADR_811["ADR-811<br/>プレビューのエントリは「開いている .krs ファイル」"]
    ADR_813["ADR-813<br/>ユーザー向け文字列はデフォルトで i18n を通す"]
    ADR_1076["ADR-1076<br/>GUI 駆動の `.krs.style` 編集 — Preview コンテキストメニューから ..."]
    ADR_1108["ADR-1108<br/>アクティビティバー + サイドバー構造の導入"]
    ADR_1122["ADR-1122<br/>エディタ・プレビュー間のドラッグハンドル"]
    ADR_1142["ADR-1142<br/>GUI 駆動の `.krs.style` 編集 — 単一プロパティ rule は in-pla..."]
    ADR_1144["ADR-1144<br/>GUI コンテキストメニューの append 先解決 — `.krs.style` 直接編集時..."]
    ADR_1148["ADR-1148<br/>FileTree の外部書き込み反映 — ObservableFileSystemProvid..."]
    ADR_1150["ADR-1150<br/>Editor バッファの外部書き込み追従 — 差分検出ベースの auto-refresh"]
    ADR_1179["ADR-1179<br/>Monaco undo stack 統合 — `@monaco-editor/react` 経..."]
    ADR_1344["ADR-1344<br/>`examples/feature-samples/` を built-in ProjectM..."]
    ADR_1368["ADR-1368<br/>shadcn/ui と Tailwind v4 を packages/app に採用する"]
    ADR_1400["ADR-1400<br/>EdgeContextMenu の direction メニューは shadcn Dropdo..."]
    ADR_1408["ADR-1408<br/>App サイドバーに AST Outline ビューを追加する"]
    ADR_1410["ADR-1410<br/>Outline ビューはアクティブビューの AST に追従する"]
    ADR_1411["ADR-1411<br/>App キーボードショートカットはコマンドレジストリを基盤にする"]
    ADR_1415["ADR-1415<br/>Outline ビューはタグ駆動アイコン variant を core 共有関数で解決する"]
    ADR_1421["ADR-1421<br/>App コマンドパレットはコマンドレジストリを列挙する"]
    ADR_1463["ADR-1463<br/>translate を core に移設し App でクライアントサイド変換として提供する"]
    ADR_1468["ADR-1468<br/>overlay/portal surface の z-index を文書化されたトークンスケー..."]
    ADR_1469["ADR-1469<br/>コマンドパレットのコマンド名は当面 i18n せず、解説追加時にまとめて対応する"]
    ADR_1470["ADR-1470<br/>app.css をモジュール分割し、トークン層でライトテーマを提供する"]
    ADR_1646["ADR-1646<br/>gallery の example は id 指定・固定 origin fetch で app..."]
    ADR_1955["ADR-1955<br/>全 service をその場一括展開する — Collapse all / Expand al..."]
    ADR_2120["ADR-2120<br/>bulk collapse は描画済みフレームの集合で駆動し、Group-by 軸の増加に無改..."]
    ADR_2193["ADR-2193<br/>テーマの文字色トークンは載りうる全 surface で AA を満たす値に揃える"]
    ADR_2316["ADR-2316<br/>experimental notation は Reference に載せ、experimen..."]
    ADR_2317["ADR-2317<br/>プレビューの操作を 2 面に分ける — 図を変える操作はドリルパスの行、持ち出す操作はツールバー"]
    ADR_2461["ADR-2461<br/>色の上の文字は per-theme のインクで、半透明クロームの上の文字は合成後の色で判定する"]
    ADR_2535["ADR-2535<br/>日本語判定は主要サブタグの完全一致で行い、Windows の言語名だけを明示的に許す"]
    ADR_3179["ADR-3179<br/>app の診断は図に重ねず、図の下の 1 つの一覧に出す"]
    ADR_3181["ADR-3181<br/>focus canvas は、線の区間を詰め、0.75 倍までの縮小で接続先の名前まで読める大..."]
    ADR_3598["ADR-3598<br/>初回体験のツアーを localStorage の記録と入口の URL で再開し、deep li..."]
    ADR_3599["ADR-3599<br/>初回体験のツアーは、ステップが頼んだ操作をしたことを示すだけで、進むのは訪問者に任せる"]
    ADR_3600["ADR-3600<br/>初回体験の Understand と Evolve を同じ機構のガイドにし、シーンは開いている..."]
    ADR_3601["ADR-3601<br/>Design a service split のガイドに給与システムの題材を同梱し、Step ..."]
    ADR_3689["ADR-3689<br/>フィードバックは GitHub Discussions の Feedback カテゴリで受け、..."]
    ADR_3883["ADR-3883<br/>プレビューの図をペインの縦にも収め、「全体を表示」で戻せるようにする"]
    ADR_3932["ADR-3932<br/>図の上に開く面は開いた元の面の 1 つ上に出し、Esc は 1 つずつ閉じる。線の説明とリンク..."]
    ADR_4060["ADR-4060<br/>プレビューの図の上のドラッグは文字を選択せず、Relations のラベルは描かれる幅に合わせ..."]
    ADR_4075["ADR-4075<br/>別のタブで変わったファイルは、ディスクと比べて気づき、未保存の編集が無ければ読み直し、あれば差..."]
    ADR_4289["ADR-4289<br/>自動タブ切替はファイルを開くたびに 1 回、そのファイルのコンパイル結果で行う"]
    ADR_4478["ADR-4478<br/>別のタブの書き込みは BroadcastChannel の知らせで追い、届かなかった分はタブに..."]
    ADR_4495["ADR-4495<br/>文字の場所が無いカードと線の操作だけを、アイコンだけで表示する"]
    ADR_4523["ADR-4523<br/>図と focus canvas は Tab で 1 回だけ止まり、中は矢印キーで動く"]
    ADR_9009["ADR-9009<br/>ツールバーボタンはアイコン+テキストラベル必須"]
    ADR_9010["ADR-9010<br/>MemoryMode と ProjectMode の統一 — Reducer + `Karas..."]
    ADR_9011["ADR-9011<br/>Editor 診断表示 — Monaco マーカー + Preview エラーオーバーレイ"]
    ADR_9016["ADR-9016<br/>Reference パネルの図種別コンテキスト対応"]
    ADR_9018["ADR-9018<br/>ProjectMode 初期コンテンツ — `examples/ec-platform` から..."]
  end
  ADR_14["ADR-14<br/>[core-concepts] Organization 図（organization / team / member）の追加"]
  ADR_21["ADR-21<br/>[renderer] 2 レイヤレンダリングとドリルダウンナビゲーション"]
  ADR_22["ADR-22<br/>[renderer] SVG エクスポートの 2 フェーズ実装（現在ビュー + Full View 単一ファイル）"]
  ADR_34["ADR-34<br/>[chat-ai] i18n ロールアウト — 英語 / 日本語の UI・診断・Chat"]
  ADR_461["ADR-461<br/>[project] Export Project as ZIP — `fflate` による OPFS エクスポート"]
  ADR_462["ADR-462<br/>[project] Import Project from ZIP — `fflate` 再利用 + トップレベル除去"]
  ADR_740["ADR-740<br/>[project] OPFS 履歴スナップショットを diff 比較ソースにする"]
  ADR_1096["ADR-1096<br/>[edges] `.krs.style` の `edge#<id>` セレクタ — base ID + opt..."]
  ADR_1417["ADR-1417<br/>[vscode] LSP / CLI の i18n — 互換ブリッジ廃止と @karasu-tools/i18n..."]
  ADR_1821["ADR-1821<br/>[renderer] layer toggles — external/infra カテゴリの対話的 collaps..."]
  ADR_1858["ADR-1858<br/>[renderer] system view を team（owns）軸でグループ化し、折り畳み可能な境界フレームで..."]
  ADR_9006["ADR-9006<br/>[project] プロジェクトとファイルシステム抽象化 — `FileSystemProvider` + OPFS"]
  ADR_9007["ADR-9007<br/>[renderer] インタラクティブ SVG レンダリングと NodeDetailPanel"]
  ADR_9019["ADR-9019<br/>[edges] `.krs.style` の edge `direction` プロパティ — 矢印の流れる向..."]
  ADR_357 --> ADR_9006
  ADR_455 --> ADR_9009
  ADR_650 --> ADR_21
  ADR_739 --> ADR_650
  ADR_813 --> ADR_34
  ADR_1150 --> ADR_1148
  ADR_2120 --> ADR_1858
  ADR_2120 --> ADR_1821
  ADR_2461 --> ADR_2193
  ADR_2535 --> ADR_1417
  ADR_9011 --> ADR_9007
  ADR_14 --> ADR_9009
  ADR_22 --> ADR_21
  ADR_22 --> ADR_9007
  ADR_22 --> ADR_9009
  ADR_461 --> ADR_9006
  ADR_461 --> ADR_357
  ADR_462 --> ADR_357
  ADR_462 --> ADR_9018
  ADR_462 --> ADR_461
  ADR_740 --> ADR_650
  ADR_1096 --> ADR_1142
  ADR_1417 --> ADR_34
  ADR_9007 --> ADR_21
  ADR_9019 --> ADR_1142
  ADR_9019 --> ADR_1096
  ADR_1142 -.supersedes.-> ADR_1076

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_104 not_adopted
  class ADR_164 accepted
  class ADR_307 accepted
  class ADR_357 accepted
  class ADR_455 accepted
  class ADR_465 accepted
  class ADR_607 accepted
  class ADR_650 accepted
  class ADR_706 accepted
  class ADR_739 accepted
  class ADR_766 accepted
  class ADR_811 accepted
  class ADR_813 accepted
  class ADR_1076 superseded
  class ADR_1108 accepted
  class ADR_1122 accepted
  class ADR_1142 accepted
  class ADR_1144 accepted
  class ADR_1148 accepted
  class ADR_1150 accepted
  class ADR_1179 accepted
  class ADR_1344 accepted
  class ADR_1368 accepted
  class ADR_1400 accepted
  class ADR_1408 accepted
  class ADR_1410 accepted
  class ADR_1411 accepted
  class ADR_1415 accepted
  class ADR_1421 accepted
  class ADR_1463 accepted
  class ADR_1468 accepted
  class ADR_1469 accepted
  class ADR_1470 accepted
  class ADR_1646 accepted
  class ADR_1955 accepted
  class ADR_2120 accepted
  class ADR_2193 accepted
  class ADR_2316 accepted
  class ADR_2317 accepted
  class ADR_2461 accepted
  class ADR_2535 accepted
  class ADR_3179 accepted
  class ADR_3181 accepted
  class ADR_3598 accepted
  class ADR_3599 accepted
  class ADR_3600 accepted
  class ADR_3601 accepted
  class ADR_3689 accepted
  class ADR_3883 accepted
  class ADR_3932 accepted
  class ADR_4060 accepted
  class ADR_4075 accepted
  class ADR_4289 accepted
  class ADR_4478 accepted
  class ADR_4495 accepted
  class ADR_4523 accepted
  class ADR_9009 accepted
  class ADR_9010 accepted
  class ADR_9011 accepted
  class ADR_9016 accepted
  class ADR_9018 accepted
  class ADR_14 ghost
  class ADR_21 ghost
  class ADR_22 ghost
  class ADR_34 ghost
  class ADR_461 ghost
  class ADR_462 ghost
  class ADR_740 ghost
  class ADR_1096 ghost
  class ADR_1417 ghost
  class ADR_1821 ghost
  class ADR_1858 ghost
  class ADR_9006 ghost
  class ADR_9007 ghost
  class ADR_9019 ghost
```
