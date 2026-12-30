---
id: TPL-4406
title: "入力を既存のファイルに反映する処理は、入力の一部も、ファイルの一部も、黙って落とさない"
status: active
date: 2026-12-29
applicable_to:
  - "入力の `.krs` を、既存の `.krs` に反映・合成する処理"
  - "`KrsFile` か `SystemNode` に、ブロックや項目の欄を足す変更"
known_consumers:
  - patch
  - cli
discovered_from:
  - issue: "#4406"
  - root_cause_file: "packages/cli/src/apply.ts"
related_to:
  - TPL-2168
  - TPL-1101
topic: cli
scope:
  packages:
    - core
    - cli
---

# TPL-4406: 入力を既存のファイルに反映する処理は、入力の一部も、ファイルの一部も、黙って落とさない

## 観点

反映する処理は、扱う種類だけを拾って残りを見ないと、終了コード 0 のまま入力を失う。置き換える範囲が
広いと、ファイルにしか無いものも失う。どちらも出力を読み返すまで気付けない。

- **入力のすべての項目**は、結果に入るか、断った理由が出るかのどちらかになる
- **ファイルにだけあるもの**は、置き換えると決めた範囲の外なら 1 文字も変わらない
- **同じ入力をもう一度反映しても**、結果は変わらない

## 想定される失敗モード

- `KrsFile` の配列のうち、一覧に書いた 4 種類だけを反映し、`client` や `organization` を捨てる（#4406）
- `system` を id だけで探して丸ごと置き換え、同じ id の `service` や、入力に無い子を消す（#4406）
- 入力の構文エラーの部分がモデルに入らず、残りだけを反映して成功と報告する（#4406）
- 「もうある」として飛ばした edge が、同じ入力の別の edge に置き換えられて消える（#4406 の実装中に見つけた）
- edge の `loc` は相手の id で終わるので、置き換えるとラベルやタグが元の文字列に残る

## チェックリスト

- [ ] 反映する対象の一覧が、`KrsFile` と `SystemNode` の欄をすべて挙げないと型検査が落ちる形か。型検査が見るのは `applyKrs` の一覧だけで、`KrsFile` に足した配列でない欄と、`applyKrs` 以外に足した反映の処理には届かない。この 2 つは人が確かめる [guard: `packages/core/src/patch/apply-krs.ts`]
- [ ] 種類ごとに、入力の内容が入ることと、ファイルにだけある内容が残ることをテストしているか
- [ ] 同じ入力を 2 回反映して、2 回目に文字列が変わらないことをテストしているか（`translate` の全種類を含む）
- [ ] 入力に error があるとき、何も書かずに 0 以外で終わるか
- [ ] 入力とファイルがそれぞれ正しくても、合わせると error になる場合を確かめているか
- [ ] 置く場所を 1 つに決められないとき、選ばずに断っているか

## 既知の対処パターン

- 欄を鍵にした `Record<keyof …>` で扱いを書く（`packages/core/src/patch/apply-krs.ts` の `TOP_LEVEL`）
- 書き換えを、範囲と文字列の組として集め、最後に 1 回で当てる。範囲が重なったら例外にする
- 書く前の文字列に `karasu check` と同じ検査を当て、前後の error を突き合わせる（`packages/cli/src/new-errors.ts`）

## 関連テスト

- `packages/core/src/patch/apply-krs.test.ts`
- `packages/cli/src/apply.e2e.test.ts`
