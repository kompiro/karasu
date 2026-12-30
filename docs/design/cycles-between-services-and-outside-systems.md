# domain の呼び出しからできる service の循環と、system の外の循環を報告する

- **日付**: 2026-12-30
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4417](https://github.com/kompiro/karasu/issues/4417)、[#4446](https://github.com/kompiro/karasu/issues/4446)
  - 関連 ADR: [ADR-4404](../adr/4404-cycles-written-inside-nodes.md)（循環を探す範囲と、赤く描く範囲。本 Design Doc が範囲を広げる）、[ADR-4389](../adr/4389-cyclic-edges-by-component.md)（循環の見つけ方と警告の件数）、[ADR-2791](../adr/2791-cyclic-flag-at-model-construction.md)（循環はモデルを作るときに求める）、[ADR-3027](../adr/3027-mutual-edge-pair-merge.md)、[ADR-4385](../adr/4385-cyclic-edges-routed-like-others.md)、[ADR-4357](../adr/4357-top-level-node-path-form.md)、[ADR-445](../adr/445-domain-to-domain-edges-implicit-tag.md)・[ADR-510](../adr/510-implicit-edge-sync-async-distinction.md)（束ねた線の琥珀色）
  - 関連 TPL: [TPL-510](../test-perspectives/TPL-510-derivation-tag-semantics.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)、[TPL-1160](../test-perspectives/TPL-1160-top-level-orphans.md)、[TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)、[TPL-2791](../test-perspectives/TPL-2791-read-passes-do-not-write-the-model.md)、[TPL-4389](../test-perspectives/TPL-4389-graph-walk-result-does-not-depend-on-line-order.md)
  - コード: `packages/core/src/parser/cyclic-dependencies.ts`、`packages/core/src/view/derived-edges.ts`、`packages/core/src/builtins/default-style.ts`、`packages/i18n/src/diagnostics/edges.ts`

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
| #4417 の規則で新しく警告が出る | 1（警告 1 件、赤くなる線 2 本） |
| #4446 の規則で新しく警告が出る（`system` の外に node があるのは 102 個。その中の domain の循環も数えた） | 0 |
| `examples/` で新しく警告が出る | 0 |

新しく警告が出る 1 個は、実在の repo から起こした sghtmltopdf のモデルである。コマンドラインの domain がサーバーの domain を起動し、サーバーの domain がコマンドラインの domain を使って変換する。domain どうしも本当に呼び合っているのに、karasu はいま何も言わない。

## 制約・前提

- ADR-2791 は、図の線から循環を求める案を却下している。図の線は規則の対象の edge とは別物で、警告と描画が食い違うからである。**循環はモデルの edge から、モデルを作るときに求める**
- 見つけ方と件数は ADR-4389 のまま（両端が互いにたどり着ける sync の edge をすべて循環に入れ、かたまりごとに警告 1 件。自分自身への edge は、1 本ごとに別の警告 1 件）
- 1 つの service の中の domain の循環は、警告だけで赤くしない（ADR-4404）。変えない

## 検討した選択肢: domain の呼び出しからできる循環

### 案 1: 報告しない

- 利点: 何も変えずに済む
- 欠点: `docs/concepts.md` が警告の理由に挙げる起動の順序と呼び出しの連鎖は、service の間で起きる。上のモデルでも `Cart` と `Payment` は互いを必要とする。karasu は domain の間に edge を書くことを勧めているのに、勧めたとおりに書くと循環を見落とす

### 案 2: domain どうしが循環しているときだけ報告する

`Basket -> Billing -> Basket` のように、service をまたいで domain が呼び合うものだけを数える。

- 利点: 呼び出しが本当に一周するものだけが出る
- 欠点: 上のモデルは対象にならず、図の両向きの線は説明されないまま残る。service の間に直接書いた循環も一周するとは限らないのに報告しているので、規則がそろわない

### 案 3: service の間の依存として数え、警告と赤い線の両方を出す（採用）

domain の edge を、それを持つ service から行き先の service への依存として数える。

- 利点: 直接書いた循環と同じ扱いになる。案 2 の循環もすべて含まれる
- 欠点: 示す経路の `Cart → Payment` という edge は `.krs` のどこにも無い。警告に、元の domain の edge を添える必要がある

### 案 4: 案 3 と同じに数えるが、警告だけにする

- 利点: 琥珀色の線が変わらず、描画を変えずに済む
- 欠点: 同じ図の中で、直接書いた循環だけが赤くなる。domain の図で赤を避けた理由（線の多い図では、ほとんどの線が赤くなる）は、線の少ない system の図には当てはまらない

## 検討した選択肢: system の外の循環

- **案 A: 報告しない。** `system` に入れるまでは書きかけとみなす。いまのまま済むが、囲むだけで警告が現れることになり、図に見えている循環を黙って見過ごす。`system` を書かない小さなモデルでは、最後まで知らされない
- **案 B: 警告だけ出す。** 図は変わらないが、同じ形の図が枠によって赤くなったりならなかったりする
- **案 C: `system` の中と同じに扱う（採用）。** 「Unassigned」の枠を 1 つの system とみなす。規則に例外が増えない

## 現時点の方針

**案 3 と案 C を採用する。** 1 つの規則にまとめると次のようになる。

> system の図の 1 つの枠（`system` か「Unassigned」）に並ぶ node の間の循環は、edge をどの書き方で書いても、警告を出して赤く描く。それより下の循環は、これまでどおり警告だけを出す。

### 何を依存として数えるか

枠に並ぶ node の間の依存として、次の sync の edge を数える。

1. 並ぶ node どうしの edge（いまと同じ）
2. service の中の domain から、同じ枠の別の service の domain への edge。持ち主の service から行き先の service への依存として数える
3. `system` に並ぶ node から、同じ `system` の別の node の中を指す edge（`-> Shop.Payment.Billing` など。起点の種類と行き先の深さは問わない）。行き先を中に持つ、並ぶ node への依存として数える。「Unassigned」では、この書き方は行き先が決まらず線も出ないので、数えない

**2 は、同じ向きに service から service への edge（1 の edge）が書かれていれば数えない。** 図もそのときは束ねた線を描かず、書かれた線だけを描くからである。書かれた線が async（`Cart --> Payment`）なら、中の domain の edge が sync でも循環にならない。service の間は疎結合だと作者が書いたものとして扱う。手元のモデルに、この規則で結果が変わるものは無かった。

次の線は数えない。呼び出しを書いた edge ではないからである。

- resource から導いた、service からデータストアへの線
- `delivers` から導いた、service から client への線（client が service を呼ぶふつうの形が、すべて循環になってしまう）

### 警告

経路は service の名前で示し、`.krs` に直接書かれていない区間には、その区間を作った edge のうち最初に書かれたものを添える。

> 循環依存を検出しました: Cart → Payment → Cart（Cart.Basket → Payment.Billing、Payment.Refund → Cart.Coupon による）

- `check --format json` には `params.via`（添えた edge の両端の path の一覧）を足す。すべて直接書かれた循環では空で、文も変わらない
- 位置は、いまと同じく経路を閉じる edge の行にする。domain の edge が閉じるなら、その行になる
- 警告の種類（KRS014）、重大度、終了コードは変えない

### 赤い線

- 循環に入る束ねた線には、`[implicit]` に加えて `[cyclic]` が付き、赤い太線になる。内訳のパネルはそのまま使える
- **いまの既定のスタイルでは、両方が付くと `[implicit]` の琥珀色が勝つ。** 明暗どちらのシートでも、`edge[cyclic]` を `edge[implicit]` より後に置く
- 往復の束ねた線は、いまは両端に矢印のある 1 本だが、循環に入るので赤い 2 本になる（ADR-3027、ADR-4385 のとおり）
- 元の domain の edge には印を付けない。service をその場で開いて、線の端が domain のカードに移ると、その線は赤くなくなる。開いた後の図に見えるのは domain の間の線で、それだけでは循環していないことがあるからである。両端とも閉じた service の線は赤いまま。警告は開いても残る。同じ edge が図によって違う見た目になるので、ADR-4404 の「同じ edge はどの図でも同じ見た目になる」は、束ねた線では成り立たない
- 利用者のシートに `edge[implicit]` の色があれば、その色が勝ち、循環に入る束ねた線も赤くならない。直すには、そのシートに `edge[implicit][cyclic]` の色を足す。仕様のカスタマイズの例にもこれを足す（TPL-510）
- 差分のビューでは、これまでどおり赤くしない。deploy の図は束ねた線を描かないが、書かれた service の edge は描く。逆向きが domain の呼び出しだけの循環でも、書かれた edge は deploy の図でも赤くなる
- 「Unassigned」の循環も、system の図と deploy の図の両方で赤くする。いまの deploy の図は、`system` の外の edge のスタイルを解決していないので、印を付けるだけでは赤くならない

### 実装の指針

実装は 2 本の PR に分ける。#4446 が先で、#4417 がその規則を両方の枠に当てる。どちらも単独で出荷できる。

1. **#4446**: `findCyclicDependencies` が、`file.systems` に加えて、`synthesizeUnassignedSystem` が枠に入れる node を空の path の下に並ぶものとして探し、その下の階層も歩く。対象の一覧は書き写さず、この関数から取る（TPL-1160）。`markCyclicEdges` が印を消して付け直す範囲も同じだけ広げる（TPL-2791）。system と同じ id の node を外に書いたモデルをテストに入れる（ADR-4357）。deploy の図のスタイルを解決する 3 か所（`packages/core/src/compile/compile.ts`、`packages/core/src/compile/compile-diff.ts`、書き出しの `packages/core/src/renderer/drill-down-svg.ts`）で、`resolveStyles` に渡す system の一覧に「Unassigned」の枠を足す（TPL-219）
2. **#4417**: 「この edge は、枠のどの node からどの node への依存か」と「書かれた edge があるので束ねない」の判定を 1 つの関数にし、循環の検出と `deriveImplicitServiceEdges` の両方が使う。2 か所に書くと、ADR-2791 が心配した警告と描画の食い違いが起きる
3. 数え方 2 の edge には、`cyclic` とは別の印を付ける。`deriveImplicitServiceEdges` が、両端とも service のカードになる線を作るときだけ、それを `cyclic` に変える。数え方 3 の edge は枠に並ぶ node から出るので、`cyclic` を直接付ける
4. テスト:
   - 2 つのモデルが、警告 1 件と赤い線 2 本になる。直接書いた edge と混ぜた循環、domain どうしが呼び合う循環でも同じ
   - 行の順を変えても、印と件数が変わらない（TPL-4389）。ファイルを分けて import しても同じ結果になる（TPL-2221）
   - 別の service の usecase を直接指す edge と、`client` や `queue` から service の domain を指す edge が作る循環も報告される
   - 書かれた edge と domain の呼び出しが混ざった循環と、「Unassigned」の循環が、deploy の図でも、全部の図をまとめた書き出しの中の deploy の図でも赤くなる
   - ランダムなモデルで、system の図の赤い線と、枠に並ぶ node の間の循環の警告が挙げる node の集まりが一致する（service の中の domain の循環など、警告だけのものは比べない）
   - async の service の edge がある、service を開いた、`delivers` と client の呼び出しがある、の 3 つで赤くならない
5. 文書: `docs/concepts.md`、`docs/spec/diagnostics.md`、`docs/spec/tags-annotations.md`、`docs/spec/glossary.md`、`docs/spec/syntax.md`（束ねた線は琥珀色という記述）、`docs/guide/01-service-team-design.md`、`docs/guide/02-onboarding.md` の日英。AT-0045 に項目を足す
6. 実装後に ADR へ昇格する。ADR-4404 のうち、赤く描くのを「system の直接の子の間」に限ること、「同じ edge はどの図でも同じ見た目になる」こと、「次の循環は探さない」のうち 2 項目を置き換えると書く

### 影響範囲

- domain の呼び出しだけで循環している service の図で、琥珀色の線が赤くなる。往復が 2 本に分かれるので、線の経路とカードの位置が動くことがある。draw.io の書き出しでも赤くなる
- service の間に直接書いた edge も、逆向きが domain の呼び出しだけなら、system の図と deploy の図で新しく赤くなる
- `system` の外の edge に、deploy の図でもスタイルが当たるようになる。循環していない edge も変わり、async の線は実線から破線になる
- `system` を書かないモデルと、import される側のファイルを単独で開いたときに、警告が出ることがある
- 警告は `karasu check` などの終了コードを変えない

## 決めないこと

- **複数の `system` にまたがる循環**（ADR-287 の残課題のまま）。`system` の中の node と外の node の間も同じ
- **domain の循環を図の上で見せる方法**（ADR-4404 のまま、警告だけ）
