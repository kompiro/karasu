---
id: TPL-1352
title: "値ごとに区別が必要な属性は、その値を格納するマップのキーに含める"
status: active
date: 2026-05-12
applicable_to:
  - "複数の独立した属性で識別される要素を、一部の属性だけを連結したキーで Map/Record に格納するコード"
  - "解決済みスタイル・レイアウト・診断メタデータを `id` 系の文字列キーで引くキャッシュ"
known_consumers:
  - style-resolver
  - parser
  - renderer
  - deploy-view
discovered_from:
  - issue: "#1352"
  - issue: "#2714"
  - issue: "#2817"
  - issue: "#2917"
  - issue: "#2819"
  - issue: "#2933"
  - issue: "#3111"
  - issue: "#3481"
  - issue: "#3702"
  - issue: "#4102"
  - issue: "#4175"
  - issue: "#4179"
  - issue: "#4138"
  - issue: "#4149"
  - issue: "#4237"
  - issue: "#3490"
  - issue: "#4383"
  - issue: "#4300"
  - issue: "#4345"
  - issue: "#4346"
  - issue: "#4347"
  - issue: "#4355"
  - issue: "#4370"
  - issue: "#4493"
  - root_cause_file: "packages/core/src/resolver/style-resolver.ts"
related_to:
  - TPL-2167
  - TPL-3480
topic: core-concepts
scope:
  packages:
    - core
---

# TPL-1352: 値ごとに区別が必要な属性は、その値を格納するマップのキーに含める

## 観点

要素が複数の独立した属性で識別される（例: edge は `(from, to, kind)`、node は `(id, annotations)`）とき、
その要素ごとの解決結果を Map に格納するなら、**結果が異なりうる全ての属性をキーに含める**。
一部の属性だけ（`from->to` だけ、`id` だけ）でキーを作ると、残りの属性で区別されるべき複数の要素が
同じキーに衝突し、最後に書いた 1 件が他を上書きする（silent last-write-wins）。

「ある属性は表示の別ルートで区別されているから無視してよい」と考えがちだが、
解決結果（stroke style など）自体がその属性に依存しているなら、無視できない。

## 想定される失敗モード

- 同じ `(from, to)` を持つ parallel edge（sync `A -> B` と async `A --> B`）の両方が、後勝ちで同じ stroke style（破線）で描画される（#1352）。
- 同じ ID を持つ移行共存ノード（annotation 違い）が同じスタイルで描画される（nodeStyleKey が annotations を含むことで対処済み）。
- diff メタデータ・レイアウトヒントなど、`id` 系キーで引く他のキャッシュでも同型の衝突が起こりうる。
- 比較表示が edge を `(from, to)` だけで対にし、同じ 2 つの間の 2 本目の edge の追加・削除、ラベルや kind の変更がすべて「変更なし」になる（#4102）。状態は edge ごとのキー（`edgeDiffKey`: 端点・kind・書いたラベル）に書き、ペアのキーには畳んだ状態を置く。
- 同じ取り違えが deploy ビューの比較にもあった。線をコンテナの組で対にし、ラベルの変更や、組の最初の edge の削除が「変更なし」になった（#4175）。線そのものもコンテナの組ごとに 1 本だけで、最初の edge のラベルに最後の edge のスタイルが付いた。いまは edge ごとに 1 本描く（#4497）。描く線が kind を持たないとき、キーで引き直すと古い線と新しい線を区別できないので、状態は線そのものに載せる。
- キーからラベルを外した派生 edge（domain edge から作るサービスの edge）は、外したラベルの代わりに、その裏の domain edge で変化を判定する。裏の一覧を 2 本以上のときだけ持つと、1 本の改名・差し替え・2 本目の追加が「変更なし」になる（#4179）。
- org view が team を organization の無いパス（`["T"]`）で引き、2 つ目の organization の同じ id の team がどこからも開けない（#4149）。id が一意な範囲（1 つの organization の中）の外で引くなら、その範囲を名指す次元をパスに入れる。
- パスを直しても、同じ要素の**スタイル・所有・ラベル・折りたたみ・強調**が id だけのキーのまま残る（#4237）。片方の team に付けたバッジが両方に出て、2 つの team のサービスが 1 つの枠に入っていた。ある要素の identity に次元を足したら、その要素を引く Map と属性をすべて数え、同じキーに揃える。
- 表の行を usecase の id だけで引き、別の domain の同じ id の usecase が 1 行にまとまって、もう一方の操作まで足される（#4300）。id が一意なのは親の中だけなので、行のキーは親までのパスにする。
- 1 つの要素が複数のカードになる view で、カードごとの状態を要素の id で持つ。デプロイ図の比較がユニットの id ごとに状態を 1 つだけ持ち、`realizes` を変えたユニットが移動元でも移動先でも `removed` になった（#4355）。状態は layout がカードに付けるキーで持ち、引く側もカードのキーを先に引く。bare id を先に引くと、同じ id の別のカード（`realizes` の無いユニット）の状態を拾う。
- 綴りが周りの要素で変わる id を、2 つの版の突き合わせに使う。デプロイ図の入れ物の id は、同じ id の入れ物が並ぶと `Api` から `S.Api` に変わるので、変わっていない入れ物が比較で `added` と `removed` の 2 つになった（#4370）。突き合わせは実現先ノードのパスで行い、描く id は両側をまとめた 1 枚の図の中で付け直す。

