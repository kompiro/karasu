---
id: ADR-3726
title: import 先で解決しうる参照の警告 4 種は import が残る file で判定せず、facet と handles の 2 種は出し続ける
status: accepted
date: 2026-12-22
topic: resolver
related_to:
  - ADR-2410
  - ADR-2173
  - ADR-3655
  - ADR-2075
scope:
  packages: [core, lsp]
assumptions:
  - "symbol: packages/core/src/resolver/import-coupled.ts :: targetsMayBeImported"
  - "grep: packages/lsp/src/single-document-context.ts :: \"unresolved-realizes\": DECLINES"
  - "grep: packages/lsp/src/single-document-context.ts :: \"unassigned-resource\": DECLINES"
  - "grep: packages/lsp/src/single-document-context.ts :: \"delivers-target-not-client\": DECLINES"
  - "grep: packages/lsp/src/single-document-context.test.ts :: \"legend-ref-unresolved\": `import"
  - "grep: packages/lsp/src/single-document-context.ts :: \"facet-not-declared\": KEPT_BY_ADR_2173"
  - "grep: packages/lsp/src/single-document-context.ts :: \"unresolved-handles\": KEPT_BY_ADR_2173"
  - "file: packages/core/src/resolver/import-declined-warnings.test.ts"
---

# ADR-3726: import 先で解決しうる参照の警告 4 種は import が残る file で判定せず、facet と handles の 2 種は出し続ける

- **日付**: 2026-12-22
- **ステータス**: 決定済み
- **関連**:
  - 引き金 Issue: [#3726](https://github.com/kompiro/karasu/issues/3726)（import した先で解決する参照に、エディタが未解決の警告を出す）
  - 実装 PR: [#4191](https://github.com/kompiro/karasu/pull/4191)（kompiro の判断は [PR のコメント](https://github.com/kompiro/karasu/pull/4191#issuecomment-7916647659)）
  - 関連 ADR: [ADR-2410](2410-import-coupled-diagnostics-decline-and-invalid-owns-kind-only.md)（parser 側の存在検査に入れた同じガード）、[ADR-2173](2173-facet-grammar-and-model.md)（`facet-not-declared` を LSP で抑止しない決定）、[ADR-3655](3655-edge-target-settled-once.md)（path で書いた edge の宛先）、[ADR-2075](2075-edge-endpoint-scope-diagnostic.md)（edge の端点の診断と LSP での側）
  - TPL: [TPL-1522](../test-perspectives/TPL-1522-style-coupled-diagnostics-sheetless-context.md)（文脈差の台帳）、[TPL-907](../test-perspectives/TPL-907-cross-reference-validation.md)
  - spec: `docs/spec/diagnostics.md` / `.ja.md`

## 背景

LSP は import を解決せず 1 ドキュメントだけを `analyze()` に渡す。app のプロジェクト表示と CLI の
`karasu render` などは、import をマージしたモデルを渡す（以下「マージする経路」）。このため、対象が import 先で
宣言されている参照に、マージする経路は何も言わず、エディタは未解決の警告を出していた。app の共有ページや
`karasu serve` の `/render` のように 1 つのソースだけを `compile()` に渡す経路も、エディタと同じ側にある。

[ADR-2410](2410-import-coupled-diagnostics-decline-and-invalid-owns-kind-only.md) は parser 側の存在検査で
この偽陽性を止めたが、resolver の警告は対象に入っていなかった。edge の宛先の 2 種
（`unresolved-edge-endpoint` / `cross-system-ref-unresolved`）は LSP の filter で落とし済みで、残っていたのは
次の 6 種である。

- `unresolved-realizes`、`unassigned-resource`、`delivers-target-not-client`、`legend-ref-unresolved`
- `facet-not-declared`、`unresolved-handles`

後の 2 種には、[ADR-2173](2173-facet-grammar-and-model.md) の「LSP の単一ドキュメント文脈では抑止しない」
という決定が関わる。

## 決定

**1. 次の 4 種は、未解決の node import が残る file では判定しない。** `unresolved-realizes`、
`unassigned-resource`、`delivers-target-not-client`、`legend-ref-unresolved`。ガードは
`targetsMayBeImported`（`nodeImports` が 1 件以上あるか）による早期 return で、各検査の先頭に置く。

**2. `facet-not-declared` と `unresolved-handles` は、import が残る file でも出し続ける。** import 先で
宣言された対象への偽陽性を許容する。ADR-2173 の決定はそのまま有効である。

## 理由

- **4 種は、欠けているのがモデルではなく入力である。** import を読まない文脈で不在を根拠に警告しても、
  対象が実在するのか打ち間違いなのかを区別できない。ADR-2410 と同じ原則を resolver の警告に当てた。
- **本当に未解決の参照は報告され続ける。** マージ後のモデルは `nodeImports` を持たないので、マージする
  経路の判定は変わらない。import を持たない file では、エディタも今までどおり警告する。
- **ガードを検査側に置くのは、1 つのソースだけを読む経路も覆うため。** ADR-2410 の判断を継いだ。
- **2 種は、打ち間違いを書いたその場で示すことを優先する。** `facets pcl` のような打ち間違いの検出が
  `facet-not-declared` の主用途で、import を持つ file で黙ると、エディタでの検出がそこで無効になる。
  `unresolved-handles` は ADR-2173 が同じ性質の診断として挙げており、同じ側に揃えた。

## 影響

- **facet の宣言を別の file に置く構成では、エディタに `facet-not-declared` の偽陽性が残る。** `handles` も
  同じ。1 つのソースだけを読む経路でも残り、マージする経路には出ない。
- **4 種は、import を持つ file での打ち間違いをエディタで示さなくなる。** 1 つのソースだけを読む経路も
  同じく黙り、マージする経路が報告する。
- LSP の台帳（`SINGLE_DOCUMENT_CONTEXT`）の import 軸に `declines-with-imports` が加わった。この側と
  `fires-on-imported-target` は、記録した kind の集合と fixture の集合が一致することをテストが確かめる。
- `unassigned-service` / `-client` / `-database` / `-queue` / `-storage` は台帳で `local` に移した。報告するのは
  「どの system にも属さないノード」で `owns` を読まず、マージ後のモデルでも同じ警告が出るため、import による
  偽陽性ではなかった。`unassigned-domain`（service に属さない domain）も同じ理由で移した。挙動は変えていない。

## 却下した案

- **6 種すべてで判定しない**: エディタの偽陽性はすべて消えるが、`facets` と `handles` の打ち間違いに
  波線が出なくなり、ADR-2173 の決定を狭める。PR #4191 は一度この形で作り、kompiro がマージ前の確認で
  2 種を戻すと決めた。却下。
- **LSP の filter で落とす**: import を持たない file の本当に未解決の参照まで黙り、1 つのソースだけを読む経路には
  同じ偽陽性が残る。却下。
- **edge の宛先の 2 種も filter からガードに替える**: import を持たない file でエディタが宛先の打ち間違いを
  示せるようになるが、偽陽性の修正ではなく検出範囲の拡大である。LSP で出さないことは、`cross-system-ref-unresolved` は
  ADR-3655 が決め、`unresolved-edge-endpoint` は ADR-2075 が抑制済みとして前提にしている。この Issue では見送った。
