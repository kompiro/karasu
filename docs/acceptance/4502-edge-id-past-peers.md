---
type: product
---

# AT: `edge#<id>` は、別の system や別の service の中へ届く線にも効く（#4502）

- **日付**: 2026-12-31
- **関連 Issue**: [#4502](https://github.com/kompiro/karasu/issues/4502)、[#4513](https://github.com/kompiro/karasu/issues/4513)
- **関連 ADR**: [ADR-1096](../adr/1096-edge-id-selector.md)、[ADR-4493](../adr/4493-edge-style-per-edge.md)
- **Related TPLs**: [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（1 枚の図・全ビューの書き出し・比較）

> 線の id は、ビューの中の 2 枚のカードを結ぶ線にだけ付いていた。ほかの線への規則は、警告もなく無視された。

## 入力

```krs
system Shop {
  service Order {}
  service Stock { domain Item {} }
  Order -> Bank.Pay "pays" #pays
  Order -> Shop.Stock.Item "checks" #checks
}
system Bank {
  service Pay {}
}
```

```css
edge#pays { color: #FF0000; }
```

## 受け入れ条件

- [x] AT-A: `pays` だけが赤になる。規則を `edge#checks` にすると、`checks` だけが赤になる。service の中の図で ghost に届く線も同じである

  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `a rule for the id of a line reaches it (#4502)`

- [x] AT-B: `#pays` を書いていない線には、`.krs` に書いた両端で `edge#Order->Bank.Pay` と書いた規則が効く。domain どうしの線には、2 つの domain の id で書いた規則が、どちらの service のページでも効く

  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `by the ends as the model writes them, where the line has no id of its own`
  >
  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `written inside its service, by %s (#4513)`
  >
  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `by the ids of the two domains on %s, for a line between them`
  >
  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `by the ids of the entities on the page of %s, written %s`

- [x] AT-C: 全ビューの書き出しと比較の図でも同じになる

  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `in the bundle of all views`
  >
  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `in a compare`

- [x] AT-D: id の無い同じ両端の線が 2 本あれば、警告が出て、規則はどちらにも効かない

  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `warns, and the rule reaches neither, as between two cards of one system`
  >
  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `does so for lines written inside their service (#4513)`

- [x] AT-E: 別の service の線が同じ両端で書いてあっても、この service の中の線への規則は効いたままである。警告は別の service の線にだけ出る

  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `keeps its id, and only the other one is warned about`

- [x] AT-F: 右クリックの向きのメニューは、同じ system の別の service の中へ届く線で開き、別の system や ghost に届く、向きが効かない線では開かない

  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `opens on a line into another service, where the rule it writes moves the cards`
  >
  > ✅ Automated — `packages/core/src/compile/edge-id-past-peers.test.ts` › `does not open where a direction moves nothing: between two frames, or on a ghost`

## 手動確認

N/A — 自動テストですべて覆っている
