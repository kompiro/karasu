# 残りの受け渡しを、bare id ではなくノードのパスで運ぶ

- **日付**: 2026-12-26
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#2935](https://github.com/kompiro/karasu/issues/2935)
  - 関連 ADR: [ADR-2917](../adr/2917-multi-system-root-same-id-nodes.md)（`data-node-path`。path 化を本件に残した）、[ADR-2818](../adr/2818-cross-navigation-highlight-id-space.md)（ハイライトの属性は手渡す側が名指す）、[ADR-2934](../adr/2934-same-id-per-node-maps.md)（path をキーにした Map）、[ADR-4237](../adr/4237-same-id-team-keys.md)（team と member は先にパスで運ぶようになった）、[ADR-3113](../adr/3113-top-level-same-id-drill.md)（top-level のノードのパスの 2 つの形）、[ADR-425](../adr/425-hash-highlight-restoration.md)（hash の `:<highlight>` は id）
  - 関連 TPL: [TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md)、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)、[TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)
  - コード: `packages/core/src/view/deploy-view-extract.ts`、`packages/core/src/fs/node-file-index.ts`、`packages/lsp/src/position-resolver.ts`、`packages/app/src/hooks/useOutline.ts`、`packages/app/src/hooks/useNodeHighlight.ts`

## 背景・課題

2 つの system が同じ id の service を持つモデル（`Shop.Api` と `Admin.Api`）は言語上正しく、ルートビューは両方のカードを描く。
カードのクリックは自分のノードに着くが、次の受け渡しは今も id だけを運び、「最初に見つかったほう」に着く。

- `Admin.Api` のカードを Cmd+クリックすると、エディタは `Shop` の `Api` の行へ飛ぶ
- アウトラインで `Admin` の下の `Api` を選ぶと、`Shop` の枠のカードが光り、アウトラインでは両方の行が選択中になる
- `Admin.Api` を realize する deploy コンテナをクリックすると、system ビューに移るだけで何も光らない

org ビューの team と member は [ADR-4237](../adr/4237-same-id-team-keys.md) でパスを運ぶようになったので、残りは論理構造のノードである。

## 現状（インベントリ）

`main`（`3987afc0`）で測った。

| 受け渡し                           | 運ぶもの                                              | 着く先                                                  |
| ---------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| app と VS Code のジャンプ          | id。org のカードだけ `orgPath`                        | ファイルは `nodeFileIndex` の勝者、行は走査順で最初     |
| アウトラインの選択とダブルクリック | id。org の行だけパス                                  | DOM 順で最初のカード、ドリルは勝者                      |
| VS Code のカーソル追従             | id                                                    | DOM 順で最初のカード                                    |
| deploy コンテナ → system           | `data-realized-node-id`。修飾か絞り込みの参照では無し | 無ければ何も光らない                                    |
| org の `owns` のボタン → system    | 書かれた参照。勝者と一致しなければ id だけ            | `owns Admin.Api` はルートに移り、`Shop` の `Api` が光る |

Issue の提案どおりにできない点が見つかった。

- **コンテナの `serviceId` は、いつもパスとは限らない。** `realizes Shop.Api` だけを書き、`Admin.Api` をデプロイしていない
  モデルでは、コンテナの id は `Api` である（同じ id のコンテナが 2 つあるときだけ修飾する。#2549、ADR-2714）。Issue の
  「`serviceId` を `data-node-path` に当てる」では、このコンテナは光らない
