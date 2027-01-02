---
id: TPL-3752
title: "改行を token にしない parser で、値を読む reader は（任意でも必須でも）、後の行で次の文を始める token を読まない。判定は共有のヘルパーを使う"
status: active
date: 2026-11-12
applicable_to:
  - "直前の構文の後に任意で続く token（label・段・修飾子）を、token の種類だけを見て読む reader を追加・変更するとき"
  - "キーワードや矢印の後に必ず要る値（プロパティの文字列・edge の target・宣言の id）を読む reader を追加・変更するとき"
  - "次の文の先頭にもなれる token（id・文字列リテラル）を、値として受け取る構文を足すとき"
known_consumers:
  - edge-positional-label
  - link-label
  - node-id-path-tail
  - misplaced-role-value
  - removed-team-property-value
  - required-string-property-value
  - edge-target
  - declaration-id
  - link-url
  - deploy-property-value
  - client-resource-name
  - client-resource-kind
  - client-capability-name
  - operations-crud-word
discovered_from:
  - issue: "#3752"
  - root_cause_file: "packages/core/src/parser/edge-parser.ts:parseEdge"
  - issue: "#3767"
  - root_cause_file: "packages/core/src/parser/property-readers.ts:parseIdOrString"
related_to:
  - TPL-2542
  - TPL-3072
  - TPL-2133
topic: parser
scope:
  packages:
    - core
---

# TPL-3752: 改行を token にしない parser で、値を読む reader は（任意でも必須でも）、後の行で次の文を始める token を読まない。判定は共有のヘルパーを使う

## 観点

karasu の lexer は改行を token にしない。そのため、直前の構文の後に続く値を
「次の token の種類」だけで読む reader は、次の行の文の先頭の token も同じ種類なら読んでしまう。
edge の source は id か文字列リテラルで始まり、同じ行に `->` / `-->` が続く。文字列や id を
読む reader はどれも、この形を次の文の始まりとして残さなければならない。値が任意でも必須でも
同じで、必須の値が欠けているときは、読まずに残して値の無いことを報告する（#3767）。

判定は 1 つに畳める: **次の token が直前に読んだ token より後の行にあり、id か文字列リテラルで、
その次の token が同じ行の `->` / `-->` なら、それは次の文の edge の source である**。
`packages/core/src/parser/node-path.ts` の `opensEdgeOnLaterLine` がこの判定で、値を読む
reader はすべてこれを使う。必須の値は `property-readers.ts` の `readValueAfter` を通して読み、
この判定を reader の外に置く。reader ごとに判定を書くと、行の比べ方や矢印の位置の見方が
食い違い、同じ入力の読み方が reader によって変わる。

必須の値が無いときは、読んでいない token を値にしない。値の無い構文は構文の先頭から直前に
読んだ token までで報告し（`reportMissingValue`）、target の無い edge と URL の無い link は
読み切ってからモデルから除く（TPL-3072）。

TPL-2542 の「区切りの後で次の行を消費しない」は、カンマ区切りのリストに限った形である。
本 TPL はその一般形で、区切りの無い任意の要素にも当てはまる。

## 想定される失敗モード

- edge の positional label の reader が、次の行の `"a->b" -> c` の `"a->b"` を label として
  読む。system 直下では残った `-> c` が error 2 件になり、2 本目の edge が消える（#3752）
- node の block の中で同じことが起きると、残った `-> b` が暗黙の source の edge として読め、
  label と余分な edge が付いた別のモデルになる。診断は出ない（#3752）
- link の label の reader が、同じく次の行の edge の source を label として読む（#3752）
- 末尾のドットの後で、path の reader が次の行の edge の source を段として取り込む（#3499）
- 比べる相手を「直前に読んだ token」ではなく構文の末尾（`toEnd` など）にすると、回復で読まずに
  残した次の行の token が末尾になり、判定が効かない（#3752 の Design Doc のレビューで実測）
- 矢印が同じ行にあることを見ないと、`-> b` / `"calls"` / `-> c` の `"calls"`（行を誤った
  label）を edge の source として読み、`-> c` の暗黙の source が変わる
- 次の文を始めない後の行の文字列を、黙って label として受理する。「その行に矢印が続かなければ
  label」という、spec に無い規則が残る（#3766）
