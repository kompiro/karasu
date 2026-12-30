---
type: product
---

# AT: system が増えたら、展開した service は閉じたカードで描かれる（#4096）

- **日付**: 2026-12-30
- **関連 Issue**: [#4096](https://github.com/kompiro/karasu/issues/4096)
- **設計 (ADR)**: [ADR-4096](../adr/4096-no-expansion-on-several-systems.md)、[ADR-1815](../adr/1815-expand-container-in-place.md)（その場の展開）
- **Related TPLs**: [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（system が 1 つの経路と 2 つ以上の経路）、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)（残った展開の状態で操作を出さない）、[TPL-3126](../test-perspectives/TPL-3126-compare-pairs-revisions-by-identity-not-position.md)（比較の両側を同じに描く）
- **対象ファイル**: `packages/core/src/view/`（`expanded-services.ts`・`view-extract.ts`・`compare-slices.ts`）、`packages/app/src/hooks/useSystemView.ts`

> service を展開したまま 2 つ目の system か top-level のノードを書き足すと、service の枠も、閉じるボタンも、図の線もすべて消えていた。最上位のシステム図で service の枠を描けるのは、system の枠が 1 つのときだけなので、2 つ以上のときは閉じたカードで描く。

## 入力

`index.krs`:

```krs
system Shop {
  user U {}
  service Order { domain Cart {} }
  U -> Order "buys"
}
```

## 受け入れ条件

- [x] AT-A: `Order` を展開したまま、別の system か top-level の service を書き足すと、`Order` は閉じたカードに戻り、`buys` の線が残る。図は、展開していないときとまったく同じになる

  > ✅ Automated — `packages/e2e/tests/at-4096-second-system-folds-expansion.spec.ts` › `${what} folds an expanded service back to its card (AT-A, AT-C)`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `is drawn as if it was never expanded, beside %s`

- [x] AT-B: 比較モードで、両側の system を合わせて 2 つ以上になるとき（system の名前を変えたときを含む）も、同じように閉じたカードで描かれる。system が 1 つの比較では展開されたままになる

  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `stays a card in a compare where %s`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `is open in a compare of one system`

- [x] AT-C: 書き足した system を消すと、`Order` は再び展開される

  > ✅ Automated — `packages/e2e/tests/at-4096-second-system-folds-expansion.spec.ts` › `${what} folds an expanded service back to its card (AT-A, AT-C)`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `is open again on a canvas of one system`

- [x] AT-D: 展開を描かない図では、「Collapse all」と、開きすぎの警告は、図に無い展開を数えない

  > ✅ Automated — `packages/app/src/hooks/useSystemView.test.tsx` › `counts no service as open on a canvas of several systems (#4096)`

## 手動確認

N/A — 自動テストですべて覆っている
