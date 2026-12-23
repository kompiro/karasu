---
type: product
---

# AT: カードから図をドラッグしても、文字は選択されない（#4060）

- **日付**: 2026-12-20
- **関連 Issue**: [#4060](https://github.com/kompiro/karasu/issues/4060)
- **Related TPLs**: [TPL-4060](../test-perspectives/TPL-4060-drag-to-pan-surface-selects-nothing.md)、[TPL-2800](../test-perspectives/TPL-2800-diagram-pane-shared-viewer-affordances.md)
- **対象ファイル**: `packages/app/src/styles/layout.css`（`.preview-zoom-clip`）
- **関連 ADR**: [ADR-4060](../adr/4060-pan-selects-nothing-and-focus-label-width.md)

> プレビューの図をカードの上からドラッグして動かすと、そのカードの文字が選択され、ドラッグを終えても選択の背景色が残っていた。図の上での押下はパンなので、図の中の文字は選択しない。図の外に出る詳細パネルと Relations のキャンバスの文字は、これまでどおり選択してコピーできる。

## 受け入れ条件

どの項目も次のモデルで確かめる。

```krs
system Shop {
  service A { label "Alpha" }
  service B { label "Beta" }
  A -> B "calls"
}
```

### AC-1: カードからのドラッグは図を動かし、何も選択しない

- [x] AT-A: モデルを開き、カード `A` を押してドラッグすると、図が動き、`getSelection().toString()` は空である

  > ✅ Automated — `packages/e2e/tests/at-4060-pan-selects-nothing.spec.ts` › `AT-4060 a pan selects nothing` › `a drag from a card pans the diagram and selects no text (AT-A)`

### AC-2: 図の外の文字は選択できる

- [x] AT-B: 同じモデルで、カード `A` をクリックして開いた詳細パネルの名前（`Alpha`）と、Relations のキャンバスのラベル（`calls`）は、選択できる

  > ✅ Automated — `packages/e2e/tests/at-4060-pan-selects-nothing.spec.ts` › `AT-4060 a pan selects nothing` › `the detail panel's and the focus canvas's text stays selectable (AT-B)`

## 手動確認

N/A — 自動テストですべて覆っている
