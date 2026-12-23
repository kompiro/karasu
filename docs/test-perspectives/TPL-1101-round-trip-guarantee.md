---
id: TPL-1101
title: "コードを変換する機能では parse(format(x)) ≡ parse(x) の round-trip を保証する"
status: active
date: 2026-05-10
applicable_to:
  - "AST を入力に取り `.krs` テキストを生成する機能"
  - "parser のレキサ仕様とトークン化ルールを共有する必要がある変換層"
known_consumers:
  - formatter
  - translator
discovered_from:
  - issue: "#1101"
  - issue: "#1058"
  - issue: "#2076"
  - issue: "#2087"
  - issue: "#2571"
  - issue: "#2650"
  - issue: "#2707"
  - issue: "#3101"
  - issue: "#3263"
  - root_cause_file: "packages/core/src/formatter/formatter.ts:quoteId(node.ref.parent)"
  - root_cause_file: "packages/core/src/types/edge.ts:toPath?: NodeIdPath"
  - root_cause_file: "packages/core/src/formatter/quote-id.ts:needsQuotes"
  - root_cause_file: "packages/core/src/formatter/formatter.ts:topLevel"
related_to: []
topic: parser
scope:
  packages:
    - core
    - cli
---

# TPL-1101: コードを変換する機能では parse(format(x)) ≡ parse(x) の round-trip を保証する

## 観点

`.krs` テキストを書き換える機能（formatter / translator / refactoring など）は、変換前後で AST のセマンティクスを保存しなければならない。**「テキストとして整形した結果を再度 parse したとき、元の AST と構造的に等価になる」**ことを round-trip 保証と呼ぶ。

formatter が引用符の有無を判定する `needsQuotes`（`packages/core/src/formatter/quote-id.ts`）のような **トークン化に関わるルール** は、parser のレキサ仕様と完全に一致していなければならない。レキサが受理する形と formatter が「裸で出してよい」と判断する形がズレると、round-trip が破れる。

#1101 では `resource ECommerce.ProductDB` のようなドット記法 ID が formatter によって `resource "ECommerce.ProductDB"` に引用符化され、parse 後のセマンティクス（dot-notation の親子参照）が変わってしまった。#1058 ではスペースや特殊文字を含む ID で逆方向の崩壊が起きた。

### 網羅性も round-trip の一部（#2076）

round-trip が破れるのは値の変換ミスだけではない。**構文が出力から丸ごと抜け落ちる**のも同じ違反であり、被害はむしろ大きい（変質ではなく消失）。

#2076 では formatter の top-level 出力リスト（`printFile` が `KrsFile` の配列プロパティを手で列挙している箇所）が 11 個中 5 個しか列挙しておらず、parser が受理する `boundary` / `legend` / `client` / `database` / `queue` / `storage` の 6 構文が `karasu fmt` で無言のうちに削除されていた。top-level infra だけで構成されたファイル（`karasu translate --from db` が生成する形 — ADR-702）は **ファイル全体が空になった**。

この種の欠落は「既存の構文を 1 つ選んでテストする」書き方では絶対に捕まらない。テストが列挙する構文の集合と、実装が列挙する構文の集合が、同じ人間の同じ思い込みから生まれるからである。**期待集合を型・スキーマ側から機械的に導出する**こと（下記「既知の対処パターン」）。

### ノードのプロパティも同じ形で漏れる（#3101）

`renderProperties` もノードのプロパティを手で列挙している。#3101 では client の `resource` と `capability` が列挙から抜けていて、`karasu fmt` と保存時のフォーマットが client の `resource` / `capability` の行をすべて削除していた（#2549 の `handles` と同じ形）。top-level のガードは `KrsFile` の配列しか見ないので、ノードの中のプロパティは守らない。

対処は top-level と同じく導出で、`formatter-property-coverage.test.ts` が全 `KrsNode` の `properties` のキー集合（`PropertyKeys<KrsNode>`）に `satisfies` で fixture 表を突き合わせ、fixture ごとに round-trip させる。修正を外すと `resources` / `capabilities` の 2 件が落ち、型にダミーのキーを足すと `tsc` が落ちることを確かめた。