## チェックリスト

新しい「要素 → 解決結果」マップを追加する/既存のものを変更するとき:

- [ ] その要素を一意に識別する属性を列挙し、解決結果がどの属性に依存するか確認する（依存するものは全てキーに入れる） [judgment]
- [ ] 同じ部分キーを共有する複数要素（parallel edge、同 ID の annotation 違いノード等）が存在しうるか考える [judgment]
- [ ] 衝突しうるなら、合成キーのヘルパー関数を 1 つ用意し、書き込み側と参照側の両方で同じ関数を使う。そのキーを**外へ出す**（id・属性・アンカーとして書き出す）なら、エンコード自体が injective かも確認する。次元が揃っていても、セパレータ join は区切りを失うので `["a.b"]` と `["a", "b"]` が同じ文字列になる（#2714）
- [ ] キーを分解する読み手（キーから segment や端点を取り出す側）は、エンコーダの逆関数（`parseNodePathRefId` 等）を使う。文字列の prefix 一致・`includes(".")`・最初の `#` での切断で割らない。エンコードを injective にしても、読み手が区切り文字で割れば同じ取り違えが読み手の側で起きる（#2819）
- [ ] 1 つのマップに複数の形のキー（kind 付きと kind 無しなど）を入れるなら、形どうしが重ならないことを確かめる。片方の形が付け足す区切り（`#sync` の `#`）を、もう片方の形の要素が含みうるなら、その要素は囲む（#3702）
- [ ] 合成キーで引けなかった場合のフォールバック（synthetic 要素用の bare key 等）の挙動を意図的に決める [judgment]
- [ ] parallel / 共存ケースを 1 件、レンダリング結果の差（実線 vs 破線等）まで含めてテストする

## 既知の対処パターン

合成キーのヘルパー関数（`nodeStyleKey(id, annotations)`, `edgeStyleKey(from, to, kind)`）を `style-resolver.ts` に置き、
resolver（書き込み）と renderer（参照）の両方から import する。synthetic 要素（delivers / owns / ghost / 集約 domain edge）は
区別属性を持たないので bare key で登録し、参照側は「合成キー → bare key → default」の順にフォールバックする。

## 既知の consumer — scoped boundary（#2036）

スコープ内 `boundary` 宣言は identity = (宣言スコープ, id) を持ち、この観点の直接の consumer が 2 つある:

- **`KrsFile.scopedBoundaryMembership`** — `Map<boundaryScopeKey(scopePath), Map<childId, boundaryId[]>>`。
  node id は global 一意でないため、スコープをキーに含めないと別スコープの同名の子が衝突する。
  エンコードは `boundaryScopeKey`（JSON、injective — separator join は quoted id で衝突しうる）に一元化。
- **scoped group id**（`scopedBoundaryGroupId`） — フレームの container id / collapse 状態 / stub id が
  キーする group identity。bare id のままだと別スコープの同名 boundary が 1 つの collapse 状態に
  融合する（slice C でスコープ修飾に修正）。

## 既知の consumer — deploy コンテナの id（#2714）

`extractDeployView` のコンテナは、グルーピングを injective な `nodePathIdentityKey` で
行いながら、**出す id** は `nodePathKey`（素の `join(".")`）で作っていた。次元は足りて
いたので上の「キーに含める」観点は満たしている。落ちたのはその先の**畳み方**である。
`service "Shop.Api"` の bare id と修飾パス `Shop.Api` が同じ文字列になり、2 つの
コンテナが 1 つの id を名乗った。id はコンテナの identity そのもの
（`containerCenterX` / `containerById` / SVG の `data-container-id` / diff のコンテナ
キー）なので、後勝ちで前が消え、ghost edge は別の矩形に着いた。

