---
id: TPL-1522
title: "style 連動の diagnostic はシート不在の文脈（LSP 単一ドキュメント）での挙動を仕様化する"
status: active
date: 2026-06-12
applicable_to:
  - "stylesheet の内容を入力に取る warning / hint / diagnostic を追加・変更するとき"
  - "import で結合した他ファイルの宣言を入力に取る diagnostic を追加・変更するとき（単一ドキュメント文脈では同じ「入力の一部が無い」形になる）"
  - "diagnostic の発火条件・抑制条件に stylesheet 由来の情報（セレクタ・ルール・テーマ）を組み込むとき"
  - "analyze() / compile パイプラインの出力を新しい surface（editor 拡張・CI ツール等）に接続するとき"
discovered_from:
  - issue: "#1522"
  - issue: "#2082"
  - issue: "#2410"
  - issue: "#3726"
  - root_cause_file: "packages/lsp/src/single-document-context.ts:annotation-possible-typo"
related_to:
  - TPL-1386
  - TPL-1001
  - TPL-219
topic: core-concepts
scope:
  packages:
    - core
    - lsp
    - app
---

# TPL-1522: style 連動の diagnostic はシート不在の文脈（LSP 単一ドキュメント）での挙動を仕様化する

## 観点

`analyze()` は app / CLI ではプロジェクトの stylesheet 群を受け取るが、LSP の
単一ドキュメント文脈では `analyze(file, [])` — **シートなし**で呼ばれる。
stylesheet を入力に取る diagnostic は、この文脈差で挙動が **2 方向**に割れる:

1. **style 依存型** — stylesheet がなければ発火しようがない
   （`style-conflict`）。LSP では単に出ない
2. **style 抑制型** — stylesheet は「出さない」判断にだけ使われる。LSP では
   **抑制なしで発火**し、app より診断が増える。最初の実例は言語 v1.x の
   `annotation-possible-typo`（セレクタ定義による抑制）で、言語 v2.0 で
   抑制条件の無い parser error になった（#2677）。今は `legend-ref-unresolved` がこの型で、
   node import を持たない文書ではシートなしでも発火し、対象を選ぶ style rule があるシートでは消える
   （node import を持つ文書では import 軸の側で判定しない。#3726）

どちらの割れ方も設計上は許容しうるが、**どちらに割れるかを実装時に明示的に
決め、コード（当該 surface のコメント）に記録する**こと。決めずに出荷すると、
surface 間の診断差分が「意図された制約」なのか「バグ」なのか後から判別できない。

**import 結合型の diagnostic も同じ形の文脈差を持つ。** LSP は import を解決せず
1 ドキュメントだけを parse するので、他ファイルの宣言が入力から欠ける。ここで
「宣言が無い」を根拠に発火する検査（`*-target-not-found` 系 / `unresolved-edge-endpoint` /
`cross-system-ref-unresolved`）は、単一ドキュメントでは**偽陽性しか生まない** — 欠けているのはモデルではなく入力である。
不足が過少報告にしかならない検査（`edge-endpoint-not-at-scope` /
`shared-infra-fan-in`）は抑制せず出す。抑制の判断は surface 側の filter でも
検査側の早期 return でもよいが、**どちらに置いたかを記録する**: `owns-target-not-found`
は「未解決 import が残る file では判定しない」を検査側（`validateOwnsReferences`）に
置いた（#2082。LSP の filter に足す形だと、同じ穴が app の single-file 経路に残る）。

現状の台帳（import 結合）:

| 診断 | 単一ドキュメントでの側 | 置き場所 |
| --- | --- | --- |
| `unresolved-edge-endpoint` | 抑制（偽陽性しか出ない） | LSP の filter |
| `cross-system-ref-unresolved` | 抑制（偽陽性しか出ない） | LSP の filter（#3655。`unresolved-edge-endpoint` の dotted 側） |
| `owns-target-not-found` | 判定しない | 検査側（`validateOwnsReferences`, #2082） |
| `edge-endpoint-not-at-scope` | 出す（過少報告のみ） | — |
| `shared-infra-fan-in` | 出す（過少報告のみ） | — |
| `contains-target-not-found` | 判定しない | 検査側（`validateContainsReferences` / `validateScopedContainsReferences`, #2410） |
| `invalid-owns` | 判定しない（構造的に） | 検査側 — 「解決したときだけ kind を見る」に変えた結果、不在は報告しなくなった（#2410） |
| `owns-target-ambiguous` | 判定しない | 検査側（`validateOwnsReferences`, #2548 — 存在と同じ宣言ノード空間で判定するため同じガードに乗る） |
| `contains-target-ambiguous` | 判定しない | 検査側（`validateContainsReferences`, #2548） |
| `realizes-target-ambiguous` | 判定しない | 検査側（`validateRealizesReferences`, #2549） |
| `unresolved-realizes` / `unassigned-resource` / `delivers-target-not-client` / `legend-ref-unresolved` | 判定しない（import を持たない文書では出す） | 検査側（`targetsMayBeImported` による早期 return, #3726） |
| `facet-not-declared` / `unresolved-handles` | 出す（import 先の対象でも偽陽性を許容） | —（ADR-2173。打ち間違いを書いたその場で示すことを優先し、#3726 もこの決定を保った） |
| `duplicate-owner-assignment` | 判定しない（merged rebuild が正） | 検査側ではなく resolver — ownerIndex が path キー化で merged rebuild になり（#2548）、per-file の verdict は `MERGED_SPACE_REFERENCE_CODES` で strip される |