### AST 比較のヘルパがあっても、fixture が通らない枝は守られない（#2571）

#2076 で入れた網羅性ガードは `KrsFile` の top-level 配列から導出するので、
**ノードの中に持つプロパティ**を見ない。#2036 のスコープ内 `boundary` に続いて、
#2571 では `annotationParams`（`@draft(confidence: "low")` の括弧の中身）が
同じ死角に落ちた。

厄介なのは、`formatter.test.ts` の `expectAstRoundTrip` が**すでに AST の
構造比較まで行っていた**ことである。ヘルパは正しく、配線も済んでいた。
それでも 3 世代（#1568 / #1583 / #1995）にわたって気づかれなかったのは、
**パラメータを持つ fixture が 1 つも無かった**からで、「アノテーションを
formatter がテストしている」という事実が「パラメータもテストされている」と
読み違えられ続けた。ヘルパの存在は網羅の証拠にならない。

同じ穴で被害の大きさが 2 段階あったことも記録しておく。論理軸
（`renderNode`）はパラメータだけを落としたが、組織軸（`renderTeam`）は
**アノテーションを丸ごと出力していなかった**。spec が
`team payments @migration_target(from: "legacy")` を規定しているのに、である。
1 つの AST プロパティを複数の renderer が別々に描くとき、**片方だけ直すと
もう片方が残る**。`renderAnnotations` のように emit を 1 箇所に畳み、
fixture を renderer ごとに回すのが対処になる（下記「既知の対処パターン」）。

### ID だけでなく「値」も escape する（#2087）

#1058 / #1101 で固めたのは **ID 側**の引用符・エスケープ（`quoteId()`）だけだった。`label` / `description` / `link` の URL / legend の title といった**値**は、`` `label "${node.label}"` `` のように生のテンプレート補間で出力されており、値に `"` や `\` が含まれると出力が parse 不能になっていた。ID 側が正しいことで「エスケープは対処済み」に見えていたのが発見を遅らせた。

被害が大きいのは **translate** 側である。formatter の入力は人間が書いた `.krs`（`"` を含む label は稀）だが、translate の入力は外部ファイルの自由テキストで、たとえば OpenAPI の `summary` は散文である。`summary` に `"""` が含まれると `karasu translate --from openapi` の出力が **parse error 11 件**になった。TPL の `known_consumers` に translator が載っているのは、まさにこの非対称のためである。

エスケープ規則を書くときは **lexer が実際にデコードする集合と一致**させる。karasu の lexer は `\"` / `\\` / `\n` の 3 種のみを解釈し、それ以外の `\<char>` は素の `<char>` を返す。したがって `\r` を `\\r` として出力すると、読み戻したときに文字 `r` になり**値が壊れる**。「安全側に倒して多めに escape」は誤りで、escape 集合は多くても少なくてもいけない。

### 表現できない値には fallback を用意する（#2087）

`"""` は verbatim Markdown のために raw（エスケープ機構なし）と決めた（ADR-9008）。その結果、`"""` を含む値は triple-quote 形式では**表現不能**であり、そのまま出力するとブロックが途中で終了する。この種の「その表現形式では書けない値」は、構文を拡張する（= spec 変更）か、別の表現形式に fallback するかの二択になる。#2087 では後者（`\n` escape 付きの単一行形式へ落とす）を選んだ。表現形式を複数持つプロパティを実装するときは、**各形式で表現できない値の集合**を洗い出し、fallback 経路をテストする。

### AST 等価は綴りの保存を意味しない（#2650）

round-trip を AST 等価だけで測ると、**書き換えても AST が変わらない綴り**が検査の
外に落ちる。#2650 では `karasu fmt` が `-> Shop.Checkout.Payment` を
`-> "Shop.Checkout.Payment"` に書き換えていた。引用符つきの target は同一の
`edge.to` に parse し戻るので、`parse(format(x)) ≡ parse(x)` は成立したままである。
2 年近く誰も気づかず、round-trip のテストも 1 件も落ちなかった。