読み替えると、この観点は 2 段で効く:

1. **次元**: 区別に要る属性をキーに入れる（本 TPL の元の形）
2. **エンコード**: その属性の並びを 1 本の文字列に畳むなら、畳み方が可逆であること。
   identity 専用なら JSON（`nodePathIdentityKey` / `boundaryScopeKey`）、**読み手が
   id として読み戻すテキスト**なら区切りを保つ引用符付きの形（`nodePathRefId`）

## 既知の consumer: deploy の ghost edge 端点（#2817）

キーを持っていても、**引く側に次元が届いていなければ**同じことが起きる。`extractDeployView`
は `(system, id)` のパスでコンテナを引けたが、service→infra エッジは全 system の children を
1 つのリストにまとめて導出しており、導出結果には bare id しか残らなかった。system を持たない
端点は bare id の先勝ちマップにフォールバックし、2 つ目の system の同名 `Api -> Db` は 1 つ目の
system のコンテナに着いて dedup で消えた。

直し方は 2 点:

1. **次元を運ぶ**: 導出を system ごとに回し、エッジと一緒に system id を端点の解決まで渡す
   （infra 側は top-level 共有 infra を解決できるよう全 system から集める）
2. **フォールバックを決める**: パスで引けなかったとき、その system が同じ id を**自分で宣言
   している**なら端点はそのノードそのものなので、bare id で別 system の同名コンテナを拾わない
   （拾ってよいのはパスを持たない broadcast コンテナだけ）。宣言していない id だけが bare id に
   フォールバックし、それもその id を持つコンテナが 1 つのときに限る（複数あれば推測しない）。上のチェックリスト「フォールバックの挙動を意図的に決める」の具体例

## 既知の consumer: multi-system ルートのノード merge（#2917）

`layoutMultipleSystems` は system ごとに bare id を key にレイアウトした `localNodes` を
1 つの `allLayoutNodes` に畳んでいた。key に system の次元が無いので、後の system の
`Api` が前の system の `Api` を上書きし、枠が空になった。同じ関数の collapse stub は
ADR-1884 が生成時点で `__group_collapsed_<sys>_<team>__` と namespace していたので、
ノードだけが残っていた形。直し方は merge の key を `nodePathIdentityKey([sys.id, id])`
にすること（識別専用なので JSON）。加えて、ループ内で蓄積中の Map を受け取っていた
`placeExternalServicesOnSides` / `computeEdgePoints` にはその system の `localNodes` を渡し、
`markParallelBundles` は system ごと（cross-system edge は source system ごと）に呼ぶ。
key を scope しても**引く側**が bare id のままなら同じ取りこぼしが起きる（#2817 と同型）。
要素の id（`data-node-id`）は key ではなく `LayoutNode.id` から出すので、出力の id 空間は
変わらない。

## 既知の consumer: path キーの索引と edge の diff キー（#2819）

#2714 がコンテナ id で直したのと同じ畳み方が、3 箇所に残っていた。

- **path キーの索引**（`ownerIndex` / `teamOwnership` / `boundaryMembership`）は
  `nodePathKey`（素の `join(".")`）をキーにしていた。`Shop.Api` と `"Shop.Api"` が
  1 つのキーに落ち、後の team の `owns` が前の team を上書きし、
  `duplicate-owner-assignment` が誰も書いていない共同所有を報告した。キーは
  `nodePathRefId` に揃えた
- **canvas への射影**（`projectPathIndexOntoCanvas`）は、キーを prefix 一致で外し、残りに
  `.` があれば「別の深さ」として捨てていた。キーのエンコードとは別に、**読み手の割り方**が
  同じ取り違えを起こす。`service "a.b"` は自分の team / boundary の枠から黙って外れていた。
  `parseNodePathRefId` で segment に戻してから比べる（チェックリストの「逆関数で割る」）
- **edge の diff キー**（`${from}->${to}`）は quoted id が `->` を含むと衝突し、compare で
  2 本の edge が 1 つの diff state を共有した。書き込み 2 箇所と読み取り 3 箇所が同じ形を
  それぞれ組み立てていたので、`edgeKey` 1 つに集め、曖昧にする端点だけ引用符で囲む。
  集約 edge の構成 domain edge を突き合わせる局所キーは、外に出ないので JSON にした

## 既知の consumer: 静的バンドルのドリル walk（#2933）

