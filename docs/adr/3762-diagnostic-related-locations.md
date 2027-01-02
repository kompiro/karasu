---
id: ADR-3762
title: "診断が指すほかの宣言は、役割の付いた場所の配列 related で持つ"
status: accepted
date: 2026-12-25
topic: resolver
related_to:
  - ADR-3654
  - ADR-3179
scope:
  packages:
    - core
    - i18n
    - cli
    - app
assumptions:
  - "symbol: packages/core/src/types/related-location.ts :: RelatedLocation"
  - "symbol: packages/core/src/types/related-location.ts :: RelatedLocationRole"
  - "symbol: packages/i18n/src/render-related-location.ts :: renderRelatedLocation"
---

# ADR-3762: 診断が指すほかの宣言は、役割の付いた場所の配列 related で持つ

- **日付**: 2026-12-25
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3762](https://github.com/kompiro/karasu/issues/3762)（[#3721](https://github.com/kompiro/karasu/pull/3721) から分けた）
  - [ADR-3654](3654-cli-diagnostic-codes.md)（`karasu check --format json` の約束。フィールドを足すのは互換の範囲内）
  - [ADR-3179](3179-diagnostics-list-under-diagram.md)（app の診断の一覧）
  - TPL: [TPL-2715](../test-perspectives/TPL-2715-source-position-carries-its-document.md)、[TPL-3654](../test-perspectives/TPL-3654-cli-diagnostics-carry-stable-code.md)、[TPL-1417](../test-perspectives/TPL-1417-single-renderer-for-structured-messages.md)

## 背景

`system-property-conflict` は、複数のファイルが同じブロックに違う `label` / `description` を書いたときに出る。`loc` は負けた側の宣言を指し、採用された側は `params.chosen` に値があるだけで、場所は無かった。ファイルの多いモデルでは、書き手が採用された側を探す必要があった。

`Diagnostic` が持てる場所は `loc` の 1 つだけだった。2 つ目の場所を足すと診断の形が変わり、公開の契約である `karasu check --format json` にも現れる。

## 決定

1. **`Diagnostic` に、省略できる配列 `related: { role, loc }[]` を足す。** `role` は、その場所が診断にとって何かを示す閉じた union で、今は `kept`（マージ後のモデルが使う値の宣言）だけを持つ。`loc` の形と規則は診断の `loc` と同じである。
2. **入れるのは `system-property-conflict` だけにする。** 形はほかの診断でも使えるが、広げるのは要望が出たときにする。
3. **CLI の文字の出力と app の一覧は、診断の下に 1 行ずつ出す。** 診断の元の行は変えない。
4. **JSON は、どの診断にも `related` を出し、無ければ `[]` にする。** 各要素は `role`、`file`、`line`、`column`、`message` を持つ。`schemaVersion` は 1 のまま変えない。
5. **`karasu diff` は、診断の元の行にはファイルを付けないが、`related` の行には付ける。** 採用された側はほとんどの場合ほかのファイルにあり、行と桁だけでは場所にならない（TPL-2715）。
6. **LSP には足さない。** LSP は文書を 1 つだけ読むので、`related` を持つ診断が出ない。import を解決するようになったら、LSP の `relatedInformation` に写す。

1〜3 は、案と推奨を見て kompiro が選んだ。

## 理由

- 配列なら、3 つ以上の宣言が関わる診断にも同じ形で使える。LSP の `relatedInformation` も配列なので、そのまま写せる。
- `role` があれば、機械は翻訳された文を読まずに場所の意味を判定できる（ADR-3654 の「判定は `code` で行う」と同じ考え）。
- 場所を別の行に置くと、端末で 2 つの場所のどちらも開ける。`system-property-conflict` のメッセージは値を 2 つ含んですでに長い。
- `details` と同じく常に出すので、JSON を読む側はフィールドの有無を分けて扱わずに済む。

## 却下した案

- **場所を 1 つだけ持つ `relatedLoc`**: いちばん小さいが、何の場所かがコードごとの約束になる。2 件以上要る診断が出たら、別のフィールドを足すことになる。
- **`params.chosenLoc`**: 診断の形は変わらないが、どの面もこのコードだけを特別に扱う。`params` は JSON にそのまま出るので、絶対パスを出さないための変換も要る。
- **診断の行の末尾に括弧で足す**: 1 診断 1 行を保てるが、長いメッセージの後ろに場所が埋もれる。
- **CLI の文字の出力には出さない**: 行を読む人には、元の問題が残る。
- **import で起きる重複のエラーや、2 つの宣言が関わる診断すべてに入れる**: `loc` を持たない診断もあり、1 つ目の場所をどこにするかから決める必要がある。
