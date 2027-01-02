---
type: product
---

# AT: 循環する線を、間のカードを避けて描く（#4385）

- **日付**: 2026-12-27
- **関連 Issue**: [#4385](https://github.com/kompiro/karasu/issues/4385)
- **関連 ADR**: [ADR-4385](../adr/4385-cyclic-edges-routed-like-others.md)
- **Related TPLs**: [TPL-1927](../test-perspectives/TPL-1927-routing-measures-crossings-and-penetrations.md)、[TPL-1954](../test-perspectives/TPL-1954-new-route-shape-participates-in-overlap-passes.md)、[TPL-3027](../test-perspectives/TPL-3027-visual-merge-only-when-indistinguishable.md)
- **対象ファイル**: `packages/core/src/renderer/band-routing.ts`（`isPeripheralEdge`）、`packages/core/src/renderer/edge-routing-groups.ts`、`packages/core/src/renderer/edge-routing-trunks.ts`

> 循環に入る線（`A -> B` と `B -> A` など）は、配線の対象から外れて直線のまま残り、間に立つカードを突き抜けていた。ふつうの線と同じ配線に載せる。

## 受け入れ条件

### AC-1: 間のカードを避ける

- [x] AT-A: Group by: team で、呼び合う 2 つの service の線が、間のカードを通らない

  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `go around a card in between when grouped by team, each on its own line`

- [x] AT-B: グループ化しない図と、service のページの domain の線も、間のカードを通らない

  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `go around a card in between without grouping`
  >
  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `go around the cards of a service's own page, where they are not marked (#4404)`
  >
  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `clear every card of random models without grouping`

### AC-2: 2 本を見分けられる

- [x] AT-C: 隣り合う 2 つの service が呼び合うとき、2 本の線は重ならない

  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `are two lines when two neighbours call each other`

- [x] AT-D: 循環する線の色は変わらず、グループの流れに逆らっても破線にならない

  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `keep their colour, and are not dashed when they run against the group flow`

- [x] AT-E: 循環する線は、循環していない線と 1 本にまとまらない（赤い線に重なって、循環に見えることがない）

  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `share a line with one another, never with an edge outside the cycle`
  >
  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `never share a line with an unmarked edge`
  >
  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `leave a card on a line of their own beside its other edges' shared line`
  >
  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `keep their place beside a card's other shared line when the lines are reordered`

### AC-3: ふつうの線と同じ規則に従う

- [x] AT-F: 線の経路は、まとまる相手が変わらなければ（AT-E）、循環の印が無い場合とまったく同じになる

  > ✅ Automated — `packages/core/src/renderer/cyclic-routing.test.ts` › `take the routes they would take without the mark`

- [x] AT-G: ラベルは、`label-display` の値によらず、ふつうの線のラベルと同じく配置される

  > ✅ Automated — `packages/core/src/renderer/label-placement.test.ts` › `excludes ghost edges (peripheral geometry, ADR-968), keeps real and cyclic ones`
  >
  > ✅ Automated — `packages/core/src/renderer/label-room.test.ts` › `opens the same room when the labels are those of a dependency cycle (#4385)`

## 手動確認

N/A — 自動テストですべて覆っている