- **カードのパスが、モデルの中のノードのパスと違うことがある。** `data-node-path` は「開いているレベルのパス + id」なので、
  アウトラインの行のパスやファイルの索引のキーとそのまま比べると、同じ id が無いモデルでも当たらなくなる
  - domain を開くと、usecase の中の `resource` が usecase の隣に描かれる。カードは `Shop.Api.Ord."DB.Orders"`、ノードは
    `Shop.Api.Ord.U."DB.Orders"` で、カードには usecase の段が無い（同じ `resource` を複数の usecase が使えば、カードは 1 枚）
  - top-level のノードを開いた先のカードは、先頭に擬似 system の段が付く（`__unassigned__.Api.Parked`）。ルートのカードと
    `nodePathIndex` には付かない（ADR-3113）。アウトラインの行の祖先にも付いている
  - service を開いたときに外側に描かれる `user` のカードは、`data-node-id="Buyer"` だけを持ち、パスを持たない（ADR-2917）
  - 別の service や別の system のノードを写した ghost のカードも、パスを持たない（ADR-2917）。ghost の id はノードの id とは
    限らない（#4038）。別の system のノード（`service` と `domain`）と `entity` では、いつも `Other.Leaf` のようなキーになる。同じ
    system の別の service の `domain` は素の id で、同じ id のカードが画面にあるときだけ `Billing.Payment` のようなキーになる

## 制約・前提

- permalink と hash の文法は変えない。reload と戻るで復元したハイライトは、これまでどおり id で引く
- 要素の id（`data-node-id`、`data-container-id`）は変えない
- カードの `data-node-path` の形は変えない（ADR-2917、ADR-3113）
- system の D ボタン → deploy は変えない。同じ id のノードが複数あり、参照が修飾か絞り込みのとき、D ボタンはどのカードにも出ない
  （ADR-2714）。本件の後は、deploy → system だけが着く非対称になる

## 検討した選択肢

### deploy コンテナが realize するノードの渡し方

**案1: 参照が 1 つのノードに決まったコンテナに、新しい属性 `data-realized-node-path` を付ける（採用）**

`extractDeployView` は参照を解決した時点でノードのフルパスを知っている。それを `DeployContainer.nodePath` として残し、
`nodePathRefId` の形で SVG に出す。`data-node-path` のカードと同じ綴りになる（top-level のノードは system の段を持たない）。

**案2: `serviceId` を `data-node-path` に当てる（Issue の提案）**

SVG は変わらないが、上に書いた絞り込みのコンテナが光らない。素の id のコンテナ（`Worker`）も `Shop.Worker` に
当たらないので、コンテナの id を読んで場合分けする規則が要る。

**案3: コンテナの id をいつもフルパスにする**

`data-container-id`、差分の状態、draw.io の cell id が、同じ id を持たないモデルでも変わる。

### ノードのパスとカードのパスの突き合わせ

**案1: 突き合わせの規則を app に 1 つ置く（採用）**

先頭の擬似 system の段を落としてから、次の順でノードを表すカードを探す。

1. パスが同じカード。1 つの親の中では id ごとに 1 枚しか描かれないので、2 枚に当たることは無い。ghost のカードは、写している
   ノードのパスを新しい属性 `data-source-node-path` で持ち、それで比べる。`data-node-path` を付けないのは、クリックのドリルが
   その属性で決まるからである（ADR-2917）
2. `resource` のカードで、id が同じで、カードの親のパスがノードの祖先のパスになっているもの
3. どちらのパスも無いカードで、id が同じで、ノードのパスが `[開いている system, id]` のもの（外側の `user`）

どれにも当たらなければ、そのノードは画面に無いので光らせない。カードからノードを求める向き（ジャンプ）も、同じ 3 つの規則を
逆にたどる。複数の usecase が使う `resource` のカードは 1 枚が複数のノードを表すので、2 では宣言順で最初のものへ飛ぶ。
どの規則にも当たらないとき（compare モードが描く、削除されたノードのカードなど）は、1 つのノードを知らないので id で引く。

この向きでは、受け手に届くのがカードのパスと id だけなので、2 でカードの種類を見ない。`resource` でないカードがここまで来るのは、
compare モードの削除されたノードだけである。その親の下に同じ id のノードがあれば（`service Payment` を消し、`Shop.Billing` に
`domain Payment` がある場合）、ジャンプはそこに着く。もとのノードはもう無く、id で引いても同じ id の別のノードに着くので、この
ずれは受け入れる。

限界が 2 つある。1 つ目。`system Shop` の `service Api` と、top-level の `service Shop` の `domain Api` は、段を落とすとどちらも `Shop.Api`
になり、区別できない。いまの id での引き方でも同じく区別できない。top-level のノードと system が同じ id を持つ場合の扱いは
ADR-3113 も決めていないので、本件でも決めない。

