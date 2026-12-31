# Deep permalink アンカー

> [English](permalink.md) · **日本語**（このファイル）

**deep permalink** は karasu モデル内の _特定の構造要素 / view_ を指すリンクで、
リンクをたどった読者がモデル全体ではなく**ちょうどその要素にドリル / フォーカス
した状態**で着地する。本ページは2つの deep-link サーフェスが共有する
**fragment アンカー**の正典である。

同じアンカーを2つのサーフェスが解決する:

| サーフェス                                                               | アンカーの消費方法                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **静的レンダリング SVG**（`buildDrillDownSvg` / all-views エクスポート） | 純 CSS `:target` + `:has()`。`<svg-url>#krs-system-Payment` を開くとその階層が表示される（JS 不要）。同じ id のノードが 2 つあるとき、バンドルはその anchor のレベルを 1 つだけ出す（`org` ビューの anchor は organization も名乗るので、2 つの organization の team はそれぞれレベルを持つ。#4241）。node path index が扱う id（`service` / `domain` / `client`、トップレベルの infra）では、中身は SPA が同じ anchor を解決するノード（`nodePathIndex` の勝者）である。それ以外の id は walk 順で最初のレベルを残す。SPA もその id をこのレベルへ解決する（#4189）。もう一方のノードのカードはリンクを持たずに描かれ、その下の一意な id のノードは自分のレベルを持つ。そのレベルへリンクするカードは無いので、anchor で開く（#2933）。                                                                                                                                                                                               |
| **nest/app SPA**（`useHistoryNavigation`）                               | mount 時 / `popstate` で `#krs-…` ハッシュを解析し、node-path index 経由でドリル + フォーカスする。index が扱わない id（usecase、system の中の infra ブロック）は、静的バンドルがその id に出すレベル（walk 順で最初のレベル）へドリルする。このため usecase の階層も、再読み込みやコピーした URL で開き直せる（#4189）。index はトップレベル（Unassigned）のノードの path を system の段なしで書く（`["Api", "Parked"]`）。system の段のない path はまず Unassigned の枠の下で解決し、トップレベルのノードで歩けないときだけ system の子に戻る。このため system の子と id を共有するトップレベルのノードにも着く（#3113）。トップレベルのノードが `system` と同じ id を持つときは、path が system のものと区別できない。そのときだけ index とカードは擬似 system の段を付けて書き（`["__unassigned__", "Web"]`）、そのノードの anchor はそのノードを開く。ただし、そこに自分の階層を持たない `client` の path には付けない（#4357）。 |

両サーフェスが**同一の文法**を使うため、その view の 2 つの id が共有しない限り、
1つのアンカーは可搬である（deploy ビューは例外、後述）。レンダリング SVG からコピーした fragment はアプリでも
解決し、その逆も成り立つ。`sanitizeId` が書き換える id（`a/b` が `a_b` になる）でも
同じである。2 つの id が共有するとき（`a_b` と `a/b`）は、静的 SVG は最初に書いた
階層を開き、アプリは view の最上位を開く（下の `<id>` を参照）。

## アンカー文法

```
#krs-<view>-<id>[:<highlight>]
```

- **`<view>`** — `system` · `deploy` · `org` · `matrix` のいずれか（アプリの
  `ActiveView`。`@karasu-tools/core` の `ShareTargetView` が対応する）に加えて
  `entity`。`entity` トークンは **ドメイン単位のエンティティビュー**を指す:
  `<id>` は domain id で、`#krs-entity-<domainId>` はそのドメインのエンティティ
  ビュー（エンティティとドメイン内関連。修飾付きの他ドメイン参照は外部
  エンティティの muted な ghost として描かれる。ドメインを参照する ghost は
  ドメインの枠の上に、ドメインが参照する ghost は下に置かれ（両方向の関連を持つ
  ghost は本数の多い側、同数なら下）、外部ドメインごとの枠に入る。その側に 1 件しかない ghost は所属ドメインの subLabel 付きのカードに
  なる。[syntax.md](./syntax.md) を参照）を開く。エンティティビューは
  静的 all-views バンドル（`drill-down-svg.ts`）に出力され、system ビューの
  ドメインからドリルされるため system pane 内に置かれる。SPA では entity ビューは
  **`system` ビューのサブモード**（独立した `ActiveView` ではない）: app は
  ドメインにドリル（`activeView === "system"`、`viewPath` = 当該ドメイン）した状態で
  entity サブモードを ON にし、`buildHash` が `#krs-system-<domainId>` の代わりに
  `#krs-entity-<domainId>` を出力、`parseHash` が復元する。share `target` では
  boolean の `entityView` フラグで運ぶ（`orgTree` を踏襲）。
