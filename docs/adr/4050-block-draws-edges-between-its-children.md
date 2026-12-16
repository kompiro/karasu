---
id: ADR-4050
title: ブロックは自分の子どうしのエッジを自分のビューに描き、描けないエッジのヒントは書くエッジを丸ごと示す
status: accepted
date: 2026-12-16
topic: edges
authors: [kompiro]
refines:
  - ADR-2075
  - ADR-2501
  - ADR-3655
related_to:
  - ADR-1870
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

# ADR-4050: ブロックは自分の子どうしのエッジを自分のビューに描き、描けないエッジのヒントは書くエッジを丸ごと示す

- **日付**: 2026-12-16
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4050](https://github.com/kompiro/karasu/issues/4050)・[#4052](https://github.com/kompiro/karasu/issues/4052)・[#4062](https://github.com/kompiro/karasu/issues/4062)・[#4127](https://github.com/kompiro/karasu/issues/4127)、実装 PR [#4134](https://github.com/kompiro/karasu/pull/4134)
  - [ADR-2075](2075-edge-endpoint-scope-diagnostic.md)（宣言した場所から描けない端点の診断。**accepted のまま、描く範囲に決定 1 を足す**）
  - [ADR-2501](2501-errored-edge-declaration-renders-nowhere.md)（起点の違うエッジは描かない。**accepted のまま、決定 2 が及ぶ範囲を親のビューに狭める**）
  - [ADR-3655](3655-edge-target-settled-once.md)（宛先があるエッジは描くか報告する。「残した例外」の #4050 と #4062 を本 ADR が片付ける）
  - [ADR-1870](1870-domain-entity-modeling.md)（bare な `resource` は同じ id の `entity` を指す）
  - 関連 TPL: [TPL-2075](../test-perspectives/TPL-2075-parsed-construct-renders-or-warns.md)、[TPL-4106](../test-perspectives/TPL-4106-per-place-value-not-on-shared-object.md)
  - spec: [`docs/spec/syntax.md` § Endpoint scope](../spec/syntax.md#endpoint-scope)

## 背景

ADR-3655 は、宛先があるエッジを「描くか報告するかのどちらか」にした。そのうえで、次のずれが残っていた。

- `database` に書いた `table` どうしのエッジは、その `database` のビューに描かれるのに、`edge-endpoint-not-at-scope` でも報告されていた（#4050）
- 報告のヒントに従っても直らないことがあった。`client` の中の `Api -> Catalog` に「`App { -> Catalog }` と書く」と勧めるが、`client` はその書き方を受け付けない（#4052）
- 起点を引用した path で書いたエッジ（`"Shop.Api" -> Web`）は、描かれず、報告もされなかった（#4062）
- 2 つの `system` が import する `service` の中で、bare な `resource` が `entity` を指すと、`entity` が 2 つあると数えられ、`unassigned-resource` が出た。`service` からストアへの矢印も描かれなかった（#4127）

実装の途中で、ADR-2501 とのずれも見つかった。ADR-2501 は、`edge-source-mismatch` の error になったエッジを「どのビューにも描画しない」と決めた。ところが `service Box { domain a {} domain b {} a -> b }` の `a -> b` は、`Box` 自身のビューに描かれる。ADR-2501 が直したのは、宣言したブロックの外のビューだけだった。

## 決定

**ブロックは、自分の子どうしを結ぶエッジを自分のビューに描き、それは報告しない。描けないエッジを報告するときは、書くブロックとエッジを丸ごと示す。**

1. **描く範囲に「宣言したブロックの子どうし」を足す。** ADR-2075 の範囲は、ブロック自身とその兄弟だった。これに、ブロックの子どうしを結ぶエッジを足す。`database` の `table` どうしや、`usecase` の `resource` どうしがこれに当たる。`service` の中で、その `service` と同じ id の `domain` から始まるエッジも同じである。`entity` は `domain` のビューに出ないので含まない。宛先は bare id か、`system` からの full path で書く。途中からの path（`database DB` の中の `lines -> DB.orders`）は、ほかのブロックと同じく描かずに報告し、ヒントで `orders` を示す
2. **ADR-2501 の「描かない」は、親のビューの規則とする。** `edge-source-mismatch` になったエッジを、宣言したブロックの外のビューに描かないことは変えない。宣言したブロック自身のビューは、子どうしを結ぶエッジを、error になっていても描く。これを正しい動きとする
3. **ヒントは、書くブロックとエッジを、そのまま写せる形で示す。** `params.placement` が、ブロック、起点、矢印、宛先を持つ。勧める綴りは、宛先を決める関数でもう一度読み、描かれるものだけを出す。著者が書いた起点を保てる直し方を、ほかのブロックから始める直し方より先に選ぶ。bare id が複数のノードを指しうるときは、`params.candidates` に綴りをすべて並べる
4. **起点を path で書いたエッジは報告する。** 起点に書けるのは 1 つの id だけである。`edge-endpoint-not-at-scope` に `params.pathSource` を付けて、起点が理由であることを伝える。同じ綴りの id を持つブロックがあれば、path ではなくその id として読む
5. **`entity` は宣言ごとに数える。** import が 1 つの宣言を複数の `system` に置いても、`entity` は 1 つである。同じ id で別々に宣言した `entity` は、これまでどおり曖昧とする

kompiro が確かめた決定は次のとおり。

| 決定 | 回答 |
| --- | --- |
| 1 | [規則を広げる](https://github.com/kompiro/karasu/pull/4134#issuecomment-7773325042)、[途中からの path は報告だけにする](https://github.com/kompiro/karasu/pull/4134#issuecomment-7776525415) |
| 2 | [描くことを正とし、ADR-2501 を親のビューに狭める](https://github.com/kompiro/karasu/pull/4134#issuecomment-7776525415) |
| 3 の、綴りをすべて並べる | [そのままでよい](https://github.com/kompiro/karasu/pull/4134#issuecomment-7776525415) |

## 理由

- **図のほうが正しかった。** `table` どうしのエッジは、著者が書いたとおりにそのストアのビューへ出ていた。誤っていたのは報告のほうなので、規則を図に合わせる
- **描く規則は 1 つのままである。** `drawsEdgeTarget` に 1 つの場合を足しただけで、ビューと診断は同じ関数を読む。`edge-target-render-or-warn.test.ts` が、ヒントに従った後のエッジが描かれることまで確かめる
- **error になったエッジの絵は、利用者の手元には出ない。** app・CLI・共有ページ・nest は、error のあるモデルを図にしない（app は直前の図を残す）。決定 2 のエッジが見えるのは、core のライブラリを直接呼んだときだけである。ADR-2501 を書いたときは、CLI も app も error で描画を止めていなかった
- **bare id の候補を 1 つに絞ると、誤った方へ導く。** どちらのブロックを指したつもりかは、著者にしか分からない

### 代償

- ADR-2501 の理由のうち「1 つの関係に 2 つの綴りを与えない」は、ブロック自身のビューでは成り立たない。`service Box { a -> b }` と `domain a { -> b }` は、`Box` のビューでは同じ絵になる。違いを伝えるのは parser の error だけである
- 途中からの path で書いた子どうしのエッジは、これまで描かれていたが、描かれなくなる。報告とヒントは出る
- ヒントを選ぶときに、起点と宛先の組を調べる。両端の id をそれぞれ 400 個のブロックが共有するモデルでは、エッジ 1 本に約 0.1 秒かかる

## 却下した案

- **子どうしのエッジを描くのをやめ、報告だけを残す** — 著者が書いた関係が図から消える
- **error になった子どうしのエッジも描かない**（ADR-2501 を字義どおりに当てる） — 利用者が見る図は変わらない
- **ADR-2501 とのずれを、既知のずれとして残す** — PR ではこれを推奨したが、kompiro は描くことを正とし、記録のほうを合わせると決めた
- **同じ id で別々に宣言した `entity` も 1 つに決める** — どれを指すかを karasu が推測することになる
- **ADR-2501 の本文を直す** — ADR の本文は当時の記録であり、書き換えない（[ADR-2687](2687-adr-body-is-immutable.md)）

## 残した例外

- **同じ id のトップレベルのブロックが 1 つのファイルに 2 つあるとき**（`system` が 2 つ、`database` と `storage` など）は、描かれも報告もされないエッジや、従っても直らないヒントが残る。自動で作ったモデルでしか見ていないので、Issue にしていない
- **`system` ブロックからトップレベルの `domain` へのエッジ**は、ADR-3655 のまま、draw.io の書き出しだけが描き、報告もしない