根の原因は #1101 と同じ形で、対処だけが 1 サイト取り残されていた。`resource` /
`table` / `realizes` / `owns` / `contains` は AST にセグメントを保持して
`path.map(quoteId).join(".")` で出すのに、`KrsEdge.to` だけが join 済みの 1 本の
文字列で、`quoteId` にはドットが「裸にできない文字」としてしか見えない。
**AST がセグメント境界を捨てていると、formatter はどう書いても復元できない**
（セグメント自身がドットを含む quoted id かもしれない）ので、対処は formatter では
なく AST 側に入る（`KrsEdge.toPath`）。

したがって round-trip テストは、AST 等価に加えて **出力テキストの綴りそのものを
pin する**。とくにドット記法・引用符・省略形のように「複数の綴りが同じ AST に
なる」箇所は、AST 比較が構造的に見えない領域である。

### コメントは AST に無いので、AST 比較では見えない（#3263）

コメントは AST に入らない（ADR-438 のトークン列ベース方針）。したがって AST 比較の
round-trip テストは、コメントがどこに出ても、あるいは消えても落ちない。#3263 では
プロパティ行（`label` / `link` / `capability` など）の上と行末のコメントが**すべて
ファイル末尾に寄っていた**。プロパティは AST に行位置を持たないので、formatter が
どのコメントをどの行に付ければよいかを知らず、回収されなかったコメントが最後の
`remainingComments()` でまとめて出力されていた。消えはしないので idempotency も
保たれ、どのテストも落ちなかった。

対処は、コメントの置き場所をテキストで pin するテストを、AST の網羅性ガードと
**同じ fixture 表から導出する**こと。`formatter-property-coverage.test.ts` は
各 fixture の全行の上と行末にコメントを入れ、同じキーワードの行の上か行末に
戻ることを確かめる。プロパティを足して fixture を足せば、コメントの置き場所も
同時に検査される。

## 想定される失敗モード

- **AST は等価なのに綴りが変わる**（#2650。`fmt` をかけた PR の diff に、author が
  書いていない行が出る。AST 比較のテストでは原理的に捕まらない）
- **parser が受理する構文が出力に現れず、`fmt` が黙って削除する**（#2076。`--write` / pre-commit hook 経由だと author が気づく機会がない）
- `karasu fmt` を実行するたびに少しずつ AST が変質し、最終的に意味が変わる
- **コメントが書いた行から離れる**（#3263。AST にコメントが無いので AST 比較では捕まらず、消えないので idempotency でも捕まらない）
- `--check` モードで idempotent でない（2回 format すると差分が出る）
- ユーザーが手書きで採用していた構文 variation（dot-notation / quoted / bare）が形を変えて出力され、PR diff が爆発する
- 変換結果は parse は通るが、resolver / renderer での挙動が変わる（最も発見が遅れる）

## チェックリスト

新機能の実装/修正時に、以下を確認する:

