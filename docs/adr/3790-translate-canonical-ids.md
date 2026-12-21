---
id: ADR-3790
title: translate が入力から作る id は 1 つの関数で canonicalize し、利用者が明示した名前は書き換えずに検査する
status: accepted
date: 2026-12-21
topic: cli
depends_on:
  - ADR-355
related_to:
  - ADR-643
  - ADR-2087
scope:
  packages:
    - core
    - cli
assumptions:
  - "symbol: packages/core/src/translate/identifier.ts :: canonicalId"
  - "symbol: packages/core/src/translate/identifier.ts :: canonicalReference"
  - "symbol: packages/core/src/translate/identifier.ts :: reserveIds"
  - "symbol: packages/core/src/translate/identifier.ts :: isKrsId"
  - "symbol: packages/core/src/translate/identifier.ts :: isKrsKeyword"
  - "symbol: packages/core/src/translate/db-ids.ts :: TableIds"
  - "symbol: packages/core/src/translate/translate.ts :: wrapInSystem"
---

# ADR-3790: translate が入力から作る id は 1 つの関数で canonicalize し、利用者が明示した名前は書き換えずに検査する

- **日付**: 2026-12-21
- **ステータス**: 決定済み
- **関連**:
  - Issue #3790, PR #4188
  - ADR-355（translate の導入）、ADR-643（OpenAPI のリソース単位の集約）、ADR-2087（出力する文字列の値の escape。この ADR は id の位置の側）
  - TPL-168（信頼境界の入力を、出力を組み立てる前に canonicalize する）
  - `packages/core/src/translate/identifier.ts`
  - `packages/core/src/translate/db-ids.ts`
  - `packages/core/src/translate/translate.ts`
  - `packages/cli/src/translate/cli-options.ts`

## 背景

`karasu translate`（と App の translate ダイアログ）は、入力の値のうち文字列の位置（`label`・`description`）はエスケープしていたが、id の位置（`service <id>`・`usecase <id>`・`realizes <ref>`）には入力の名前をそのまま書いていた。OpenAPI の title が `Orders }`、path が `/x}` のとき `service Orders} {` が出て、`karasu check` が KRS099 で拒否した。

原因は翻訳器ごとに id の作り方が違っていたことにある。

- openapi と db は `toPascalCase` を使っていた。末尾の記号の並びの最後の 1 文字を残し（`Orders }` は `Orders}`）、先頭の数字も直さなかった。ASCII 以外の文字は一部だけ残った（`注文 API` は `API`、`注文` は `文`）
- wrangler は独自の `toIdentifier` を持ち、ASCII 以外の名前は代わりの名前に置き換えていた。末尾の `_` を落としていた
- compose と k8s の `realizes` は、`karasu/realizes` ラベルや map ファイルの値を何も通さずに書いていた
- 利用者が明示する `--service`（openapi）と `--database`（db）も検査せずに書いていた

Issue #3790 は、id の位置に出すものを canonicalize するか quote するかのどちらかで、出力が必ずパースできるようにすることを求めた。

## 決定

translate が入力から作る id は、すべて `identifier.ts` の 1 つの canonicalize（`pascalWords`・`finishId`、それをまとめた `canonicalId`）を通して、quote の要らない id にする。利用者が明示した名前（`--service`・`--database`・`--system`）は書き換えずに検査して、id でなければ拒否する。

### 1. 入力から作る id は canonicalize する

- 名前を `.krs` の lexer が区切る位置（と `_`）で語に分け、各語の先頭を大文字にしてつなぐ。先頭が数字なら `_` を前に置く。`Orders }` は `Orders`、`2fa_codes` は `_2faCodes`、`注文 API` は `注文API`
- ASCII の入力では、以前の `toPascalCase` がパースできる id を出していた場合と同じ id になる。以前パースできていた id を変えるのは次の 2 つだけにした（`_` と記号だけの名前は以前 `_` になっていたが、今は語が無いので各翻訳器の代わりの名前になる。これは数えない）
  - ASCII 以外の文字を残す（`注文 API` は `注文API`）。以前の 2 つの作り方は互いに食い違い、どちらも名前の一部を捨てていた
  - wrangler の binding が `_` で終わるとき、`_` を 1 つ残す（`CACHE_`）。openapi と db はもともと残しており、そちらのほうが使う場所が多い

### 2. `realizes` の対象は、参照として読めるものは変えない

- lexer がそのまま参照のパス（id か閉じた quote 付きの id を `.` でつないだもの）として読む値は変えない。`"order service"` のような quote した参照は、そのまま同じノードを指し続ける
- それ以外は `.` で区切った各部分を canonicalize し、意図したノードを指さないかもしれないと警告する。使える部分が無ければ、警告を出してその行を出さない
- コメントや閉じない文字列を含む値は参照として読めたことにしない（TPL-3480）。lexer は閉じないブロックコメントや閉じない文字列を末尾まで読むので、そのまま書くと後ろの行まで壊れる。閉じたコメント（`Foo // x`）はそのまま書いてもパースできたが、コメントや改行を出力に持ち込まないよう、同じく canonicalize する（`FooX` になり、警告を出す）。以前は `Foo` を指していた値が変わるが、警告で気づける

