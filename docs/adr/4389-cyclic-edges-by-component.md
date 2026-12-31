---
id: ADR-4389
title: 循環に入る edge を強連結成分で決め、警告はかたまりごとに 1 件にする
status: accepted
date: 2026-12-29
topic: resolver
authors: [kompiro]
related_to:
  - ADR-287
  - ADR-2791
  - ADR-3027
  - ADR-4385
  - ADR-4404
  - ADR-4417
scope:
  packages: [core, i18n]
assumptions:
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: findCyclicDependencies"
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: stronglyConnectedComponents"
  - "symbol: packages/core/src/parser/cyclic-dependencies.ts :: shortestPath"
  - "grep: packages/core/src/types/warnings.ts :: alsoInCycle"
  - "grep: packages/i18n/src/diagnostics/edges.ts :: alsoInCycle"
  - "file: packages/core/src/parser/cyclic-dependencies.test.ts"
---

# ADR-4389: 循環に入る edge を強連結成分で決め、警告はかたまりごとに 1 件にする

- **日付**: 2026-12-29
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4389](https://github.com/kompiro/karasu/issues/4389)
  - Design Doc PR: [#4407](https://github.com/kompiro/karasu/pull/4407)、実装 PR: [#4422](https://github.com/kompiro/karasu/pull/4422)（[kompiro の確認](https://github.com/kompiro/karasu/pull/4422#issuecomment-8183529906)）
  - [ADR-2791](2791-cyclic-flag-at-model-construction.md)。**accepted のまま、決定 2 のうち検出の方法（深さ優先探索の後退辺）と、決定 4 のうち「警告の件数・`cyclePath`・`loc` は ADR-287 のときと同じ」を本 ADR が置き換える**。ほかの決定は変えない
  - [ADR-287](287-cyclic-dependency-detection.md)（元の検出方法。ADR-2791 が supersede 済み）、[ADR-4385](4385-cyclic-edges-routed-like-others.md)（循環に入る線の描き方）、[ADR-3027](3027-mutual-edge-pair-merge.md)（往復の 2 本を 1 本にまとめる）
  - 関連 TPL: [TPL-4389](../test-perspectives/TPL-4389-graph-walk-result-does-not-depend-on-line-order.md)（本件から起こした）、[TPL-2791](../test-perspectives/TPL-2791-read-passes-do-not-write-the-model.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)
  - AT: [0045-cyclic-dependency-detection.md](../acceptance/0045-cyclic-dependency-detection.md)

## 背景

循環に入っているのに、赤くならず、警告にも出ない edge があった。どれが漏れるかは、`.krs` の行の順で変わった。`A -> B`、`B -> C`、`C -> A`、`A -> C` は 4 本とも循環に入るが、この順に書くと `A -> C` が漏れ、`A -> C` を先頭に移すと `A -> B` と `B -> C` が漏れた。

ADR-2791 の決定 2 は、深さ優先探索の後退辺で循環を見つけると定めていた。この方法は探索を終えた node へ向かう edge を見直さないので、同じ node を通る別の回り道が漏れる。node 20 個と edge 40 本のランダムなモデルでは、1,000 個のうち 963 個に漏れがあった。手元の実際の `.krs` では、循環が重なる図がまだ無く、漏れは出ていなかった。

警告は後退辺ごとに 1 件だったので、件数も行の順で変わった。

## 決定

**どちら向きにもたどり着ける node の集まり（強連結成分）を求め、両端が同じ集まりに入る sync の edge をすべて循環に入れる。警告は集まりごとに 1 件にする。**

- 警告は、集まりの 2 つの node を結ぶ edge のうち最初に書かれたものを通る、最短の循環を 1 つ示す（`cyclePath`）。位置は、その経路を閉じる edge の行にする
- 経路に入らない集まりの node を、同じ文の後ろに名前で添える（5 個まで。残りは個数）。`check --format json` には全部を出す（`alsoInCycle`）
- 自分自身への edge は集まりに数えず、1 本に 1 件の警告を別に出す
- 探す範囲と対象は変えない。sync の edge だけを、edge の並びごとに独立して探し、entity の関係は対象外にする

## 理由

- **定義とちょうど一致する。** 両端が同じ集まりに入ることと、「循環のどれかに入っている edge」であることは同じで、行の順によらない。時間は node と edge の数に比例する
- **警告も行の順によらない。** 件数と、警告が挙げる node の集まりが決まる（文に名前が出るのは 5 個までで、それより多いときにどれが出るかは行の順による）。赤い線のかたまり 1 つに警告が 1 件で対応する
- **一覧が埋まらない。** node 20 個と edge 40 本のランダムなモデル 1,000 個で、警告は合計 7,809 件から 1,311 件に減る。node の中に書いた循環も見つけるようにすると（[#4404](https://github.com/kompiro/karasu/issues/4404)）差はさらに効き、実在の repo から起こしたモデルでは、後退辺ごとの出し方を引き継いだ案の 77 件に対して 2 件になる
- **残りの node を文に入れるのは、どの表示でも読めるようにするため。** VS Code と `karasu check` のテキスト出力は、警告の詳細を出さない

## 却下した案

- **後退辺ごとの警告を残し、どの警告にも出てこない edge の分を足す。** いまの警告は 1 件も変わらず、赤い edge はどれも、どれかの警告の経路に出てくる。しかし件数が多く（上のモデルで 13,234 件）、行の順でも変わる

## 影響

- 赤い線が増えるのは、漏れている edge のあったモデルだけ。**警告の件数は、どのモデルでも増えない**
- 警告の件数は、循環が node を共有しているモデルで減る。`A` と `B`、`B` と `C` が呼び合う図は 2 件から 1 件になる。**循環を閉じる edge を 2 回書いたときも減る**（`A -> B`、`B -> A`、`B -> A` は 2 件から 1 件）。`A -> B` と `B -> A` だけの図の警告は、文面も位置も変わらない
- 同じ循環でも、経路の始まりの node と警告の位置が変わることがある。循環の中から外へ出る edge が先に書かれているモデルのほか、**循環へたどれる外の node の edge が先に書かれているモデルでも起きる**（`X -> B`、`A -> B`、`B -> A` は `B → A → B` から `A → B → A` になる）
- グループ化した図では、新しく印の付いた edge が循環に入らない線とまとまらなくなる（ADR-4385）ので、線の経路が変わり、図の大きさが変わることもある。グループ化しない図の経路は、ランダムなモデル 200 個で 1 つも変わらなかった
- 経路として示す循環は、行の順で変わる。示された循環を切っても、同じ集まりに循環が残っていれば警告は消えず、示す経路が変わる
- 警告は `karasu check` などの終了コードを変えない
- node の中に書いた循環（`service A { -> B }` と `service B { -> A }`）は、これまでどおり見つからない。[#4404](https://github.com/kompiro/karasu/issues/4404) で扱う

太字の 3 点は、Design Doc の見立てと実装の結果が違ったところで、kompiro の確認を得て結果のほうを記録した。