`invalid-owns` の行だけ「置き場所」の性質が違う。import ガードを足したのではなく、
**診断の定義を「解決した参照の kind を述べる」に絞った**結果、単一ドキュメントで解決しない
id について何も言わなくなった。ガードを増やすより、そもそも 2 つのことを 1 つのコードで
報告していた（不在 + kind）のを解いた方が、`owns-target-not-found` との二重報告も同時に
消える。**診断が答えている問いが 1 つか**を先に確認すると、抑制が要るのか定義が広すぎるのかが
分かれる。

**この表に行が無い import 結合の診断を足してはならない** — 側を決めるまでが実装である。

## 想定される失敗モード

- style 抑制型の hint を追加した開発者が app でのみ動作確認し、editor では
  抑制が効かず診断が出続けることに利用者が先に気づく（#1521 → #1522 の経緯）
- 逆に style 依存型の warning を LSP でも出るものと誤解した利用者が
  「editor で警告が出ない」を bug として報告する
- 将来 LSP がワークスペース全体の stylesheet を読むようになったとき、
  どの diagnostic が文脈差前提で書かれていたか棚卸しできない

## チェックリスト

stylesheet を入力に取る diagnostic を追加・変更するとき:

- [ ] `analyze(file, [])`（シートなし）での発火・非発火を単体テストで固定したか
- [ ] 文脈差が生じる場合、style 依存型（LSP では出ない）か style 抑制型（LSP では抑制なしで出る）かを判断し、`packages/lsp/src/single-document-context.ts` の台帳（`SINGLE_DOCUMENT_CONTEXT`）に理由とともに記録したか。台帳は `WarningKind` 全体の `Record` で、各項目はシート軸・import 軸・理由を必須にしているので、新しい kind は記録するまで typecheck が落ちる（どちら側かの判断の正しさは、style 抑制型と import 先の対象で発火する型を fixture で確かめる以外は見ない） [guard: `packages/lsp/src/single-document-context.ts`]
- [ ] 文脈差を許容する根拠（severity の register、ケースの希少性など）を Issue または ADR に残したか [judgment]
- [ ] app / LSP 両方の手動確認項目を AT 記録に含めたか（cross-surface — TPL-1001） [judgment]
- [ ] import 結合型なら、単一ドキュメント文脈で偽陽性側に倒れるか過少報告側に倒れるかを判断し、抑制を surface の filter と検査側の早期 return のどちらに置いたか記録したか（#2082） [judgment]

## 既知の対処パターン

- **型で強制する asymmetry の台帳**: `packages/lsp/src/single-document-context.ts` の
  `SINGLE_DOCUMENT_CONTEXT` が、kind ごとにシート不在文脈での振る舞い（style 依存型 /
  style 抑制型 / シート非依存 / analyze() が出さない）、import 未解決での振る舞い（文書内だけ /
  過少報告 / import 先の対象で誤発火 / import がある間は判定しない）、単一ドキュメント文脈で落とすかを、理由とともに持つ
  単一の記録点になっている。`computeDiagnostics` の抑制はこの台帳から
  導く。#1522 の時点では analyze() 呼び出し直上のコメントがこの役を持っていた
- **register による緩和**: 抑制なしで発火する側に割れる hint は info register
  （TPL-1386）に置き、誤発火の摩擦を下げる

## 関連テスト

- `packages/lsp/src/diagnostics.test.ts` — LSP 文脈（シートなし）での診断出力
- `packages/lsp/src/diagnostics.test.ts`（`surfaces annotation-possible-typo as an error`）—
  言語 v2.0 で抑制が消え、LSP と app の診断が一致することの確認
- `packages/core/src/resolver/facet-style-selector.test.ts`（`arbitrary-name selector deprecation (#2175)` › `emits nothing when there are no sheets — the LSP's single-document case`）—
  style 依存型の `style-*` 診断が `analyze(file, [])`（シートなし）で出ないことを単体テストで固定する
- `packages/lsp/src/single-document-context.test.ts` — 台帳の `dependent` / `not-analyzed` の kind が、
  同梱 example をシートなしで analyze() したときに出ないこと、`fires-on-imported-target` と記録した kind の
  集合が fixture の集合と一致し、それぞれ import 先に対象がある単一ドキュメントで発火すること
  （`facet-not-declared` / `unresolved-handles` は ADR-2173 による意図した発火）、
  `declines-with-imports` と記録した kind の集合も fixture の集合と一致し、それぞれ import を持つ文書では
  出ず、同じ参照で import を外した文書では出ること（#3726）、
  `legend-ref-unresolved`（style 抑制型）がシートなしで発火し対象を選ぶシートで消えることを確かめる
- `packages/core/src/resolver/import-declined-warnings.test.ts` — `declines-with-imports` の kind が、
  マージ後モデルでは import 先の対象を見つけて出ず、どのファイルにも無い対象には出ること（#3726）。
  ADR-2173 が出し続ける `facet-not-declared` / `unresolved-handles` は、import を持つ単一の文書でも出ることを同じファイルで固定する
