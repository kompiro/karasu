---
id: ADR-4050
title: ブロックは自分の子どうしのエッジを自分のビューに描き、描けないエッジのヒントは直し方をそのまま写せる形で示す
status: accepted
date: 2026-12-16
topic: edges
authors: [kompiro]
refines:
  - ADR-2088
  - ADR-2501
  - ADR-3655
related_to:
  - ADR-1870
  - ADR-2075
  - ADR-2687
scope:
  packages: [core, i18n]
assumptions:
  - "symbol: packages/core/src/resolver/edge-endpoint.ts :: drawsEdgeTarget"
  - "symbol: packages/core/src/resolver/edge-endpoint.ts :: drawsBetweenChildren"
  - "symbol: packages/core/src/resolver/edge-scope-hint.ts :: edgeScopeFix"
  - "symbol: packages/core/src/resolver/edge-scope-warnings.ts :: detectEdgeEndpointsNotAtScope"
  - "symbol: packages/core/src/view/anchored-edges.ts :: isAnchoredAt"
  - "symbol: packages/core/src/types/warnings.ts :: pathSource"
  - "file: packages/core/src/view/edge-target-render-or-warn.test.ts"
  - "file: packages/core/src/compile/shared-definition-edges.test.ts"
  - "grep: docs/spec/syntax.md :: between two of its own"
---

# ADR-4050: ブロックは自分の子どうしのエッジを自分のビューに描き、描けないエッジのヒントは直し方をそのまま写せる形で示す

