# ADR Topic: resolver

Solid nodes belong to `resolver`; gray dashed nodes are ghosts showing cross-topic references to help navigation.

Other topics: [overview](../graph.md).
```mermaid
flowchart TD
  subgraph resolver["resolver"]
    ADR_237["ADR-237<br/>Domain Drift Detection — 検出スコープと検出キー"]
    ADR_287["ADR-287<br/>循環依存の検出と `KrsEdge.cyclic` フラグによる視覚化"]
    ADR_316["ADR-316<br/>`database` / `queue` / `storage` を system 直下のファ..."]
    ADR_477["ADR-477<br/>移行期における重複ドメイン ID の共存を `@deprecated` + `@migrati..."]
    ADR_1381["ADR-1381<br/>マルチファイル import の意味論 — whole-file import / syste..."]
    ADR_1570["ADR-1570<br/>共有 infra fan-in を info 診断として通知する"]
    ADR_1819["ADR-1819<br/>infra leaf のドメイン所有を entity から導出し cross-domain ス..."]
    ADR_2075["ADR-2075<br/>宣言スコープで描画できない edge endpoint を診断する — peer はノードイン..."]
    ADR_2078["ADR-2078<br/>物理参照の存在検査は診断、物理層の回復度は coverage — 主張の種類で置き場を分ける"]
    ADR_2184["ADR-2184<br/>同じモデリング状態を表す配置には同じ診断を出す — `system` 直下の domain に..."]
    ADR_2410["ADR-2410<br/>import 結合の存在検査は未解決 import が残る file では判定しない（inva..."]
    ADR_2442["ADR-2442<br/>owns の存在検査は kind を問わない（system は kind 拒否として報告し、i..."]
    ADR_2596["ADR-2596<br/>nodePathIndex はマージ後のモデルで再構築し、多重判定は宣言単位で行う"]
    ADR_2791["ADR-2791<br/>`KrsEdge.cyclic` をモデル構築時に導出し、`analyze()` を読むだけの..."]
    ADR_3720["ADR-3720<br/>既にあるブロックに届くどの import も S3 で値を決め、中身の無い service の..."]
    ADR_3726["ADR-3726<br/>import 先で解決しうる参照の警告 4 種は import が残る file で判定せず、..."]
    ADR_3762["ADR-3762<br/>診断が指すほかの宣言は、役割の付いた場所の配列 related で持つ"]
    ADR_3809["ADR-3809<br/>再オープンした system のタグ・アノテーション・facets・link は、どれかを選ば..."]
    ADR_3847["ADR-3847<br/>import のマージは自分が作ったブロックにだけ書き込み、ほかのブロックはコピーしてから書き換える"]
    ADR_4047["ADR-4047<br/>素の id の import は、ファイルのほかの import をすべて merge したあ..."]
    ADR_4048["ADR-4048<br/>import で届いたノードが既にある id と出会ったときの扱いを、import の形によら..."]
    ADR_4234["ADR-4234<br/>再オープンした database / queue / storage の値は、system と..."]
    ADR_4389["ADR-4389<br/>循環に入る edge を強連結成分で決め、警告はかたまりごとに 1 件にする"]
    ADR_4404["ADR-4404<br/>循環は同じ親の子どうしの edge をまとめて探し、赤く描くのは system の直接の子の間..."]
    ADR_4417["ADR-4417<br/>循環の警告は domain の呼び出しと system の外の node も数え、赤く描くのは..."]
  end
  ADR_351["ADR-351<br/>[renderer] resource shape 自動推論とインフラノード Icon Mode 対応"]
  ADR_496["ADR-496<br/>[parser] ブロック内エッジの暗黙 source 簡略記法"]
  ADR_517["ADR-517<br/>[styling] 親サービスのアノテーションを子ノードに継承する"]
  ADR_702["ADR-702<br/>[renderer] トップレベル infra ブロック（database / queue / storage）を ..."]
  ADR_1314["ADR-1314<br/>[build] .krs / .krs.style を v1.0 として凍結する（ハイブリッド版管理）"]
  ADR_1386["ADR-1386<br/>[core-concepts] karasu はスタイル流派を規定せず、流派が smell と呼ぶ構造は `info` 診断で..."]
  ADR_1567["ADR-1567<br/>[parser] 規則と診断を分離し、診断カタログで完全性を担保する"]
  ADR_1870["ADR-1870<br/>[core-concepts] ドメインエンティティと関連のモデリング（v1）— 非目標「DB スキーマ」の線引き直し"]
  ADR_2088["ADR-2088<br/>[parser] ノード参照は全サイトで同じ path 記法を受理し、接尾辞規則で解決する"]
  ADR_2165["ADR-2165<br/>[parser] 論理ノードの containment 規則は `canContain` を唯一の定義とし、違反..."]
  ADR_9003["ADR-9003<br/>[core-concepts] 論理構造と物理構造の分離"]
  ADR_237 --> ADR_9003
  ADR_1819 --> ADR_1870
  ADR_1819 --> ADR_316
  ADR_2075 --> ADR_1567
  ADR_2075 --> ADR_1386
  ADR_2075 --> ADR_1314
  ADR_2184 --> ADR_2165
  ADR_2184 --> ADR_1314
  ADR_2442 --> ADR_2410
  ADR_351 --> ADR_316
  ADR_496 --> ADR_477
  ADR_517 --> ADR_477
  ADR_702 --> ADR_316
  ADR_2165 --> ADR_1314
  ADR_2791 -.supersedes.-> ADR_287
  ADR_2088 -.supersedes.-> ADR_2075

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_237 accepted
  class ADR_287 superseded
  class ADR_316 accepted
  class ADR_477 accepted
  class ADR_1381 accepted
  class ADR_1570 accepted
  class ADR_1819 accepted
  class ADR_2075 superseded
  class ADR_2078 accepted
  class ADR_2184 accepted
  class ADR_2410 accepted
  class ADR_2442 accepted
  class ADR_2596 accepted
  class ADR_2791 accepted
  class ADR_3720 accepted
  class ADR_3726 accepted
  class ADR_3762 accepted
  class ADR_3809 accepted
  class ADR_3847 accepted
  class ADR_4047 accepted
  class ADR_4048 accepted
  class ADR_4234 accepted
  class ADR_4389 accepted
  class ADR_4404 accepted
  class ADR_4417 accepted
  class ADR_351 ghost
  class ADR_496 ghost
  class ADR_517 ghost
  class ADR_702 ghost
  class ADR_1314 ghost
  class ADR_1386 ghost
  class ADR_1567 ghost
  class ADR_1870 ghost
  class ADR_2088 ghost
  class ADR_2165 ghost
  class ADR_9003 ghost
```
