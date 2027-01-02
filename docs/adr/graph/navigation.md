# ADR Topic: navigation

Solid nodes belong to `navigation`; gray dashed nodes are ghosts showing cross-topic references to help navigation.

Other topics: [overview](../graph.md).
```mermaid
flowchart TD
  subgraph navigation["navigation"]
    ADR_110["ADR-110<br/>Permanent Link — `nodePathIndex` と URL hash の 2..."]
    ADR_177["ADR-177<br/>ノードクリック UX — ドリルダウンと Cmd/Ctrl+Click エディタジャンプ"]
    ADR_226["ADR-226<br/>Drill-down 収集ロジック統一 — `HierarchyNode` 型 + 高階関数"]
    ADR_278["ADR-278<br/>ブラウザ履歴ナビゲーション — URL hash による drill-down 同期"]
    ADR_321["ADR-321<br/>プロジェクト URL ナビゲーション — `/projects/<uuid>` パスネーム方式"]
    ADR_422["ADR-422<br/>クロスナビゲーション時のアトミックなハイライト適用"]
    ADR_425["ADR-425<br/>ブラウザ履歴でのハイライト復元 — hash コロン拡張"]
    ADR_429["ADR-429<br/>マルチファイルプロジェクトでのクロスファイルナビゲーション"]
    ADR_1094["ADR-1094<br/>ActiveView を追加するときは URL hash 対応もセットで行う"]
    ADR_1827["ADR-1827<br/>Deep permalink — 構造要素 / view への深いパーマリンク"]
    ADR_1828["ADR-1828<br/>repo-backed + ref-pinned permalink（nest Phase 2..."]
    ADR_1961["ADR-1961<br/>permalink を bare `/<owner>/<repo>` で配信し、`/r/` p..."]
    ADR_2249["ADR-2249<br/>permalink 面と karasu-nest の境界 — 解決は本体、生成は nest、合..."]
    ADR_2259["ADR-2259<br/>repo-backed permalink の payload 上限 — degrade せず..."]
    ADR_2818["ADR-2818<br/>クロスナビゲーションのハイライトは、手渡す側が名指した 1 つの属性でノード id を突き合わせる"]
    ADR_2935["ADR-2935<br/>1 つのノードを指す受け渡しは id とパスを運び、カードとの突き合わせは app の 1 か..."]
    ADR_3059["ADR-3059<br/>focus canvas では、子を持つカードごとにボタンを付け、そこから下の階層へ降りる"]
    ADR_3113["ADR-3113<br/>system の段のない path は、トップレベルのノードとして先に解決する"]
    ADR_3285["ADR-3285<br/>deep link の復元は、索引の中身ではなく、開いたファイルのコンパイルが済んだことを待つ"]
    ADR_4138["ADR-4138<br/>ドリルダウンのアンカーは全言語の文字と数字を残し、2 つの id が共有するアンカーは最初のレ..."]
    ADR_4241["ADR-4241<br/>team のアンカーは organization と team の id で書き、team の..."]
    ADR_4357["ADR-4357<br/>トップレベルのノードの path は擬似 system の段を省き、同じ id の syste..."]
  end
  ADR_211["ADR-211<br/>[parser] `compile()` API 統一 — Discriminated Union による戻り値型"]
  ADR_412["ADR-412<br/>[parser] トップレベル service の Named Import — スタブ補完 + エッジ参照によ..."]
  ADR_2714["ADR-2714<br/>[renderer] deploy コンテナの id を injective に畳み、ノードとの突き合わせは別の i..."]
  ADR_2917["ADR-2917<br/>[renderer] 複数 system のルートビューは同名ノードを両方描き、要素の id は bare id の..."]
  ADR_2996["ADR-2996<br/>[vscode] VS Code 拡張の preview は app の viewer を webview で動..."]
  ADR_9007["ADR-9007<br/>[renderer] インタラクティブ SVG レンダリングと NodeDetailPanel"]
  ADR_177 --> ADR_9007
  ADR_177 --> ADR_2996
  ADR_278 --> ADR_110
  ADR_321 --> ADR_278
  ADR_321 --> ADR_110
  ADR_422 --> ADR_9007
  ADR_425 --> ADR_422
  ADR_425 --> ADR_278
  ADR_429 --> ADR_412
  ADR_429 --> ADR_211
  ADR_1828 --> ADR_1827
  ADR_2818 --> ADR_2714
  ADR_2935 --> ADR_2917
  ADR_2935 --> ADR_2818
  ADR_2917 --> ADR_2714

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_110 accepted
  class ADR_177 accepted
  class ADR_226 accepted
  class ADR_278 accepted
  class ADR_321 accepted
  class ADR_422 accepted
  class ADR_425 accepted
  class ADR_429 accepted
  class ADR_1094 accepted
  class ADR_1827 accepted
  class ADR_1828 accepted
  class ADR_1961 accepted
  class ADR_2249 accepted
  class ADR_2259 accepted
  class ADR_2818 accepted
  class ADR_2935 accepted
  class ADR_3059 accepted
  class ADR_3113 accepted
  class ADR_3285 accepted
  class ADR_4138 accepted
  class ADR_4241 accepted
  class ADR_4357 accepted
  class ADR_211 ghost
  class ADR_412 ghost
  class ADR_2714 ghost
  class ADR_2917 ghost
  class ADR_2996 ghost
  class ADR_9007 ghost
```
