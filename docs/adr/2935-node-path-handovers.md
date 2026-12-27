---
id: ADR-2935
title: 1 つのノードを指す受け渡しは id とパスを運び、カードとの突き合わせは app の 1 か所で行う
status: accepted
date: 2026-12-27
topic: navigation
authors: [kompiro]
depends_on: [ADR-2917, ADR-2818]
related_to: [ADR-425, ADR-2088, ADR-2714, ADR-2934, ADR-3113, ADR-4237, ADR-4289, ADR-4347]
scope:
  packages: [core, app, lsp, vscode]
assumptions:
  - "symbol: packages/app/src/utils/node-card.ts :: findNodeCards"
  - "symbol: packages/app/src/utils/node-card.ts :: declaredPathOfCard"
  - "symbol: packages/app/src/utils/node-card.ts :: modelPathOfDeclaration"
  - "symbol: packages/app/src/utils/node-card.ts :: detailsPathOf"
  - "symbol: packages/app/src/hooks/useHostHighlight.ts :: useHostHighlight"
  - "symbol: packages/core/src/view/declared-node.ts :: closestPaths"
  - "symbol: packages/core/src/view/declared-node.ts :: findDeclaredNode"
  - "symbol: packages/core/src/fs/node-file-index.ts :: buildNodeFileIndexByPath"
  - "grep: packages/core/src/renderer/container-frame.ts :: data-realized-node-path"
  - "grep: packages/core/src/renderer/node-card.ts :: data-source-node-path"
  - "file: docs/acceptance/2935-node-path-handovers.md"
---

# ADR-2935: 1 つのノードを指す受け渡しは id とパスを運び、カードとの突き合わせは app の 1 か所で行う

