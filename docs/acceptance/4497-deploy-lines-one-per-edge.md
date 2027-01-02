---
type: product
---

# AT: deploy の図は、2 つの service の間の edge を 1 本ずつ描く（#4497）

- **日付**: 2026-12-31
- **関連 Issue**: [#4497](https://github.com/kompiro/karasu/issues/4497)
- **設計 (ADR)**: [ADR-4497](../adr/4497-deploy-lines-one-per-edge.md)
- **Related TPLs**: [TPL-510](../test-perspectives/TPL-510-derivation-tag-semantics.md)（sync と async の区別を保つ）、[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（両端だけでは edge を見分けられない）、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（system の図、全ビューの書き出し、draw.io、比較）

> 1 本の線に、最初の edge のラベルと最後の edge のスタイルが混ざっていた。

## 入力

```krs
system Shop {
  service Order {}
  service Stock {}
  Order -> Stock "reserves"
  Order --> Stock "notifies"
}
deploy "prod" {
  oci "order" { realizes Order }
  oci "stock" { realizes Stock }
}
```

## 受け入れ条件

- [x] AT-A: deploy の図に、実線の `reserves` と破線の `notifies` が 1 本ずつ出る。全ビューの書き出しと draw.io の Deploy ページでも 2 本出る

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws a sync and an async one, each with its label and dash, as the system view`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws them in the bundle of all views and on the Deploy page of draw.io`

- [x] AT-B: 同じ種類の 2 本の片方だけに当たる規則は、その線だけを塗る

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `colors only the %s of two lines of one kind`

- [x] AT-C: service のブロックと `system` のブロックに同じ edge を書いても、線は 1 本である。線を足してもコンテナの並び順は変わらない

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws an edge once where the block of the service repeats it`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `leaves the containers where one line puts them`

- [x] AT-D: 2 つの `system` の node を表すコンテナでは、同じ edge は 1 本、違う edge は 1 本ずつになる

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws the same edge of both systems once`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws two that differ, each in its own style`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws as many lines whichever system comes first`

- [x] AT-E: `resource` から導いた線は、書いた edge の隣には出ない。両端の id が同じ別の edge のスタイルにもならない

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `is not drawn beside a written edge`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `does not take the style of an edge elsewhere between the same two ids`

- [x] AT-F: 循環の赤は、`system` の中と外に同じ id の組があっても、循環している組の線だけに出る

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `marks only the pair on the cycle, of a system and of the nodes outside`

- [x] AT-G: 比較の図では、残った線は消えた線の隣で自分のスタイルを保ち、消えた線も自分のスタイルで描かれる

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `keeps the style of the line that stayed beside a removed one`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `reads the id of a line in its own revision`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `adds no line where a cycle opens elsewhere`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws the edge that went as removed, where only a tag differs: %s`

- [x] AT-H: service から自分自身への 2 本の edge は、コンテナの外の別々の輪で描かれる。ラベルは図の中に収まり、輪の線と重ならない

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `draws two edges from a service to itself as two loops outside its frame (#4497)`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `fits on the canvas, on %s`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `is below a loop around a bottom corner`

- [x] AT-I: 1 つの id を 2 本の線が共有すれば、deploy の図のコンパイルも比較も `ambiguous-edge-base` を出す

  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `is reported by a compile of the deploy view, as by one of the system view`
  >
  > ✅ Automated — `packages/core/src/compile/deploy-parallel-lines.test.ts` › `is reported by a compare, for each side that has it`

## 手動確認

N/A — 自動テストですべて覆っている