`buildDrillDownSvg` / `buildAllViewsSvg` / `buildAllLayersSvg` は、複数 system のルートの
子を `slice.systems.flatMap((s) => s.children)` で集めたあと、子の path を `[child.id]` と
組んでいた。どの system の子かという次元をそこで落とすので、`extract(["Api"])` は最初の
所有 system に解決され、後の system の `Api` とその部分木はすべて前の system の複製として
描かれた（`Admin.Api.Users` のレベルが一度も出ない）。直し方は子と一緒に full path
（`[system.id, child.id]`）を運ぶこと（`systemDrillChildren`）。key ではなく「引くための
path」が次元を落とした例で、#2817 と同じく、集めた時点で持っていた次元を引く側まで
渡さないと同じ取りこぼしが起きる。

## 既知の consumer: view extract の dedup・抑止キー（#3111）

#2819 は compare モードで状態を突き合わせる diff キーに範囲を絞り、同じ形の
`${from}->${to}` join を残した。結果を格納するマップではなく、**要素を捨てるかどうかを
決める集合**（dedup の `seen`、明示 edge による派生 edge の抑止 `explicitKeys`、集約の
`groupKey`）も identity キーである。衝突すると上書きではなく、別の要素が黙って消える。

- 集約 edge の `groupKey` が `a -> "b->c"` と `"a->b" -> c` を 1 本に集約し、後者が描かれなかった
- 明示 edge `a -> "b->c"` が、無関係な派生 edge `"a->b"` → `c` を抑止した
- caller ghost の判定と `buildNodePathIndex` の同 path 畳みが `nodePathKey` を identity に
  使い、domain `S.a.b` が container `"a.b"` の caller として描かれ、`system "Shop.x"` 配下の
  候補が消えた

直し方は、edge の組は `edgeKey`、種別込みは `edgeKindKey`（`view/edge-key.ts`）、
path は segment の区切りを保つ injective な形に揃えること（caller ghost の判定は
`nodePathIdentityKey`、`buildNodePathIndex` の同 path 畳みは既に import 済みの `nodePathRefId`）。
書き込みと読み取りが同じヘルパーを通る点は #2819 と同じである。

## 既知の consumer: 解決済みスタイルのキーと `direction` の引き当て（#3481）

#3111 は `.krs.style` のセレクタの問題として、解決済みスタイルの `styles.edges` のキー
（`edgeStyleKey` と kind 無しの `${from}->${to}`）を残した。#3480 で canonical id が別々になり、
`edge#` の rule は 1 本にだけ当たるようになったが、結果を格納するキーがまだ素の join だった。

- `a -> "b->c"` と `"a->b" -> c` が同じキーに書かれ、後に宣言した方のスタイルで 2 本とも描かれた。
  後に宣言した edge への rule の色は 2 本に付き、先に宣言した edge への rule の色はどちらにも付かなかった
- レイアウトも同じ join で `direction` を引いたので、片方への `direction: up` がもう片方にも効くか、
  どちらにも効かなかった

照合（どの edge に当たるか）が正しくても、結果を格納するキーが injective でなければ同じ結果になる。
直し方は `edgeStyleKey` を `edgeKey` / `edgeKindKey` に通し、レイアウトの引き当ても `edgeKey` にすること。

## 既知の consumer: 1 つのマップの 2 つの形（#3702）

#3481 で `styles.edges` のキーはそれぞれ injective になったが、このマップには kind 付きのキー
（`edgeKindKey`、`<組>#sync`）と kind 無しのキー（`edgeKey`、`<組>`）が同居している。`edgeKey` は
`#` を含む端点を囲んでいなかったので、`x -> "y#sync"` の kind 無しキー `x->y#sync` が
`x -> y` の sync キーと同じ文字列になった。

- 宣言の順によって、`x -> y` と `x -> "y#sync"` のどちらかに書いた色の rule が、2 本とも塗るか、どちらにも効かなかった
- このマップから作る `edgeDirections` も同じ混ざり方をしたので、`direction: up` が 2 本とも入れ替えるか、どちらも入れ替えなかった

形ごとに injective でも、2 つの形を 1 つのマップに入れれば、形をまたいだ衝突が残る。直し方は、
`edgeKey` が `#`（`edgeKindKey` が足す区切り）を含む端点も囲むこと。kind 無しのキーは `#sync` /
`#async` で終わらなくなる。`ownsEdgeKey`（`#owns#` の区切り）が同じ規則をすでに使っていた。

