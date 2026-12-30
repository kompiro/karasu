# domain の呼び出しからできる service の循環と、system の外の循環を報告する

- **日付**: 2026-12-30
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4417](https://github.com/kompiro/karasu/issues/4417)、[#4446](https://github.com/kompiro/karasu/issues/4446)
  - 関連 ADR: [ADR-4404](../adr/4404-cycles-written-inside-nodes.md)（循環を探す範囲と、赤く描く範囲。本 Design Doc が範囲を広げる）、[ADR-4389](../adr/4389-cyclic-edges-by-component.md)（循環の見つけ方と警告の件数）、[ADR-2791](../adr/2791-cyclic-flag-at-model-construction.md)（循環はモデルを作るときに求める）、[ADR-3027](../adr/3027-mutual-edge-pair-merge.md)、[ADR-4385](../adr/4385-cyclic-edges-routed-like-others.md)、[ADR-4357](../adr/4357-top-level-node-path-form.md)、[ADR-445](../adr/445-domain-to-domain-edges-implicit-tag.md)・[ADR-510](../adr/510-implicit-edge-sync-async-distinction.md)（束ねた線の琥珀色。変えない）
  - 関連 TPL: [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)、[TPL-1160](../test-perspectives/TPL-1160-top-level-orphans.md)、[TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)、[TPL-2791](../test-perspectives/TPL-2791-read-passes-do-not-write-the-model.md)、[TPL-4389](../test-perspectives/TPL-4389-graph-walk-result-does-not-depend-on-line-order.md)
  - コード: `packages/core/src/parser/cyclic-dependencies.ts`、`packages/core/src/view/derived-edges.ts`、`packages/i18n/src/diagnostics/edges.ts`

## 背景・課題

2 つの service が呼び合う図が描かれているのに、循環だと知らせない場合が 2 つ残っている。

**1. domain の呼び出しだけからできる循環（#4417）**

```krs
system Shop {
  service Cart {
    domain Basket { -> Billing }
    domain Coupon {}
  }
  service Payment {
    domain Billing {}
    domain Refund { -> Coupon }
  }
}
```

`Shop` の図には、`Cart` と `Payment` の間に両向きの線が出る。domain の間の edge を service の間の線に束ねて描いたものである。線は赤くならず、警告も出ない。

**2. どの `system` にも入らない node の循環（#4446）**

```krs
service Cart {
  -> Payment "charge"
}
service Payment {
  -> Cart "confirm"
}
```

「Unassigned」の枠に両向きの線が出るが、こちらも赤くならず、警告も出ない。`system Shop { … }` で囲めば、どちらも出る。

## 現状

| `Cart` と `Payment` の間の書き方 | 図の線 | 循環の扱い |
| --- | --- | --- |
| service から service へ（中に書いても外に並べても） | 出る | 赤い線と警告（ADR-4404） |
| domain から、別の service の domain へ | 束ねた線が出る（`[implicit]`、琥珀色） | 無し |
| service から、別の service の中の node へ（`-> Shop.Payment.Billing`） | 出る | 無し |
| どれかを組み合わせたもの | 出る | 無し |
| 上のどれかを、`system` の外に書いたもの | 出る（別の service の中を直接指す書き方だけは、線が出ず KRS002 の警告になる） | 無し |

### 警告が増えるモデル

手元の `.krs` 267 個（中身の同じものは 1 つに数えた。`examples/` の全部、テストの fixture、実在の repo から起こしたモデルとその断片）を、import を解決してから調べた。

| 調べたもの | 個数 |
| --- | --- |
| いま循環の警告が出る | 13 |
| #4417 の規則で新しく警告が出る | 1（警告 1 件。図は変わらない） |
| #4446 の規則で新しく警告が出る（`system` の外に node があるのは 102 個。その中の domain の循環も数えた） | 0 |
| `examples/` で新しく警告が出る | 0 |

新しく警告が出る 1 個は、実在の repo から起こした sghtmltopdf のモデルである。コマンドラインの domain がサーバーの domain を起動し、サーバーの domain がコマンドラインの domain を使って変換する。domain どうしも本当に呼び合っているのに、karasu はいま何も言わない。

## 制約・前提

- ADR-2791 は、図の線から循環を求める案を却下している。図の線は規則の対象の edge とは別物で、警告と描画が食い違うからである。**循環はモデルの edge から、モデルを作るときに求める**
- 循環の見つけ方と、警告の数え方は ADR-4389 のまま（両端が互いにたどり着ける sync の edge をすべて循環に入れ、かたまりごとに警告 1 件。自分自身への edge は、1 本ごとに別の警告 1 件）。ただし、枠に並ぶ node の間では、警告のかたまりと赤い線のかたまりが 1 つずつ対応しなくなる（「赤い線」の節）
- 1 つの service の中の domain の循環は、警告だけで赤くしない（ADR-4404）。変えない

## 検討した選択肢: domain の呼び出しからできる循環

### 案 1: 報告しない

- 利点: 何も変えずに済む
- 欠点: `docs/concepts.md` が警告の理由に挙げる起動の順序と呼び出しの連鎖は、service の間で起きる。上のモデルでも `Cart` と `Payment` は互いを必要とする。karasu は domain の間に edge を書くことを勧めているのに、勧めたとおりに書くと循環を見落とす

### 案 2: domain どうしが循環しているときだけ報告する

`Basket -> Billing -> Basket` のように、service をまたいで domain が呼び合うものだけを数える。

- 利点: 呼び出しが本当に一周するものだけが出る
- 欠点: 上のモデルは対象にならず、図の両向きの線は説明されないまま残る。service の間に直接書いた循環も一周するとは限らないのに報告しているので、規則がそろわない

### 案 3: service の間の依存として数え、警告と赤い線の両方を出す

domain の edge を、それを持つ service から行き先の service への依存として数える。

- 利点: 直接書いた循環と同じ扱いになり、図を見るだけで循環に気づく。案 2 の循環もすべて含まれる
- 欠点: 赤くなる線は `.krs` のどこにも無く、作者が直すのは domain の edge のほうである。線が domain の edge を束ねたものだと示す琥珀色も消える。service をその場で開くと線の端が domain に移るので、開閉で赤が付いたり消えたりする

### 案 4: 案 3 と同じに数えるが、警告だけにする（採用）

- 利点: 案 3 と同じ循環をすべて知らせる。警告は元の domain の edge を名指しするので、直す場所が分かる。琥珀色は「束ねた線」、赤は「直接書いた循環」と、色の意味が 1 つずつのまま残る。描画もスタイルも変えずに済む
- 欠点: 図だけを見ても循環だと分からない。警告を読む必要がある

どちらも同じ循環を見つけるので、違いは図での見せ方だけである。案 3 と案 4 のうち、[kompiro が案 4 を選んだ](https://github.com/kompiro/karasu/pull/4461#issuecomment-8222962004)。

## 検討した選択肢: system の外の循環

- **案 A: 報告しない。** `system` に入れるまでは書きかけとみなす。いまのまま済むが、囲むだけで警告が現れることになり、図に見えている循環を黙って見過ごす。`system` を書かない小さなモデルでは、最後まで知らされない
- **案 B: 警告だけ出す。** 図は変わらないが、同じ形の図が枠によって赤くなったりならなかったりする
- **案 C: `system` の中と同じに扱う（採用）。** 「Unassigned」の枠を 1 つの system とみなす。直接書いた循環は警告と赤い線、domain の呼び出しからできる循環は警告だけになる。規則に例外が増えない

## 現時点の方針

**案 4 と案 C を採用する。** 1 つの規則にまとめると次のようになる。

> system の図の 1 つの枠（`system` か「Unassigned」）に並ぶ node の間の循環は、edge をどの書き方で書いても警告を出す。赤く描くのは、並ぶ node の間に直接書いた edge だけで一周する循環に限る。それより下の循環は、これまでどおり警告だけを出す。

### 何を依存として数えるか

警告のために、枠に並ぶ node の間の依存として、次の sync の edge を数える。赤く描く循環を探すときは 1 だけを数える。

1. 並ぶ node どうしの edge（いまと同じ）
2. service の中の domain から、同じ枠の別の service の domain への edge。持ち主の service から行き先の service への依存として数える
3. `system` に並ぶ node から、同じ `system` の別の node の中を指す edge（`-> Shop.Payment.Billing` など。起点の種類と行き先の深さは問わない）。行き先を中に持つ、並ぶ node への依存として数える。「Unassigned」では、この書き方は行き先が決まらず線も出ないので、数えない

**2 は、同じ向きに service から service への edge（1 の edge）が書かれていれば数えない。** 図もそのときは束ねた線を描かず、書かれた線だけを描くからである。書かれた線が async（`Cart --> Payment`）なら、中の domain の edge が sync でも循環にならない。service の間は疎結合だと作者が書いたものとして扱う。手元のモデルに、この規則で結果が変わるものは無かった。

次の線は数えない。呼び出しを書いた edge ではないからである。

- resource から導いた、service からデータストアへの線
- `delivers` から導いた、service から client への線（client が service を呼ぶふつうの形が、すべて循環になってしまう）

### 警告

経路は枠に並ぶ node の名前で示す。1 の edge が無い区間には、その区間を作った 2 か 3 の edge のうち、最初に書かれたものを添える。

> 循環依存を検出しました: Cart → Payment → Cart（Cart.Basket → Payment.Billing、Payment.Refund → Cart.Coupon による）

- `check --format json` には `params.via`（添えた edge の両端の path の一覧）を足す。どの区間にも 1 の edge がある循環では空で、文も変わらない
- 位置は、いまと同じく経路を閉じる edge の行にする。domain の edge が閉じるなら、その行になる
- 警告の種類（KRS014）、重大度、終了コードは変えない
- かたまりは、1〜3 をすべて合わせて作る。直接書いた循環に domain の呼び出しがつながって 1 つのかたまりになれば、警告は合わせて 1 件になる。直接書いた 2 つの循環が domain の呼び出しでつながったときは、いま 2 件の警告が 1 件に減る。どちらの循環の node も、その警告の `params.cyclePath` か `params.alsoInCycle` に入る

### 赤い線

赤くするのは、1 の edge だけで一周する循環に入る edge である。

| 循環の作り方 | 警告 | 線 |
| --- | --- | --- |
| 1 の edge だけ | 出る | 赤 |
| 2 の edge だけ | 出る | 束ねた線は琥珀色のまま |
| 片方の向きが 1 の edge、もう片方が 2 の edge | 出る | どちらも今のまま（書かれた線は灰色、束ねた線は琥珀色） |
| 3 の edge が入る | 出る | 今のまま（3 の線は灰色）。`.krs` に書いた edge だが、並ぶ node どうしを結んでいない |

- 混ざった循環で書かれた線だけを赤くすると、片道だけが赤い図になり、循環がどこを通るかは図から読めない。知らせるのは警告に任せる
- 「赤い線は、直接書いた循環」という意味は変わらない。`[cyclic]` が付くのは 1 の edge だけなので、`[implicit]` と同時には付かない。既定のスタイルも、利用者のシートの `edge[implicit]` も、今のまま効く
- service をその場で開いても、赤が付いたり消えたりはしない。束ねた線は、片方の service だけを開けば琥珀色のまま、両方を開けば、いまと同じく domain の間のふつうの線（灰色）になる
- 同じ規則を、system の図と deploy の図の両方、`system` と「Unassigned」の両方に当てる。差分のビューでは、これまでどおり赤くしない
- 「Unassigned」の直接書いた循環は、deploy の図でも赤くする。いまの deploy の図は、`system` の外の edge のスタイルを解決していないので、印を付けるだけでは赤くならない
- **制限: 2 つの枠に同じ id の node の組があると、その組の線はどちらの枠でも、後から解決した枠のスタイルになる。** 線のスタイルを、枠を区別せず両端の id の組で引いているためである。循環していない線が赤くなることも、循環している線の赤が消えることもある。いまも 2 つの `system` の間で起き、system の図では「Unassigned」の線が `system` の線の赤を消すこともある。#4446 で、system の図では、「Unassigned」の循環の赤が `system` の同じ組の線に移ることが加わる（`system` の中と外の両方に `Cart` と `Payment` を書き、外でだけ循環しているとき）。deploy の図では「Unassigned」を先に解決するので、`system` に書いた edge の線はいまと変わらない（`resource` から導いた線は、外に同じ組の edge があると、そのスタイルになる）。deploy の図に両方の枠の組を配置したときは、いまと同じく、どちらの線も既定のスタイルになる。警告は枠ごとに正しく出る。この制限は、この設計では直さない

### 実装の指針

実装は 2 本の PR に分ける。#4446 が先で、直接書いた循環を「Unassigned」の枠でも探す。#4417 は、両方の枠で警告の数え方を広げる。どちらも単独で出荷できる。

1. **#4446**: `findCyclicDependencies` が、`file.systems` に加えて、`synthesizeUnassignedSystem` が枠に入れる node を空の path の下に並ぶものとして探し、その下の階層も歩く。対象の一覧は書き写さず、この関数から取る（TPL-1160）。`markCyclicEdges` が印を消して付け直す範囲も同じだけ広げる（TPL-2791）。system と同じ id の node を外に書いたモデルをテストに入れる（ADR-4357）。deploy の図のスタイルを解決する 3 か所（`packages/core/src/compile/compile.ts`、`packages/core/src/compile/compile-diff.ts`、書き出しの `packages/core/src/renderer/drill-down-svg.ts`）で、`resolveStyles` に渡す system の一覧の先頭に「Unassigned」の枠を足す（TPL-219）。先頭に置くのは、同じ id の組が `system` にもあるときに、`system` の線のスタイルを上書きしないためである。中と外に同じ id の組があり、中でだけ循環しているモデルで、deploy の図の赤が残ることをテストに入れる
2. **#4417**: 警告を作るときだけ、枠に並ぶ node の間を 1〜3 の edge で探す。`cyclic` の印は、1 の edge だけで探した結果から付ける（いまの探し方のまま）。印を付ける処理は parse のたびに走るので、広い探し方はそこでは行わない
3. 「この domain の edge は、どの service からどの service への依存か」と「書かれた edge があるので束ねない」の判定を 1 つの関数にし、循環の検出と `deriveImplicitServiceEdges` の両方が使う。2 か所に書くと、警告が図に無い線を語ることになる。`deriveImplicitServiceEdges` が作る線は変えない
4. テスト:
   - 背景のモデルのうち、#4417 のものは警告 1 件で、線は琥珀色のまま。#4446 のものは警告 1 件と赤い線 2 本になる
   - 直接書いた edge と domain の呼び出しが混ざった循環、domain どうしが呼び合う循環、別の service の usecase を直接指す edge の循環、`client` や `queue` から service の domain を指す edge の循環は、警告が出て、どの線も赤くならない。deploy の図と、全部の図をまとめた書き出しの中の deploy の図でも赤くならない
   - domain の呼び出しからできる循環は、「Unassigned」の枠でも警告だけになる
   - 「Unassigned」の直接書いた循環は、deploy の図でも、まとめた書き出しの中の deploy の図でも赤くなる
   - 直接書いた循環に domain の呼び出しがつながったかたまりは、警告 1 件で、赤いのは直接書いた循環の線だけになる
   - 行の順を変えても、印と件数が変わらない（TPL-4389）。ファイルを分けて import しても同じ結果になる（TPL-2221）
   - 3 の edge が作る区間が `params.via` に入り、1 の edge がある区間は入らない
   - ランダムなモデルで、枠ごとに次の 2 つを比べる。node は宣言した id だけを使い、枠をまたいで同じ id を使わない。自分自身への edge と、service の中の domain の循環など、枠より下のものは別に確かめる
     - system の図の sync の線（3 の edge の線を含め、resource と `delivers` から導いた線を除く）をたどって互いに行き来できる、2 つ以上の node の集まりが、警告が挙げる node の集まりと一致する
     - `cyclic` の印の付いた線が、1 の edge だけで求めた循環と一致する。色ではなく印を見る
   - async の service の edge がある、`delivers` と client の呼び出しがある、の 2 つでは警告も出ない
5. 文書: `docs/concepts.md`、`docs/spec/diagnostics.md`、`docs/spec/tags-annotations.md`、`docs/spec/glossary.md`、`docs/guide/01-service-team-design.md`、`docs/guide/02-onboarding.md` の日英。警告が出る循環と赤くなる循環の範囲が違うことを書く。AT-0045 に項目を足す
6. 実装後に ADR へ昇格する。ADR-4404 のうち次の 3 つと、ADR-4389 のうち最後の 1 つを置き換えると書く。ADR-4404 の「同じ edge はどの図でも同じ見た目になる」は、そのまま成り立つ
   - 循環は、同じ親の子どうしを結ぶ edge だけで探すこと（警告は 2 と 3 の edge も数える）
   - 赤く描くのを「system の直接の子の間」に限ること（「Unassigned」に並ぶ node の間が加わる）
   - 「次の循環は探さない」のうち、#4417 と #4446 の 2 項目
   - ADR-4389 の「赤い線のかたまり 1 つに警告が 1 件で対応する」こと。枠に並ぶ node の間でも、赤い線の無い警告と、赤いかたまり 2 つに 1 件の警告がありうる。循環の見つけ方と、かたまりごとに警告 1 件にすることは変えない

### 影響範囲

- domain の呼び出しか、別の node の中を指す edge が入る循環のあるモデルで、新しい警告が出る。図は変わらない
- `system` の外に直接書いた循環が、system の図と deploy の図で赤くなる。まとまっていた往復は 2 本に分かれるので（ADR-3027、ADR-4385）、線の経路とカードの位置が動くことがある。draw.io の書き出しでも赤くなる
- `system` の外の edge に、deploy の図でもスタイルが当たるようになる。循環していない edge も変わり、async の線は実線から破線になる
- `system` を書かないモデルと、import される側のファイルを単独で開いたときに、警告が出ることがある
- 警告は `karasu check` などの終了コードを変えない

## 決めないこと

- **複数の `system` にまたがる循環**（ADR-287 の残課題のまま）。`system` の中の node と外の node の間も同じ
- **domain の循環を図の上で見せる方法**（ADR-4404 のまま、警告だけ）