### 3. 兄弟の id がぶつかったら、まとめずに数字の接尾辞を付ける

- 別の名前が同じ id になったとき（operation の `getX` と `get_x`、テーブル、OpenAPI のリソースの `/order-items` と `/order_items`）は、後のほうに数字の接尾辞を付けて警告を出す。同じ親の下に同じ id を 2 回宣言すると KRS016 になるため
- OpenAPI のリソースでも、ADR-643 の集約を広げてまとめることはしない。ADR-643 がまとめるのは大文字小文字だけが違う path（`/Orders` と `/orders`）で、これは同じリソースとみなせる。`/order-items` と `/order_items` は別の名前なので、別の usecase のまま残す
- 接尾辞は兄弟の id をまとめて取る（`reserveIds`）。まず各名前が自分の id を取り、そのあとで重なったものに、どの名前も取っていない接尾辞を付ける。`/x`、`/x}`、`/x2` では、`/x2` は並び順によらず `ManageX2` を保ち、`/x` と `/x}` のうち後に出たほうが `ManageX3` になる。1 つずつ取ると `/x2` の id が並び順で変わる（`/x`、`/x}`、`/x2` の順なら `ManageX22`）
- db はテーブルごとに語を 1 回だけ取り（`TableIds`）、同じテーブルの `table`・`entity`・`usecase` には同じ接尾辞を付ける

### 4. 利用者が明示した名前は検査する

- `--service`（openapi）と `--database`（db）は id でなければ拒否する。CLI と `translateInfraConfig` の両方で検査するので、App のダイアログにも同じエラーが出る
- `--system` は lexer が id として読むものなら受け付ける。ASCII 以外の文字（`--system 注文`）も受け付ける。キーワード（`service` など）は、名前をそのまま書く openapi と db では拒否する
- 例外が 1 つある。App から wrangler を translate すると、system の欄の id でない名前（`a b`）は拒否されずに canonicalize される（`AB`）。CLI はどの形式でも先に拒否する。この例外を残した理由は「却下した案」の最後の項目に書いた
- `SYSTEM_NAME_PATTERN`（ASCII の id だけを受け付ける正規表現）は使わなくなった。core の公開 export として `@deprecated` を付けて残している

## 理由

- **canonicalize を選んだのは、生成した id を利用者がその後のモデルで参照するから。** quote した id（`"Orders }"`）でもパースは通るが、利用者が `realizes` や関係を書くたびに quote が要る。翻訳器の出力は利用者が書き足していく出発点なので、quote の要らない形に揃えた
- **1 つの関数に集めたのは、翻訳器ごとの違いがこの不具合の原因だったから。** id の作り方を直すとき、全部の翻訳器に効く
- **入力の値と利用者の指定で扱いを分けたのは、誰の値かが違うから。** 入力のファイルの名前は karasu が制御しない値なので直して使う。利用者が打った名前は本人の選択なので、黙って書き換えずに、使えない理由を返す（TPL-168）
- **`realizes` の参照を変えないのは、正しく指している参照を壊さないため。** canonicalize すると `"order service"` が `OrderService` になり、ノードを指さなくなる（KRS043）
- **リソースをまとめずに接尾辞にしたのは kompiro の判断による。** 実装は最初、ADR-643 の集約を「同じ id になる名前」にも広げていたが、kompiro が PR #4188 の検証で接尾辞を選んだ。別の名前を 1 つの usecase に黙ってまとめると、入力にあったリソースの区別が出力から消える。接尾辞と警告なら区別が残り、利用者が気づける
- **`--system` で ASCII 以外を受け付けるのも kompiro の判断による。** 最初は機能の拡張とみなして見送ったが、`--service` と `--database` が lexer の読む id を受け付けるのに `--system` だけが ASCII に限られるのは、明示した名前の扱いとして揃っていなかった

## 却下した案

- **id の位置を quote する**: パースは通るが、上の理由で利用者の手間が残る。`realizes` の対象のように、すでに quote で正しく書かれた値だけは quote のまま残す
- **同じ id になる OpenAPI のリソースをまとめる（ADR-643 を広げる）**: 上の理由で、kompiro が接尾辞を選んだ
- **wrangler の作り方（末尾の `_` を落とす、ASCII 以外を捨てる）に揃える**: openapi と db の id が変わる。こちらのほうが使う場所が多いので、wrangler の側を変えた
- **明示した名前も canonicalize する**: 利用者が打った名前と違う id が黙って出る。拒否してエラーで知らせるほうが、本人が直せる
- **App から wrangler を translate したときの不正な system 名も拒否する**: App の system の欄に id でない名前（`a b`）を打って wrangler を選ぶと、`AB` に canonicalize される。openapi と db では拒否する。この挙動は以前から同じで、出力はパースできるので、この ADR では変えなかった（kompiro も了承）