- 行を token の始まりで比べると、複数行にまたがる文字列リテラルで誤る。`a -> "b⏎c" "x" -> c` の
  `"x"` は target の始まりより後の行にあるが、target が閉じる行と同じ行にある。`a -> b` の次の
  行の `"x⏎y" -> b` は、矢印が id の始まりの行に無い。どちらも token の終わり（`end`）で比べる
- 判定を reader の中に書き写す。`role` を拒否する回復は矢印の行を見ない写しを持っていた。
  削除済みの `team` プロパティの回復は判定を持たず、次の行の source を値として読んでいた（#3752 のレビュー）
- 行を見ずに「矢印が続けば次の文」とすると、同じ行の書き損じ `a -> b "x" -> c` が error に
  ならず、`"x" -> c` という別の edge として黙って通る
- edge の `#id` の reader が、次の行の `#next -> c` の `#next` を author id として読み、残った `-> c` が
  暗黙の source の edge になる（#3767 の CodeRabbit のレビュー）
- id の無い organization 系の宣言が `{` と本体を読みにいき、次の行の edge を本体に取り込む。node の block
  の中の `boundary` では、本体の `}` が外の block を早く閉じる（#3767 の Design Doc との照合）
- 必須の値の reader（`label`・`description`・`link` の URL・edge の target・子の宣言の id）が、
  値の欠けた位置で次の行の `"x y" -> b` の `"x y"` を値として読む。node の block の中では残った
  `-> b` が暗黙の source の edge になり、診断なしに違うモデルになる（#3767）
- 値が無いときに、読まずに残した次の token を値にしてモデルに残す。`->` / `}` が target の `}` の
  edge になり、`link` / `}` が URL の `}` の link になり、`organization {` が id の `{` の宣言になる。
  判定で止めても、次の行の edge の source が値とモデルに 2 回現れる（#3767）
- 値の無いことを `ctx.error`（次の token）で報告する。次の行の edge で止まったとき、正しく書けた
  edge の source に error の波線が付く（#3767）
- target の無い edge の property block を読まずに残す。外の block に流れて、中の `label` が node の
  label になり、`}` が node を早く閉じる（#3767）

## チェックリスト

- [ ] 任意で続く id・文字列リテラルを読む reader は、`opensEdgeOnLaterLine` が真のときに読まずに残しているか（`grep -nE 'peek\(\)\.type === TokenType\.(StringLiteral|Identifier)|isIdOrString\(ctx\.peek\(\)\)|match\(TokenType\.StringLiteral\)' packages/core/src/parser/*.ts` で任意の要素を読む箇所を挙げる） [judgment]
- [ ] 必須の値を読む reader は `readValueAfter` で読み、値が無いときは `reportMissingValue` で構文の先頭から報告しているか。`ctx.expect(TokenType.(StringLiteral|Identifier))` で値を読む箇所（`grep -nE 'ctx\.expect\(TokenType\.(StringLiteral|Identifier)\)' packages/core/src/parser/*.ts`）は、edge を書けない場所（`import` の path、deploy・deploy unit の id、legend の entry）にあるものだけか。client の block は明示した source の edge を受け付けるので、client の `resource` の名前は `readValueAfter` で読む（`resource opfs` の次の行の `"WebApp" -> A` を名前にしない。#3794）。`resource` の種別を読む前には、呼び出し元が `opensEdgeOnLaterLine` で確かめる（#3766） [judgment]
- [ ] 必須の値が無いとき、読まずに残した token を値にしていないか。target の無い edge と URL の無い link はモデルに残らないか
- [ ] `opensEdgeOnLaterLine` に渡す token は、直前に読んだ token（`ctx.previous()` など）か。判定を reader の中に書き写していないか
- [ ] テストは、次の行に引用符付きの source の edge を置いたとき、system 直下では 2 本の edge になり、node の block の中では書いた通りの edge（source がその node でなければ `edge-source-mismatch`）になることを確かめているか
- [ ] 同じ行の書き損じ（`a -> b "x" -> c`）と、次の行に書いた要素の後に暗黙の source の edge が続く形（`-> b` / `"calls"` / `-> c`）で、後の edge が書いた通りに残ることも確かめているか
- [ ] edge と link の label は、直前の token が終わる行にだけ書ける。label を読む reader は `readOptionalLabel` を使い、後の行の文字列を、edge を始めるなら残し、始めないなら `label-on-later-line` で報告して値を残しているか

## 既知の対処パターン

