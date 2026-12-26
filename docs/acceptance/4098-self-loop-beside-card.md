---
type: product
---

# AT: 自分自身への edge を、カードの角を回る輪で描く（#4098）

- **日付**: 2026-12-25
- **関連 Issue**: [#4098](https://github.com/kompiro/karasu/issues/4098)
- **Related TPLs**: [TPL-3494](../test-perspectives/TPL-3494-edge-never-crosses-its-own-endpoint-cards.md)、[TPL-2048](../test-perspectives/TPL-2048-label-placement-measured-and-byte-stable.md)、[TPL-1954](../test-perspectives/TPL-1954-new-route-shape-participates-in-overlap-passes.md)
- **対象ファイル**: `packages/core/src/renderer/self-loop.ts`、`packages/core/src/renderer/layout-edges.ts`（`drawLoops`）
- **関連 ADR**: [ADR-4098](../adr/4098-self-loop-around-a-corner.md)

> 両端が同じカードの edge は、カードを貫く直線になり、カードの後ろに隠れてラベルだけが残っていた。上の辺の右端から出て、角を回って右の辺に戻る輪で描く。

## 受け入れ条件

### AC-1: 線と矢印がカードの外に見える

- [x] AT-A: system の図で、輪がカードの右上の角を回り、隣のカードへの線にも隣のカードにも触れない。ラベルは輪の上に出る（下の角を回る輪では下）

  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `goes around the corner on the system view, clear of the line to the neighbour`

- [x] AT-B: database のページの table、entity の図の entity、複数システムのルート図で自分の中身を指す edge も、同じ輪になる

  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `draws a table's on the page of its database`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `draws an entity's in the entity view`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `draws a path into the source's own content on the root of several systems`

- [x] AT-C: その場で開いた service の枠でも、`->` と `-->` のどちらも同じ輪になる

  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `draws the same loop on a service expanded in place (->)`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `draws the same loop on a service expanded in place (-->)`

### AC-2: ほかのものに重ならない

- [x] AT-D: 線の多い図で、輪とそのラベルが、カード・ほかの線・ほかのラベルに重ならない

  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `keeps the loops and their labels off cards, lines and labels of a busy view`

- [x] AT-E: 右上の角に線・カード・枠の題名があれば別の角を使い、2 本目からの輪も別の角に移る

  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `goes to another one when a line leaves the card there`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `goes to the other side when a card stands too close`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `keeps off a frame's title and, where another corner allows it, its border`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `gives each loop a corner of its own, and nests only when all four are taken`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `keeps its arrowhead off those of the edges to and from a neighbour`

- [x] AT-F: 長いラベル、2 本の輪のラベル、下の角を回る輪のラベルが、図の端で切れず、自分の輪の線も通らない

  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `keeps a label whole and clear of its own loop: one %s`
  >
  > ✅ Automated — `packages/core/src/renderer/self-loop.test.ts` › `writes the label of a loop around a bottom corner right below it`

## 手動確認

N/A — 自動テストですべて覆っている
