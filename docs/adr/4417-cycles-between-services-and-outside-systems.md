---
id: ADR-4417
title: 循環の警告は domain の呼び出しと system の外の node も数え、赤く描くのは直接書いた循環だけにする
status: accepted
date: 2026-12-31
topic: resolver
authors: [kompiro]
related_to:
  - ADR-287
  - ADR-445
  - ADR-510
  - ADR-2791
  - ADR-3027
  - ADR-4357
  - ADR-4385
  - ADR-4389
  - ADR-4404
  - ADR-4497
scope:
  packages: [core, i18n, lsp]
assumptions:
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: findCyclicDependencies"
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: markCyclicEdges"
  - "symbol: packages/core/src/view/derived-edges.ts :: gatheredDomainEdges"
  - "symbol: packages/core/src/renderer/deploy-styles.ts :: resolveDeployStyles"
  - "file: packages/core/src/parser/cyclic-dependencies-outside-systems.test.ts"
  - "file: packages/core/src/parser/cyclic-dependencies-through-domains.test.ts"
---

# ADR-4417: 循環の警告は domain の呼び出しと system の外の node も数え、赤く描くのは直接書いた循環だけにする

- **日付**: 2026-12-31
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4417](https://github.com/kompiro/karasu/issues/4417)、[#4446](https://github.com/kompiro/karasu/issues/4446)
  - Design Doc PR: [#4461](https://github.com/kompiro/karasu/pull/4461)（kompiro の決定: [1 回目](https://github.com/kompiro/karasu/pull/4461#issuecomment-8222962004)、[2 回目](https://github.com/kompiro/karasu/pull/4461#issuecomment-8226387265)）
  - 実装 PR: [#4485](https://github.com/kompiro/karasu/pull/4485)（#4446、[kompiro の確認](https://github.com/kompiro/karasu/pull/4485#issuecomment-8238006778)）、[#4487](https://github.com/kompiro/karasu/pull/4487)（#4417、[kompiro の決定](https://github.com/kompiro/karasu/pull/4487#issuecomment-8243281875)）
  - [ADR-4404](4404-cycles-written-inside-nodes.md)。**accepted のまま、次の 3 つを本 ADR が置き換える**。循環を同じ親の子どうしを結ぶ edge だけで探すこと（警告は下の 2 と 3 の edge も数える）、赤く描くのを system の直接の子の間に限ること（「Unassigned」に並ぶ node の間が加わる）、「次の循環は探さない」のうち、domain の呼び出しから service の間にできる循環（#4417）と、どの `system` にも入らない node の間の循環（#4446）。ほかの決定は変えない
  - [ADR-4389](4389-cyclic-edges-by-component.md)。循環の見つけ方と、かたまりごとに警告 1 件にすることは変えない。**理由にある「赤い線のかたまり 1 つに警告が 1 件で対応する」は、枠に並ぶ node の間でも成り立たなくなる**
  - [ADR-2791](2791-cyclic-flag-at-model-construction.md)。`findCyclicDependencies` は警告だけを返し、赤く描く edge は `markCyclicEdges` が自分で求める。決定 1 の、edge の集合も返すところは当てはまらなくなった。モデルに書き込まないことは変えない
  - [ADR-3027](3027-mutual-edge-pair-merge.md)、[ADR-4385](4385-cyclic-edges-routed-like-others.md)、[ADR-4357](4357-top-level-node-path-form.md)、[ADR-445](445-domain-to-domain-edges-implicit-tag.md)、[ADR-510](510-implicit-edge-sync-async-distinction.md)。どれも変えない
  - 関連 TPL: [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)、[TPL-1160](../test-perspectives/TPL-1160-top-level-orphans.md)、[TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)、[TPL-2791](../test-perspectives/TPL-2791-read-passes-do-not-write-the-model.md)、[TPL-4389](../test-perspectives/TPL-4389-graph-walk-result-does-not-depend-on-line-order.md)
  - AT: [0045-cyclic-dependency-detection.md](../acceptance/0045-cyclic-dependency-detection.md)

## 背景

ADR-4404 の後も、2 つの service が呼び合う図が描かれているのに、循環だと知らせない場合が 2 つ残っていた。

- **domain の呼び出しだけからできる循環**（#4417）。`Cart` の domain が `Payment` の domain を呼び、`Payment` の別の domain が `Cart` の domain を呼ぶと、図には両向きの線が出る。domain の間の edge を service の間の線に束ねて描いたもので、赤くならず、警告も出なかった。karasu は domain の間に edge を書くことを勧めているのに、勧めたとおりに書くと循環を見落としていた
- **どの `system` にも入らない node の循環**（#4446）。「Unassigned」の枠に両向きの線が出るのに、赤くならず、警告も出なかった。`system` で囲めば、どちらも出ていた

## 決定

**system の図の 1 つの枠（`system` か「Unassigned」）に並ぶ node の間の循環は、下の 3 つの edge のどれでできていても警告を出す。赤く描くのは、並ぶ node の間に直接書いた edge だけで一周する循環に限る。それより下の循環は、これまでどおり警告だけを出す。**

警告のために、次の sync の edge を、枠に並ぶ node の間の依存として数える。`cyclic` の印を付ける循環を探すときは、1 だけを数える。

1. 並ぶ node どうしの edge
2. service の中の domain から、同じ枠の別の service の domain への edge。同じ向きに 1 の edge が書かれていれば（async でも）数えない。図もそのときは束ねた線を描かない
3. `system` に並ぶ node から、同じ `system` の別の node の中を指す edge（`-> Shop.Payment.Billing` など）。「Unassigned」では行き先が決まらず線も出ないので、数えない

`resource` と `delivers` から導いた線は、呼び出しを書いた edge ではないので数えない。

- 警告は、1 の edge が無い区間に、その区間を作った edge のうち最初に書かれたものを添える。`check --format json` では `params.via` に出す
- 2 の「どの service の間の依存か」と「書かれた edge があるので束ねない」は 1 つの関数（`gatheredDomainEdges`）が決め、循環の検出と図の両方が使う
- 「Unassigned」の循環は、system の図と deploy の図で赤くする（deploy の図の例外は「影響」に書く）。差分のビューでは赤くしない（ADR-2791）
- **import のあるファイルを単独で調べるとき（VS Code）は、2 の edge を数えない。** 束ねた線を置き換える edge が、読んでいないファイルにあるかもしれないからである。CLI と app はマージしたモデルを調べるので、いつも数える。ほかのファイルから import される側のファイルは、自分に import が無ければ 2 も数える。単独で開くと、プロジェクト全体では出ない警告が出ることがある

## 理由

- **警告する理由は、書き方によらない。** sync の循環を警告するのは、起動の順序や呼び出しの連鎖が service の間で問題になるからで、呼び出しを domain に書いても同じことが起きる
- **赤の意味が 1 つのまま残る。** 琥珀色は「束ねた線」、赤は「直接書いた循環」である。束ねた線を赤くすると、`.krs` のどこにも無い線が赤くなり、service をその場で開くたびに赤が付いたり消えたりする。直す場所は、警告が domain の edge を名指しして教える
- **「Unassigned」だけの例外を作らない。** `system` で囲むだけで警告と赤い線が現れる、ということが無くなる（TPL-2184）
- **1 つの関数で決めるので、警告が図に無い線を語らない**（TPL-219）
- **増える警告は少ない。** 手元の `.krs` 267 個で、新しい警告は 1 件だけだった。実在の repo から起こしたモデルで、2 つの service は本当に呼び合っていた

## 却下した案

- **domain の呼び出しからできる循環も赤く描く。** 図を見るだけで循環に気づく。しかし、上の理由のとおり、束ねた線の色と、service を開いたときの見た目が崩れる
- **書いた edge と domain の呼び出しが混ざった循環で、書いた線だけを赤くする。** 直接書いた線が目に付く。しかし、片方の向きだけが赤くなり、循環がどこを通るかは図から読めない
- **domain どうしが循環しているときだけ報告する。** 呼び出しが本当に一周するものだけが出る。しかし、図の両向きの線が説明されないまま残る。service の間に直接書いた循環は、一周するとは限らないのに報告しているので、規則もそろわない
- **`system` の外の循環は警告だけにする。** 図は変わらずに済む。しかし、同じ形の図が、枠によって赤くなったりならなかったりする
- **VS Code でも 2 の edge をいつも数える。** import のあるファイルでも編集中に気づける。しかし、プロジェクト全体では循環でないものに警告が出る

## 影響

- 循環を持つモデルで新しい警告が出る。2 と 3 の edge による循環では、図は変わらない。警告は `karasu check` などの終了コードを変えない
- 直接書いた 2 つの循環が domain の呼び出しで両方の向きにつながり、全体で 1 つの循環になると、2 件だった警告が 1 件になる。どちらの循環の node も、その警告に入る。片方の向きだけなら 2 件のまま
- `system` の外に直接書いた循環が赤くなり、まとまっていた往復は 2 本に分かれる（ADR-3027、ADR-4385）
- `system` の外の edge に、deploy の図でもスタイルが当たる。循環していない edge も変わり、async の線は実線から破線になる
- **制限: 線のスタイルは枠を区別せずに引く。** 2 つの枠に、同じ種類で両端の id も同じ edge があると、2 本の線は 1 つのスタイルを共有し、赤が別の枠の線に出たり、出るはずの線に出なかったりする。警告は枠ごとに正しく出る

次の点は、Design Doc の見立てと実装の結果が違ったところで、kompiro の確認を得て結果のほうを記録した。

- **deploy の図のスタイルには、「Unassigned」の枠そのものではなく、枠の edge だけを渡す。** 枠ごと渡すと、同じ id を持つ `system` の node のコンテナの色まで変わる
- **deploy の図の線は、sync か async かの種類を持つようになった。** 同じ 2 つの node を両方の種類の edge が結ぶとき、描かれる 1 本は自分の edge のスタイルになる。`system` の中のモデルでも変わる
- **線のスタイルは、両端の id だけでなく種類も合わせて引く。** 赤が別の枠の線に移るのは、種類も同じときだけである
- **deploy の図に両方の枠の組を並べたとき、既定のスタイルになるのは `system` の中の組だけである。** 「Unassigned」の組は両端の id と種類でスタイルを引くので、`system` に同じ組の edge があれば、そのスタイルになる（上の制限）
- **deploy の図は、1 つの向きに 1 本だけを描く。** `system` のブロックに書いた edge が先で、次が node の中に書いた edge、それぞれの中では書いた順である。先に来るのが async の edge なら、循環していてもその線は赤くない。
  線を 1 本ずつ描くように直すことは [#4497](https://github.com/kompiro/karasu/issues/4497) で扱う（[kompiro の決定](https://github.com/kompiro/karasu/issues/4497#issuecomment-8243507849)）
- **draw.io の書き出しは、#4446 の時点では `system` の外の node を落としていた。** [#4484](https://github.com/kompiro/karasu/issues/4484) で描くようになり、System のページでは循環も赤くなる。Deploy のページでは、`system` の中の循環も含めて赤くならない
- **import のあるファイルを単独で調べるときに 2 の edge を数えないこと**（上の決定）は、Design Doc に無かった

## 決めないこと

- 複数の `system` にまたがる循環（ADR-287 の残課題のまま）。`system` の中の node と外の node の間も同じ
- domain の循環を図の上で見せる方法（ADR-4404 のまま、警告だけ）
- 親の違う子にまたがる、ほかの循環（2 つの domain の usecase を通るものなど。ADR-4404 のまま探さない）