- [ ] 入力 `.krs` を parse → 変換 → format → 再 parse した AST が、元の AST と構造的に等価か（structural equality をテストで確認）
- [ ] AST に複数の表現フィールドがある場合（例: `resource` の `ref.parent` / `ref.child` と `id`）、formatter は適切なフィールドを参照しているか
- [ ] **同じ AST になる綴りが複数あるとき、出力テキストの綴りを pin したか**（#2650。AST 等価のテストはこの領域を見ない。前提として、その綴りを復元できる情報が AST に残っている必要がある — 上記「AST 等価は綴りの保存を意味しない」節）
- [ ] `--check` / dry-run モードで idempotent か（同じ入力に 2 回かけて差分が出ないか）
- [ ] **新しく出力する行のコメントが、その行の上か行末に残るか**（#3263）。AST に位置が無い行は、トークン列から位置を引かないとコメントを付けられない
- [ ] formatter の出力が、元のコードで使われていた構文の variations すべてに対して読み戻せるか（quoted ID / bare ID / dot-notation / 特殊文字を含む ID / 予約語と衝突する ID） [guard: `packages/core/src/formatter/formatter-top-level-coverage.test.ts`, `packages/core/src/formatter/formatter-property-coverage.test.ts`]
- [ ] formatter の外で `.krs` の id を書く箇所（translate、診断のヒントに path を書く `edge-scope-hint.ts` など）も、同じ variations の id を読み戻せる形で書くか。`quoteId` / `quotedIdLiteral` を通すか、lexer が 1 語の裸の id として読み、予約語にならない形だけを作る。上の項目のテストは `format()` の出力しか見ないので、ここは通らない
- [ ] **parser が受理する構文を漏れなく出力するか**。変換層が AST のプロパティを手で列挙している箇所（`printFile` の top-level リストなど）は、期待集合を型・スキーマから導出したテストで網羅性を固定したか（#2076） [guard: `packages/core/src/formatter/formatter-top-level-coverage.test.ts`, `packages/core/src/formatter/formatter-property-coverage.test.ts`]
- [ ] **ネストされた構文も、それを描く emit 経路すべてで round-trip するか**。`KrsFile` の top-level 配列から導出したガードは**ノード内の構文を守らない**。スコープ内 `boundary`（#2036 slice A で `fmt` が黙って削除した実例）や `annotationParams`（#2571）のように per-node に持つ構文は、ネスト位置ごとに round-trip テストを用意し、1 プロパティに複数の emit 経路があるとき（`renderNode` / `renderTeam` など）は fixture を経路ごとに回す。#2571 は片方がパラメータのみ、もう片方がアノテーション丸ごとを落としていた
- [ ] 新しい top-level 構文 / AST プロパティを足したとき、変換層に配線し忘れると **テストか typecheck が落ちる**か [guard: `packages/core/src/formatter/formatter-top-level-coverage.test.ts`, `packages/core/src/formatter/formatter-property-coverage.test.ts`]
- [ ] その網羅性ガード自体が**空振りしていない**ことを負のテストで確認したか（わざと構文を 1 つ落として落ちるか / 型にダミーキーを足して `tsc` が落ちるか） [judgment]
- [ ] ID だけでなく **値**（label / description / URL / title 等）も escape して出力しているか。生のテンプレート補間 `` `x "${value}"` `` が残っていないか（#2087） [guard: `packages/core/src/formatter/quote-string.test.ts`]
- [ ] escape する文字集合が **lexer がデコードする集合と一致**しているか。lexer が解釈しない `\<char>` を出力していないか（多すぎる escape も値を壊す）。「どの emitter も `quoteString` / `quotedIdLiteral` を通す」側は 1 つ上の項目の構造ガードに任せる。そのガードは `formatter.ts` だけを走査する [guard: `packages/core/src/formatter/escape-alphabet.test.ts`]
- [ ] 外部入力を取り込む経路（`translate --from ...`）について、自由テキストを含む hostile input で出力が parse できるか（#2087 は OpenAPI `summary` で顕在化）
- [ ] 複数の表現形式を持つプロパティで、**その形式では表現できない値**（`"""` を含む description 等）に fallback 経路があり、テストされているか

## 既知の対処パターン

- formatter の判定ルールを parser のレキサ仕様と **同じ正規表現定数** から導出する、もしくはレキサが直接公開する判定関数を呼ぶ。`needsQuotes` はかつて語の形を写した `BARE_ID_PATTERN` と、キーワード集合を手で写した `RESERVED_KEYWORDS` を持ち、写しが `boundary` などを欠いていた。#2707 でレキサの `isBareWord` と `KRS_KEYWORD_NAMES` を呼ぶ形にした
- ドット記法のような構造を持つ ID は AST 上で分解して保持し（例: `resource` の `ref.parent` / `ref.child`）、formatter は分解された各セグメントを個別に `quoteId()` してから join する（`packages/core/src/formatter/formatter.ts` の `renderNode` の現在の実装）
- round-trip テストを golden 形式ではなく AST 構造比較で書く（テキスト比較だと表記揺れで誤検知する）
- **網羅性は列挙せず導出する**。「構文 → fixture」の対応表を持ち、その **キー集合が型・スキーマ側と一致すること自体をアサートする**。#2076 の対処では
  - 実行時: `createEmptyKrsFile()` の配列プロパティを `Object.keys` で走査し、fixture 表のキー集合と `toEqual` で突き合わせる
  - 型: fixture 表に `satisfies Record<ArrayKeys<KrsFile>, string>` を付け、キー欠落を `tsc` で落とす

  の二重にした。どちらも「新しい構文を足した人が formatter を触り忘れる」瞬間に落ちる（ADR-2076）

