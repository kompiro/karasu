---
id: ADR-4047
title: 素の id の import は、ファイルのほかの import をすべて merge したあとで置く
status: accepted
date: 2026-12-23
topic: resolver
authors: [kompiro]
refines:
  - ADR-412
  - ADR-1381
  - ADR-4048
related_to:
  - ADR-927
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/fs/bare-id-imports.ts :: BareIdImports"
  - "symbol: packages/core/src/fs/node-arrival.ts :: landDefinition"
  - "file: packages/core/src/fs/import-arrival.test.ts"
  - "file: packages/core/src/fs/import-not-placed.test.ts"
---

# ADR-4047: 素の id の import は、ファイルのほかの import をすべて merge したあとで置く

- **日付**: 2026-12-23
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4047](https://github.com/kompiro/karasu/issues/4047)（[提案](https://github.com/kompiro/karasu/issues/4047#issuecomment-7780429841)、[kompiro の回答](https://github.com/kompiro/karasu/issues/4047#issuecomment-7896774161)）
  - [ADR-412](412-named-import-toplevel-service.md)（トップレベルの `service` の named import。**accepted のまま、3 つの優先順位をいつ当てるかを決める**）
  - [ADR-4048](4048-same-id-arrival.md)（同じ id のノードが届いたときの規則。**accepted のまま、「残した例外」の 1 つ目を無くす**）
  - [ADR-1381](1381-multi-file-import-semantics.md)（複数ファイルの merge。**accepted のまま、S7 の「source order で処理する」に例外を 1 つ足す**）
  - [ADR-927](927-import-system-nested.md)（path 構文）
  - 関連 TPL: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md)
  - spec: [`docs/spec/syntax.md` § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics) の S3・S7

## 背景

`import { Api }` は、その行を読んだ時点で `Api` の置き場所を探していた。`system` や、`Api` を求めるエッジが後の行で届くと、行の順番だけで結果が変わった。

- `system S` の中の `Api` を名指したのに、`S` がまだ無ければ、`Api` は入らない
- トップレベルの `service Api` は、`S` が後で届くと `S` に入らず、トップレベルに残る

ADR-412 は、トップレベルの `service` の行き先を 3 つの優先順位で決めたが、いつ決めるかは書いていなかった。ADR-4048 は、この形を例外として残した。

素の id を含む import の行を 2 つ組み合わせた 93 組では、54 組が行を入れ替えると別の結果になった。

## 決定

**素の id のエントリが `system` の中のノードかトップレベルの `service` を名指すときは、そのファイルのほかの import（ファイル全体、`{ S }`、path）をすべて merge したあとで置く。先に `system` の中のノードを、次にトップレベルの `service` を、それぞれ書いた順に置く。**

- ADR-412 の優先順位と、それを詳しくした ADR-4048 の決定 4 は変えない。当てる時点だけを決める
- `system` を丸ごと名指した `{ S }` と、デプロイユニットを名指したものは、これまでどおり行を読んだときに置く。どちらも、先に置き場所があることを必要としない
- ほかの import の形が持ち込んだノードと衝突すれば、そちらが残り、error は素の id の側を指す
- `import-target-not-placed` は、ほかの import をすべて merge しても、同じ id の `system` が無いときに出る

## 理由

- **行の順番に意味を持たせていなかった。** 利用者が書いたのは「`Api` を取り込む」ことで、`system` を持ち込む行より上か下かを選んだのではない
- **結果が順番で変わらなくなる。** 上の 93 組は 0 組になる。3 行を全部の順序で比べた 1569 組では、1016 組が 0 組になる
- **2 段に分けるのは、素の id どうしにも順番の問題が残るからである。** `import { Web }` が `system S` にエッジ `Web -> Api` を持ち込み、`import { Api }` がトップレベルの定義を名指すとき、書いた順に置くだけでは、定義が `S` に入るかどうかが 2 つの行の順番で決まる。書いた順の 1 段では、1569 組のうち 26 組が順番で変わった
- **デプロイユニットを後に回すと、S3 が崩れる。** ユニットの import は `deploy` ブロックも持ち込み、その `label` は入口に近いファイルのものが勝つ。後に回すと、遠いファイルの `label` が先に決まる

### 代償

- 既存のモデルの図が変わることがある。`system` を持ち込む行より上に `import { Api }` を書いていたモデルでは、ノードが `system` に入る
- 描けていたモデルが error になることがある。後の行が、別の中身を持つ `Api` のある `system S` を持ち込むときである。2 つの行を入れ替えた形は、これまでも error だった
- ほかの import と混ぜて書いたファイルでは、`system` の中のノードの並び順が変わることがある
- 同じ `database` / `queue` / `storage` を、entry からの距離が同じ 2 つのファイルが宣言し、片方だけを素の id で名指しているとき、`label` と `description` は、行の順番に依らずもう片方のものになる（S4.5 の「先に merge したものが勝つ」は変えない。素の id が後に merge される）

どれも repo のモデル（examples と受け入れテストの fence、260 個）には無く、描画・診断・整形の 3669 件の出力に差は無かった。

## 却下した案

- **行の順番の規則を残す**: `import-target-not-placed` があるので、黙って消えることは無くなっている。ただし、定義がトップレベルに残る形は、エッジだけが求めているときに診断が出ない
- **すべての宣言を集めてから、最後に 1 度で組み立てる**: ADR-4048 で却下した。ファイルごとに解決して結果を使い回す構造（S2、S5）を作り直すことになり、この問題については結果が同じである
- **素の id をすべて書いた順に 1 段で置く**: Issue の提案の文面はこの形だった。上の 26 組が残る
