---
id: TPL-2509
title: "kebab-case 名を受けるポジションは 1 つの字句規則を共有し、追加時は全ポジションで検証する"
status: active
date: 2026-08-16
applicable_to:
  - "open vocabulary の名前（tag / annotation / capability / legend ref / 将来の名前ポジション）を受理する parser コードを追加・変更するとき"
  - "lexer が識別子文字に含めない文字（`-` 等）を含む名前規約を spec が約束しているとき"
  - "同じ名前が `.krs` と `.krs.style` の両面から書かれる語彙を扱うとき"
discovered_from:
  - issue: "#2509"
  - issue: "#2707"
  - issue: "#2849"
  - issue: "#3140"
  - issue: "#3523"
  - root_cause_file: "packages/core/src/parser/parser.ts"
related_to:
  - TPL-1415
  - TPL-1503
  - TPL-2133
topic: parser
scope:
  packages: [core]
---

# TPL-2509: kebab-case 名を受けるポジションは 1 つの字句規則を共有し、追加時は全ポジションで検証する

## 観点

`.krs` の lexer は `->` / `-->` を字句解釈するため `-` を識別子文字に含めず、
kebab-case 名は `<word> - <word>` のトークン列として parser に届く。名前を
受理するポジションはこの列を 1 つの名前に縫合する必要があり、その縫合は
**共有ヘルパー 1 箇所**（`packages/core/src/parser/kebab-name.ts`）で行う。

検証すべきこと:

1. **新しい名前ポジションを足したら、kebab-case 名のテストを同時に足す。**
   縫合をポジションごとに手書きすると、あるポジションだけ適用漏れになり、
   名前が診断なしで複数断片に分裂する（#2509 の実例: `capability` には
   縫合があり、tag / annotation / legend ref にはなかった。
   `[my-team-internal-tag]` が 7 タグに分裂し、警告は断片名について出た）。
2. **`.krs` 側と `.krs.style` 側が同じ綴りで同じ名前に着地する**ことを、
   両パーサーを通す統合テストで固定する。style-lexer はハイフンを識別子に
   natively 含める（`font-family` のため）ので、`.krs` 側が縫合しないと
   同じ綴りのタグとセレクタが永遠にマッチしない（TPL-1415 の drift が
   字句レイヤーで起きる）。
3. **spec が約束した名前規約（kebab-case）を parser が受理する**ことを
   テストで固定する（TPL-2133）。断片が個別に受理されると、受理はされる
   （TPL-1503 の禁じる 4 状態にはならない）が、診断が author の書いた
   名前に言及せず、修正可能性が失われる。

## 想定される失敗モード

- 新しい名前ポジション（新しい ref 構文、新しい宣言）が縫合ヘルパーを
  通さず、kebab-case 名がそのポジションでだけ分裂する。
- keyword トークン（`system`, `table` 等）を断片として扱わず、
  `[legacy-system]` のような語彙が keyword 境界で切れる。
- `.krs` 側だけ・`.krs.style` 側だけをテストし、両面の一致
  （タグ ↔ セレクタ、annotation ↔ セレクタ）を通しで検証しない。
- 一方の lexer が名前の先頭文字によって別の読み方に分岐し、その分岐が
  名前規則を共有しない。#2849 の実例: style-lexer は先頭が数字の語を
  数値（`2px` 等）として読み、単位の文字のあとで止まった。`.krs` 側の
  タグ `3d-secure` に対しセレクタは `[3d]` になり、token-type の診断だけが
  出た。テストは先頭が英字の断片（`team-1`）に加え、先頭が数字の断片
  （`3d-secure`, `2026-q3`）も両面で通す。

## チェックリスト

- parser test: 対象ポジションに `my-team-internal-tag` 形の名前を与え、
  **1 つの名前**として AST に載ることを assert する。keyword 断片
  （`legacy-system`）も 1 ケース含める。
- parser / style-parser test: `.krs` の kebab-case の名前と `.krs.style` の同綴りの
  セレクタが、selector が名前で選ぶすべての位置で同じ名前になることを assert する
  （`.krs language v2.0` では builtin でないタグへの規則は何も塗らないので、適用ではなく名前で比べる。#2677。
  `packages/core/src/parser/kebab-selector-parity.test.ts`）。 [guard: `packages/core/src/parser/kebab-selector-parity.test.ts`]

## 関連テスト

- `packages/core/src/parser/parser.test.ts` — `kebab-case vocabulary names stitch into one name (#2509)`。tag（node / edge）・
  annotation・legend ref の各ポジションで `my-team-internal-tag` 形の名前が 1 つの名前として AST に載ること、keyword 断片
  （`legacy-system` / `audit-table`）も縫合されること、capability も共有ヘルパーを通ること
- `packages/core/src/resolver/warnings.test.ts` — `hyphenated tag names warn once with the full name (#2509)`。警告が author の書いた
  名前で 1 件だけ出ること、`.krs.style` の同綴りセレクタがその tag に適用されること（TPL-1415）
- `packages/core/src/parser/kebab-selector-parity.test.ts` — `StyleSelector` のフィールドをキーにした表（新しいフィールドは行が無いと型検査で落ちる）で、名前を持つ各位置に kebab-case の綴りを書き、`.krs` 側の名前と `.krs.style` の selector の名前が一致することを確かめる。数字で始まる名前（`3d-secure`）も含める。edge id は `.krs` に kebab の書き方が無く、annotation は数字で始まる名前を拒むので、その組み合わせは `.krs` が名前を記録しないことを確かめる（受け付け始めたら一致の検査に加えることになる）
- `packages/core/src/integration/style-sheet-string-escapes.test.ts` — 引用符つきの文字列も同じ drift を起こす（#3523: style の lexer は `\n` を `n` と読んでいた）。同じ文字列リテラルを `.krs` と `.krs.style` の lexer に通して同じ値になること、`edge#"a\nb"->c` が `.krs` の id `"a\nb"` のエッジを指すことを確かめる

## 派生元 spec

- `docs/spec/tags-annotations.md` §Tags — 名前の字句規則（kebab-case が
  1 つの名前として lex される）の規定。本 TPL はその規定が新しい名前
  ポジションで破られたときに検出する観点。
- `docs/spec/style.md` § Lexical structure（スタイルシートの selector は `.krs` と同じ文字の分類で名前を読む、#3140）。本 TPL は `.krs.style` の lexer が `.krs` と違う文字の分類で名前を読んだときに検出する観点。
