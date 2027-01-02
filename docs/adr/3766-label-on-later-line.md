---
id: ADR-3766
title: edge と link の label は、target や URL が終わる行にだけ書ける
status: accepted
date: 2026-12-22
topic: parser
related_to:
  - ADR-3752
  - ADR-3767
  - ADR-2208
  - ADR-2677
  - ADR-1314
scope:
  packages: [core, i18n]
assumptions:
  - "symbol: packages/core/src/parser/property-readers.ts :: readOptionalLabel"
  - "symbol: packages/core/src/parser/node-path.ts :: opensEdgeOnLaterLine"
  - "symbol: packages/core/src/parser/block-contents.ts :: parseClientCapability"
  - "symbol: packages/core/src/types/edge-diagnostic-params.ts :: EdgeDiagnosticParams"
  - "grep: packages/core/src/types/diagnostic-ids.ts :: label-on-later-line"
  - "file: packages/core/src/parser/label-on-later-line.test.ts"
  - "file: docs/acceptance/3766-label-on-later-line.md"
---

# ADR-3766: edge と link の label は、target や URL が終わる行にだけ書ける

- **日付**: 2026-12-22
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue: [#3766](https://github.com/kompiro/karasu/issues/3766)（#3752 の Design Doc で切り出した判断）
  - PR: [#3785](https://github.com/kompiro/karasu/pull/3785)（Design Doc）, [#4238](https://github.com/kompiro/karasu/pull/4238)（実装）
  - 関連 ADR: [ADR-3752](./3752-optional-string-stops-at-next-edge.md)（次の行の label の扱いを #3766 に送った）, [ADR-3767](./3767-required-value-stops-at-next-edge.md)（必須の値の reader）, [ADR-2208](./2208-positional-label-error-promotion.md)（spec に無い受理形を error にした前例）, [ADR-2677](./2677-language-v2-act.md)（言語版 2.0 と、error のある間は図を出さない決定）, [ADR-1314](./1314-krs-spec-v1-freeze.md)（`.krs` の凍結）
  - 関連 TPL: [TPL-3752](../test-perspectives/TPL-3752-optional-trailing-token-stops-at-next-statement.md), [TPL-2133](../test-perspectives/TPL-2133-parser-acceptance-documented-in-spec.md), [TPL-3072](../test-perspectives/TPL-3072-parser-error-drops-exactly-the-rejected-construct.md)
  - AT: [3766-label-on-later-line](../acceptance/3766-label-on-later-line.md)

## 背景

edge の positional label と link の label は、target（link では URL）の次の行に書いても、診断なしで受理されていた。

```
a -> b
  "calls"
```

ADR-3752 で、後の行の文字列は、その行に矢印が続けば次の edge の source として残すようになった。その結果、読み方は「後の行の文字列は、その行に矢印が続かなければ label」という規則になった。正しいが説明しにくく、カンマ列挙の行の規則とは逆向きで、spec のどこにも書かれていなかった（TPL-2133）。ADR-3752 は、この形を受理し続けるかを #3766 に送っていた。

repo の中に次の行の label の使用例は無かった。使っていたのは、ADR-3752 の実装が当時の挙動として固定したテスト 3 件だけである。

## 決定

edge の positional label は target が終わる行に、link の label は URL が終わる行にだけ書ける。target や URL のすぐ次に来る文字列が後の行にあるとき、その行に矢印が続けば次の edge の source として残し（ADR-3752 のまま）、続かなければ error `label-on-later-line`（KRS120）を文字列の範囲に出して、値は label としてモデルに残す。言語版は 2.0 のまま上げない。

判定は `property-readers.ts` の `readOptionalLabel` にまとめ、`parseEdge` と `parseLink` の両方がこれを使う。

## 理由

- label の規則が「target と同じ行に書く」の 1 文になり、行の中の矢印で label と edge を見分ける形が、受理される規則から無くなる（kompiro が 2026-11-13 に決定）
- 専用の error は、何をどこへ移せばよいかを伝える。値を捨てないのは ADR-2208 と同じく、著者が書いた値を回復で失わないためである
- 言語版を上げない（kompiro が 2026-11-13 に決定。前例が両方向にあることを示したうえでの判断）。spec の「Lexical structure」にある空白の説明は文字の分類を定めたもので、文をどう書けるかを定めたものではない、と読む。文の形を定める文法の節に、次の行の label は無かった。#2551 もカンマ列挙の行の規則を、言語版を変えずに error にした。ただし、凍結との関係を論じた記録は無い。逆向きの前例は ADR-2677 で、受理していた 2 つの形（`node-not-in-context`、`annotation-possible-typo`）を error にするために言語版を 2.0 に上げた

## 影響

- 次の行に label を書いた `.krs` は error になり、新しい図が出なくなる（ADR-2677 決定 9）。label を target や URL の行に移して直す。`karasu fmt` は error のある source を整形しないので、`fmt` で直すなら上げる前に実行する
- `-> b` / `"calls"` / `-> c` も同じ error になる。`-> c` は今までどおり別の edge として読む
- ほかの行の分け方（source、矢印、target、tags、`#<id>`、property block、path の続き、宣言の id、引用符付きの値）は変わらない。追跡している `.krs` と spec の例に改行を 1 つ入れた約 27,000 通りを実装前と比べ、受理されていた入力での違いはこの error だけで、モデルは同じだった
- ADR-3767 が #3766 に送った `handles` などとの違いは、そろえずに残した。引用符付きの値は次の行に書け、カンマ列挙の最初の要素と `entity` の `table` の参照先はキーワードと同じ行に書く。label とカンマ列挙の行の規則も、向きは同じだが別の規則である
- spec に「文と改行」（Statements and line breaks）の節を足した。1 つの文を複数の行に分けられる位置と、後の行に続けられないものを書く

## Design Doc からのずれ

どれも kompiro が #4238 のマージで採用した。

- **spec の節に、Design Doc が挙げた 2 つ（カンマ列挙と label）より多くの規則を書いた。** parser を確かめると、`entity` の `table` の参照先の最初の id と、`client` の引用符付きの storage id に続く名前も後の行に続けられず、`operations` の動詞に続く CRUD の語は続けられた。自分の行で edge を始める id と文字列は、前の文に値が足りないときも次の文の始まりになることも書いた。どれも既存の読み方で（最後の 1 つは、下の 3 つの reader を直して成り立つようにした）、書かないと節が不正確になる
- **label 以外の reader を 3 つ直した。** Design Doc は対象を 2 つの label に限り、必須の値の欠けは #3767 に任せていた。ADR-3767 は `ctx.expect` で読む capability の名前と client の `resource` を対象外としたが、`client` の block は edge を書けるので、名前の無い `capability`、種類も名前も無い `resource`（次の行の edge の source が `opfs` のような storage の種類の名前のとき）、CRUD の語の無い `operations read:` が、次の行の edge の source を値として読んでいた。上の spec の文が成り立たなくなるので、同じ PR で直した。確かめた入力は、修正前からどれも error だった。名前の無い `capability` は `expected-id-after` を出し、モデルから除く
- **診断の params は `ast.ts` ではなく `edge-diagnostic-params.ts` に置いた。** `DiagnosticParamsByCode` がこれを継承するので型は同じである。`ast.ts` は行数の上限に達しており、import と render の params も同じ形で分けてある

## 却下した案

- **spec に書いて受理を続ける**: 「矢印が続かなければ label」という、カンマ列挙と逆向きの規則を利用者が覚えることになる
- **warning で知らせ、受理は続ける**: 同じ規則が受理される規則として残る。次の major で error にする 2 段階になるが、猶予を置いても移行する対象が見つからない
- **改行を文の区切りにする**: 今受理しているほかの行の分け方もすべて error になり、property block や複数行の文字列の扱いも決め直しになる
- **error にして、言語版を 3.0 に上げる**: 使用例の無い 1 つの形のために言語版の major を切ることになり、釣り合わない
