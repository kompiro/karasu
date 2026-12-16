---
id: ADR-3655
title: エッジの宛先はモデルを作るときに 1 回だけ決め、宛先があるエッジは描くか報告する
status: accepted
date: 2026-12-14
topic: edges
authors: [kompiro]
refines:
  - ADR-2088
  - ADR-2223
related_to:
  - ADR-2501
  - ADR-1381
  - ADR-1755
  - ADR-1096
  - ADR-1870
  - ADR-2687
  - ADR-4050
scope:
  packages: [core, i18n, lsp, cli]
assumptions:
  - "symbol: packages/core/src/types/edge.ts :: target"
  - "symbol: packages/core/src/resolver/edge-target.ts :: settleEdgeTargets"
  - "symbol: packages/core/src/resolver/edge-target.ts :: readEdgeTarget"
  - "symbol: packages/core/src/resolver/edge-endpoint.ts :: drawsEdgeTarget"
  - "symbol: packages/core/src/view/anchored-edges.ts :: canvasSpelling"
  - "symbol: packages/core/src/view/anchored-edges.ts :: drawnEdgeKey"
  - "file: packages/core/src/view/edge-target-render-or-warn.test.ts"
  - "file: packages/core/src/compile/edge-spelling.test.ts"
  - "grep: docs/spec/diagnostics.md :: two-way-edge"
  - "grep: docs/spec/syntax.md :: either drawn on some view or reported"
---

# ADR-3655: エッジの宛先はモデルを作るときに 1 回だけ決め、宛先があるエッジは描くか報告する

