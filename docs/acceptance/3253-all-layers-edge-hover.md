---
type: product
---

# AT: 全レイヤー表示でも、エッジの hover でそのエッジが目立つ（#3253）

- **日付**: 2026-12-29
- **関連 Issue**: [#3253](https://github.com/kompiro/karasu/issues/3253)
- **設計 (ADR)**: [ADR-3253](../adr/3253-all-layers-edge-hover-from-app.md)
- **Related TPLs**: [TPL-1983](../test-perspectives/TPL-1983-view-state-gate-parity-across-surfaces.md)、[TPL-2632](../test-perspectives/TPL-2632-viewer-affordance-not-gated-on-author-identity.md)、[TPL-3090](../test-perspectives/TPL-3090-edge-decoration-follows-edge-emphasis.md)
- **対象ファイル**:
  - `packages/app/src/components/AllLayersFrame.tsx`
  - `packages/app/src/styles/components/edge-hover.css`
  - `packages/app/src/components/focus-canvas/node-focus.ts`（`edgeMarkHoverCss`）

## 受け入れ条件

- [x] AT-A: 「全レイヤー表示」でエッジに hover すると、そのエッジが太くなって実効 opacity 1 になり、同じ層とほかの層のエッジは opacity 0.25 に沈む（もともと薄い ghost のエッジは、通常のプレビューと同じくさらに薄くなる）。ポインタを外すと元に戻る

  > ✅ Automated — `packages/e2e/tests/at-3253-all-layers-edge-hover.spec.ts` › `AT-3253 an edge hovered in all layers stands out and dims the other edges and marks`

- [x] AT-B: 交差マークは、hover したエッジのものだけが明るいまま残り、ほかは沈む。ほかの層にある同じ番号のエッジのマークも沈む

  > ✅ Automated — `packages/app/src/components/AllLayersFrame.test.tsx` › `edgeMarkHoverCss (#3253)` › `keeps the hovered edge's marks in its own layer and dims every other mark`

- [x] AT-C: 通常のプレビューと全レイヤー表示は、hover の規則を同じファイルから読む

  > ✅ Automated — `packages/app/src/components/AllLayersFrame.test.tsx` › `AllLayersFrame` › `puts the preview's own edge hover rules in with the diagram (#3253)`

## 手動確認

N/A — 自動テストですべて覆っている