- **`<id>`** — ドリル先要素の**著者が付けた `id`**。`sanitizeId` を通す:
  すべての言語の文字・結合文字・数字と、`-` と `_` はそのまま残り、ほかの文字は
  `_` になる。`編集` は `#krs-system-編集`、`order/svc` は `#krs-system-order_svc`
  になる。リテラル `root` は view の最上位を表す。identity は常に `id` であり、
  `label` や翻訳 / 表示文字列は使わない。
  - ブラウザは ASCII 以外の id をパーセントエンコードした形
    （`#krs-system-%E7%B7%A8%E9%9B%86`）で見せたりコピーしたりすることがある。
    どちらの形でも同じ要素を開く。
  - 置き換わる文字だけが違う id（`a/b` と `a.b`）は 1 つのアンカーを共有し、開く階層は
    1 つになる。静的バンドルは、たどる順で最初の id にアンカーを与え、もう一方の
    カードはリンク無しで描き、そのノードに `drill-anchor-shared` を報告する
    （[診断](diagnostics.ja.md)）。
  - SPA は、アンカーが指す id を、モデルがその view について宣言するすべての id
    から探す（core の `modelAnchorIds` に対する `anchorIdIndex`）。`system` と
    `entity` では論理・物理のツリーのすべてのノード（usecase を含む）、`org` の以前の形（下）では
    すべての organization・team・member である。`sanitizeId` がアンカーの `<id>` に
    変える id が 1 つだけあれば、それを開く。
    `#krs-system-order_svc` は `order/svc` を開く。2 つの id がアンカーを共有する
    ときは、リンクがどちらのために作られたかを決められないので、view の最上位を
    開く。ASCII の id でも同じで、モデルに `order_svc` と `order/svc` の両方が
    あれば、`#krs-system-order_svc` はどちらも開かない。
  - **`org` ビューの `<id>` は `<organization>.<team>` である**（#4241）。2 つの
    organization がそれぞれ同じ id の team を持てるので、アンカーは両方を名乗る。`A` と `B` が
    どちらも team `T` を持てば、`#krs-org-A.T` と `#krs-org-B.T` になる。2 つの id は
    それぞれ `sanitizeId` を通す。通した id に `.` は残らないので、区切りは 1 通りに読める。
    同じ id の team がほかにあるかどうかによらず、どちらのサーフェスもすべての team の
    リンクをこの形で書く（例外は、下の、2 つの team が共有するアンカーだけ）。入れ子の team が入っている途中の team は書かない。team の id は
    organization の中で一意なので、team を別の team の下へ移してもリンクは切れない。
    - `sanitizeId` を通した 2 つの id がどちらも同じになる team（1 つの organization の
      `a/b` と `a_b`、organization `x/y` と `x_y` の `T`）は、アンカーを共有する。扱いは、
      上に書いた、アンカーを共有する 2 つの id と同じである。後の例で、下の以前の形が
      片方の team をまだ開くときは、SPA はその team のリンクを、URL でも共有リンクでも以前の形で書く。
    - **以前に書いていた `#krs-org-<team>` も読む。** 開くものは今までと同じで、その team、
      team が id を共有するときは member か team を持つ最初の team である。ビューにある別々の 2 つの id
      （organization・team・member）がこの形を共有するとき（organization `a/b` と team `a_b` など）は、
      SPA は最上位を、静的バンドルはこの形になる team のうち中身のある最初のものを開く。
      静的バンドルは、その `id` を持つグループで階層の中身を包む。SPA は、上の形で同じ team が
      開くなら、URL をその形に書き直す。`#krs-org-root` はビューの最上位、SPA の `#krs-org-tree` は Tree View なので、
      id が `root` や `tree` の team は `#krs-org-A.root` や `#krs-org-A.tree` で開く。
- **`:<highlight>`** _(SPA のみ)_ — 着地時にフォーカス強調する `id`（任意）。
  静的 SVG は highlight チャネルを持たない（CSS `:target` は1要素のみ選択）ため、
  この接尾は静的 SVG では落とす。

文法の単一の出所は `@karasu-tools/core` の `anchorId(viewPrefix, id)` と、team の
アンカーを書く `orgAnchorId(organizationId, teamId)`（`packages/core/src/renderer/svg-renderer.ts`）。element アンカーの生成側 —
静的 SVG（`drill-down-svg.ts`）と、ドリル可能な system/org ビューの SPA ハッシュ
生成（`packages/app` の `buildHash`） — はこの 2 つを経由し、2サーフェスが
同じ id に同じアンカーを書くことを保証する（parity test 済み）。

**すべての fragment が element アンカーではない。** SPA には単一階層の
whole-view タブ（`#krs-deploy`・`#krs-matrix`）と org Tree View モード
（`#krs-org-tree`）もあり、これらは `<id>` セグメントを持たず、意図的に
`anchorId` 文法の外にある。これらのビューの share `target` はビュー自体を開く
（leaf なし）ため、`target.node` は `system` / `org` でのみ意味を持つ。