- **emit を 1 箇所に畳み、host（emit 経路）の集合も型・ソースから導出する**。#2571 の対処では `renderAnnotations` を `renderNode` / `renderTeam` の共通ヘルパにしたうえで、網羅性を 3 方向から固定した: (1) `ANNOTATION_PARAM_KEYS` から導いた `annotation.key` ペア集合、(2) `types/` 配下の全モジュールを走査して得た「`annotationParams` を宣言する型」集合（`interface` と `type` の両方を拾い、宣言は自身の `}` で閉じる）、(3) formatter のソース上でアノテーションの emit が `renderAnnotations` の外に 1 件も無いこと。(2) は**型が増えたとき**に落ち、(3) は**型が同じまま renderer が増えたとき**に落ちる。#2571 は後者だったので、型側の導出だけでは同じ回帰をもう一度通してしまう
- **「生の補間が 1 つも残っていない」ことをソースレベルでアサートする**。emit site を列挙するテストは #2076 と同じ理由でドリフトするので、#2087 では formatter のソースに `` `"${` `` パターンが 0 件であることを検査した（値はすべて `quoteString()` / `quoteId()` 経由になる）。次に追加される emit site を自動で捕まえられる
- **エスケープ規則は lexer のデコード規則と 1:1 で書き、両方向をテストする**。`escape(value)` の出力を lexer に食わせて元の値に戻るかを、hostile value 一覧（`"` / `\` / 末尾 `\` / 改行 / `"""` / CR / 空文字）で確認する
- **ガードが空振りしていないことを負のテストで確かめる**。#2076 の型ガードは初版が `const FIXTURES: Record<string, string>` という注釈で、index signature のせいで**恒真**（何も検査していない）だった。ダミーのキーを型に足して `tsc` が落ちることを確認して初めてガードとして成立する。実行時ガードも同様に、修正を部分 revert して落ちることを確認する

## 関連テスト

- `packages/core/src/formatter/formatter.test.ts`
- `packages/core/src/formatter/formatter-top-level-coverage.test.ts`（top-level 構文の網羅性ガード）
- `packages/core/src/formatter/formatter-property-coverage.test.ts`（ノードのプロパティと、ノード・エッジ・各ブロックのフィールドの網羅性ガード。#3101、#4014。同じ fixture でコメントの置き場所も検査する。#3263）。formatter が今落とすフィールドが 2 つあり、`lost` として落ちることを固定している: usecase の `resource DB.T #<id>` の `#<id>` と、member の `link`（#4248）。直すとそのテストが赤くなるので、`printed` に変える
- `packages/core/src/formatter/formatter-top-level-coverage.test.ts` と `packages/core/src/formatter/formatter-property-coverage.test.ts` の「ids that need quotes」（id の綴りの項目）。型から登録を強制した全 fixture の id を、`packages/core/src/testing/hostile-ids.ts` の `HOSTILE_RESPELLINGS` の種類ごとに書き換え（宣言と参照の両方。入力は `quoteId` を通さず常に引用符で書く）、format して読み戻した AST が書き換えた入力の AST と同じで、2 回目の format で変わらないことを確かめる
  - **綴りの種類**: `-` と空白、`"` と `\` に `//`・`#`・波括弧を添えたもの、CJK と BMP 外の文字に全角空白（U+3000）を添えたもの、lexer で測った「語を続けられるが始められない ASCII の文字」（今は数字）を先頭に置いたもの、予約語、そして lexer で測った「裸の語を続けられない ASCII の記号」1 文字ずつ（空白を含まないので、空白や一部の記号だけを見て引用符を付ける判定が裸で出す形を捕まえる。`.` もここに入り、裸で出すと path に読まれる。`DB.T` のような path では segment ごとに引用符が付く）。予約語は lexer のキーワードに parser が値で見るブロックのキーワード（`store` など）を足した集合で、fixture をその数だけ回し、すべての id がすべての予約語になる。裸の id は書き換える前の fixture が確かめる
  - **どの語を id とみなすか**: parser で測る。fixture の裸の語を 1 つずつ引用符つきの目印に置き換え、エラーなしで読めて AST に目印がそのまま残る語を id とする（タグは id ではなく名前だが、引用符つきで書けるので同じように書き換わる）。`operations` の動詞、path の segment、`facets`、アノテーションの参照パラメータもこれで書き換わる。id にならなかった語は fixture ごとの一覧に固定してあり、書き換えから外れた語が出ると赤くなる
  - **型が登録を強制する範囲**: 次のとおりで、ここに足したものは全種類に加わる: `KrsFile` の配列、ノードの `properties` のキー、全ノード kind の `properties` 以外のフィールド（`facets`、`tableRef` など）、エッジ・deploy のブロックと unit・organization・team・member・`boundary`・`facet`・`legend` のフィールド。登録するときに「印字する」「`.krs` に書けない」「今は落ちる」のどれかを書く
  - **強制しないもの**: これらの中に入れ子になった値の型のフィールド（`LinkEntry`・`ClientResource`・`ClientCapability`・`ResourceOperation`・`LegendEntry`・`ImportDeclaration` など）、新しいブロックの型の中のフィールド（ブロックを持つ `KrsFile` の配列や既存の型のフィールドには fixture が要るが、ブロック自身のフィールドの表は手で足す）、同じフィールドを別の kind に置いた形（フィールドごとに、どれか 1 つのノードにあれば足りる）、同じフィールドを別の経路で印字する場所（例: `operations` の CRUD 指定がある形とない形）、「`.krs` に書けない」と書いた理由の正しさ
  - **import の名前**: 書き換えの対象に入らない。parser は import の名前に裸の id だけを受け取り（`import { "A" }` も `import { A."b" }` もエラー）、引用符の要る名前は AST に入らないので、formatter は読んだ名前を裸のまま書く。裸で書ける `store` を引用符で囲まないことは `tag-import-round-trip.test.ts` が見る。`formatter.ts` の残りの `quoteId` は、1 か所ずつ恒等関数に変えると、どの箇所でもこの 2 つのテストのどちらかが赤くなるのを確かめた（#4014）
  - **赤くなるのを確かめた変更**: `quoteId` の判定を 1 種類ずつ壊す（`.` を裸で許す、`"` をエスケープしない、ASCII 以外を含む id を裸で出す）とその種類の行だけが赤くなる。`boundary` と `contains` の出力だけを `/[\s."\\]/u` とキーワードで判定する形に変えると、記号 1 文字と先頭の数字の行が赤くなる。`RESERVED_KEYWORDS` から `boundary` / `contains` / `facet` / `facets` / `operations` のどれか 1 つを外すと赤くなる。`store` を外しても赤くならない。今の文法では、fixture のどの位置でも裸の `store` は同じ AST に読み戻るためである
  - **見ないもの**: `format()` の出力だけを見るので、formatter の外で `.krs` の綴りを書く箇所（translate、診断のヒントに path を書く `edge-scope-hint.ts` など）は通らない。fixture に引用符つきの文字列で書いた id は書き換えない（deploy の unit は裸の id で書いてある）。裸で書ける非 ASCII の id の種類は持たない
- `packages/core/src/formatter/tag-import-round-trip.test.ts`（`import { store }` のように裸でしか書けない名前と、`["my tag"]` のように引用符の要るタグの往復。裸で書けるタグに引用符を付けないことも見る。#4014）
- `packages/core/src/formatter/quote-id.test.ts`
- `packages/core/src/formatter/quote-string.test.ts`（値のエスケープ規則 + 生補間の構造ガード）
- `packages/core/src/formatter/escape-round-trip.test.ts`（各構文の hostile value round-trip）
- `packages/core/src/formatter/escape-alphabet.test.ts`（すべての UTF-16 code unit を単独とバックスラッシュの前後で `quoteString` / `quotedIdLiteral` に通して lexer で読み戻す。lexer が文字を変えてデコードする escape の集合と、emitter が書く escape の集合を両方実測して一致を確かめる。今ある 2 つの escape 関数だけを見るので、自前で escape を書く新しい emitter は捕まえない。「escape する文字集合」の項目の印は、emitter がこの 2 関数を通すことを「値も escape しているか」の項目の構造ガード（`quote-string.test.ts` の生補間 0 件の検査）に任せている。その検査が読むのは `formatter.ts` だけなので、translate など formatter の外で自前の escape を書く emitter はどちらのガードにもかからない。#3813 で kompiro が印を付ける判断をした）
- `packages/core/src/formatter/annotation-params-round-trip.test.ts`（アノテーションのパラメータ。パラメータキー集合と emit 経路集合の二重の網羅性ガード）
- `packages/core/src/translate/escape-hostile-input.test.ts`（translate の外部入力 round-trip）
- `packages/cli/src/fmt.test.ts`（`--write` がファイルを破壊しないこと）
- `packages/core/src/formatter/edge-endpoint-path-round-trip.test.ts`（修飾された edge endpoint の綴り。AST 等価では見えない領域をテキストで pin する — #2650）
- `packages/core/src/formatter/scoped-boundary-round-trip.test.ts`（ノード内に置いたスコープ内 `boundary` の round-trip。top-level 網羅性ガードが見ないネスト位置を、system と infra block の両 parse 経路・複数の深さで固定し、idempotent であることも確かめる — #2036）

## 派生元 spec

- [`docs/spec/tags-annotations.md`](../spec/tags-annotations.md) §「Annotation parameters」—
  パラメータの正準形（`until` / `confidence` は引用符つき、`from` は参照として裸）と
  「`fmt` は落とさず、著者が書いていない値も書かない」規定。同節末尾に本 TPL への
  `> Related TPLs:` back-ref あり。規定が破られると #2571（パラメータが全件消える）が
  再発する。
- [`docs/spec/syntax.md`](../spec/syntax.md) §「Grouping the system view (`boundary`)」/
  「Scoped declaration」— スコープ内 `boundary` はノード内に持つ構文であり round-trip 対象
  （#2036 slice A で `fmt` が黙って落とした実例）。同節末尾に本 TPL への `> Related TPLs:` back-ref あり。
- [`docs/spec/syntax.md`](../spec/syntax.md) § String values and escapes — 値の
  エスケープ規則（`\"` / `\\` / `\n` の 3 種のみ、それ以外の `\<char>` は素の文字、
  `"""` は raw）と「fmt / translate は emit 時にエスケープするので lexer が受理する
  値は round-trip する」規定。同節末尾に本 TPL への `> Related TPLs:` back-ref あり。
  規定が破られると #2087（値に `"` を含むと出力が parse 不能）が再発する。
- 設計経緯: [ADR-9008](../adr/9008-ast-restructure-discriminated-union.md)
  （`"""` を verbatim Markdown 用に採用 = エスケープ機構を持たない、という制約の出所）、
  [ADR-2087](../adr/2087-escape-emitted-string-values.md)（本件の決定）。
- [`docs/spec/syntax.md`](../spec/syntax.md) §「Cross-cutting membership (`facet`)」—
  top-level の `facet` 宣言ブロックと、ノード内の `facets` プロパティの双方が round-trip 対象
  （#2173）。前者は `KrsFile` の配列由来の網羅ガードが捕まえるが、後者は per-node 構文なので
  専用の round-trip テストが要る。同節末尾に本 TPL への `> Related TPLs:` back-ref あり。