2 つ目。`domain` の中の `usecase` と、そこに描く `resource` が同じ id を持つことがある（別の `domain` の `entity DB` を使う
`usecase DB`）。カードは id ごとに 1 枚なので、`resource` のカードが `usecase` のカードを置き換え、パスも `usecase` と同じ
`Ordering.DB` になる。`usecase` を渡すとこの `resource` のカードに当たり、このカードからのジャンプは `usecase` の宣言に着く。
`usecase` のカードが描かれないのは本件の前からで、id で引くいまも同じカードに当たる。

**案2: core がカードにモデルのパスを付ける**

引き方は 1 つになるが、`user` と drill 先のカードの形を決めた ADR-2917 と ADR-3113 を変える。複数の usecase が使う `resource` の
カードは 1 枚で、付けるパスが 1 つに決まらない。

**案3: パスで当たらなければ id だけで引き直す**

`Admin.Api` を選んだのに `Shop.Api` が光る、いまの誤りが残る。

### ジャンプ先の行の決め方

マージ後のパス（`Shop.Api`）は、宣言したファイルの中のパスと同じとは限らない。import は top-level の `service` を system の
中に置くことがある。そこで、**宣言したファイルの中で同じ id を持つノードのうち、パスの末尾がいちばん長く一致するもの**を選ぶ。
同じ長さなら短いパス（余分な段の無いもの）、それも同じなら宣言順で最初にする。同じ id が 1 つしかなければ、いまと同じ行に着く。
完全一致だけにすると、import でパスが変わったノードへ飛べなくなる。

限界が 1 つある。1 つのファイルが top-level の `service Api` と、中身の無い枠の `system Shop { service Api }` を両方宣言し、import
する側が `Api` を自分の `Shop` に置くと、中身は top-level の宣言から来るのに、マージ後のパスは後者の宣言と完全に一致し、ジャンプはそちらに着く。モデルは
ノードごとの宣言の位置を運ばないので、この 2 つは区別できない。id だけで引くいまは走査順で最初の宣言に着き、同じく区別しない。

カーソルからノードを引く向きは逆で、カーソルのあるファイルが宣言したノードのうち、パスの末尾がいちばん長く一致するものを選ぶ。
宣言のパス全体がそのどれの末尾にも無く、宣言が system の中にあり、同じパスのノードがモデルにあれば、そのノードにする。import が
中身を満たす `service` の枠は、満たした側のファイルの宣言として索引に載るためである。system の中に限るのは、同じ id の system は
ファイルをまたいで 1 つに合わさり、同じパスが同じノードを指すからである。top-level のノードは、パスが同じでも別のファイルの
別のノードでありうるので、この引き方をせず、id で引く。

## 現時点の方針

**1 つのノードを知っている送り手はパスを一緒に運び、受け手はそのパスで引く。** そのノードのカードが画面に無いとき、別のノードで
代えない。送り手が 1 つのノードを知らないとき（下の「変えないもの」）は、いまと同じく id を運ぶ。

| 受け渡し                             | 変えた後                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ジャンプ（Cmd+クリック、詳細パネル） | カードのパスからノードを引き、そのファイルと行へ飛ぶ。deploy コンテナは `data-realized-node-path` で同じ                                                                |
| アウトライン                         | 行のノードのカードだけが光り、その行だけが選択中になる。画面に無ければ何も光らない。ダブルクリックのドリルもパスで決まる                                                |
| VS Code のカーソル                   | カーソルのあるファイルとパスから、モデルの 1 つのノードを引いて光らせる。後のコンパイルでパスが変われば付いていく。利用者がハイライトを消すか変えた後は、付いていかない |
| deploy コンテナ → system             | 修飾か絞り込みの参照でも、そのノードのカードが光る                                                                                                                      |
| org の `owns` → system               | 修飾した参照でも、いまの素の参照と同じく、そのノードを開く                                                                                                              |

**変えないもの**（1 つのノードに決まらないか、id で足りるもの）:

- 複数の同じ id のノードをまとめて指す参照（`realizes Api`）。コンテナは今も id を持ち、最初のカードが光る。broadcast は意図した
  形である（ADR-2088）
- service の中の `domain` を realize するコンテナ。deploy ビューは system の直下と top-level のノードまでしか参照を解決せず、同じ
  id の `domain` を 1 つのコンテナにまとめる。クリックも Cmd+クリックも、いまと同じく id で引く。コンテナを分けるのは描画の変更
  なので、本件では扱わない
- カーソルの宣言がモデルの 1 つのノードに決まらないとき（1 つの service が 2 つの system に載る場合、宣言がモデルの
  どのノードにもならなかった場合、最初のコンパイルが終わっていない場合）
- D ボタンと詳細パネルの deploy ボタン、初回ツアーの表示位置、focus canvas

同じ id を持たないモデルでは、参照が 1 つのノードに決まった deploy のコンテナと、`user` 以外の ghost のカードに属性が 1 つずつ増えるほかは描画が変わらない。top-level のノードの子と、top-level の
`domain`・infra へのジャンプは、宣言したファイルが分かるようになり、別のファイルへも飛べるようになる。

### 仕様の変更

```diff file=docs/spec/diagnostics.md
@@
 | `duplicate-boundary-id`            | KRS027 | error    | Two `boundary` blocks in the same enclosing node declare the same id, so the second cannot be addressed. Top-level blocks are unaffected.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
 | `duplicate-facet-id`               | KRS028 | error    | Two `facet` blocks declare the same id, so a `facets` reference cannot say whose metadata it means. Decided on the merged model, so a duplicate split across two files is caught; the first declaration is the one references resolve to.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
 | `positional-label-removed`         | KRS029 | error    | A `boundary`, `facet`, `organization`, `team` or `member` id is followed by a positional label string. ADR-19 made `label` a property, and the positional form was never in the spec: `boundary` / `facet` lost it outright as experimental constructs (#2133), the rest after a deprecation window (#2208). Recovery differs — `boundary` / `facet` discard the string, while `organization` / `team` / `member` keep it as the label so the org chart still reads while the file is fixed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
-| `node-id-multiple-locations`       | KRS030 | warning  | Two or more logical-layer nodes (`service` / `domain` / `client`) declare the same id at different paths. The warning depends neither on declaration order nor on how the model is split across files: the parse path decides it on the file (#2550) and the project path re-decides it on the merged model (#2596), so moving a block to another file no longer silences it. Being decided on the merged model is also its limit — the verdict covers the declarations that reach the model, so a collision confined to the part of a file a named import leaves behind is not reported for the project (those nodes are not drawn or navigable there; the editor still reports them per file). One declaration is counted once however many merge paths carry it: a file imported both wholesale and by name, or a service mounted into two systems by their edges, is not a collision. Same names across the logical/physical boundary and within the physical layer (`database` / `queue` / `storage` and their sub-resources) are tolerated silently, since physical references are dot-qualified (`resource OrderDB.users`). Domain-vs-domain multiplicity is excluded (`domain-dispersal`'s (info) business), and a repeated id under one parent defers to `duplicate-node-id-parent` (error) — the top-level same-id case has no parent scope to report it, so a parked `service X` alongside a `client X` is reported here instead. `nodePathIndex` keeps a single winner per id: the `@migration_target`-priority candidate (infra leaves inherit their block's annotations), ties keeping the first declaration in traversal order (systems, then top-level domains / services / clients, then top-level infra; across files, the merged model's order, which is the entry file's own declarations followed by the imported ones). The entry is therefore file-layout independent whenever the candidates differ in priority, which is the migration-coexistence case it exists for; an equal-priority tie follows the import graph, so two unannotated declarations swap winners if they swap files. Each losing logical declaration carries one warning at its own location. The multi-system root view draws **every** declaration (#2917): each card keeps the bare `data-node-id` and adds `data-node-path` (`Shop.Api`), so a click drills into and describes the card's own node, while a hand-over that carries only the bare id (highlight, outline, permalink) lands on the index winner or the first matching element. The static drill-down bundle emits one `#krs-system-<id>` / `#krs-entity-<id>` level per id, for the index winner, so the anchor opens the same node there as in the app; a same-id card that is not the winner is drawn without a link (#2933). Every per-node value is kept per path as well (#2934): each card is drawn with its own style, `column` hint, facet ring and compare-mode state, and the draw.io root page gives each card its own cell. A value looked up by bare id alone (the detail panel's fallback, jump-to-editor's file) is the winner's, or, when the winner is not among the nodes that map holds, the next one in the same order; facet membership by bare id stays the union of every node with that id, since it answers which facets the model knows rather than describing one node. |
+| `node-id-multiple-locations`       | KRS030 | warning  | Two or more logical-layer nodes (`service` / `domain` / `client`) declare the same id at different paths. The warning depends neither on declaration order nor on how the model is split across files: the parse path decides it on the file (#2550) and the project path re-decides it on the merged model (#2596), so moving a block to another file no longer silences it. Being decided on the merged model is also its limit — the verdict covers the declarations that reach the model, so a collision confined to the part of a file a named import leaves behind is not reported for the project (those nodes are not drawn or navigable there; the editor still reports them per file). One declaration is counted once however many merge paths carry it: a file imported both wholesale and by name, or a service mounted into two systems by their edges, is not a collision. Same names across the logical/physical boundary and within the physical layer (`database` / `queue` / `storage` and their sub-resources) are tolerated silently, since physical references are dot-qualified (`resource OrderDB.users`). Domain-vs-domain multiplicity is excluded (`domain-dispersal`'s (info) business), and a repeated id under one parent defers to `duplicate-node-id-parent` (error) — the top-level same-id case has no parent scope to report it, so a parked `service X` alongside a `client X` is reported here instead. `nodePathIndex` keeps a single winner per id: the `@migration_target`-priority candidate (infra leaves inherit their block's annotations), ties keeping the first declaration in traversal order (systems, then top-level domains / services / clients, then top-level infra; across files, the merged model's order, which is the entry file's own declarations followed by the imported ones). The entry is therefore file-layout independent whenever the candidates differ in priority, which is the migration-coexistence case it exists for; an equal-priority tie follows the import graph, so two unannotated declarations swap winners if they swap files. Each losing logical declaration carries one warning at its own location. The multi-system root view draws **every** declaration (#2917): each card keeps the bare `data-node-id` and adds `data-node-path` (`Shop.Api`), so a click drills into and describes the card's own node, and the outline, the jump to the editor, the editor cursor, a qualified `owns` in the org view and a click on a deploy container that realizes a node directly under a system or at the top level reach that one node (#2935); every other hand-over (a permalink, a highlight restored from the URL, an unqualified `owns`, a container of a `domain` inside a service or of a reference that broadcasts to every node of the id, a cursor on a declaration that does not map to one single node of the model) carries only the bare id and lands on the index winner or the first matching element. The static drill-down bundle emits one `#krs-system-<id>` / `#krs-entity-<id>` level per id, for the index winner, so the anchor opens the same node there as in the app; a same-id card that is not the winner is drawn without a link (#2933). Every per-node value is kept per path as well (#2934): each card is drawn with its own style, `column` hint, facet ring and compare-mode state, and the draw.io root page gives each card its own cell. A value looked up by bare id alone (the detail panel's fallback) is the winner's, or, when the winner is not among the nodes that map holds, the next one in the same order; facet membership by bare id stays the union of every node with that id, since it answers which facets the model knows rather than describing one node. |
 | `drill-anchor-shared`              | KRS119 | warning  | An exported drill-down bundle (system, entity or org view) does not write a node's level at its anchor because the anchor is already taken: the node's id differs from another node's only in characters `sanitizeId` replaces (`a/b` and `a.b` both give `#krs-system-a_b`), or its id is `root`, the anchor of the view's top level. The first level written keeps the anchor. In the system and org views the node's card is also drawn without a link ([permalink.md](permalink.md)). An org anchor names the organization and the team, so both have to agree: `a/b` and `a_b` in one organization share `#krs-org-A.a_b`, while in two organizations each has its own level, and so does a team whose id is `root`. Nodes of one id are not reported here, except two teams of one id whose organizations share the anchor; the message then names them with their organization. States what the bundle wrote, so it carries no location. |

 > Related TPLs: [TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md) (1:1 index winner rules stay consistent across indices; `node-id-multiple-locations`' winner rule is one of them), [TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md) (a duplicate split across two files is a fact neither file can see, so the verdict and the index it explains are derived once, on the merged model), [TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md) (a canvas that draws the same element id twice names each consumer's landing, and hands a path to the consumers that need one node).
```

```diff file=docs/spec/diagnostics.ja.md
@@
 | `duplicate-boundary-id` | KRS027 | error | 同じ親ノード内の 2 つの `boundary` ブロックが同じ id を宣言しており、2 つ目を指し示せない。top-level のブロックは対象外。 |
 | `duplicate-facet-id` | KRS028 | error | 2 つの `facet` ブロックが同じ id を宣言しており、`facets` の参照がどちらのメタデータを指すか決まらない。マージ後のモデルで判定するのでファイルをまたぐ重複も検出する。参照が解決するのは最初の宣言。 |
 | `positional-label-removed` | KRS029 | error | `boundary` / `facet` / `organization` / `team` / `member` の id 直後にラベル文字列が置かれている。ADR-19 で `label` はプロパティ化されており、位置ラベル記法は spec に存在しない。experimental な `boundary` / `facet` は deprecation を挟まず削除し（#2133）、残りは deprecation を経て削除した（#2208）。復帰動作は異なり、`boundary` / `facet` は文字列を捨てるが、`organization` / `team` / `member` は label として保持し、修正されるまで組織図が読める状態を保つ。 |
-| `node-id-multiple-locations` | KRS030 | warning | 同じ id を持つ論理層ノード（`service` / `domain` / `client`）が異なるパスに複数宣言されている。warning は宣言順にもファイルの分け方にも依存しない（parse 経路はそのファイルで判定し #2550、project 経路はマージ後のモデルで判定し直す #2596。ブロックを別ファイルへ移しても沈黙しなくなった）。マージ後のモデルで判定することは同時に限界でもあり、判定の対象はモデルに到達した宣言に限られる。named import が持ち込まなかった部分に閉じた衝突は project では報告しない（そこでは描画も航法もされないため。エディタは per-file で報告し続ける）。1 つの宣言は、それを運ぶ merge 経路が何本あっても 1 件と数える。同じファイルを wildcard と named の両方で import した場合や、1 つの service が edge 参照で 2 つの system に載る場合は衝突ではない。論理層と物理層（`database` / `queue` / `storage` とその子リソース）の間の同名、および物理層内の同名は許容して沈黙する（物理参照は `resource OrderDB.users` のように dot 修飾されるため）。domain 同士の多重は対象外（`domain-dispersal`（info）の領分）。同一の親の下での id 重複は `duplicate-node-id-parent`（error）に譲るが、top-level の同名はそれを報告する親スコープが無いため、parked な `service X` と `client X` の組はこちらで報告する。`nodePathIndex` は id ごとに勝者 1 つを保持する: `@migration_target` 優先（infra の子はブロックのアノテーションを継承）、同点は traversal 順（systems → top-level の domains / services / clients → top-level infra。ファイルをまたぐ場合はマージ後のモデルの順、すなわち entry ファイル自身の宣言の後に import されたものが続く）で最初の宣言。したがって candidate の priority が異なる場合、すなわち本来の用途である移行共存のケースでは entry はファイルの分け方に依存しない。priority が同点のときだけ import グラフに従うので、無印の宣言 2 件はファイルを入れ替えると勝者も入れ替わる。負けた論理層の宣言ごとにその位置で warning が 1 つ出る。複数 system のルートビューは**すべての**宣言を描く（#2917）。各カードは bare の `data-node-id` を保ったまま `data-node-path`（`Shop.Api`）を足すので、クリックはそのカード自身のノードにドリルし、そのノードを説明する。bare id だけを運ぶ hand-over（ハイライト・アウトライン・permalink）は index の勝者か、一致する最初の要素に着く。静的ドリルダウンバンドルは id ごとに `#krs-system-<id>` / `#krs-entity-<id>` のレベルを index の勝者について 1 つだけ出すので、その anchor は app と同じノードを開く。勝者でない同名のカードはリンクを持たずに描かれる（#2933）。ノードごとの値もすべてパスごとに持つ（#2934）。各カードは自分のスタイル・`column` のヒント・facet のリング・差分モードの状態で描かれ、draw.io のルートページは各カードに専用のセルを与える。bare id だけで引く値（詳細パネルのフォールバック、エディタへのジャンプ先のファイル）は勝者のものになり、その map が持つノードに勝者がいなければ、同じ順序で次のノードのものになる。bare id で引く facet の所属は、その id を持つすべてのノードの和集合のままである。1 つのノードを説明するのではなく、モデルがどの facet を知っているかに答えるためである。 |
+| `node-id-multiple-locations` | KRS030 | warning | 同じ id を持つ論理層ノード（`service` / `domain` / `client`）が異なるパスに複数宣言されている。warning は宣言順にもファイルの分け方にも依存しない（parse 経路はそのファイルで判定し #2550、project 経路はマージ後のモデルで判定し直す #2596。ブロックを別ファイルへ移しても沈黙しなくなった）。マージ後のモデルで判定することは同時に限界でもあり、判定の対象はモデルに到達した宣言に限られる。named import が持ち込まなかった部分に閉じた衝突は project では報告しない（そこでは描画も航法もされないため。エディタは per-file で報告し続ける）。1 つの宣言は、それを運ぶ merge 経路が何本あっても 1 件と数える。同じファイルを wildcard と named の両方で import した場合や、1 つの service が edge 参照で 2 つの system に載る場合は衝突ではない。論理層と物理層（`database` / `queue` / `storage` とその子リソース）の間の同名、および物理層内の同名は許容して沈黙する（物理参照は `resource OrderDB.users` のように dot 修飾されるため）。domain 同士の多重は対象外（`domain-dispersal`（info）の領分）。同一の親の下での id 重複は `duplicate-node-id-parent`（error）に譲るが、top-level の同名はそれを報告する親スコープが無いため、parked な `service X` と `client X` の組はこちらで報告する。`nodePathIndex` は id ごとに勝者 1 つを保持する: `@migration_target` 優先（infra の子はブロックのアノテーションを継承）、同点は traversal 順（systems → top-level の domains / services / clients → top-level infra。ファイルをまたぐ場合はマージ後のモデルの順、すなわち entry ファイル自身の宣言の後に import されたものが続く）で最初の宣言。したがって candidate の priority が異なる場合、すなわち本来の用途である移行共存のケースでは entry はファイルの分け方に依存しない。priority が同点のときだけ import グラフに従うので、無印の宣言 2 件はファイルを入れ替えると勝者も入れ替わる。負けた論理層の宣言ごとにその位置で warning が 1 つ出る。複数 system のルートビューは**すべての**宣言を描く（#2917）。各カードは bare の `data-node-id` を保ったまま `data-node-path`（`Shop.Api`）を足すので、クリックはそのカード自身のノードにドリルし、そのノードを説明する。アウトライン、エディタへのジャンプ、エディタのカーソル、org ビューの修飾した `owns`、system の直下か top-level のノードを realize する deploy コンテナのクリックも、その 1 つのノードに着く（#2935）。それ以外の hand-over（permalink、URL から復元したハイライト、修飾しない `owns`、service の中の `domain` や、同じ id のすべてのノードを指す参照のコンテナ、モデルの 1 つのノードに決まらない宣言の上のカーソル）は bare id だけを運び、index の勝者か、一致する最初の要素に着く。静的ドリルダウンバンドルは id ごとに `#krs-system-<id>` / `#krs-entity-<id>` のレベルを index の勝者について 1 つだけ出すので、その anchor は app と同じノードを開く。勝者でない同名のカードはリンクを持たずに描かれる（#2933）。ノードごとの値もすべてパスごとに持つ（#2934）。各カードは自分のスタイル・`column` のヒント・facet のリング・差分モードの状態で描かれ、draw.io のルートページは各カードに専用のセルを与える。bare id だけで引く値（詳細パネルのフォールバック）は勝者のものになり、その map が持つノードに勝者がいなければ、同じ順序で次のノードのものになる。bare id で引く facet の所属は、その id を持つすべてのノードの和集合のままである。1 つのノードを説明するのではなく、モデルがどの facet を知っているかに答えるためである。 |
 | `drill-anchor-shared` | KRS119 | warning | 書き出したドリルダウンのバンドル（system・entity・org ビュー）で、アンカーがすでに使われているため、ノードのそのアンカーの階層を書かない。ノードの id が `sanitizeId` の置き換える文字だけ別のノードの id と違う（`a/b` と `a.b` はどちらも `#krs-system-a_b`）か、id が view の最上位のアンカーの `root` である。最初に書いた階層がアンカーを持つ。system と org のビューでは、このノードのカードもリンク無しで描く（[permalink](permalink.ja.md)）。org のアンカーは organization と team の組なので、両方が同じになるときだけ共有する。1 つの organization の `a/b` と `a_b` は `#krs-org-A.a_b` を共有し、別々の organization にあればそれぞれ自分の階層を持つ。id が `root` の team も自分の階層を持つ。同じ id のノードはここでは報告しない。ただし、同じ id の team の organization どうしがアンカーを共有するときは報告し、メッセージは organization を付けて team を示す。バンドルが書いた内容を述べるので、位置を持たない。 |

 > Related TPLs: [TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)（1:1 index の勝者規則は index 間で一貫させる。`node-id-multiple-locations` の勝者規則もその一つ）、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)（2 ファイルに分かれた重複はどちらのファイルからも見えないので、判定とそれが説明する index はマージ後のモデルで 1 度だけ導出する）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ要素 id を 2 回描く canvas は、読み手ごとの着地点を名指し、1 つのノードを要する読み手にはパスを渡す）。
