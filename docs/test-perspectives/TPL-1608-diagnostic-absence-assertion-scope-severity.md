---
id: TPL-1608
title: "診断の不在を assert するテストは severity でスコープする（info register は open set）"
status: active
date: 2026-06-15
applicable_to:
  - "「パースがクリーン / 警告が出ない」ことを assert する UI / E2E / unit テスト"
  - "DiagnosticsPanel など複数 severity を同一 class / 同一リストでレンダリングする UI に対する assertion"
  - "resolver diagnostic を件数 (count) で検証するテスト（toHaveCount(0) / length === 0 など）"
known_consumers:
  - playwright-tests
  - diagnostics-panel
related_to:
  - TPL-1386
  - TPL-976
discovered_from:
  - issue: "#1608"
  - root_cause_file: "packages/e2e/tests/at-0047-infra-nodes-system-diagram.spec.ts:shared-infra-fan-in"
topic: testing
scope:
  packages:
    - app
    - e2e
    - core
---

# TPL-1608: 診断の不在を assert するテストは severity でスコープする（info register は open set）

## 観点

テストで「このモデルには問題がない」ことを確認したいとき、検証対象は
**自分が気にしている severity の診断だけ**にスコープする。karasu の `info`
register は **将来追加されうる open set**（スタイル流派の事実を載せる場所 —
[[TPL-1386]]）であり、「すべての診断 = 0」を assert すると、無関係な
新 info 診断が一つ増えただけでテストが落ちる。

UI 側では `DiagnosticsPanel` が `error`・`warning`・`info` の 3 つの severity を同じ
`.diagnostics-panel__item` class でレンダリングする（`--error` / `--warning` / `--info` の
修飾 class で区別）。したがって `.diagnostics-panel__item` 件数で
「警告ゼロ」を表現すると info も巻き込む。"parse regression" を検出したいなら
`--error` と `--warning` の 2 つに絞る（パースエラーは `--error` にしか出ない）。core / unit 側で
診断配列を数えるときも、`diagnostics` は `d.severity !== "info"`、`warnings` は
`warningSeverity(w.kind) !== "info"` のように severity で絞ってから件数を見る。

一覧は開いているときだけ行を描く。閉じたまま行の不在を確かめると、診断が出ていても通る（ADR-3179）。診断が 0 件なら
一覧も見出しも隠れるので、パネルが見えないことは「0 件」と読んでよい。ただし最初のコンパイルの前も同じ見た目なので、
図にノードが描かれたことを先に確かめる。

fixture の .krs が**意図せず** info 診断を誘発する場合（例: 2 サービスが同一
store を共有して `shared-infra-fan-in` を出す）も、fixture を書き換えて回避する
のではなく、assertion を severity でスコープする方が堅牢 — fixture の現実味
（クロスサービス edge など）を保ったまま、将来の info 診断追加に対しても壊れない。

## 想定される失敗モード

- 新しい `info` 診断を core に追加した PR は緑なのに、**別ファイルの無関係な
  E2E / AT** が次回の nightly で初めて落ちる（#1608: `shared-infra-fan-in` 追加 →
  AT-0047 の `toHaveCount(0)` 破綻）。発見が遅れ、原因 PR から時間が空いて
  切り分けコストが上がる。
- 「診断ゼロ」assertion が事実上「新しい info 診断を一切追加するな」という
  暗黙の制約として働き、本来 register 的に正しい info 診断の追加が阻害される。
- 逆に severity を見ずに件数だけ緩めると、本物の `warning` 退行を見逃す。

## チェックリスト

診断の不在 / 件数を検証するテストを書く・直すときに確認する:

- [ ] 検証したいのは `warning`（退行）か、`info` も含む全件か、明示しているか [judgment]
- [ ] UI なら一覧を開いてから `.diagnostics-panel__item--error` と `--warning`、core なら `diagnostics` は `d.severity`、`warnings` は `warningSeverity(w.kind)` で絞っているか
- [ ] fixture の .krs が意図せず info 診断（`shared-infra-fan-in` / `domain-dispersal` 等）を誘発していないか確認し、誘発する場合でも assertion 側でスコープしているか
- [ ] 新しい `info` 診断を core に追加する PR では、`.diagnostics-panel__item` を全件数える既存テストがないか grep して確認したか [judgment]

## 既知の対処パターン

- E2E: `expectNoWarningMatching(page)`（`packages/e2e/fixtures/editor.ts`）。一覧を開いてから、
  `.diagnostics-panel__item` 全件ではなく `--error` と `--warning` の行が 0 であることを見る。AT-0047 で採用。
- core / unit: `result.diagnostics.filter(d => d.severity !== "info")` と
  `result.warnings.filter(w => warningSeverity(w.kind) !== "info")` を数える。

## 関連テスト

- `scripts/lint/e2e-spec-conventions.test.ts` — `packages/e2e` の spec と fixture で、severity を絞らない `.diagnostics-panel__item` を走査する。core と app のテストや `.diagnostics-panel` の不在には届かないので、チェックリストの印にはしない。
- `packages/e2e/tests/at-0047-infra-nodes-system-diagram.spec.ts`
- `packages/app/src/components/DiagnosticsPanel.test.tsx`（severity 別 class の検証）
- `packages/core/src/parser/parser.test.ts`（`boundary declarations` › `stays silent for members that render only on drill levels — no warning of any kind (#1983)` が全件・全 severity の不在を意図として明示する例。`parses sampleKrs from getReference() without errors` などは `d.severity === "warning"` で絞ってから件数を見る）