## 既知の consumer: 同じ 2 つの id を結ぶ 2 本の線（#4493）

キーが injective でも、線を見分けるものが id と種類のほかにもあった。片方にだけ `#main` を書いた 2 本の線は、
2 つの system に分かれていても、1 つの system の中でも、`edge#main` の色が 2 本に付くか、どちらにも付かなかった。

- 結果を格納するキーには、照合が読むものをすべて入れる（`edgeOwnStyleKey`）。`edgeSelectorMatches` が新しい属性を
  読むようになったら、キーにも足す
- 1 つの属性（system）を足すだけでは、同じ system の中の 2 本が残る

## 既知の consumer: deep link のアンカー（#4138）

アンカー `krs-<view>-<id>` の `<id>` は `sanitizeId` を通り、ASCII の英数字以外がすべて `_` に
なっていた。`編集` と `公開` がどちらも `#krs-system-__` になり、静的 SVG で片方のカードがもう一方の
中身を開いた。文字を別の 1 文字に置き換える正規化は、置き換わる文字の側で違う id を同じ文字列にする。

- 置き換える文字を減らす（全言語の文字と数字を残す）。公開済みの ASCII のアンカーは変えられないので、
  記号だけが違う id（`a/b` と `a.b`）の衝突は残る
- 残る衝突では、アンカーを持つノードを 1 つに決め（`anchor-owner.ts`）、もう一方のカードはリンク無しで
  描く。決めるのは view ごと（`krs-system-` と `krs-entity-`）で、レベルを出すノードだけが持てる。
  出さないノードが先に取ると、どこにも着かないアンカーになる
- アプリは置き換わった形から元の id を、モデルのすべての id（`modelAnchorIds`）から探す（`anchorIdIndex`、`anchorPathIndex`）。
  候補が 2 つなら開かない。id は view ごとに分ける（team は `krs-org-` だけ）。分けないと別のアンカーの id が衝突に数えられる。`nodePathIndex` だけで探すと候補の数を誤る。`nodePathIndex` は usecase を
  持たないので、usecase と同じアンカーの domain を開いてしまう

## 既知の consumer: ゴーストのカード（#3490）

#3111 は、描いた id にもなるキーを残した。

- 別のシステムのサービスのカードは `nodePathKey` で引いていて、`X."y.z"` と `"X.y".z` が 1 枚になった。
  キーは `nodePathRefId` にし、線の端点も同じキーで書く
- 別の domain の entity のカードは `nodePathRefId([domain, entity])` で引いていた。エンコードは
  injective だが、domain の id が一意なのは 1 つのサービスの中だけなので、2 つのサービスの `domain D` の
  `entity c` が普通の id でも 1 枚になった。短いキーが先に使われていれば、空くまで親の id を足す
  （`freeGhostKey`）。足す親が無いトップレベルの domain もあるので、path を使い切ったあとの足し方も決めておく
- ゴーストのキーは、同じ canvas のほかのカード（中の domain、user、別の種類のゴースト）とも 1 つの集合で重なりを見る。
  種類ごとに別々なら、`T.Y.D` の domain とシステム `Y` のサービス `D` がどちらも `Y.D` になる
- 同じ canvas に描く user も、同じ集合から短いキーを取る。中の domain と同じ id の user は、裸の id のままだと
  domain のカードに置き換えられて消える（#4345）。表示中のサービスはカードでなく枠なので、キーを取らせるのではなく、
  サービス自身で終わる線の端をカードの索引から引かない。SVG の端も id だけでは枠とカードを区別できないので、
  同じ id のカードがあるときは `data-edge-frame-end` で枠側を示し、線を id で引く読み手（Relations、ホバー）が読む
- compare は 2 つの版のカードを 1 つの canvas に描くので、集合は両側で 1 つにする。片側ずつキーを取ると、
  消えた domain と、別のサービスに移した同じ id の domain が 1 枚になる（#4346）
- 同じ要素を 1 つの canvas に 2 枚描くとき（呼ぶ側と呼ばれる側の両方に出る別システムのサービス）は、どちら側の
  カードかもキーの次元になる。パスだけのキーだと、後に置いた 1 枚が先の 1 枚を置き換え、空の枠が残る（#4347）
- 線に元の綴り（`X.y.z`）を持たせてスタイルを引かせると、2 本が同じ綴りになって色が混ざる。引く側にも
  injective なほうのキーを渡す

## 関連テスト