- **日付**: 2026-12-14
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3655](https://github.com/kompiro/karasu/issues/3655)・[#4036](https://github.com/kompiro/karasu/issues/4036)・[#4038](https://github.com/kompiro/karasu/issues/4038)、実装 PR [#4067](https://github.com/kompiro/karasu/pull/4067)
  - [ADR-2088](2088-node-reference-path-notation.md)（ノード参照の path 記法。**accepted のまま、診断の対象外にする範囲と、修飾した宛先が届く範囲だけを本 ADR が改める**）
  - [ADR-2223](2223-service-anchored-edge-renders-on-parent-canvas.md)（ブロックの中に書いたエッジを親のビューに描く。**accepted のまま、描くエッジを同じものと見なす条件に、決定 7 でラベルを足す**）
  - [ADR-2501](2501-errored-edge-declaration-renders-nowhere.md)（起点の違うエッジは描かない）
  - [ADR-1381](1381-multi-file-import-semantics.md)（複数ファイルの merge）、[ADR-1755](1755-edge-from-to-selectors.md)（`edge[to=<id>]`）、[ADR-1096](1096-edge-id-selector.md)（`edge#<id>`）
  - 関連 TPL: [TPL-2075](../test-perspectives/TPL-2075-parsed-construct-renders-or-warns.md)、[TPL-2577](../test-perspectives/TPL-2577-endpoint-reach-is-one-rule-for-bare-and-qualified.md)
  - spec: [`docs/spec/syntax.md` § Endpoint scope](../spec/syntax.md#endpoint-scope)

## 背景

ADR-2088 は、エッジの端点に bare id と、`system` から対象までの full path の両方を認めた。ところが、宛先が存在するのにどのビューにも描かれず、報告もされないエッジが残っていた。

- `domain` の中のエッジの宛先を同じ `system` の full path で書くと、黙って消えた（#4038）
- 何も指していない dotted な宛先は、`system` に書いたエッジでしか報告されなかった（#3655）。そのメッセージは「未解決の外部ノードとして描く」と言っていたが、実際には何も描いていなかった（#4036）
- `A <-> B` は `A -> B` と読まれ、`karasu fmt` がその形で書き戻していた（#3655）

ADR-2088 は、次の 2 つを `edge-endpoint-not-at-scope` の対象外にしていた。どちらも「描画されるので報告しない」という理由だったが、描画されないものも含んでいた。

- `entity` ブロックの中の修飾した関連。宛先が `entity` でないものや、別の `system` にあるものは描かれない
- `domain` から `domain` への bare なエッジ。`service` の外にある `domain` が端になるものなどは描かれない

実装の初めの版は、ビュー・診断・import・書き出しのそれぞれが、書かれた綴りから宛先を読んでいた。レビューを重ねるたびに、綴りの 1 つを読み落としている箇所が新しく見つかった。kompiro が[全体の見直しを求め](https://github.com/kompiro/karasu/pull/4067#issuecomment-7674908377)、宛先を 1 か所で決める作りに改めた（[回答](https://github.com/kompiro/karasu/pull/4067#issuecomment-7696300757)）。

## 決定

**エッジがどのノードで終わるかは、モデルを作るときに 1 回だけ決めて `KrsEdge.target` に書く。宛先が存在するエッジは、どのブロックに書いても、宛先をどう綴っても、どれかのビューに描くか報告するかのどちらかにする。**

1. **宛先は `settleEdgeTargets` が決める。** ファイルを parse した後と、import でファイルを merge した後に、宛先のノードの full path を `KrsEdge.target` に書く。宛先が、そのブロックから届く範囲に無ければ書かない。起点が正しいかは見ないので、`target` があることは、エッジが描かれることを意味しない。ビューと書き出しは `target` を比べ、`to` を参照として読み直さない。届かない宛先を扱う診断のように綴りを読む必要があるところも、`edge-target.ts` の同じ関数を使う。`to` と `toPath` は著者が書いたまま残し、`karasu fmt` とメッセージが使う
2. **ADR-2088 の対象外を、実際に描くエッジだけに狭める。** 隣に並ぶノードへのエッジは、これまでどおり描く。ただし `entity` とほかの種類のノードの間は描かない。それより遠いノードには、次の 2 つと、決定 3 の full path が届く。どれにも当たらなければ `edge-endpoint-not-at-scope` で報告する
   - `domain` から `domain` へのエッジ。両端が同じ `system` の `service` の中にあれば描き、宛先は bare id でも full path でもよい。どの `system` にも入っていない `service` どうしでも描くが、宛先は bare id に限る。同じ id の `domain` が 2 つの `service` にあるとき、bare id は隣に並ぶほうを指す
   - `entity` ブロックの中の、`DomainId.EntityId` のように修飾した関連。同じ `system` の `entity` か、どちらも `system` の外にある `entity` を指すものだけを描く
3. **full path で遠くのノードを指せるブロックを限る。** ADR-2088 の決定 5 は、修飾した宛先に full path であることだけを求めていた。これに、エッジを書く場所の条件を足す。決定 2 のエッジを別にすると、別の `system` や、隣のブロックまたは自分自身の中を full path で指せるのは `system` ブロック、その直下のブロック、`client` 以外のトップレベルのブロックに書いたエッジだけである。たとえば `service` の中の `domain` から別の `system` を指すエッジは描かずに報告し、ヒントで、外側の `service` に書くよう勧める
4. **何も指していない宛先は、どのブロックでも報告する。** bare は `unresolved-edge-endpoint`、dotted は `cross-system-ref-unresolved`。先頭が `[external]` の子である path も例外にしない。`cross-system-ref-unresolved` は LSP では出さない。LSP は 1 ファイルだけを見るので、宛先が import の先にあることを知らない
5. **`<->` と `<-->` は `two-way-edge`（KRS117）の error にする。** エッジは 1 方向だけを指す。両方向なら両端から 1 本ずつ書き、`entity` の関連なら参照を持つ側から 1 本書く（[ADR-1870](1870-domain-entity-modeling.md)）。`karasu fmt` は、error のあるほかのファイルと同じく書き換えを断る
6. **スタイルは、宛先を、そのエッジを描くビューにあるノード自身の id で指す。** 隣に並ぶノードと、同じ `system` の別の `service` にある `domain` がこれに当たる。`Api -> Shop.Web` にも `edge[to=Web]` と `edge#Api->Web` が当たる。`system` が複数あるモデルで当たっていた `edge[to="Shop.Web"]` は当たらなくなる。ほかの `system` を指す path や、`service` の中まで指す path は、書いたまま指す（`edge[to="Erp.Led"]`、`edge[to="Shop.Web.Catalog"]`）
7. **`service` や `domain` の中に書いた、隣に並ぶノードへのエッジは、矢印かラベルが違えば別のエッジとして描く。** ADR-2223 は描くエッジを両端と矢印で見分けると決めていたので、ラベルの違う 2 本目が報告なしに消えていた。merge が使う「完全な重複」の規則（[syntax.md § Multi-file import semantics](../spec/syntax.md#multi-file-import-semantics)）に揃え、両端・矢印・ラベルがすべて同じときだけ 1 本にする。ラベルの無い `A -> B` とラベルのある `A -> B` は 2 本になる

kompiro が PR で確かめた決定は次のとおり。4 の残り（どのブロックでも報告する）は、#3655 が挙げた 2 つの直し方のうち、診断を広げるほうを採ったものである。

| 決定 | 回答 |
| --- | --- |
| 1 | [宛先を 1 か所で決める](https://github.com/kompiro/karasu/pull/4067#issuecomment-7696300757) |
| 2・3・5 | [最初の 3 つの問い](https://github.com/kompiro/karasu/pull/4067#issuecomment-7665159884) |
| 2 の「隣に並ぶほうを指す」、4 の `[external]` と LSP | [2 回目の検証](https://github.com/kompiro/karasu/pull/4067#issuecomment-7674908377) |
| 6 | [3 回目の検証](https://github.com/kompiro/karasu/pull/4067#issuecomment-7699323622) |
| 7 | [最後の検証](https://github.com/kompiro/karasu/pull/4067#issuecomment-7701949446) |

## 理由

- **綴りごとの読み落としが構造として起きにくくなる。** 宛先を綴りから読む規則が 1 つのモジュールにあれば、新しいビューは `target` を比べるだけで済む。作り直しの途中で、deploy ビューが `A -> Shop.B` の矢印を描かないことと、`handles` の検査が同じ綴りを数えないことも見つかり、どちらもこの作りで直った
- **「描く」と「報告する」を 1 つの規則から導ける。** `drawsEdgeTarget` がビューごとの届く範囲を 1 つの関数で述べ、`edge-target-render-or-warn.test.ts` が、ブロックの種類と宛先の組ごとにビューの結果と突き合わせる。ADR-2088 の対象外は「描かれるはず」という仮定で、突き合わせる相手が無かった
- **報告は、直し方を 1 つ示せる。** 綴りを直す、別のブロックに書く、別のブロックどうしをつなぐ、のどれで描かれるかをモデルから選び、`params.fix` に入れる
- **スタイルの指し方が、モデルの綴りに左右されない。** `edge[to=<id>]` の `<id>` はノードの id である（ADR-1755）。bare id と full path は同じエッジなので、同じセレクタが当たる

### 代償

- これまで黙って消えていたエッジに、新しく warning が出る。`<->` を書いたファイルは error になる
- `edge[to="Shop.Web"]` が当たらなくなっても、それを知らせる診断は無い。書き換え先は changeset と `docs/spec/style.md` に書いた
- モデルを作るたびに宛先を決める処理が走る。兄弟を集合で引くので、かかる時間は、ふつうのモデルではノードとエッジの数に比例する。同じ id のノードを数千個持つモデルでは、それより速く増える（4,000 個で約 1 秒）

## 却下した案

- **ビュー・診断・import・書き出しのそれぞれで、足りない綴りを足す** — 実装の初めの版がこれで、レビューのたびに別の読み落としが見つかった
- **`service` の中の `domain` から、別の `system` や、`domain` でないものへのエッジも描く** — 描く先のビューが無い。描けるようにするのは新しい機能で、別に決める
- **`<->` を warning にし、1 方向のエッジとして読み続ける** — 著者の書いた向きの片方が図から消えたまま、`karasu fmt` が 1 方向に書き戻す
- **`<->` を両方向のエッジとして描く** — 1 本のエッジが 2 つの起点を持ち、エッジを起点のブロックに書く規則（[syntax.md § Edge declaration](../spec/syntax.md#edge-declaration)）と合わない
- **ADR-2088 の本文を直す** — ADR の本文は当時の記録であり、書き換えない（[ADR-2687](2687-adr-body-is-immutable.md)）

## 残した例外

- **`system` ブロックからトップレベルの `domain` へのエッジ**は、draw.io の書き出しだけが描き、報告もしない。spec に例外として書いた。#4051 は対応しないと決めて閉じた
- **`database` ブロックに書いた `table` どうしのエッジのような、ブロック自身のビューが描くエッジ**は、描かれるのに報告もされる。`target` には、届く範囲の外でも宛先を書く（[#4050](https://github.com/kompiro/karasu/issues/4050)）
- **起点を引用した path で書いたエッジ**（`"Shop.Api" -> Web`）は、描かれず報告もされない（[#4062](https://github.com/kompiro/karasu/issues/4062)）
- **自分自身へのエッジ**は描かれるが、カードの裏に隠れる（[#4098](https://github.com/kompiro/karasu/issues/4098)）
