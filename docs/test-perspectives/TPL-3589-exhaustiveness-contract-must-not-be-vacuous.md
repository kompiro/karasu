---
id: TPL-3589
title: "登録を強制する型の契約は、それ自体が空にならないことまで固定する。表の型注釈がエントリを広げると、契約はどんな表でも成り立つ"
status: active
date: 2026-11-05
applicable_to:
  - "表（fixture の配列・Record）から型を取り出し、別の union と `Equal` / `satisfies` で突き合わせて網羅を強制する meta-test"
  - "「新しい kind / key / code を足すと型エラーになる」ことを根拠にガードと呼んでいるチェック"
  - "表の要素型を注釈（`: readonly X[]`、`: Record<string, X>`）で宣言している箇所"
discovered_from:
  - issue: "#3589"
  - root_cause_file: "packages/core/src/parser/base-node-fields-coverage.test.ts"
related_to:
  - TPL-74
  - TPL-2804
  - TPL-2643
topic: testing
scope:
  packages:
    - core
---

# TPL-3589: 登録を強制する型の契約は、それ自体が空にならないことまで固定する

## 観点

表に全要素を登録させる型の契約（`Equal<(typeof TABLE)[number]["kind"], KrsNode["kind"]>` など）は、
表から取り出した型が**表に実際に書いたもの**を表しているときだけ働く。表を `: readonly Fixture[]` のように
注釈すると、各エントリの `kind` は注釈の型（全 union）に広がり、取り出した型は表の中身に関係なく全 union になる。
契約は常に成り立ち、登録を忘れた要素があっても型エラーにならない。

この失敗は静かである。契約は書いてあり、`tsc` も通り、テストも緑なので、ガードとして読まれ続ける。
登録を強制する仕組みは、表と同じく「それ自体が効いているか」を確かめないと、表の登録漏れと同じ形ですり抜ける。

## 想定される失敗モード

- 表の要素型を注釈で宣言したため、網羅の契約が空になる。新しい kind を足しても fixture の追加を求められない
  （#3589: `entity` の fixture が無いまま `base-node-fields-coverage.test.ts` が通っていた）
- 契約が空であることに誰も気づかないまま、TPL のチェックリストや設計文書がそのテストを「新しい箇所も捕まえるガード」
  として引用する
- 型を整えるリファクタ（注釈を足す、`as const` を外す）が、契約を黙って無効にする

## チェックリスト

新機能の実装/修正時に、以下を確認する:

- [ ] 網羅を強制する表は、要素型を注釈で宣言せず `satisfies` で縛り、各エントリのリテラルの型（`as const`）を保っているか
- [ ] 契約が空にならないこと自体を固定しているか（取り出した型がリテラルのままであることの型検査、または表から 1 件抜くと落ちることの検査）
- [ ] 契約を足したとき・表の宣言を変えたときに、表から 1 件抜いて実際に型エラーになることを確かめたか [judgment]

## 既知の対処パターン

- **`satisfies` で表を縛る**: `const TABLE = [...] as const satisfies readonly Fixture[]`。注釈と違い、
  `satisfies` は表の形を検査したうえで推論された型（リテラル）を残す。repo では
  `formatter-top-level-coverage.test.ts`・`formatter-property-coverage.test.ts`・
  `reference-top-level-coverage.test.ts` も表を `satisfies` で縛っている（これらは `satisfies Record<…>` で
  キーの欠落を直接落とす形で、formatter-top-level は注釈だと検査が効かなくなると明記している）
- **部分集合を受け入れる表は union とも突き合わせる**: `satisfies readonly X[]` は X の部分集合も通すので、
  表の要素の union を `Equal` で元の union と比べる（#3589 の `USER_FACING_FIELDS`）
- **契約を契約で固定する**: 表のどのエントリの `kind` も単一のリテラルであることを型で検査する
  （`IsUnion<K>` を全エントリに分配して `false` であることを求める）。表を注釈に戻す、または 1 件だけ
  `as KrsNode["kind"]` で広げると型エラーになる。先頭のエントリだけを見る形は、順序に依存し、後ろのエントリの
  拡幅を見逃す（#3589）

## 関連テスト

- `packages/core/src/parser/base-node-fields-coverage.test.ts`：`KIND_FIXTURES` を `satisfies` で縛り、
  `_kindStaysLiteral` で契約が空にならないことを固定する（#3589）。注釈に戻す、1 件の `kind` を広げる、
  fixture を 1 件消す、`USER_FACING_FIELDS` から field を 1 つ消す、のどれでも `tsc` が落ちる
- `scripts/ci/typeof-table-widening.test.ts`：repo が追跡する TypeScript の `typeof` のうち、契約を組める読み方をしたもの（添字 `(typeof T)[number]`、`keyof typeof T`、型レベルの assertion helper の型引数（本体が条件型の型エイリアス。repo の `Equal`・`IsUnion` など、同じファイルにあっても import でも、barrel・別名・`export *` の再 export を経ても）、vitest の `expectTypeOf` / `assertType` とその matcher の型引数（名前でなく binding で判定するので、別名の import や `import * as v` の `v.expectTypeOf` も数える）、それらに使われる `type R = typeof T` の別名）を、読んだ位置のスコープ（関数の中の同名の引数やローカル変数、constructor の引数プロパティは別の binding。引数の既定値の中で読む名前は binding ではない）・相対 import・tsconfig の `paths` の別名（TypeScript が読んだ tsconfig から解決する）・`@karasu-tools/core` / `i18n` の入口と再 export をたどって宣言まで解決し、宣言が型注釈・`as` / `<T>` のキャスト・`let` / `var` で型を決めていると落ちる。`Partial`・`Pick`・`ReturnType`・`Record` のような utility type の型引数は型を作り替えるだけで比べないので数えない。表の一覧は持たず、契約が表を読む形そのものから対象を決める。`as const satisfies`・`satisfies` は通り、`unique symbol` と `declare` は注釈が要るので通る。`typeof` が要る import をたどれないとき（無いファイル、入口を知らない workspace package、export の無い名前、相対パスでも別名でも入っている package でもない specifier、TypeScript がエラーを出す tsconfig）は通さずに落ちる。実在するがスクリプトでないファイル（JSON や CSS module の import）は注釈で型を決められないので通す。assertion helper を探す途中でたどれない module の generic 型（app の subpath の `Payload<…>` など）は helper でないと読み、落とさない。落ちたときのメッセージは直し方として、要素の型に名前を付けて契約に使うか、表は literal のまま `satisfies` / `as const satisfies` で確かめるかの 2 つを示す。#3589 の `KIND_FIXTURES` を解決できていることも確かめる。1 つ目の項目に印が無いのは、項目が `typeof` で読まれない表にも `satisfies` を求めるため: `Record<Union, X>` の注釈はキーの欠落を落とすので空ではないが、項目には反する。そのほか見ないもの: `typeof` でなく推論で型を取る形（`check(TABLE)` の型引数推論）、条件型の型エイリアスでない assertion helper（interface や generic 関数）、module namespace でない値の `typeof value.member`、戻り値の型を注釈した factory で作る表（`const T = defineRows([...])` は literal のまま読む）、表の中の 1 件だけを広げる形（2 つ目の項目の範囲）
