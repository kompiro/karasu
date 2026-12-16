---
id: TPL-4106
title: "場所ごとに決まる値を、複数の場所が共有する実体に書き込まない"
status: active
date: 2026-12-15
applicable_to:
  - "マージ済みのモデルを歩き、ノードやエッジに導出した値（端のパス、循環の印など）を書き込む処理"
  - "1 つの定義を複数の system に置く import（named import、中身の無い `service` の補完、path import）"
known_consumers:
  - import-resolver
  - edge-target
discovered_from:
  - issue: "#4106"
  - issue: "#4127"
  - root_cause_file: "packages/core/src/resolver/edge-target.ts"
related_to:
  - TPL-2075
  - TPL-3847
  - TPL-4048
topic: resolver
scope:
  packages:
    - core
---

# TPL-4106: 場所ごとに決まる値を、複数の場所が共有する実体に書き込まない

## 観点

import は 1 つの定義を複数の system に置くことがある。そのとき、置かれた場所どうしはノードの実体を共有するか、ノードは別でもエッジの実体を共有する。モデルを作る処理が、**どこに置かれたかで変わる値**（エッジの端のフルパス `KrsEdge.target` など）を共有された実体に書き込むと、最後に歩いた場所の値だけが残り、ほかの場所の view はその値を読み違える。

判定の基準は 1 つ: **書き込む値は、そのノードやエッジがモデルのどこに置かれているかで変わるか。** 変わるなら、書き込む前に、その場所だけが持つ実体になっていなければならない。

[[TPL-3847]] は、import 元のファイルどうしがメモ化された結果を共有する話である。この観点は、1 つのマージ結果の**中で**、場所どうしが実体を共有する話である。

## 想定される失敗モード

- **最後の場所だけが描かれる。** `import { Api }` を 2 つの system が使うと、`Api` の中のエッジは最後の system のページにだけ描かれ、ほかの system のページでは端が見つからずに消える。診断も出ない（#4106）
- **ノードは別でもエッジが共有されている。** system ごとに `service Api {}` を書いて定義で埋めると、`Api` のノードは場所ごとに別の実体になるが、`edges` の中身は定義のエッジのままである。ノードの共有だけを見ても漏れる
- **場所ごとの実体を作ると、実体で数える処理の答えが変わる。** `entity-anchor-collision` は entity を持つ domain を実体で数えていたので、edge を持つ domain だけが場所ごとに複製されると、1 つの定義なのに 2 つの domain と数えて警告した（#4106 のレビュー）。数えるのは宣言（`loc`）にする
- **置かれた場所の数だけ数える。** bare な `resource` が指す entity を場所ごとに集めていたので、1 つの宣言を 2 つの system に置くと「同じ id が複数ある」と読み、`unassigned-resource` を場所の数だけ出していた（#4127）。これも宣言（`loc`）で数える
- **共有された実体から場所を引く。** 書き込みでなく読み取りでも起きる。ノードの実体 → パスの Map は、共有された実体に 1 か所のパスしか返さない。KRS002 のヒントがこれを引いて、`Shop` に書いたエッジの直し先に `Admin` のブロックを挙げた（#4052 の実装のレビュー）。パスから引くときは、その場所のコピーを返す（`EdgeEndpointIndex.nodeAt`）
- **テストが 1 か所しか見ない。** 共有された定義のエッジを、1 つの system のページだけで確かめると、最後に歩いた場所がたまたまその system なら通ってしまう（#4067 のテストが見逃した）

## チェックリスト

- [ ] 導出した値を書き込む処理を足すとき、その値が置かれた場所で変わるかを確かめたか。変わるなら、場所ごとの実体を作る処理（`giveEachPlaceItsEdges`）のあとに書いているか [judgment]
- [ ] 1 つの定義を 3 つ以上の system に置いたモデルで、**すべての** system のページを確かめたか（最初・途中・最後の場所のどれも漏れない）
- [ ] 定義の中で閉じるエッジと、定義の外へ出るエッジ（各 system に同じ id の相手がいる）の両方を確かめたか
- [ ] ノードやエッジを実体で数えたり見分けたりする処理（`Set<KrsNode>`、`WeakMap` など）が、場所ごとのコピーで答えを変えないか。1 つの宣言を 1 つと数えるなら、宣言（`loc`）で数える
- [ ] 場所ごとの実体を作るとき、ブロックを書き換えずにコピーしているか（ブロックはまだ別のファイルのものでありうる、[[TPL-3847]]）

## 既知の対処パターン

- 端を決める前に、2 か所目以降に現れたエッジと、そこへ至るブロックだけをコピーする（`packages/core/src/fs/edge-places.ts` の `giveEachPlaceItsEdges`）。最初の場所は元の実体を持ち、エッジを持たないブロックは共有のままにするので、定義全体を system の数だけ複製しない
- コピーはブロックをオブジェクトで引く処理（`NodeArrival.declarationKey`、`gatherFacets`）のあとに行い、resolver がノードごとに記録したもの（宣言したファイル、system の property の衝突）はコピーに引き継ぐ

## 関連テスト

- `packages/core/src/compile/shared-definition-edges.test.ts`：named import と、中身の無い `service Api {}` を各 system に書く形で、3 つの system のすべてのページに定義の中のエッジが描かれること、定義の外へ出るエッジが各 system に描かれること、全ページをまとめた SVG にも描かれること、edge と entity を持つ domain を共有しても `entity-anchor-collision` が出ないこと、entity を指す bare な `resource` がどの system でも解決すること（#4127）、共有された定義の中のブロックを起点にしたエッジのヒントが、宣言した system のブロックを挙げること（#4052）

## 派生元 spec

- `docs/spec/syntax.md` §「Multi-file import semantics」
