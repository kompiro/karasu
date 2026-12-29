---
id: ADR-3059
title: focus canvas では、子を持つカードごとにボタンを付け、そこから下の階層へ降りる
status: accepted
date: 2026-12-29
topic: navigation
authors: [kompiro]
related_to:
  - ADR-3022
  - ADR-4060
  - ADR-2935
scope:
  packages: [app, i18n]
assumptions:
  - "symbol: packages/app/src/components/focus-canvas/drill-button.ts :: drillButton"
  - "symbol: packages/app/src/components/focus-canvas/drill-button.ts :: readDrill"
  - "grep: packages/core/src/renderer/container-frame.ts :: \"stroke-dasharray\": \"5 3\""
  - "file: packages/e2e/tests/at-3059-focus-canvas-drill-down.spec.ts"
---

# ADR-3059: focus canvas では、子を持つカードごとにボタンを付け、そこから下の階層へ降りる

- **日付**: 2026-12-29
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3059](https://github.com/kompiro/karasu/issues/3059)。Design PR [#4438](https://github.com/kompiro/karasu/pull/4438)（案は kompiro が選んだ）、実装 PR [#4445](https://github.com/kompiro/karasu/pull/4445)
  - [ADR-3022](3022-edge-label-disclosure.md)（focus canvas。**accepted のまま、「残した問い」の「focus canvas の中からの drill-down」に本 ADR が答える**）
  - [ADR-4060](4060-pan-selects-nothing-and-focus-label-width.md)（ドラッグで動かす面と文字の選択）、[ADR-2935](2935-node-path-handovers.md)（カードが持つ node のパス）
  - [#4366](https://github.com/kompiro/karasu/issues/4366)（メインの canvas の ghost のクリックは、その node の階層へ移る）
  - 関連 TPL: [TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)、[TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)、[TPL-4087](../test-perspectives/TPL-4087-text-width-estimate-checked-against-drawn-width.md)
  - AT: [edge-label-focus-canvas.md](../acceptance/edge-label-focus-canvas.md) の AC-7

## 背景

focus canvas は、1 つの node とその接続先、または 1 組の node だけを、ラベル全文で描く 2 枚目の canvas である。中のカードのクリックは、その node を中心にした canvas へ移る操作に使っている。そのため、中で見つけた node の下の階層を見るには、canvas を閉じ、メインの canvas で同じカードを探し直す必要があった。カードを探さずに済ませるために開く面なのに、降りるときだけその手間が戻っていた。

## 決定

**子を持つカードの下端に「↓ 下の階層へ」（英語は「↓ Drill down」）のボタンを付ける。カードのクリックは、その node へ移る操作のまま変えない。**

1. **出す条件**: 子を持ち（`data-has-children="true"`）、自分の `data-node-path` を持つカードに出す。compare で削除されたカードにも出す。ghost と、降りる階層の無いペイン（entity ビューなど）のカードには出さない。
2. **見た目**: 高さ 20px の角丸のボタンを、カードの下端の中央に、下端をまたいで置く。境界のタブ（`◇ <境界>`）を持つカードでは、タブの下に置き、その高さを行と canvas に足す。文字は常に表示し、ボタンの全面が押せる。
3. **押したとき**: focus canvas を閉じ、メインの canvas でそのカードを押したときと同じ階層を開く。ハイライト・詳細パネル・履歴の扱いも同じにする。ブラウザの「戻る」で元の階層に戻っても、focus canvas は開き直さない。
4. **キーボード**: カードの次に Tab で止まり、Enter / Space で押せる。中心のカードでは、ボタンにだけ止まる。閉じた後の focus は、ほかの閉じ方と同じく開く前の場所へ戻す。読み上げの名前は「↓ 下の階層へ: node の名前」とする。
5. **描き方**: ボタンはカードの複製の中ではなく隣に、`data-focus-drill` を持つ要素として描く。複製に `data-*` 属性は戻さない（ADR-3022 の決定 8）。降りる先は `data-node-path` だけから読む。`FocusCard.path` は ghost が指す node のパスも持つので使わない。
6. **境界のタブの見分け方**: SVG に目印が無いので、破線（`5 3`）の `rect` の直後に `◇` で始まる `text` が続く形で見分ける。`@planned` のバッジも `◇` を持つので、文字だけでは決めない。

実装の途中で、Design Doc に無かった次の規則も加えた。

7. **focus canvas の上のクリックは、前の操作の残りで無視しない。** 文字の外を押したら、残っていた文字の選択を外す。描画の外で離したドラッグの後も、次のクリックは 1 回で効く。どちらも前からあった動きである。残った選択はボタンを含むすべてのクリックを、描画の外で離したドラッグは次に文字を押したクリックを、無視させていた。

## 理由

- **降りたい相手は、中心の node に限らない。** focus canvas は接続先をたどるための面で、カードごとのボタンなら、中心でも接続先でも、1 組の node の canvas でも 1 回で降りられる
- **どのカードに下の階層があるかが、押す前に分かる。** これまでの focus canvas にはその手掛かりが無かった
- **ボタンは button の中に置けない。** 押すと移動するカードはそれ自体が button なので、隣に描く
- **hover のときだけ出す操作は touch で届かない。** そのため常に表示する

## 却下した案

- **見出しのバーにボタンを 1 つ置く。** 図には何も足さないが、接続先へ降りるには先に中心を移すので 2 回かかる。1 組の node の canvas では対象が 2 つあって出せず、どのカードに下の階層があるかも分からない
- **中心のカードのクリックだけを drill-down にする。** 同じ見た目のカードが位置によって違う動きをし、接続先を押した直後にもう一度押すと意図せず降りる

## 影響

- 接続先の多い node では、ボタンと Tab で止まる場所がその数だけ増える。密な fixture の domain に子を足すと、`Identity` の canvas で 14 枚のうち 13 枚に付いた
- 境界のタブの描き方（破線の模様か `◇`）を core で変えるときは、`drill-button.ts` の見分け方も直す。core が描いた SVG を使う単体テスト（`build.test.ts`）が落ちて知らせる
- ghost のカードからの移動は、focus canvas の中では決めていない。メインの canvas のクリックは #4366 で移るようになった
