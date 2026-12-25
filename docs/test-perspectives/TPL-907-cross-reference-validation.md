---
id: TPL-907
title: "新しい cross-reference プロパティには resolver-side 検証と unresolved warning を必ず付ける"
status: active
date: 2026-05-10
applicable_to:
  - "他ノードの id を指す参照プロパティ（handles / realizes / from / to / 将来追加される similar 系）を AST に追加する変更"
  - "logical 層と physical 層、あるいは異なる集合間を横断する identifier 参照を扱う機能"
known_consumers:
  - parser
  - resolver
  - warnings
discovered_from:
  - issue: "#907"
  - issue: "#2078"
  - root_cause_file: "packages/core/src/resolver/realizes-owns-warnings.ts:unresolved-realizes"
related_to:
  - TPL-1032
topic: parser
scope:
  packages:
    - core
---

# TPL-907: 新しい cross-reference プロパティには resolver-side 検証と unresolved warning を必ず付ける

## 観点

`.krs` の構文に「他のノードの id を指す参照プロパティ」を追加するとき（`handles`, `realizes`, edge の `from` / `to`, 将来追加される類似プロパティ）、parser はそのプロパティを「任意の identifier として」受理してしまう。**識別子が実在のノードに解決できるかは parser の責任ではなく、resolver の責任**。ここに validator を入れ忘れると、**typo がサイレントに連結を切り、ユーザーは「描画が出ない」現象として遅れて気づく** ことになる。

karasu には既に `unresolved-handles` と `unresolved-realizes`（`packages/core/src/resolver/placement-warnings.ts` と `realizes-owns-warnings.ts`）の前例がある。新しい cross-reference プロパティを追加する PR は、必ずこの**「validator + warning kind を一緒に追加する」** パターンを踏襲する必要がある。

## 想定される失敗モード

- **typo がサイレント** — 参照先の名前を 1 文字間違えただけで連結が切れるのに、警告も診断も出ない
- ユーザーは「機能が壊れている」「自分の構文が間違っている」のどちらか分からない
- 実装者の手元では正しい id でテストするので、開発時には気付かれない
- import 経由で参照する場合と直接参照する場合で挙動が違う（一方だけ resolve しないなど）と、原因切り分けがさらに困難

## チェックリスト

新しい cross-reference プロパティを追加するとき、以下を確認する:

- [ ] 参照先 id を resolve するための **set / map** を `analyze()` 経由で構築しているか（`handles` / `realizes` の既存 detector と同じ位置に並べる） [judgment]
- [ ] 解決失敗時に発火する **新しい warning kind**（`unresolved-<property>`）を導入しているか。i18n（en/ja）と renderer を併せて更新したか
- [ ] 同一 id が **import 経由でファイル境界をまたぐ** 場合と、**top-level 宣言** にぶら下がる場合の両方で resolve されることをテストで確認したか
- [ ] 既存の `unassigned-*` 系 warning と二重発火しないか（同じ id について「unresolved」「unassigned」両方が出ないよう、source-of-truth を 1 つに揃えているか）
- [ ] 反対方向の test（**正しい参照に warning が出ない**）も入っているか

## 既知の対処パターン

- 新しい cross-reference のたびに parser だけでなく resolver の、同じ種類の規則を持つ `*-warnings.ts` に detector を追加する。**parser PR と resolver PR を分けない**（分けると validator なしの状態が main に乗る期間ができる）
- 既存の `handles` / `realizes` validator をテンプレートとして使う。`buildResolvableIds()` のような共通ヘルパを抜き出して、参照プロパティ追加が「参照プロパティ名と target kind の組を渡すだけ」で済むようにすると将来追加が楽
- warning メッセージは「**何が** resolve できなかったか + **どこで** 宣言されているか + 候補の suggestion（fuzzy match で近い id を提示）」を含めると、typo の修正に直接つながる

## 関連テスト

- `packages/core/src/resolver/warnings.test.ts`（`unresolved-handles`, `unresolved-realizes` の test）
- `docs/spec/syntax.md` — 新しい参照プロパティの仕様記述
- `packages/core/src/types/diagnostics-catalog.test.ts`（`diagnostics catalog completeness (TPL-1623)`：`WarningKind` / `DiagnosticParamsByCode` に新しい kind を足すと、`docs/spec/diagnostics.md` と `.ja.md` の両方に記載が無い限り fail する。新しい `unresolved-*` warning の文書化漏れを検出する）
- `packages/core/src/parser/physical-ref-validation.test.ts`（`physical reference existence`：resource / entity の infra 参照が未宣言の block・leaf を指すと報告し、完全に配線されたモデルでは黙る。import をまたぐ参照はマージ後のモデルで解決する: `resolves across an import once the project is merged`）
- `packages/core/src/fs/import-resolver.test.ts`（`cross-file reference-existence diagnostics (#2032)`：boundary の member や team の owns が別ファイル・named import 経由で宣言されていても warning を出さず、実在しない参照には引き続き出すことを固定する）

## 派生元 spec

- `docs/spec/syntax.md` §「Cross-cutting membership (`facet`)」— `facets <id>` は
  cross-reference プロパティであり、parser の受理だけでなく resolver 側の検証
  （`facet-not-declared` warning）を伴う規定（#2173）。宣言集合が「正」を与えるため、
  この検証は builtin 近傍の near-miss ヒントと違い完全である。同節末尾に本 TPL への
  `> Related TPLs:` back-ref あり。
- `docs/spec/syntax.md` §S6「Dangling edge endpoints preserve their nodes」— **物理**の
  dot 記法参照（usecase の `resource <Infra>.<Leaf>`、entity の `table <Infra>.<Leaf>`）も
  §S6 の対象であり、宣言されていないブロック / leaf を指したら
  `unresolved-resource-ref` / `unresolved-table-ref` を出す規定（#2078）。
  **この 2 つは本 TPL が起こされる前から検証なしで残っていた穴**で、bare `resource X` が
  `unassigned-resource` を出すのに dotted 形式は宣言の有無を問われない、という記法間の
  非対称として現れていた。実害は #1991 の逆生成で観測 —`database` ブロックを丸ごと失った
  モデルが 35 テーブル分の dangling 参照を抱えたまま無診断でレンダリングされた。
  記法違いは検証の免除理由にならない、というのが本 TPL のチェックリスト（とくに
  「反対方向の test」と「二重発火しないか」）に加わる観点。同節末尾に back-ref あり。