```

### 実装の指針

1. core: `DeployContainer.nodePath` と `data-realized-node-path`、ghost のカードの `data-source-node-path`、`CompileResult.nodeFileIndexByPath` を足す。`buildNodeFileIndexByPath` は
   top-level のノードの子と、top-level の domain・infra も入れる（いまは `service` と `client` 自身だけ）。絞り込みの参照でも `nodePath` を持つ
2. core: 末尾がいちばん長く一致するノードを選ぶ関数を 1 つ置き、LSP と app の行の検索、カーソルのノードの検索で共有する
3. LSP と VS Code: `positionOfNode` と `revealNode` の `orgPath` を、論理構造のノードにも使える形（どちらの木のパスか、とパス）に
   改める。`nodeAtPosition` はパスも返し、`highlight` のメッセージがファイルと一緒に運ぶ
4. app: 「ノードのパスとカードのパスの突き合わせ」の規則を 1 つの module に置き、上の表の送り手と `useNodeHighlight`、
   アウトラインの選択中の行がそれを使う
5. AT: 新しい `docs/acceptance/2935-*.md`。AT-2917 AC-8 と AT-2818 AC-4（「何も光らない」）を新しい挙動に直す
6. TPL-2818 のチェックリストに「送り手は id 空間だけでなく、id か path かの形も名指す」を、TPL-2920 に着地点の変更を足す
7. マージ後に ADR に昇格し、本 Design Doc を同じ PR で削除する

### 影響範囲・マイグレーション

- 絞り込みと修飾のコンテナのクリックは、これまで何も光らせなかった（AT-2818 AC-4）。本件で光るようになる
- ハイライトの hash は `:Api` のままなので、`Admin.Api` を光らせて reload すると `Shop.Api` が光る。hash の文法を変えない代わりに
  受け入れる（Issue の対象外）
- 公開面: `@karasu-tools/core` に型のフィールドと SVG の属性が増える。minor の changeset を付ける

## 未解決の問い / 決めないこと

- focus canvas（「Show Relations of Highlighted Node」）を同じ id の 2 ノードで分けること。線の端点が id で書かれているので、
  カードだけを直しても分かれない
- permalink をノードごとにする文法（ADR-2917 の案 B）
