---
type: product
---

# AT: system が 2 つ以上ある図でも、service をその場で展開できる（#4096）

- **日付**: 2026-12-30
- **関連 Issue**: [#4096](https://github.com/kompiro/karasu/issues/4096)
- **設計 (ADR)**: [ADR-4096](../adr/4096-expand-in-every-system-frame.md)、[ADR-1815](../adr/1815-expand-container-in-place.md)（その場の展開）
- **Related TPLs**: [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（system が 1 つの経路と 2 つ以上の経路）、[TPL-3126](../test-perspectives/TPL-3126-compare-pairs-revisions-by-identity-not-position.md)（比較の両側を system の id で合わせる）、[TPL-1352](../test-perspectives/TPL-1352-multi-element-scope-identity.md)（同じ id が 2 つの system にある）
- **対象ファイル**: `packages/core/src/view/`（`expanded-services.ts`・`view-extract.ts`・`compare-slices.ts`）、`packages/core/src/renderer/`（`expansion-band.ts`・`layout-multi-system.ts`・`cross-system-edges.ts`）、`packages/core/src/diff/view-diff.ts`

> service を展開したまま 2 つ目の system か top-level のノードを書き足すと、service の枠も、閉じるボタンも、service に届く線も消えていた。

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

- [x] AT-A: `Order` を展開したまま、別の system か top-level の service を書き足しても、`Order` の枠・中の domain・`buys` の線・⊖ が残る

  > ✅ Automated — `packages/e2e/tests/at-4096-expand-in-every-system-frame.spec.ts` › `an expanded service stays open beside ${what}, and can be closed and opened there (AT-A, AT-B)`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `keeps its frame, its lines and its ⊖ beside %s`

- [x] AT-B: system の枠が 2 つ以上ある図で、⊖ を押すと service はカードに戻り、⊕ を押すとまた開く。⊕ はどの system の service にもある

  > ✅ Automated — `packages/e2e/tests/at-4096-expand-in-every-system-frame.spec.ts` › `an expanded service stays open beside ${what}, and can be closed and opened there (AT-A, AT-B)`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `can be opened from its card in any system, and closed again`

- [x] AT-C: 2 つの system に同じ id の service があれば、どちらも開き、それぞれの system の枠の中に描かれる

  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `opens in each system that has a service of the id, each by itself`

- [x] AT-D: 別の system との線は、展開した service の枠で始まり、枠で終わる

  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `is where a line from another system ends, and where its own line to one starts`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `has a line to its own domain as a loop on its frame, as its card has`

- [x] AT-E: 比較で system が増えた、減った、名前が変わったときも、両側の service が展開されたままで、domain には自分の状態が付く。削除された domain は、その service の枠の中に描かれる

  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `draws both frames where %s`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `draws a renamed system as two, each with its services open`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `holds a removed domain, and a service that lost its last one, in a later frame`

- [x] AT-F: 展開できない図には ⊕ を出さない（system の中に入った図、Group by の図）

  > ✅ Automated — `packages/core/src/renderer/expand-render.test.ts` › `draws a ⊕ on the services of every system of the root, and none on a system page`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `stays a card under Group by %s`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-several-systems.test.ts` › `stays a card under Group by in a compare`

## 手動確認

N/A — 自動テストですべて覆っている
