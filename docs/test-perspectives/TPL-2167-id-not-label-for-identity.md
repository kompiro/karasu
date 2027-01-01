---
id: TPL-2167
title: "identity 判定 / 比較 / 集約のキーには `id` を使い、`label` などの表示・翻訳文字列を使わない"
status: active
date: 2026-05-10
applicable_to:
  - "ノード / エッジ / 任意のモデル要素について「同じものか」を判定する resolver / detector / aggregator"
  - "重複検出 / クロスファイル参照 / マージ / グルーピングなど、要素の同一性に依存する処理"
  - "i18n 対象の文字列（`label` / annotation 表示名 / メッセージ）を扱うコード"
known_consumers:
  - resolver
  - warnings
  - view-extract
related_to:
  - TPL-907
  - TPL-510
discovered_from:
  - root_cause_file: "docs/concepts.ja.md"
  - issue: "#4550"
topic: resolver
scope:
  packages:
    - core
---

# TPL-2167: identity 判定 / 比較 / 集約のキーには `id` を使い、`label` などの表示・翻訳文字列を使わない

## 観点

karasu のノードには **`id`（識別子）** と **`label`（表示名）** の責務分離がある。`id` は安定した識別子であり、`label` は人間に見せる表示文字列で、**翻訳・略称変更・表記ゆれが起こりうる** 性質を持つ（`docs/concepts.ja.md` 「ドメイン分散の検出 → 検出キー」）。

identity（同一性）に依存する処理 — 重複検出 / クロスファイル参照 / マージ / グルーピング / 警告の発火条件 — は **必ず `id` を比較する** 設計でなければならない。`label` を identity 判定に混ぜると、

- i18n でユーザーが日本語ラベルから英語ラベルに切り替えた瞬間、同一性が壊れる
- 略称を整える PR で identity が変わり、関連 warning が一斉に消える / 出る
- 表記ゆれ（全角/半角、空白、大小）で意図しない別物扱いになる
- export / import / round-trip で `label` が変質すると identity が追跡不能になる

ドメイン分散検出（`Order` が複数 service にまたがる）が `id` で判定するのは、まさにこの理由による。同じ原則を、新しい detector / resolver / aggregator を実装するときにも適用する必要がある。

## 想定される失敗モード

- 翻訳変更 / 略称改名で **過去の警告が突然消えたり / 突然出始めたり** する。コードの本質は変わっていないのに
- ラベルだけ違う「同じ id のノード」を **別物として集計** する（dispersion 検出が機能しない、aggregation が分裂する）
- 逆に、`id` は違うが `label` がたまたま一致する別ノードを **同一視** してしまう（false positive）
- 画面に並べる label の一覧から重複を除くつもりで label を比べ、label が同じ別の usecase を落とす（#4550）。1 つの宣言の写しを 1 つに数えたいなら、写しが共有する `loc` で数える
- export / format の round-trip で `label` が変わると identity が壊れる（→ TPL-1101 round-trip と関連）

## チェックリスト

identity に関わる処理を実装・修正するとき、以下を確認する:

- [ ] 比較・集約・グルーピング・重複検出・参照解決のキーに **`id` のみ** を使っているか。`label` を混ぜていないか
- [ ] 同じキーに annotation の表示部分（`@deprecated(until: …)` の値など）や翻訳済み文字列を混ぜていないか
- [ ] cross-file / cross-system で参照を辿るときも `id` ベースか（`SystemId.ServiceId` のドット記法も id ベース）
- [ ] テストに **「`id` 同じ / `label` 違い」** と **「`id` 違い / `label` 同じ」** の両方の fixture が含まれているか。前者は同一視、後者は別物扱いされること
- [ ] i18n 経由で表示文字列を切り替えた状態でも、identity 系の処理結果が変わらないことを確認したか
- [ ] エラーメッセージや warning 文中に `id` を含めているか（`label` だけだとユーザーが「どのノードか」を辿れない） [guard: `packages/i18n/src/render-diagnostic.test.ts`, `packages/i18n/src/render-warning.test.ts`]

## 既知の対処パターン

- detector / resolver の関数シグネチャを **`(id: string, ...)`** で書き、`label` を引数に取らない。`label` が必要なのは「警告メッセージに表示するため」だけで、判定ロジックの入力にはしない
- ノード型は `id: string` を required、`label?: string` を optional にしておき、resolver は `node.id` を直接使う（`node.label ?? node.id` のような fallback は **表示用のみ**）
- 警告メッセージは `id` を含めたうえで `label` を補助的に括弧書きで添える（例: `Order (注文ドメイン)`）。これでユーザーは i18n 表示が変わっても識別できる
- export / formatter で `label` を変換しても `id` は変えない（→ TPL-1101 round-trip 保証 と整合）

## 関連テスト

- `packages/core/src/resolver/warnings.test.ts` — domain dispersion / unresolved-* 系
- `packages/core/src/view/view-extract.test.ts` — グルーピング系
- `packages/core/src/resolver/identity-by-id-meta.test.ts` — curated meta-test enumerating identity-comparison sites (domain-dispersal, owns, unresolved-handles, unresolved-realizes). Each site pairs an id-based fixture with a label-collision fixture and asserts the detector uses `id`, never `label`. **新しい identity 比較箇所を足したらこの表に登録する** ことで、将来の `.label` 比較が meta-test で CI を落とす（Issue #1275）。`owns` の label-collision 側だけは `DIAGNOSTIC_CHECKS`（3 本目の表）に置いてある — #2410 以降その入力は `invalid-owns` ではなく `owns-target-not-found` が報告するため、warning ではなく diagnostic を見る必要がある。規則は変わっておらず、述べるコードが変わっただけ
- `packages/i18n/src/render-diagnostic.test.ts` — `renderDiagnostic — i18n coverage for every DiagnosticCode` の「the rendered en message surfaces the identifying field(s)」と「the rendered ja message surfaces the identifying field(s)」。全診断コードで、en と ja の両方のメッセージが識別子（node id 等）を含むこと
- `packages/i18n/src/render-warning.test.ts` — `renderWarning — i18n coverage for every WarningKind` の同名の 2 テスト（en / ja）。全 warning kind で、en と ja のメッセージが識別子を含むこと
- `packages/core/src/compile/label-perturbation-corpus.test.ts` — 1 項目目の関連テスト（印は付けない。下に理由）。全 example を描いたあと、
  parser の出力にある全宣言（文字列の `id` を持つオブジェクト。エッジを除く）の label を「全部同じ」と「全部違う」に
  書き換えて描き直し、診断・warning（label を表示するだけの param を除く）と、描かれたノード・エッジの
  identity（team と member は org の pane のノード）が変わらないことを確かめる。前者は「`id` 違い / `label` 同じ」、後者は別ファイルで再オープンされた宣言の
  「`id` 同じ / `label` 違い」を全宣言に作る。import 解決・merge・resolver の検査・warning・全 view が書き換え後の
  モデルで走るので、そこで label を key にする新しい箇所は corpus が通る限り赤になる。parser の中の箇所は書き換えより
  前に走るので測れない。この項目の新しい箇所は parser にも置けるので、1 項目目にも印を付けない。2 項目目（annotation の表示値と翻訳済み文字列）には印を付けない。annotation の param には id を指すものもあり、表示だけの param を手で列挙しても新しい param は表に入らないので、書き換えの対象を閉じた集合にできない。翻訳済み文字列は corpus の model に現れず、書き換える場所が無い。label 自体を主題にする診断
  （S3 の `system-property-conflict`）は理由付きで比較から外す
- `docs/concepts.ja.md` 「ドメイン分散の検出 → 検出キー」
