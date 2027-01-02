---
id: ADR-4096
title: system が 2 つ以上ある図でも、どの system の service もその場で展開する
status: accepted
date: 2026-12-30
topic: renderer
refines:
  - ADR-1815
  - ADR-1955
  - ADR-2756
related_to:
  - ADR-1884
  - ADR-2521
  - ADR-681
  - ADR-4493
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/view/expanded-services.ts :: expandInFrame"
  - "symbol: packages/core/src/view/view-slice.ts :: frameCardsOf"
  - "symbol: packages/core/src/renderer/expansion-band.ts :: seatExpandedFrames"
---

# ADR-4096: system が 2 つ以上ある図でも、どの system の service もその場で展開する

- **日付**: 2026-12-30
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4096](https://github.com/kompiro/karasu/issues/4096)
  - [ADR-1815](1815-expand-container-in-place.md): その場の展開。方針 4 の「multi-system root では（⊕ / ⊖ を）出さない」を、この ADR が改める。ADR-1815 は accepted のままで、ほかの方針は変わらない
  - [ADR-1955](1955-expand-all-services-in-place.md): 「Expand all」。対象を system が 1 つの図に限っていた。この ADR で、すべての system の service を開くようになる
  - [ADR-2756](2756-root-view-system-edge-ownership.md): 各 system の枠が、自分の線を導出する。「既知の限界」の「in-place 展開は primary 限定のまま」を、この ADR が解く
  - [ADR-1884](1884-group-by-team-multi-system-root-per-system-frames.md): Group by を system の枠ごとに適用する。畳む操作は team の id で決まり、同じ team の枠がすべて一緒に畳まれる
  - AT [4096](../acceptance/4096-expand-in-every-system-frame.md)

## 背景

複数の system がある図には、展開の操作（⊕ / ⊖）が無かった。それでも抽出は、展開を頼まれれば先頭の system の service を
展開していた。その図のレイアウトは展開の枠を描かないので、service のカードも枠も無く、service に届く線は端を失って
消え、閉じるボタンも無かった。

操作が無いので app からは届かないと見ていたが、届く道があった。app は、文面を編集しているあいだ、展開した service を
覚えている。service を展開したまま 2 つ目の system か top-level のノードを書き足すと、この図になる。比較の両側で
system が違うとき（system の名前を変えたときなど）も同じである。

## 決定

**最上位のシステム図では、system の枠がいくつあっても、それぞれの枠が自分の service を展開する。system が 1 つの図と
同じに、枠・線・⊖ を描き、閉じた service には ⊕ を出す。**

- top-level のノードを入れる「Unassigned」の枠も同じである
- 展開は、これまでどおり service の id で覚える。2 つの system に同じ id の service があれば、一緒に開き、一緒に閉じる
- 別の system からの線は、展開した service の枠で終わる。相手が service の中の domain（`Shop.Order.Cart`）でも同じである。
  system が 1 つの図でも、service の中を指す線は枠で終わる
- 比較では、両側のカードを system の枠ごとに合わせる。片側にしか無い domain も、その service の枠の中に描く
- Group by のあいだと、図の中に入った先では、これまでどおり展開しない。そこには ⊕ も出さない

## 理由

- 開いた service が、system を書き足しただけで閉じない。閉じて描く案では、書きかけの文面のたびに図が大きく変わる
- system が 1 つの図でできることが、2 つになるとできなくなる理由が、利用者から見て無い。ADR-1815 が外したのは、最初の
  段階の範囲を絞るためだった
- 展開の処理は、枠ごとに同じ関数を通る（`expandInFrame`、`expansion-band.ts`）。先頭の system だけを別に扱う分岐が
  なくなり、2 つの経路が片方だけ直る余地が減る（TPL-219）

## 却下した案

- **枠が 2 つ以上あるときは、どの service も閉じたカードで描く**: 変更は小さく、線も消えない。ただし開いた service が、
  system を足しただけで閉じる。kompiro が PR #4467 で退けた
- **展開を service のパス（`Shop.Order`）で覚える**: 同じ id の service を 1 つずつ開ける。一方で、system の名前を変えたり、
  top-level の service を system に入れたりすると、開いた service が閉じる。比較の両側で system の名前が違うときも、片側だけが
  開く。Group by の枠も、同じ team なら一緒に畳まれる（ADR-1884）。同じ id の service を 2 つの system に置くモデルは少なく、
  警告（`node-id-multiple-locations`）も出る
- **app が、system が増えたときに展開の記録を消す**: 比較の図と、`compile` を直接呼ぶ利用者には効かない

## 既知の限界

- 2 つの system に、同じ 2 つの id を結ぶ同じ種類の線があると、線のスタイルと `direction` は 1 つを共有する。スタイルの
  キーに system が入っていないためで、閉じた service どうしの線では前からそうだった。展開した service の domain どうしの
  線にも、同じことが起きる
