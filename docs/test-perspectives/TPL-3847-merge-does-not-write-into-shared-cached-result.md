---
id: TPL-3847
title: "メモ化した結果を複数の利用者が共有するとき、利用者は自分が作ったものにだけ書き込む"
status: active
date: 2026-12-12
applicable_to:
  - "ファイルごとの解決結果をメモ化し、複数の import 元に同じインスタンスで渡す resolver"
  - "共有されている結果を土台にして、利用者ごとに足したり書き換えたりするマージを追加・変更するとき"
known_consumers:
  - import-resolver
discovered_from:
  - issue: "#3847"
  - root_cause_file: "packages/core/src/fs/import-resolver.ts"
related_to:
  - TPL-1381
  - TPL-1385
  - TPL-2168
  - TPL-2791
topic: resolver
scope:
  packages:
    - core
---

# TPL-3847: メモ化した結果を複数の利用者が共有するとき、利用者は自分が作ったものにだけ書き込む

## 観点

`ImportResolver` はファイルごとの解決結果を 1 度だけ作り、そのファイルを import するすべてのファイルに同じインスタンスで渡す（[[TPL-1381]]）。import したブロックを再オープンするマージがそのインスタンスに書き込むと、**同じファイルを import している無関係なファイルの中身が変わる**。

判定の基準は 1 つ: **ファイル X を import した結果は、ほかのファイルが X をどう使ったかで変わりうるか。** 変わりうるなら、どこかのマージが共有された結果に書き込んでいる。

書き込む前にコピーすると、今度は同じブロックのコピーが複数できる。2 つのファイルのコピーが 3 つ目のファイルで合流したとき、それを「同じ id の別の宣言」と取り違えないことまでが、この観点の範囲である。

## 想定される失敗モード

- **選んでいないノードが混ざる。** entry は `shared.krs` の `S` だけを import したのに、別のファイルが `S` に足した子・エッジ・facet まで描かれる。診断は出ない（#3847）
- **ブロックはコピーしたが、それを入れるリストが共有のまま。** infra block のコピーを、キャッシュされた system の `children` に置いていた。コピーは正しくても、差し替えた先が共有なので漏れる（#3848 のレビュー）
- **作り直したブロックが、元の配列をそのまま持っている。** `{ ...definition }` は新しいブロックでも、`children` は定義のファイルの配列である。これを「自分が作った」と記録すると、次の書き込みが定義に漏れる（#4048 のスライス A のレビュー）
- **コピーの合流が誤報になる。** 2 つのファイルがそれぞれ同じ system を再オープンし、両方が entry に届くと、同じ service が `duplicate-node-in-system` になる。共有インスタンスに書いていた間は同一インスタンスなので黙って dedup されていた
- **合流で片方の追加分が黙って消える。** 「すでに同じ id がある」で読み飛ばすと、もう一方のコピーだけが持つ子が失われる。子孫のどこかが本当に衝突しているのに、それを報告せずに残りだけ合流させても、同じことが起きる（#3848 のレビュー）

## チェックリスト

- [ ] 共有された結果を再オープンする経路ごとに、`import { Unrelated } from "a.krs"` と `import { S } from "shared.krs"` を並べた entry で、`a.krs` が `S` に足したものが entry の `S` に**現れない**
- [ ] 2 つのファイルが同じブロックをそれぞれ再オープンし、両方が 1 つのファイルに届くとき、import の順序を入れ替えても、両方の追加分が揃い、重複の診断が出ない
- [ ] 別々の宣言が同じ id を持つ場合は、今までどおり重複として報告される。衝突が子孫の階層にあるときも同じで、**診断が 1 件も無いのにノードが減ることがない**
- [ ] 書き込み先のブロックだけでなく、**それを入れるリストの持ち主**も自分が作ったものである

## 既知の対処パターン

- 書き込む前に持ち主を確かめる処理を 1 か所に置く。`BlockOwnership.writable`（`packages/core/src/fs/block-ownership.ts`）は、自分のマージが作ったブロックならそのまま、そうでなければコピーをリストに差し替えて返す
- コピーには元のブロックと、どの宣言の本体を持つかを記録し、再到達の判定をインスタンスの一致ではなく「同じ宣言か」（`BlockOwnership.compare`）で行う
- 合わせられない部分は、その場所で報告する。`NodeArrival`（`packages/core/src/fs/node-arrival.ts`）は、子を 1 つずつ同じ規則で置き、衝突した子だけを残して報告し、兄弟は合流させる。全部か無しかにすると、残るノードが import の順序で変わる（[[TPL-4048]]、#3846）
- **書き込む経路は全部まとめて切り替える。** 一部の種別だけ共有に直接書いたまま残すと、コピーした後で元のほうが増えるので、「コピーは元を全部含む」という `BlockOwnership.includes` の前提が崩れ、増えた分が黙って消える（#3848 のレビュー）
- `deploy` と `organization` の再オープンも同じ規則に従う。`DeployOrgMerge`（`packages/core/src/fs/deploy-org-merge.ts`）が、自分のマージが作ったブロックでなければ、ブロックと `nodes` / `teams`（`organization` は `properties` も）をコピーしてリストに差し替えてから書き込む。ユニットとチームはコピーしないので、2 つのファイルのコピーが合流しても、インスタンスの一致で重複せずに揃う

## 関連テスト

- `packages/core/src/fs/import-resolver.test.ts` の "reopening an imported system writes into this file's own copy (#3847)"：system に書き込む経路（named / whole-file の再オープン、子の named import、path import、service の補完）と、path import が通る `service` / `domain` / トップレベルの service で漏れないこと、infra block が 3 つの経路で漏れないこと、2 つのファイルのコピーが両方の import 順で 1 つに揃うこと、別の宣言は子孫の階層の衝突も含めて重複のままであることを固定する
- 同ファイルの "a part added to a completed service stays out of its definition (TPL-3847)"：補完した `service` に path import が足した子が、定義に漏れないこと
- 同ファイルの "leaves another importer's view of a named-imported system's infra block alone" と "leaves a stub another file's merge made alone when this file reopens it"：named import した system の infra block と、別のファイルが作ったスタブ
- 同ファイルの "reopening an imported deploy or organization writes into this file's own copy (#3847)"：`deploy` の whole-file / named（ユニットの import）の再オープンと `organization` の whole-file の再オープンが、ほかの import 元に漏れないこと（`organization` には named の経路が無い）、2 つのファイルのコピーが両方の import 順で 1 つに揃うこと、別の宣言は重複のままであることを固定する
- `packages/core/src/fs/import-arrival.test.ts`：import の組み合わせと無作為に作ったモデルの全部で、import されたファイルの解決結果が、そのファイルを単独で解決した結果と同じままであること

## 派生元 spec

- `docs/spec/syntax.md` §「Multi-file import semantics」 S2 / S3 / S4 / S4.5 / S5、§「Path syntax」
