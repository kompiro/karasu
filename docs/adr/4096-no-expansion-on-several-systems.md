---
id: ADR-4096
title: system が 2 つ以上ある図では service をその場で展開しない
status: accepted
date: 2026-12-30
topic: renderer
related_to:
  - ADR-1815
  - ADR-2756
  - ADR-1955
  - ADR-681
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/view/expanded-services.ts :: expansionOnRoot"
  - "symbol: packages/core/src/view/compare-slices.ts :: expansionOnRoot"
---

# ADR-4096: system が 2 つ以上ある図では service をその場で展開しない

- **日付**: 2026-12-30
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4096](https://github.com/kompiro/karasu/issues/4096)
  - [ADR-1815](1815-expand-container-in-place.md): その場の展開。複数 system の図には展開の操作（⊕ / ⊖）を出さないと決めた
  - [ADR-2756](2756-root-view-system-edge-ownership.md): 「既知の限界」の「in-place 展開は primary 限定のまま」を、この ADR が改める。複数 system の図では、先頭の system も展開しない。ほかの決定は ADR-2756 のまま
  - AT [4096](../acceptance/4096-second-system-folds-expansion.md)

## 背景

複数の system がある図には展開の操作が無い。それでも抽出は、展開を頼まれれば先頭の system の service を展開していた。
その図のレイアウトは展開の枠を描かないので、service のカードも枠も無く、service に届く線は端を失って消え、閉じる
ボタンも無かった。

操作が無いので app からは届かないと見ていたが、届く道があった。app は、文面を編集しているあいだ、展開した service を
覚えている。service を展開したまま 2 つ目の system か top-level のノードを書き足すと、この図になる。比較の両側で
system が違うとき（system の名前を変えたときなど）も同じである。

## 決定

**最上位のシステム図に system の枠が 2 つ以上あるときは、どの service も展開せず、閉じたカードで描く。**

- 枠の数は、描く図で数える。比較では両側の system を合わせて数え、両側とも展開しない。top-level のノードを入れる
  「Unassigned」の枠も 1 つに数える
- 「Unassigned」の枠だけの図（`system` の無いモデル）は、これまでどおり展開する
- app は展開した service を忘れない。枠が 1 つに戻れば、再び展開して描く。そのあいだ「Collapse all」と、開きすぎの
  警告は、図に実際に描いた展開だけを数える

## 理由

- 複数 system の図には、ADR-1815 のとおり展開の操作が無い。展開して描くと、閉じられない枠か、閉じたら開き直せない枠になる
- 判断が抽出の入口 1 か所に収まり、レイアウトに「先頭の system だけ別に扱う」分岐を残さなくてよい
- system を書き足す途中の一時的な状態で、利用者が開いた service を失わせない

## 却下した案

- **複数 system の図でも、system が 1 つのときと同じに枠と線を描く**: 枠の帯、枠で終わる線の経路、閉じるボタンを、
  複数 system のレイアウトにも持たせることになる。どの system で展開できるか、⊕ を出すかも決め直すことになり、これは
  ADR-1815 の範囲を広げる新しい機能である。要望が出たら、そのときに検討する
- **system が増えたときに、app が展開の記録を消す**: 比較の図と、`compile` を直接呼ぶ利用者には効かない。書きかけの
  文面で、開いていた service もすべて閉じてしまう
