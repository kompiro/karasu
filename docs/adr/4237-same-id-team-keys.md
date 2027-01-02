---
id: ADR-4237
title: team は organization から始まるパスで引き、チーム間の依存の表示名だけは重なるときにパスを足す
status: accepted
date: 2026-12-24
topic: renderer
authors: [kompiro]
depends_on:
  - ADR-2934
related_to:
  - ADR-1566
  - ADR-1583
  - ADR-1858
  - ADR-2036
  - ADR-2269
  - ADR-2597
  - ADR-2714
  - ADR-4241
scope:
  packages: [core, app, cli, lsp, vscode]
assumptions:
  - "symbol: packages/core/src/types/group-key.ts :: teamKey"
  - "symbol: packages/core/src/types/ast.ts :: ownerTeamKeys"
  - "symbol: packages/core/src/types/style.ts :: orgNodesByPath"
  - "symbol: packages/core/src/compile/diff-team-sides.ts :: pairMovedTeams"
  - "symbol: packages/core/src/view/team-dependency-names.ts :: teamDisplayNames"
  - "grep: packages/core/src/view/team-dependency-format.ts :: to_team_path"
  - "file: docs/acceptance/4237-same-id-team-keys.md"
---

# ADR-4237: team は organization から始まるパスで引き、チーム間の依存の表示名だけは重なるときにパスを足す