- **日付**: 2026-12-27
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#2935](https://github.com/kompiro/karasu/issues/2935)。Design PR [#4343](https://github.com/kompiro/karasu/pull/4343)、実装 PR [#4363](https://github.com/kompiro/karasu/pull/4363)
  - kompiro の回答: [ghost のクリックとカーソルの 2 つの規則](https://github.com/kompiro/karasu/pull/4363#issuecomment-8117520206)（決定 4 と 5）
  - [ADR-2917](2917-multi-system-root-same-id-nodes.md)（`data-node-path`。パス化を本件に残した）、[ADR-2818](2818-cross-navigation-highlight-id-space.md)（ハイライトの属性は手渡す側が名指す）、[ADR-2934](2934-same-id-per-node-maps.md)（パスをキーにした Map）、[ADR-4237](4237-same-id-team-keys.md)（team と member は先にパスで運ぶようになった）、[ADR-3113](3113-top-level-same-id-drill.md)（top-level のノードのパスの 2 つの形）、[ADR-2714](2714-deploy-container-id-injective.md)（deploy コンテナの id）、[ADR-2088](2088-node-reference-path-notation.md)（broadcast の参照）、[ADR-425](425-hash-highlight-restoration.md)（hash のハイライトは id）、[ADR-4289](4289-auto-switch-once-per-opening.md)（タブの自動切り替え）、[ADR-4347](4347-service-on-both-sides.md)（1 つの service を図の両側に描く）
  - TPL: [TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md)、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)、[TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)
  - 仕様: `docs/spec/diagnostics.md`（+ `.ja.md`）の `node-id-multiple-locations`。AT: [`docs/acceptance/2935-node-path-handovers.md`](../acceptance/2935-node-path-handovers.md)
  - 残した問題: [#3082](https://github.com/kompiro/karasu/issues/3082)（アウトラインのダブルクリックは、画面のレベルから行き先を読む）、[#4366](https://github.com/kompiro/karasu/issues/4366)（ghost のクリックの行き先）

## 背景

2 つの system が同じ id の service を持つモデル（`Shop.Api` と `Admin.Api`）は言語上正しく、ルートビューは両方のカードを描く。カードのクリックは ADR-2917 で自分のノードに着くようになったが、ほかの受け渡しは id だけを運び、最初に見つかったほうに着いていた。

- `Admin.Api` のカードを Cmd+クリックすると、エディタは `Shop` の `Api` の行へ飛んだ
- アウトラインで `Admin` の下の `Api` を選ぶと、`Shop` の枠のカードが光り、両方の行が選択中になった
- `Admin.Api` を realize する deploy コンテナをクリックしても、何も光らなかった

カードのパスは「開いているレベルのパス + id」なので、モデルの中のノードのパスと同じとは限らない。文字列としてそのまま比べると、同じ id が無いモデルでも当たらなくなる。

## 決定

**1 つのノードを知っている送り手は、id と一緒にパスを運び、受け手はそのパスで引く。そのノードのカードが画面に無ければ何も光らせず、同じ id の別のノードで代えない。**

1. **対象**: アウトライン、エディタへのジャンプ、VS Code のカーソル、deploy コンテナのクリック、org ビューの修飾した `owns`。
2. **SVG の属性**: 参照が 1 つのノードに決まった deploy コンテナに `data-realized-node-path`、ghost のカードに `data-source-node-path` を付ける。ghost に `data-node-path` は付けない。`data-node-id`、`data-container-id`、`data-node-path` の形は変えない。
3. **突き合わせ**: ノードのパスとカードのパスを比べる規則は `utils/node-card.ts` だけに置く。先頭の擬似 system の段を落とし、次の順で探す。
   - パスが同じカード。ghost は `data-source-node-path` で比べる。1 つの service が図の両側に ghost を持てば（ADR-4347）、両方を光らせる
   - `resource` のカードで、usecase の段を除くとパスが同じもの。複数の usecase が 1 枚を共有するとき、カードからノードを求める向きでは宣言順で最初のものにする
4. **詳細パネル**: パスを持つカードは、そのパスの詳細だけを開く。system ビューの子の無い ghost（別の service の `domain`、別の system の `service`、外側の `user`）は、写しているノードの詳細を開く。entity ビューの ghost は何も開かない。compare で削除されたカードは詳細を開かない。ghost の動きは、#4366 がそのノードのレベルへ移る動きに置き換えるまでのものである。
5. **VS Code のカーソル**: カーソルのあるファイルとその中のパスから、モデルの 1 つのノードを引く。引いた後のコンパイルでパスが変われば付いていき、利用者がハイライトを消すか変えた後は付いていかない。加えて次の 3 つを規則にする。
   - **親が違うノードには、パスで当てない。** 宣言のパスとモデルのパスの違いとして認めるのは、import が動かす先頭の段だけである。`import { Api }` で `Shop.Web` がモデルに入らなかったとき、`Shop.Web.D` の上のカーソルを `Api` の下の `D` に当てない。1 つに決まらなければ id で引く
   - **import が中身を満たした枠は、そのパスで引く。** 満たされた `service` は、満たした側のファイルの宣言として索引に載る。そこで system の中の宣言に限り、同じパスのノードがモデルにあればそれにする。top-level のノードは、パスが同じでも別のファイルの別のノードでありうるので、こうしない
   - **app 自身が消したハイライトは、付け直す。** ファイルを開いてビューが最初に戻ったときと、タブが自動で切り替わったとき（ADR-4289）は、利用者が消したことに数えない
6. **宣言の行**: マージ後のパスと、宣言したファイルの中のパスは、末尾がいちばん長く一致するもの同士を対応させる（`closestPaths`）。同じ長さなら短いパス、それも同じなら宣言順で最初にする。
7. **id のまま残すもの**: permalink と URL から復元したハイライト、修飾しない `owns`（勝者を開く）、複数のノードをまとめて指す参照（`realizes Api`）、service の中の `domain` を realize するコンテナ、モデルの 1 つのノードに決まらない宣言の上のカーソル、system と deploy の間の D ボタン、focus canvas（線の端点が id で書かれているので、カードだけを直しても 2 つのノードは分かれない）。

## 理由

- **別のノードで代えないのは、間違ったノードを見せないため。** id で引き直すと、`Admin.Api` を選んだのに `Shop.Api` が光る。何も光らなければ、そのノードがこのレベルに無いと分かる。
- **突き合わせを 1 か所に置くのは、向きの違う読み手が同じ答えを出すため。** 光らせる、ジャンプする、詳細を開く、行を選択中にする、の 4 つが別々の規則を持つと、同じカードが別のノードを指す。
- **ghost の属性を分けたのは、`data-node-path` がクリックのドリルも決めるため。** ghost に付けると、今のレベルの下に無いノードへ降りようとする。
- **宣言のパスに完全一致を求めないのは、import が top-level の `service` を system の中に置くため。** 完全一致では、パスが変わったノードへ飛べない。
- **親の違うノードを認めないのは、末尾の一致だけでは同じ id の子に当たるため。** モデルに入らなかった宣言の上にカーソルを置いただけで、無関係なノードが光る。
- **app が消したものを付け直すのは、カーソルが動いていないため。** VS Code でファイルを切り替えると、カーソルの知らせの後にビューが最初に戻る。これを利用者の操作に数えると、切り替えた直後は何も光らない。

## 却下した案

- **コンテナの `serviceId` を `data-node-path` に当てる（Issue の提案）**: `Admin.Api` をデプロイせず `realizes Shop.Api` だけを書いたモデルでは、コンテナの id は `Api` のままなので当たらない
- **コンテナの id をいつもフルパスにする**: 同じ id を持たないモデルでも、`data-container-id`、差分の状態、draw.io の cell id が変わる
- **core がカードにモデルのパスを付ける**: ADR-2917 と ADR-3113 が決めた形を変えるうえ、複数の usecase が使う `resource` のカードは 1 つのパスに決まらない
- **パスで当たらなければ id で引き直す**: 理由の 1 つ目のとおり、直したい誤りが残る

## Design Doc から変えた点

- Design Doc は、service の外側に描く `user` のカードを、パスを持たないカードとして 3 つ目の規則で探す形だった。実装の途中で [#4369](https://github.com/kompiro/karasu/pull/4369) が `user` にも写しているノードのパスを持たせたので、ほかの ghost と同じ規則で引き、3 つ目の規則は置かなかった。
- Design Doc はカードが 2 枚当たることは無いとしていた。[#4379](https://github.com/kompiro/karasu/pull/4379) が 1 つの service を図の両側に描くようになったので、当たったカードをすべて光らせる。
- 決定 4 と、決定 5 の「親が違うノード」と「app 自身が消したハイライト」の規則は Design Doc に無く、実装とレビューの中で決めた。

## 影響

- `Admin.Api` を光らせて再読み込みすると、hash は `:Api` のままなので `Shop.Api` が光る。
- `system Shop` の `service Api` と、top-level の `service Shop` の `domain Api` は、どちらも `Shop.Api` になり区別できない。top-level のノードと system が同じ id を持つ場合の扱いは決めていない。
- 1 つのファイルが top-level の `service Api` と、中身の無い `system Shop { service Api }` を両方宣言すると、ジャンプは後者の行に着くことがある。モデルはノードごとの宣言の位置を運ばないためである。
- 1 つのファイルが 2 つの system に同じ id のノードを宣言し、片方だけが import されていると、もう片方の上のカーソルも import されたノードを光らせる。id で引いても、指した宣言ではない同じ id のカードに着くだけなので、受け入れる。
- 決定 5 の「親が違うノード」の規則は、top-level のノード自身には効かない。比べる親が無いためである。モデルに入らなかった top-level の `service Api` の上のカーソルが、同じファイルの `Web` の下の `domain Api` に当たることがある。
- `domain` の中の `usecase` と、そこに描く `resource` が同じ id を持つと、カードは `resource` の 1 枚だけになり、パスも同じになる。`usecase` を指すとこのカードが光り、このカードからのジャンプは `usecase` の宣言に着く。
- compare で削除されたノードのカードからのジャンプは、その親の下に同じ id のノードがあれば、そこに着くことがある。カードからノードを求める向きでは、カードの種類を見ないためである。
- D ボタンは同じ id のノードがあると出ないことがあるので（ADR-2714）、deploy から system へだけ着く非対称が残る。