- `packages/core/src/renderer/anchor-non-ascii.test.ts` — "non-ASCII ids of one length (#4138)" / "every shipped example › emits each anchor once"
- `packages/core/src/renderer/anchor-ids.test.ts` — "anchorIdIndex"
- `packages/core/src/renderer/svg-renderer.test.ts` — "keeps the sync edge solid when a parallel async edge exists between the same pair"
- `packages/core/src/renderer/scoped-boundary-render.test.ts` — "collapses a same-named boundary independently per scope"
- `packages/core/src/parser/node-path.test.ts` — "nodePathRefId (#2714) › tells apart the paths a plain join collapses"
- `packages/core/src/view/deploy-view-extract.test.ts` — "a dotted id cannot claim a qualified container's id (#2714)"
- `packages/core/src/view/deploy-view-extract.test.ts` — "same-named service and infra in two systems (#2817)"
- `packages/core/src/parser/node-reference-paths.test.ts` — "path-keyed indices are injective (#2819)"
- `packages/core/src/compile/injective-identity-keys.test.ts` — "a node whose id carries a dot keeps its frame (#2819)" / "an edge whose endpoint carries `->` keeps its own diff state (#2819)"
- `packages/core/src/diff/view-diff.test.ts` — "edgeKey (#2819)"
- `packages/core/src/diff/org-view-diff.test.ts` — "ownsEdgeKey (#2819)"
- `packages/core/src/compile/injective-identity-keys.test.ts` — "separator-joined keys left after #2819 (#3111)" / "ghosts of another system keep one card per service (#3490)"
- `packages/core/src/compile/service-view-shared-id.test.ts` — "a user with the id of a domain of the service (#4345)" / "a domain with the id of its service (#4345)"
- `packages/core/src/compile/compare-shared-id.test.ts` — "a removed domain with the id of a domain of another service (#4346)" / "a user with the id of a card of the other side (#4346)"
- `packages/core/src/compile/service-on-both-sides.test.ts` — "a service that calls the viewed service and is called by it (#4347)"
- `packages/core/src/view/view-extract.test.ts` — "two foreign entities whose short names are equal (#3490)"
- `packages/core/src/view/edge-key.test.ts` — "edgeKindKey (#3111)"
- `packages/core/src/compile/edge-own-style.test.ts` — "two lines of one kind between the same two ids"
- `packages/core/src/renderer/static-bundle-same-id.test.ts` — "one level per anchor id (#2933) › draws the later system's subtree from its own nodes"
- `packages/core/src/renderer/facet-overview.test.ts` — "buildFacetOverview › keeps two same-named nodes in different scopes apart (TPL-1352)" / "keeps two same-arrow edges in different scopes apart (TPL-1352)"
- `packages/core/src/resolver/style-resolver.test.ts` — "edgeStyleKey (#3481)" / "keeps kind-less keys apart from kind keys when an endpoint contains # (#3702)"
- `packages/core/src/view/edge-key.test.ts` — "edgeKindKey (#3111) › never gives a kind-less key the form of a kind key (#3702)"
- `packages/core/src/index.test.ts` — "compile — edge#<canonical id> written the way the app writes it › gives endpoints containing -> their own id and a rule that names one of them" / "turns only $name up when endpoints contain ->" / "turns only $name $direction when endpoints contain ->" / "colors only $id when an endpoint ends in #sync ($order)" / "turns only $id up when an endpoint ends in #sync ($order)"
- `packages/core/src/exporter/drawio/build-drawio-project.test.ts` — "gives every page, and every card of a page, its own id (#3884)" / "keeps the cells of %s apart"
- `packages/core/src/renderer/mutual-pair.test.ts` — "pairs two edges each way between the same two cards of two systems (#4139)"
- `packages/core/src/exporter/drawio/build-drawio-project.test.ts` — "joins an edge between two systems to the cards of each (#4139)"
- `packages/core/src/diff/deploy-unit-card-diff.test.ts` — "the deploy compare view gives each card of a unit its own state (#4355)"
- `packages/core/src/diff/deploy-container-pairing.test.ts` — "the deploy compare view pairs containers by the node they realize (#4370)"
- `packages/core/src/renderer/facet-overlay.test.ts` — "reads an edge between two systems through its own cards, not a same-named one (#4139)"
- `packages/core/src/view/team-dependency-same-id.test.ts` — "team dependencies between a system and a top-level node of its id (#4441)"

## 派生元 spec

- `docs/spec/syntax.md` §「Grouping the system view (`boundary`)」/「Scoped declaration」（membership index と identity の規定、#2036）
