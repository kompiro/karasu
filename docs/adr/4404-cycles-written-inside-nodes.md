---
id: ADR-4404
title: 循環は同じ親の子どうしの edge をまとめて探し、赤く描くのは system の直接の子の間だけにする
status: accepted
date: 2026-12-29
topic: resolver
authors: [kompiro]
related_to:
  - ADR-287
  - ADR-2791
  - ADR-3027
  - ADR-4385
  - ADR-4389
  - ADR-4417
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: findCyclicDependencies"
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: edgesBetweenChildren"
  - "file: packages/core/src/parser/cyclic-dependencies.test.ts"
  - "grep: packages/core/src/renderer/mutual-pair.ts :: e\\.cyclic !== true"
---

# ADR-4404: 循環は同じ親の子どうしの edge をまとめて探し、赤く描くのは system の直接の子の間だけにする

- **日付**: 2026-12-29
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4404](https://github.com/kompiro/karasu/issues/4404)
  - Design Doc PR: [#4409](https://github.com/kompiro/karasu/pull/4409)、実装 PR: [#4440](https://github.com/kompiro/karasu/pull/4440)（[kompiro の確認](https://github.com/kompiro/karasu/pull/4440#issuecomment-8190675596)）
  - [ADR-2791](2791-cyclic-flag-at-model-construction.md)。**accepted のまま、決定 1 のうち、返す集合を「循環に入る edge」のすべてとすることと、決定 2 のうち、スコープを edge の並びとすること（「スコープごとに独立して」と「スコープをまたぐ循環は検出しない」）を、本 ADR が置き換える**。集合は赤く描く edge だけになり、スコープは同じ親の子どうしになる。ほかの決定は変えない
  - [ADR-4389](4389-cyclic-edges-by-component.md)。循環の見つけ方と警告の件数はそのまま使う。**「探す範囲と対象は変えない」のうち、edge の並びごとに独立して探すことを、本 ADR が置き換える**。system の直接の子より下では印を付けないので、理由にある「赤い線のかたまり 1 つに警告が 1 件で対応する」も、そこでは成り立たない
  - [ADR-3027](3027-mutual-edge-pair-merge.md)（往復の 2 本を 1 本にまとめる）、[ADR-4385](4385-cyclic-edges-routed-like-others.md)（循環に入る線の描き方）。どちらも変えない
  - 関連 TPL: [TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md)、[TPL-3027](../test-perspectives/TPL-3027-visual-merge-only-when-indistinguishable.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)
  - AT: [0045-cyclic-dependency-detection.md](../acceptance/0045-cyclic-dependency-detection.md)

## 背景

`service Cart { -> Payment }` と `service Payment { -> Cart }` は、system に `Cart -> Payment` と `Payment -> Cart` を並べたものと同じモデルだが、循環が見つかるのは後者だけだった。ADR-2791 は edge の並びごとに独立して循環を探すと決めており、前者では、どちらの並びにも循環の全体が無い。

1 つの service の中の domain の間では、これがいつも起きていた。service のブロックに `a -> b` と書くと `edge-source-mismatch` のエラーになるので、domain の間の edge は domain の中に書くしかない。

見つけた循環をすべて赤くすると、別の問題が出る。Umami の `UmamiApp` の図では、domain の間の線 38 本がすべて赤くなり、ADR-3027 が 1 本にまとめた往復 14 組がすべて 2 本に戻る。

## 決定

**循環は、親ごとに、その子どうしを結ぶ sync の edge をまとめて探す。edge を親のブロックに書いたか、起点の子の中に書いたかで区別しない。印（`KrsEdge.cyclic`）を付けて赤く描くのは、system の直接の子の間の循環だけにし、それより下の循環は警告でだけ知らせる。**

- 子から自分自身への edge も、同じ範囲で探す
- 印は edge に付くので、同じ edge はどの図でも同じ見た目になる（ADR-2791 のとおり、差分のビューでは赤くしない）
- entity の関係は、これまでどおり対象外にする
- 次の循環は探さない
  - 親の違う子にまたがる循環（2 つの service の domain を通るものなど）。domain の呼び出しだけから service の間にできる循環は [#4417](https://github.com/kompiro/karasu/issues/4417) で扱う
  - どの `system` にも入らない node の間の循環。[#4446](https://github.com/kompiro/karasu/issues/4446) で扱う
  - 複数の system にまたがる循環（ADR-287 の残課題のまま）

## 理由

- **書き方が違っても、同じモデルなら同じ印と、同じ件数の警告になる**（TPL-2184）
- **線の多い domain の図では、赤が何も教えない。** 手元のモデルでは、線の多い 5 枚の図のうち 3 枚で、domain の間の線のほとんどが循環に入る。すべて赤くしても、どこが問題かは分からない。ADR-3027 で読めるようにした図も崩れる
- **警告する理由は、service の間のほうが強い。** `docs/concepts.md` は、sync の循環を警告する理由を起動の順序や呼び出しの連鎖に置いている。1 つの service の中の domain はふつう一緒に動くので、この問題は起きにくい。密に結び付いていることは知らせる価値があるので、警告には出す

## 却下した案

- **すべて赤くし、往復は 2 本で描く。** 規則が 1 つで済み、赤い線と警告がいつも一致する。しかし `UmamiApp` のような図では、線がすべて赤くなり、まとめた往復も 2 本に戻る
- **すべて赤くし、循環に入る往復は 1 本にまとめる。** 往復は 1 本のまま残るが、線がすべて赤くなるのは同じ。service の間の往復も赤い 1 本になり、ADR-3027 と ADR-4385 を変えることになる

## 影響

- 起点の node の中に書いた service の循環が、赤くなる。まとまっていた往復は 2 本になり、線の経路とカードの位置が動くことがある。deploy の図と draw.io の書き出しでも赤くなる
- domain の循環のあるモデルで、新しい警告が出る。手元の `.krs` 232 個では、9 個に新しい警告が出て（1 個あたり最大 3 件）、新しく赤くなる図は無かった。警告は `karasu check` などの終了コードを変えない
- **循環が一部だけの domain の図では、どの線が循環に入るかが図から分からない。** 警告が挙げるのは node の名前である。`edge[cyclic]` の style も domain の線には当たらない
- service をその場で開いた図では、service の循環は赤く、隣に見える domain の循環は赤くない
- domain の自分自身への edge と、service に書いた domain の循環（`edge-source-mismatch` のエラーになる）は、赤くなくなる。警告は残る

次の 4 点は、Design Doc の見立てと実装の結果が違ったところで、kompiro の確認を得て結果のほうを記録した。

- **`database` の table の間と `storage` の bucket の間の循環も、赤くなくなる。** エラーの無いモデルでも起きる。警告は残る
- **警告に示す循環は、書き方によって変わることがある。** 印、警告の件数、警告が挙げる node の集まりは同じだが、示す循環は最初に書かれた edge から始まる（ADR-4389）
- **赤だけでなく、警告も出なくなる循環がある。** 同じ親の子どうしを結ばない edge の循環と、起点がそのブロック自身でないために `edge-source-mismatch` になる edge が、ブロックの外の node の間に作る循環（`service C { A -> B  B -> A }` で、`A` と `B` が `C` の隣にあるときなど）。こういうモデルのほとんどには、別のエラーか警告が出る
- **どの node も宣言していない id の間の循環は、これまでどおり警告が出る。** `service N { X -> Y  Y -> X }` のように、別の node のブロックに書いたときも同じ。ただし、起点の node 自身の中に書いた edge は、行き先が決まらなければ数えない
