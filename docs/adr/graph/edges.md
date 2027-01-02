# ADR Topic: edges

Solid nodes belong to `edges`; gray dashed nodes are ghosts showing cross-topic references to help navigation.

Other topics: [overview](../graph.md).
```mermaid
flowchart TD
  subgraph edges["edges"]
    ADR_285["ADR-285<br/>クロスシステムサービス参照 — ドット記法（`SystemId.ServiceId`）"]
    ADR_445["ADR-445<br/>Domain 間エッジと `[implicit]` 自動タグによる暗黙サービスエッジ"]
    ADR_460["ADR-460<br/>サービスドリルダウンビューでの Ghost Domain エッジ表示"]
    ADR_463["ADR-463<br/>集約された暗黙エッジの詳細パネル — SVG 属性埋め込み方式"]
    ADR_510["ADR-510<br/>Implicit エッジにおける sync/async の視覚的区別"]
    ADR_968["ADR-968<br/>Skip-layer エッジの直交チャネルルーティング"]
    ADR_1064["ADR-1064<br/>エッジの border-style に dotted を追加してユーザーが第3の線スタイル軸を..."]
    ADR_1096["ADR-1096<br/>`.krs.style` の `edge#<id>` セレクタ — base ID + opt..."]
    ADR_1135["ADR-1135<br/>edge `direction: left` / `direction: right` の l..."]
    ADR_1184["ADR-1184<br/>edge `label-position` / `label-offset` プロパティ — ..."]
    ADR_1185["ADR-1185<br/>同一ペア間の並列エッジ束ね"]
    ADR_1492["ADR-1492<br/>stroke-style をエッジ線スタイルの正準プロパティとして採用する"]
    ADR_1554["ADR-1554<br/>エッジコンテキストメニューへの authored ラベル表示と data-edge-label..."]
    ADR_1911["ADR-1911<br/>エンティティビューの cross-domain 関連は限定子付き参照 + ghost で表示する"]
    ADR_2209["ADR-2209<br/>エッジのプロパティブロックを additive に足し、位置引数 label は正式な sho..."]
    ADR_2223["ADR-2223<br/>service ブロックに書いたエッジは、その service をノードとして描くビューに描画する"]
    ADR_2477["ADR-2477<br/>並列エッジの perpendicular nudge は「重なっているか」で判定する"]
    ADR_2501["ADR-2501<br/>起点スコープに反するエッジ宣言はどのビューにも描画しない"]
    ADR_3480["ADR-3480<br/>edge の canonical id（base form）は `.krs.style` で読..."]
    ADR_3655["ADR-3655<br/>エッジの宛先はモデルを作るときに 1 回だけ決め、宛先があるエッジは描くか報告する"]
    ADR_3702["ADR-3702<br/>解決済み edge スタイルの kind 無しキーと kind 付きキーを重ならないようにする"]
    ADR_4050["ADR-4050<br/>ブロックは自分の子どうしのエッジを自分のビューに描き、描けないエッジのヒントは直し方をそのまま..."]
    ADR_4102["ADR-4102<br/>比較モードは辺を両端・種類・書かれたラベルで 1 本ずつ対応付け、ラベルか種類が変わった辺は消..."]
    ADR_4385["ADR-4385<br/>循環に入る edge も、ほかの edge と同じ配線に載せる"]
    ADR_4493["ADR-4493<br/>線のスタイルは、セレクターが見分ける線ごとに持つ"]
    ADR_4497["ADR-4497<br/>deploy の図も、書いた edge を 1 本ずつ描く"]
    ADR_9019["ADR-9019<br/>`.krs.style` の edge `direction` プロパティ — 矢印の流れる向..."]
  end
  ADR_19["ADR-19<br/>[parser] ID 必須化と `label` のプロパティ化"]
  ADR_281["ADR-281<br/>[parser] ワイルドカードインポートと2パス解決の採用"]
  ADR_438["ADR-438<br/>[parser] `.krs` フォーマッター — トークン列ベースでコメント保持"]
  ADR_1142["ADR-1142<br/>[app-ui] GUI 駆動の `.krs.style` 編集 — 単一プロパティ rule は in-pla..."]
  ADR_1314["ADR-1314<br/>[build] .krs / .krs.style を v1.0 として凍結する（ハイブリッド版管理）"]
  ADR_285 --> ADR_281
  ADR_460 --> ADR_445
  ADR_463 --> ADR_445
  ADR_510 --> ADR_445
  ADR_1096 --> ADR_1142
  ADR_1135 --> ADR_9019
  ADR_1911 --> ADR_460
  ADR_2209 --> ADR_19
  ADR_2209 --> ADR_1314
  ADR_2209 --> ADR_438
  ADR_9019 --> ADR_1142
  ADR_9019 --> ADR_1096

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_285 accepted
  class ADR_445 accepted
  class ADR_460 accepted
  class ADR_463 accepted
  class ADR_510 accepted
  class ADR_968 accepted
  class ADR_1064 accepted
  class ADR_1096 accepted
  class ADR_1135 accepted
  class ADR_1184 accepted
  class ADR_1185 accepted
  class ADR_1492 accepted
  class ADR_1554 accepted
  class ADR_1911 accepted
  class ADR_2209 accepted
  class ADR_2223 accepted
  class ADR_2477 accepted
  class ADR_2501 accepted
  class ADR_3480 accepted
  class ADR_3655 accepted
  class ADR_3702 accepted
  class ADR_4050 accepted
  class ADR_4102 accepted
  class ADR_4385 accepted
  class ADR_4493 accepted
  class ADR_4497 accepted
  class ADR_9019 accepted
  class ADR_19 ghost
  class ADR_281 ghost
  class ADR_438 ghost
  class ADR_1142 ghost
  class ADR_1314 ghost
```
