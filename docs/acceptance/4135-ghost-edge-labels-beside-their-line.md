---
type: product
---

# AT: ghost edge のラベルを、自分の線のそばに置く（#4135）

- **日付**: 2026-12-23
- **関連 Issue**: [#4135](https://github.com/kompiro/karasu/issues/4135)
- **関連 ADR**: [ADR-2360](../adr/2360-label-placement-line-obstacles.md)、[ADR-3155](../adr/3155-label-placement-frame-borders.md)、[ADR-3022](../adr/3022-edge-label-disclosure.md)、[ADR-4135](../adr/4135-ghost-label-beside-its-line.md)
- **Related TPLs**: [TPL-2048](../test-perspectives/TPL-2048-label-placement-measured-and-byte-stable.md)
- **対象ファイル**: `packages/core/src/renderer/label-placement.ts`（`buildLabelInputs` / `resolveLabelPlacements`）、`packages/core/src/renderer/edge-layer.ts`

> ある service から、別の system の同じカードへラベル付きの edge が 2 本あると、service のページで、片方のラベルが両方の線に掛かり、もう片方のラベルが線から離れて描かれた。ghost edge のラベルは、ほかの ghost edge の線を避け、自分の線のそばに置く。

## 受け入れ条件

### AC-1: どちらの線のラベルかが、hover せずに分かる

- [x] AT-A: 別の system の同じカードへ `->` と `-->` のラベル付き edge がある service のページで、各ラベルは自分の線の上かすぐ横にあり、もう一方の線には掛からない。相手側の service のページでも同じ

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `two labelled edges to one ghost card (#4135)` › `draws each label on or beside its own line only (Portal/Web)`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `two labelled edges to one ghost card (#4135)` › `draws each label on or beside its own line only (Shop/Checkout)`

- [x] AT-B: ほかの ghost edge の線に掛かる ghost のラベルは、自分の線が最も近い空きへずらされる

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the other ghost lines (#4135)` › `moves a ghost label off another ghost edge's line, still nearest its own`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the other ghost lines (#4135)` › `slides along its line to a clear seat rather than cross another ghost line`

- [x] AT-C: 自分の線のそばに空きが無い ghost のラベルは、自分の線が横切る枠の線を越えてそばに残る

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the borders their own line crosses (#4135)` › `crosses such a border to stay beside its line`

- [x] AT-G: 混んだページで、ほかの ghost edge の線を避けると自分の線から離れるか canvas から外れる ghost のラベルは、ほかの ghost edge の線に重ねて自分の線のそばに描く

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the other ghost lines (#4135)` › `keeps a ghost label beside its line, across the others, when no seat clears them`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the other ghost lines (#4135)` › `crosses another ghost line rather than stand away from its own`

### AC-2: ほかの規則を変えない

- [x] AT-D: ghost edge の線は、ghost でない edge のラベルを動かさない（#2360）

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the other ghost lines (#4135)` › `never moves a real label for a ghost line (#2360)`

- [x] AT-E: 枠の線を避ける規則（#3155）は、ghost でないラベルと、自分の線が横切らない枠と、自分の線のそばに空きがある ghost のラベルでは変わらない

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the borders their own line crosses (#4135)` › `keeps a real label off the same borders (#3155)`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the borders their own line crosses (#4135)` › `still keeps to its side of a border its own line does not cross`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the borders their own line crosses (#4135)` › `keeps a ghost label off the border while a clear seat beside the line exists`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `which seat beside the line a ghost label takes (#4135)` › `slides further along the line rather than cross, when the nearest clear seat is off it`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `which seat beside the line a ghost label takes (#4135)` › `does not cross for a seat that is no better than one that keeps off the border`
  >
  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `which seat beside the line a ghost label takes (#4135)` › `does not cross for a seat that is not beside the line`

- [x] AT-F: どの線にも掛かっていない ghost のラベルは動かない

  > ✅ Automated — `packages/core/src/renderer/ghost-label-placement.test.ts` › `ghost labels and the other ghost lines (#4135)` › `leaves a ghost label clear of every line where it is (byte-stable)`

## 手動確認

N/A — 自動テストですべて覆っている。