- **日付**: 2026-12-24
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4237](https://github.com/kompiro/karasu/issues/4237)、[#4250](https://github.com/kompiro/karasu/issues/4250)。実装 PR [#4254](https://github.com/kompiro/karasu/pull/4254)
  - kompiro の回答: [依存の書き方](https://github.com/kompiro/karasu/pull/4254#issuecomment-8032416267)（決定 4）、[#4250 を同じ PR で直す](https://github.com/kompiro/karasu/pull/4254#issuecomment-8032166409)、[残った名前の衝突も同じ PR で直す](https://github.com/kompiro/karasu/pull/4254#issuecomment-8037305515)
  - [ADR-2934](2934-same-id-per-node-maps.md)（論理構造のノードで決めた形。本 ADR は team と member に当てる）、[ADR-2714](2714-deploy-container-id-injective.md)（衝突したときだけ id を変える案の却下）、[ADR-2597](2597-team-dependencies.md)（チーム間の依存の導出）、[ADR-1583](1583-team-annotations-owner-priority.md)（主オーナーの選び方。変えない）
  - TPL: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)、[TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)、[TPL-2161](../test-perspectives/TPL-2161-declared-membership-not-discarded-in-derived-index.md)
  - AT: [`docs/acceptance/4237-same-id-team-keys.md`](../acceptance/4237-same-id-team-keys.md)

## 背景

team の id が一意なのは 1 つの organization の中だけである。2 つの organization がそれぞれ team `T` を持てる。

```krs
system S { service P {} service Q {} P -> Q "calls" }
organization A { team T { label "TA" owns P } }
organization B { team T @deprecated { label "TB" owns Q } }
```

ADR-2934 は、論理構造のノードを引く Map のキーを path にした。team のスタイル・所有・ラベル・枠・折りたたみは id のまま残っていたので、`B` の `T` のバッジが両方のカードに付き、*Group by: Team* では `P` と `Q` が 1 つの枠に入った。チーム間の依存でも 2 つの `T` が 1 つの team と数えられ、`P -> Q` は team の中の edge として落ちた（#4250）。

## 決定

**team を 1 つ選んで引くものは、すべて organization から始まるパスをキーにする。人が読む名前にパスを書くのは、チーム間の依存で、id も表示名も同じ team があるか、ほかの team のパス付きの名前と同じに読めるときに限る。**

1. **キーは `teamKey(path)`。** 同じ id の team があるかどうかによらず、すべての team に使う。形は、scope を持つ boundary の group id と同じ JSON の配列（`["A","T"]`）である。枠の SVG id と `data-collapse-group` もこの形になる（`__group_["Org","payments"]__`）。
2. **id だけの索引は公開面として残す。** 所有は `KrsFile.ownerTeamKeys` が元で、`ownerIndex` はそこから導く。2 つの `T` が 1 つのノードを `owns` すれば、ほかの 2 つの team と同じく共同所有（`duplicate-owner-assignment`、info）になる。カードのスタイルは `ResolvedStyles.orgNodesByPath` で引き、id だけの `nodes` は同じ走査で並べて書く。
3. **比較では、まず同じパスの team を対にする。** *Group by: Team* の枠は、対が無ければ organization より下のパスが同じもの、次に id が同じものを探すので、organization を改名しても team を移しても 1 つの枠のままになる。org ビューで対にするのは、organization 直下の team だけである（同じパス、次に同じ id）。入れ子の team は同じ親の中で id で対にするので、別の親へ移すと削除と追加になる。
4. **チーム間の依存は、データと名前を分ける。**
   - 集計と、CSV の末尾の 2 列（`from_team_path`、`to_team_path`）は、いつもパスを持つ。CSV の既存の列は変えない
   - Markdown と図は、id も表示名も同じ team にパスを付ける（`A.T`、ラベルがあれば `ラベル (A.T)`）。表示名が、ほかの team のパス付きの書き方と同じに読める team にも付ける。ラベルが同じでも id が違う team には付けず、前と同じく同じ名前で出る
   - 名前の中のパスでは、括弧を含む id を引用符で囲む（`A."X (B"."T)"`）。パスを付けた名前が 2 つの team で重なることはない
   - 図のカードに入りきらないときは、名前の下にパスを書く
5. **selector とアンカーの意味は変えない。** `#T` はその id の team すべてに効く。`#krs-org-T` は最初の team を開く。アンカーに organization を入れることは [#4241](https://github.com/kompiro/karasu/issues/4241) が扱う。

## 理由

- **キーをいつもパスにするのは、ほかの team の有無でキーが変わらないようにするため。** 2 つ目の `T` が増えたときだけ形を変えると、1 つ目の `T` の枠の id と折りたたみの状態がそこで切れる。ADR-2714 が却下した形である。
- **決定 4 の名前は、ADR-2714 の却下に当たらない。** ADR-2714 が扱ったのは、要素を引くための id である。Markdown と図の名前は人が読むためのもので、引くための値はパスの列と `data-team-path` が別に持つ。同じ id の team が無いほとんどのモデルで、表と図が長くならないことを取った。
- **重なりの判定を id と表示名の一致だけにしない。** 実装のレビューで、`A.T` や `Shared (A.T)` というラベル、括弧を含む id から、別の team と同じ名前ができる例が続けて見つかった。例ごとに条件を足すのをやめ、ほかの team が取りうる書き方すべてと比べ、パスの中の括弧を引用符で囲む形にした。紛らわしい id とラベルの組を総当たりするテストで守る。
- **CSV の列は末尾に足す。** 今ある列の位置は変わらない。列の数を決め打ちで読むスクリプトは直す必要がある。

## 却下した案

- **同じ id の team があるときだけ、キーに organization を入れる**: 上の理由のとおり、ほかの team の増減でキーが変わる
- **Markdown と図でも、いつもパスを書く**: 重なりの判定は要らなくなるが、同じ id の team が無いモデルの出力まで、すべて長くなる
- **CSV の `from_team` と `to_team` の値をパスに変える**: 列は増えないが、team の id で突き合わせているスクリプトが、同じ id の team の無いモデルでも壊れる
- **入りきらないカードで、名前の下に organization か親までのパスだけを書く**: 同じ organization の中で、ラベルが同じ team や、長い id が同じ形に切れる team を見分けられない

## 影響

- すべてのモデル: team の枠の SVG id と `data-collapse-group` に organization が入る。`karasu team-dependencies` の CSV が 2 列増える
- 同じ id の team を持つモデル: カード・枠・折りたたみ・所有者のチップがそれぞれの team のものになり、2 つの team の間の依存が出る
- `@karasu-tools/core` を使うコード: `KrsFile`・`ResolvedStyles`・依存の集計の型に、必須のフィールドが増える
- 残る制限: 2 行に入らない長いパスは、カードの上では切れる。全体はツールチップに出る