- **必須の値は共有の reader で読む**: `property-readers.ts` の `readValueAfter(ctx, after, ...types)` が
  値の token か `undefined` を返し、`reportMissingValue(ctx, start, code, params)` が構文の先頭から
  直前に読んだ token までに診断を出す。`readStringValue`・`parseDescriptionValue`・`parseLink`・
  `parseIdOrString` と、宣言の id・`contains`・`owns`・deploy の値・client の `resource` の名前（`parseClientResource`、#3794）・`capability` の名前（#3766）がこれを使う。`parseEdge` は target が
  無いとき edge を読み切って `undefined` を返し、`ctx.tryParseEdge` は `{ edge: undefined }` で
  「edge を読んだが target が無い」を伝える（#3767）
- **共有のヘルパーで止める**: `node-path.ts` の `opensEdgeOnLaterLine(cursor, after)`。
  `readNodeIdPathTail`（末尾のドットの後の段）、`readOptionalLabel`（edge の positional label と link の label）、`parseAuthorIdSuffix`（edge の `#id`）、client の `resource` の種別（`block-contents.ts`）、`parseOneOperation`（`operations` の `:` と `,` の後の CRUD の語）、`rejectMisplacedProperty` の `role`、
  削除済みの `team` プロパティの回復（`block-contents.ts`）、organization 系の宣言の positional label と、
  id が無い宣言の本体（`org-parser.ts` の `opensNextEdge`）がこれを使う。行は token の終わり（lexer が付ける `end`）で比べる。`parseEdge` は `ctx.previous()` と比べる。
  末尾のドットのとき `toEnd` は読まずに残した次の行の token を指すため
- **行を越えない要素は、読んだうえで error にする**: `property-readers.ts` の
  `readOptionalLabel(ctx, after, construct)`。`opensEdgeOnLaterLine` が真なら読まずに残し、偽で後の行に
  あれば `label-on-later-line` を文字列に出して、値を label として返す（#3766）
- **同じ順でも逆の順でも同じモデルになることを比べる**: 2 本の edge を入れ替えて書いた
  source が、同じ edge の集合になることを確かめると、片方の順だけで通るテストを避けられる

## 関連テスト

- `packages/core/src/parser/optional-string-next-edge.test.ts` — system 直下（`->` / `-->`、
  宣言の順を入れ替えたモデルとの比較、複数行の文字列）、node の block の中（暗黙の source の edge・
  link・削除済みの `team` の後）、
  末尾のドットの後、自分の行で edge を始めない文字列（次の行に書いた label、`-> b` / `"calls"` / `-> c`、
  同じ行の書き損じ）
- `packages/core/src/parser/label-on-later-line.test.ts` — 後の行の label が edge と link のどの場所でも
  error 1 件になり、値が残ること。後の行に続けてよいもの（矢印、target、段、tags、`#<id>`、block、URL）と、
  次の行で始まる edge が error にならないこと、値の欠けた `capability` と `operations read:` が
  次の行の edge の source を値にしないこと（#3766）
- `packages/core/src/parser/required-value-next-edge.test.ts` — 必須の値の reader ごとに、値の位置に
  次の行の `"x y" -> b` を置いたとき値にならず、診断が構文の先頭に 1 件出ること。target の無い edge と
  URL の無い link がモデルに残らないこと。変わらないもの（同じ行の値、次の行の値で矢印が続かない形、
  同じ行の `-> b "x" -> c`・`link "u" "Docs" -> b`・`usecase u {} -> v`）
- `packages/core/src/parser/client-resource-id.test.ts` — client の `resource opfs` の次の行の
  `"WebApp" -> Api` と `WebApp -> Api` が名前にも id にもならず、edge が書いた通りに読まれること。
  変わらないもの（次の行に書いた名前、次の行のキーワード）（#3794）
- `packages/core/src/parser/node-path.test.ts` — `readNodeIdPathTail` の「leaves an edge source on
  the next line unconsumed」と「reads a segment whose following arrow is on a later line」
- `packages/core/src/index.test.ts` — `ARROW_PAIR` の 2 つの宣言順で、`->` を含む端点の edge が
  それぞれの canonical id とスタイルで描かれる

## 派生元 spec

- `docs/spec/syntax.md` / `docs/spec/syntax.ja.md` — §Statements and line breaks（1 つの文は複数の行に
  分けて書いてよいこと、カンマ区切りのリストと edge・link の label は行を越えないこと、自分の行で edge を
  始める id と文字列は次の文の始まりになること）。本 TPL は、値を読む reader がその境目を越えて次の文の
  token を読んだときに検出する観点。