- **日付**: 2026-12-16
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4050](https://github.com/kompiro/karasu/issues/4050)・[#4052](https://github.com/kompiro/karasu/issues/4052)・[#4062](https://github.com/kompiro/karasu/issues/4062)・[#4127](https://github.com/kompiro/karasu/issues/4127)、実装 PR [#4134](https://github.com/kompiro/karasu/pull/4134)
  - [ADR-2088](2088-node-reference-path-notation.md)（ノード参照の path 記法。[ADR-2075](2075-edge-endpoint-scope-diagnostic.md) を置き換え、描ける端点の範囲を引き継いだ。**accepted のまま、その範囲に決定 1 を足し、full path で書ける端点を決定 4 で宛先に限る**）
  - [ADR-2501](2501-errored-edge-declaration-renders-nowhere.md)（起点の違うエッジは描かない。**accepted のまま、及ぶ範囲を決定 2 で狭める**）
  - [ADR-3655](3655-edge-target-settled-once.md)（宛先があるエッジは描くか報告する。「残した例外」の #4050 と #4062 を本 ADR が片付ける）
  - [ADR-1870](1870-domain-entity-modeling.md)（bare な `resource` は同じ id の `entity` を指す）
  - 関連 TPL: [TPL-2075](../test-perspectives/TPL-2075-parsed-construct-renders-or-warns.md)、[TPL-4106](../test-perspectives/TPL-4106-per-place-value-not-on-shared-object.md)
  - spec: [`docs/spec/syntax.md` § Endpoint scope](../spec/syntax.md#endpoint-scope)

## 背景

ADR-3655 は、宛先があるエッジを「描くか報告するかのどちらか」にした。そのうえで、次のずれが残っていた。

- `database` に書いた `table` どうしのエッジは、その `database` のビューに描かれるのに、`edge-endpoint-not-at-scope` でも報告されていた（#4050）
- 報告のヒントに従っても直らないことがあった。`client` の中の `Api -> Catalog` に「`Api { -> Catalog }` と書く」と勧めるが、`Catalog` が別の `service` の中にあると、移した先でもう一度報告された。`client` から始まるエッジには `App { -> Orders }` と書くよう勧めたが、`client` は起点を省いた書き方を受け付けない（#4052）
- 起点を引用した path で書いたエッジ（`"Shop.Api" -> Web`）は、描かれず、報告もされなかった（#4062）
- 2 つの `system` が import する `service` の中で、bare な `resource` が `entity` を指すと、`entity` が 2 つあると数えられ、`unassigned-resource` が出た。`service` からストアへの矢印も描かれなかった（#4127）

実装の途中で、ADR-2501 とのずれも見つかった。ADR-2501 は、`edge-source-mismatch` の error になったエッジを「どのビューにも描画しない」と決めた。ところが `service Box { domain a {} domain b {} a -> b }` の `a -> b` は、`Box` 自身のビューに描かれる。ADR-2501 が直したのは、宣言したブロックの外を描く 3 か所（親のビュー、`system` スコープの機構、`entity` ビュー）だった。

## 決定

**ブロックは、自分の子どうしを結ぶエッジを自分のビューに描き、それは報告しない。描けないエッジを報告するときは、直し方をそのまま写せる形で示す。**

1. **描く範囲に「宣言したブロックの子どうし」を足す。** これまで、`system` 以外のブロックから隣に並ぶノードとして届くのは、ブロック自身とその兄弟だった（それより遠くに届くエッジは、ADR-3655 の決定 2 と 3 のまま）。これに、ブロックの子どうしを結ぶエッジを足す。`database` の `table` どうしや、`usecase` の `resource` どうしがこれに当たる。`service` の中で、その `service` と同じ id の `domain` から始まるエッジも同じである。`entity` は `domain` のビューに出ないので含まない。宛先は bare id か、`system` からの full path で書く。途中からの path（`database DB` の中の `lines -> DB.orders`）は、ほかのブロックと同じく描かずに報告し、ヒントで `orders` を示す
2. **ADR-2501 の「描かない」は、宣言したブロックの外のビューの規則とする。** `edge-source-mismatch` になったエッジを、親のビュー、`system` スコープの機構、`entity` ビューに描かないという規則は変えない（まだ守れていない場所は「残した例外」に挙げる）。宣言したブロック自身のビューは、子どうしを結ぶエッジを、error になっていても描く。これを正しい動きとする
3. **ヒントは、直し方をそのまま写せる形で示す。** 書くブロックを示す直し方（`place`、`anchor`。起点が path のときは、いま書いてあるブロックのこともある）では、`params.placement` がブロック、起点、矢印、宛先を持つ。宛先の綴りを変える直し方（`spell`、`qualify`）では、`params.candidates` が綴りを持つ。両端を一緒に描くビューが無ければ、そのことと、ほかのブロックをつなぐことを伝える（`apart`）。宛先が存在するときは、勧める綴りを、宛先を決める関数でもう一度読み、描かれるものだけを出す。宛先が何も指していなければ、起点のブロックに書くことだけを勧め、宛先は `unresolved-edge-endpoint` か `cross-system-ref-unresolved` が別に報告する。著者が書いた起点を保てる直し方を、ほかのブロックから始める直し方より先に選ぶ。bare id が複数のノードを指しうるとき、`spell` は綴りをすべて並べ、ほかの直し方は最も近いノードを示す
4. **起点を path で書いたエッジは報告する。** 起点に書けるのは 1 つの id だけである。`edge-endpoint-not-at-scope` に `params.pathSource` を付けて、起点が理由であることを伝える。`service`・`domain`・`entity` の中では、これまでどおりパーサーが `edge-source-mismatch` で報告する。何も指していない path は `cross-system-ref-unresolved` になる。同じ綴りの id を持つブロックがあれば、path ではなくその id として読む
5. **`entity` は宣言ごとに数える。** import が 1 つの宣言を複数の `system` に置いても、`entity` は 1 つである。同じ id で別々に宣言した `entity` は、これまでどおり曖昧とする

kompiro が確かめた決定は次のとおり。

| 決定 | 回答 |
| --- | --- |
| 1 | [規則を広げる](https://github.com/kompiro/karasu/pull/4134#issuecomment-7773325042)、[途中からの path は報告だけにする](https://github.com/kompiro/karasu/pull/4134#issuecomment-7776525415) |
| 2 | [描くことを正とし、ADR-2501 の及ぶ範囲を狭める](https://github.com/kompiro/karasu/pull/4134#issuecomment-7776525415)、[draw.io の書き出しに出ることを知ったうえで、そのままとする](https://github.com/kompiro/karasu/pull/4134#issuecomment-7777159343) |
| 3 の、綴りをすべて並べる | [そのままでよい](https://github.com/kompiro/karasu/pull/4134#issuecomment-7776525415) |

決定 4 と 5 は、Issue の Expected に沿ったもので、個別には聞いていない。

## 理由

- **図のほうが正しかった。** `table` どうしのエッジは、著者が書いたとおりにそのストアのビューへ出ていた。誤っていたのは報告のほうなので、規則を図に合わせる
- **描く規則は 1 つのままである。** `drawsEdgeTarget` に 1 つの場合を足しただけで、ビューと診断は同じ関数を読む。`edge-target-render-or-warn.test.ts` が、ヒントに従った後のエッジが描かれることまで確かめる
- **error になったエッジの絵は、画面には出ない。** CLI・共有ページ・nest は、error のあるモデルを図にしない。app は、同じビューの直前の図を残すか、何も出さない（`entity` ビューは error のあるモデルも描くが、error になったエッジは描かない）。決定 2 のエッジが利用者の手元に出るのは、app の draw.io の書き出しだけである。書き出しは診断を見ずに、モデルをそのまま書く
- **bare id の候補を 1 つに絞ると、誤った方へ導く。** どちらのブロックを指したつもりかは、著者にしか分からない

### 代償

- ADR-2501 の理由のうち「1 つの関係に 2 つの綴りを与えない」は、ブロック自身のビューでは成り立たない。`service Box { a -> b }` と `domain a { -> b }` は、`Box` のビューでは同じ絵になる。違いを伝えるのは parser の error だけである。「error で弾いた綴りを描くと、error に意味が無くなる」も、同じビューでは成り立たない
- 途中からの path で書いた子どうしのエッジは、これまで描かれていたが、描かれなくなる。報告とヒントは出る
- ヒントを選ぶときに、起点と宛先の組を調べる。両端の id をそれぞれ 400 個のブロックが共有するモデルでは、エッジ 1 本に 0.1 秒ほどかかる
- `entity` を 1 つと数えるので、2 つの `system` が import する `service` からストアへの矢印が描かれるようになる。その矢印の id は `system` ごとに同じになり、これまで出なかった `ambiguous-edge-base`（KRS004）が出ることがある

## 却下した案

- **子どうしのエッジを描くのをやめ、報告だけを残す**: 著者が書いた関係が図から消える
- **error になった子どうしのエッジも描かない**（ADR-2501 を字義どおりに当てる）: 画面の図は変わらず、変わるのは app の draw.io の書き出しだけである
- **ADR-2501 とのずれを、既知のずれとして残す**: PR ではこれを推奨したが、kompiro は描くことを正とし、ADR-2501 の及ぶ範囲を本 ADR で狭めると決めた
- **同じ id で別々に宣言した `entity` も 1 つに決める**: どれを指すかを karasu が推測することになる
- **ADR-2501 の本文を直す**: ADR の本文は当時の記録であり、書き換えない（[ADR-2687](2687-adr-body-is-immutable.md)）

## 残した例外

- **起点の違う `domain` のエッジが、宣言した `domain` の外でも使われる。** `service X` の中の `domain Box { P -> Z }` は error になるが、`Z` が別の `service Y` の `domain` だと、`system` のビューに `X -> Y` が描かれる。`X` と `Y` のビューにはゴーストの `domain` が出て、team の依存にも数えられる。`X` をその場で展開した図では、`X` の `domain` どうしを結ぶエッジも描かれる。どれも ADR-2501 に反する動きで、[#4142](https://github.com/kompiro/karasu/issues/4142) で直す。spec の Edge origin scope の「どのビューにも描かない」という文も、同じ Issue で決定 2 に合わせる
- **`.` を含む id** は、描くことと報告することが食い違う場合がある。`"a.b" -> Web` は team の依存に出ない。id が `a.b` の `user` の隣に同じ綴りの path を持つブロックがあると、描いたうえで報告もする。まれな綴りなので、Issue にしていない
- **同じ id のトップレベルのブロックが 1 つのファイルに 2 つあるとき**（`system` が 2 つ、`database` と `storage` など）は、描かれも報告もされないエッジや、従っても直らないヒントが残る。自動で作ったモデルでしか見ていないので、Issue にしていない
- **`system` ブロックからトップレベルの `domain` へのエッジ**は、ADR-3655 のまま、draw.io の書き出しだけが描き、報告もしない
