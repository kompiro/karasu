---
id: TPL-4432
title: "生成した .krs の兄弟は、包み方や入力の名前空間が変わっても id が重ならない"
status: active
date: 2026-12-29
applicable_to:
  - "外部の設定や仕様から .krs を生成する処理"
  - "生成済みの出力を、あとから別のブロックで包む・連結する処理"
known_consumers:
  - translate
discovered_from:
  - issue: "#4432"
  - root_cause_file: "packages/core/src/translate/translate.ts:wrapInSystem"
related_to:
  - TPL-3480
  - TPL-1352
topic: cli
scope:
  packages:
    - core
---

# TPL-4432: 生成した .krs の兄弟は、包み方や入力の名前空間が変わっても id が重ならない

## 観点

`.krs` では、同じブロックの直下にある id は種類が違っても重なれない。生成する側は、次のどれでも重ならないようにする。

- **入力では別の名前空間にある名前**が、出力では同じブロックに並ぶ（k8s の別の namespace や別の kind の workload）
- **1 つの名前から作った 2 つの id** が、同じブロックに並ぶ（`database OrderDB` と、仮の `domain OrderDB`）
- **接尾辞を付けて作った id** が、入力にある名前と重なる（Worker `DBStore` と、`DB` から作った `DBStore`）

2 つ目は、トップレベルに並べるあいだは正しい。`--system` で包んで初めて誤りになるので、包まない出力だけを見ていると見つからない。

## 想定される失敗モード

- `translate` の出力を `karasu check` がエラーにする（#4432）。`apply` で反映すると、ファイルがエラーのあるモデルになる
- 別の namespace の workload が、違う `deploy` に入る。名前が重ならなければ、エラーも出ない

## チェックリスト

- [ ] 出力の id を、並ぶブロックごとに、1 つの `used` を共有する `reserveIds` / `reserveId` へ通しているか。karasu が接尾辞を付けて作った id も含めているか
- [ ] 出力を包む指定（`--system`）を付けたときも、パーサーの error が無いことをテストしているか
- [ ] 入力の側の名前空間を、出力のどのブロックに写すかを決めているか
- [ ] 入力にある名前を変えたとき（k8s の workload 名など）、変えた前後の名前を警告で伝えているか。karasu が接尾辞を付けて作った id（`DBStore` → `DBStore2`）は、入力の名前を写した id ではないので対象にしない

## 既知の対処パターン

- 兄弟の候補をまとめて `reserveIds` に渡す。後から来た重複だけに番号が付くので、重ならない入力の出力は変わらない
- 包んだときだけ重なるなら、包むときだけ名前を変える（`entityDomainId`）。包まない出力の名前を変えると、反映済みのファイルと食い違う

## 関連テスト

- `packages/core/src/translate/translate.test.ts` の `siblings of the output have different ids (#4432)`
- `packages/core/src/translate/escape-hostile-input.test.ts`（1 つのブロックの中で、名前を id に直したときの重複）