**deploy ビューのアンカーは、2 つのサーフェスの間で使い回せない。** 静的 SVG は
deploy ビューを `#krs-deploy-root` という 1 つの階層として描き、SPA のタブは
`#krs-deploy` である。どちらのサーフェスも、相手の fragment では deploy ビューを
開かない。

## share URL でアンカーを運ぶ

nest インライン share URL（`#s=<payload>` / `/s?s=<payload>`）は deep target を
エンコード済み `SharePayload` の**内側**に optional な `target` として運ぶ:

```ts
target?: { view: ShareTargetView; node?: string; organization?: string; highlight?: string; orgTree?: boolean; entityView?: boolean }
```

1つの opaque トークンで、private fragment URL・server 可視の `/s?s=` unfurl
URL・短縮形のすべてにおいて同一に deep-link できる。`node` はドリル先要素の
**leaf** id（完全なドリル path は leaf から app の node-path index で再構成され、
`#krs-<view>-<node>` ハッシュの解決と同じ）。`org` ビューの `organization` は、`node` の
team が属する organization の id である。#4241 より前の payload と、
SPA がその team を以前の形で書いているあいだに作った payload はこれを持たず、
`#krs-org-<node>` と同じものを開く。`target` が無ければモデル全体を
root で開く。開く際、app は history hook の mount より前に URL を上記の正典
`#krs-…` アンカーへ正規化する。未知 / rename 済みの target はモデル全体 /
最近接の解決可能階層へ degrade し、決して throw しない。

## アンカーを運ぶ route の形

上記のアンカーは、karasu が配信するどの URL でも同じように解決する。そのうち 2 つは
**モデル**のアドレスで、残りは **payload** のアドレスである。

| 形                                        | 何を指すか                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------ |
| `…/<owner>/<repo>[/<path>][@<ref>]#krs-…` | GitHub repo に commit された `.krs` を `<ref>` 時点で解決（省略時は default branch） |
| `…/s?s=<payload>#…` / `…/#s=<payload>`    | URL に凍結したインラインスナップショット                                             |

repo-backed 形は GitHub のパスをそのまま取るので、**host を差し替えるだけで変換が完了する**:
`github.com/<owner>/<repo>` → `karasu.kompiro.dev/<owner>/<repo>`。host と owner の間には
何も挟まらない。`/r/` prefix は [ADR-1961](../adr/1961-bare-permalink-route.md) で廃止され、
現在は bare 形へ 301 する。新しいリンクをこの形で書かないこと。

repo-backed 形が **generation ではなく resolution** であることから 2 つの帰結がある
（[ADR-2249](../adr/2249-permalink-generation-seam.md)）:

- `.krs` を持たない repo にはその旨を伝えるページが返る。図でもアプリでもない。
  karasu が URL からモデルを作り出すことはない。
- 描画される内容は URL だけで決まる。訪問者の識別・履歴・入力したリクエストなど、
  訪問者側の事情が結果を変えてはならない。変えた瞬間、リンクが人によって別物になる。

> Related TPLs: [TPL-1961](../test-perspectives/TPL-1961-catch-all-route-inverts-default.md) — bare 形は root catch-all なので、SPA と兄弟 Function が持つ経路は常に辞退できる状態に保つ; [TPL-2249](../test-perspectives/TPL-2249-resolution-stays-deterministic.md) — resolution に generation やパーソナライズを混ぜない。

## 安定性に関する注意

アンカーは要素を `id` で固定する。**要素の `id` を rename するとアンカーは壊れる**
（stale な `#krs-…` は view root にフォールバックする）。これは安定 identity で
アドレスすることに内在する制約で、ADR → karasu permalink の rename に対する検証は
`pnpm adr:check-permalinks`（`@kompiro/adr-tools` の `krs` kind）が担い、`permalink:`
の anchor が解決しなくなると CI を落とす（#1830）。team のアンカーは organization も
名乗るので、organization の `id` を rename しても壊れる。`label` に
アンカーして回避してはならない — label は表示 / i18n 文字列であり identity では
ない。

**ASCII 以外の文字がすべて `_` になっていた頃のアンカーも stale である**
（[#4138](https://github.com/kompiro/karasu/issues/4138)）。`#krs-system-__` は 2 文字の
日本語の id ならどれでも指していた。アンカーの形が `__` になる id がモデルにちょうど 1 つ
ある場合を除き、rename した `id` と同じく view の最上位を開く。リンクをコピーし直せば、要素を指すものになる。ASCII だけの id のアンカーは変わらない。

> Related TPLs: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md) — 静的 SVG と SPA ハッシュのアンカーは1つの id ベース文法を保たねばならない。drift すると permalink が片方のサーフェスでしか解決しなくなる。[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md) — 同じ id のノードが 2 つあるとき、bare id を引く消費側ごとに着地点を決める。静的バンドルの着地点は SPA と同じ。[TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md) — ノードについて書いた path（index の値、カードの `data-node-path`）はそのノードに解決し戻る。system の段のない path で開いたトップレベルのノードが、描かれるノードになる。
