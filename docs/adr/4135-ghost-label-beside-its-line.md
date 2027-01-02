---
id: ADR-4135
title: ghost edge のラベルは自分の線のそばに置き、空きが無ければ枠の線、ほかの ghost の線の順に越える
status: accepted
date: 2026-12-23
topic: renderer
authors: [kompiro]
refines:
  - ADR-2360
  - ADR-3155
  - ADR-3022
related_to:
  - ADR-2048
  - ADR-968
  - ADR-1184
scope:
  packages: [core]
assumptions:
  - "symbol: packages/core/src/renderer/label-placement.ts :: ghostLines"
  - "symbol: packages/core/src/renderer/label-placement.ts :: seekGhost"
  - "grep: packages/core/src/renderer/ghost-label-placement.test.ts :: ghost labels and the other ghost lines \\(#4135\\)"
  - "grep: packages/core/src/renderer/ghost-label-placement.test.ts :: ghost labels and the borders their own line crosses \\(#4135\\)"
  - "grep: docs/spec/style.md :: The label of a ghost edge"
---

# ADR-4135: ghost edge のラベルは自分の線のそばに置き、空きが無ければ枠の線、ほかの ghost の線の順に越える

- **日付**: 2026-12-23
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4135](https://github.com/kompiro/karasu/issues/4135)（kompiro の決定: [案 B](https://github.com/kompiro/karasu/issues/4135#issuecomment-7972713690)）
  - 実装 PR: [#4244](https://github.com/kompiro/karasu/pull/4244)（kompiro の決定: [混んだページではほかの ghost の線に重ねてよい](https://github.com/kompiro/karasu/pull/4244#issuecomment-7997065419)）
  - [ADR-2360](2360-label-placement-line-obstacles.md)（ほかの edge の線を障害物にする。**accepted のまま、「ghost の線は障害物から外す」を、ghost のラベルに対してだけ改める**）
  - [ADR-3155](3155-label-placement-frame-borders.md)（ずらしたラベルを枠の線に掛けず、既定位置と同じ側に留める。**accepted のまま、ghost のラベルに例外を足す**）
  - [ADR-3022](3022-edge-label-disclosure.md)（`label-display: auto`。**accepted のまま、決定 3 の「ghost の線は引き続き障害物にしない」を、ghost のラベルに対してだけ改める**）
  - [ADR-2048](2048-edge-label-collision-avoidance.md)（ラベルの自動配置）、[ADR-968](968-orthogonal-edge-routing-skip-layer.md)（ghost edge を配線の各パスから外す）、[ADR-1184](1184-edge-label-position-offset.md)（作者が決めたラベルの位置）
  - 関連 TPL: [TPL-2048](../test-perspectives/TPL-2048-label-placement-measured-and-byte-stable.md)
  - AT: [4135-ghost-edge-labels-beside-their-line.md](../acceptance/4135-ghost-edge-labels-beside-their-line.md)
  - spec: [`docs/spec/style.md`](../spec/style.md) の `label-display`

## 背景

ある service から別の system の同じカードへラベル付きの edge が 2 本あると、service のページで、どちらのラベルがどちらの線のものか分からなかった。1 本目のラベルは両方の線に掛かり、2 本目のラベルは 2 つの system の枠を避けて、どちらの線からも離れた場所に描かれた。

原因は、これまでの決定の前提が ghost のラベルに合っていなかったことにある。

- ADR-2360 と ADR-3022 は、周辺の線として薄く描く ghost の線を障害物に数えないという ADR-2048 の決定を引き継いだ。ghost でないラベルが薄い線に押しのけられないので、そのラベルにはこれでよい。しかし ghost のラベルにとって、ほかの ghost の線は、どの線のラベルかを取り違える相手そのものである
- ADR-3155 は、ずらしたラベルが枠の線を越えないと決めた。ghost edge の線は自分の system の枠を出て相手の枠に入るので、両方の枠を避けたラベルは自分の線から離れる

## 決定

**`label-display: auto` の ghost edge のラベルは、自分の線のそばに置く。次の順に探し、自分の線のそばで、自分の線がいちばん近い位置が見つかった段で止める。**

1. **自分の線のそばの空き。** カード、ほかのラベル、ほかの edge の線に加えて、ほかの ghost edge の線にも掛からない。枠の規則（ADR-3155）も守る
2. **自分の線が横切る枠の線を越えた位置。** 越えてよいのは自分の線が横切る枠だけで、ほかの枠には ADR-3155 の規則がそのまま当たる。越えるのは、越えないときより良い位置が自分の線のそばに得られる場合に限る
3. **ほかの ghost edge の線に重なる位置。** 2 の枠の線を同時に越えてもよい

「そば」は、ラベルの箱から探索の 1 ステップ（文字の大きさ + 4 px）以内を自分の線が通ることをいう。1 で空きがあっても、別の edge の線のほうが近いか、自分の線のそばに無ければ、次の段を試す。どの段でも条件どおりの位置が得られなければ、見つけた中でいちばん良い位置に描く。その位置は、自分の線から離れていたり、別の edge の線のほうが近かったりすることがある。自分の線から離れた位置では、自分の線が横切る枠にも ADR-3155 の規則が当たる。探索の範囲に、これらの条件を満たす位置が 1 つも無いときだけ、ラベルを canvas から外す。

ghost でない edge のラベルの規則は変えない。ghost の線はそのラベルを動かさず（ADR-2360）、枠の規則（ADR-3155）もそのまま当たる。ghost のラベルを最後に置くことと、どこに置いてもカード・ほかのラベル・ghost でない edge の線・自分の線が横切らない枠の線に掛かるラベルを描かないこと（ADR-3022、ADR-3155）も変えない。作者が `label-position` / `label-offset` で位置を決めたラベルは、これまでどおり動かさず、必ず描く（ADR-1184）。ghost の線に掛かるだけでは、ラベルを canvas から外さない。

1 と 2 は、kompiro が選んだ案 B である。3 は案 B の図に無く、混んだページの実測から足し、kompiro が PR で認めた。

## 理由

- **ラベルは、どの線のものかが分かって初めて役に立つ。** 枠の線や薄い線が文字に掛かっても読めるが、線から離れたラベルは、読めても何のラベルか分からない
- **repo のモデルで数えると、取り違えも、外れるラベルも減った。** repo のすべての `.krs`、AT の fence、Issue のモデルを、ページごとに 3 つのグルーピングで描いた 9,678 ビューの ghost のラベルを数えた

  | | 変更前 | 変更後 |
  | --- | --- | --- |
  | canvas から外れる | 116 | 61 |
  | ほかの ghost の線に掛かる | 218 | 179 |
  | 自分の線より別の edge の線に近い | 80 | 47 |
  | 枠の線に掛かる | 0 | 126 |

- **ほかのラベルに影響しない。** 変更前に描いていたラベルで新しく外れたものは無く、ghost でない edge のラベルは 1 つも動かなかった

最後の行の 126 件が、案 B の代償である。文字の途中を枠の線が通る。

## 却下した案

- **ほかの ghost の線を、必ず避ける障害物にする（3 の段を置かない）。** 小さなモデルではうまくいったが、混んだページではラベルが canvas から外れるか、別の edge の線のそばへ動いた。上の 9,678 ビューでは、変更前に描いていたラベルが 114 件外れる。すべて README のデモのモデル（`scripts/readme-demo/model/`）のものである
- **枠の線を越えず、ほかの ghost の線を避けるだけにする（2 の段を置かない）。** Issue の 2 本目のラベルは、枠を避けたために線から離れていた。避けるものを増やすだけでは戻らない
- **ghost の線を、すべてのラベルの障害物にする。** 薄く描いた周辺の線が、そのページの主役である edge のラベルを押しのける。ghost でないラベルについては、ADR-2360 のとおり ghost の線を障害物に数えない

## 影響

- ラベルの配置を変えるときは、小さな例だけでなく、いちばん混んだ実モデル（`scripts/readme-demo/model/`）でも測る。ほかの ghost の線を必ず避ける案の問題は、小さなモデルでは現れず、混んだページで初めて見つかった。この観点は TPL-2048 に足した
- `label-display: always` の ghost のラベルは、これまでどおり配置のパスに入らず、既定の位置に描く
