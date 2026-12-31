---
type: acceptance-test
id: "0045"
title: Cyclic Dependency Detection and Visual Highlighting
issue: "#287"
---

# AT-0045: Cyclic Dependency Detection and Visual Highlighting

## Purpose

Verify that cyclic sync (`->`) dependencies between services are detected, reported as warnings, and rendered visually distinct (red, bold) in the diagram.

## 受け入れ条件

### AC-1: 警告メッセージとエッジへのマーキング

Setup:

```krs
system ECommerce {
  service OrderService {}
  service PaymentService {}
  service InventoryService {}

  OrderService -> PaymentService
  PaymentService -> OrderService
  OrderService -> InventoryService
}
```

- [x] 診断パネルに `cyclic-dependency` 警告 (`Circular dependency detected: OrderService → PaymentService → OrderService`) が表示される
> ✅ Automated — `packages/e2e/tests/at-0045-cyclic-dependency-detection.spec.ts` › `sync cycle emits warning and marks edges with krs-edge--cyclic`

- [x] 循環エッジ (`OrderService → PaymentService`, `PaymentService → OrderService`) に `class="krs-edge--cyclic"` が付与され、SVG 出力にビルトインスタイルの赤色 (`#EF4444`) が含まれる
> ✅ Automated — `packages/e2e/tests/at-0045-cyclic-dependency-detection.spec.ts` › `sync cycle emits warning and marks edges with krs-edge--cyclic`

- [ ] 循環エッジが赤色かつ太く描画される（視覚確認）
- [ ] 非循環エッジ (`OrderService → InventoryService`) は通常の色で描画される
- [ ] 循環エッジがあっても図全体は描画される（エッジが省略されない）

> 上記 3 項目は赤色・太さの視覚的判定が必要なため AI / 人間レビューに残す。
> ユニットテスト側ではエッジ属性 (`krs-edge--cyclic` クラス、ストローク色) を
> 検証している (`packages/core/src/resolver/warnings.test.ts`)。

### AC-2: 直接 / 間接の循環検出

- [x] 自己参照 (`A -> A`) で `cyclic-dependency` 警告が出る
> ✅ Automated — `packages/core/src/resolver/warnings.test.ts`（unit）

- [x] 直接循環 (`A -> B -> A`) で警告が出て両エッジが `cyclic` マークされる
> ✅ Automated — `packages/core/src/resolver/warnings.test.ts`（unit）

- [x] 間接循環 (`A -> B -> C -> A`) で警告が出て 3 本すべてが `cyclic` マークされる
> ✅ Automated — `packages/core/src/resolver/warnings.test.ts`（unit）

- [x] 非循環グラフ (`A -> B -> C`) では警告が出ない
> ✅ Automated — `packages/core/src/resolver/warnings.test.ts`（unit）

- [x] 循環があるグラフでも、循環に関与しないエッジは `cyclic` マークされない
> ✅ Automated — `packages/core/src/resolver/warnings.test.ts`（unit）

- [x] 循環が重なっているとき（`A -> B`、`B -> C`、`C -> A`、`A -> C`）、行の順によらず 4 本すべてが `cyclic` マークされ、警告は 1 件になる（[#4389](https://github.com/kompiro/karasu/issues/4389)）
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies.test.ts` › `marks all four edges with one warning`（行の順ごとに 24 件）

- [x] 警告の文が、示した循環に入らない残りの node の名前を挙げる（5 個まで。残りは個数）
> ✅ Automated — `packages/i18n/src/render-warning.test.ts` › `names up to five other nodes and counts the rest`

次の 2 項目は、エッジを起点の node の中に書いたモデルを使う:

```krs
system Shop {
  service Cart {
    -> Payment
    domain Basket { -> Pricing }
    domain Pricing { -> Basket }
  }
  service Payment { -> Cart }
}
```

- [x] エッジを起点の node の中に書いても（`service A { -> B }` と `service B { -> A }`）、外に並べても、混ぜても、同じエッジが `cyclic` マークされ、その service の循環の警告は 1 件になる（[#4404](https://github.com/kompiro/karasu/issues/4404)）
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies.test.ts` › `services: the edges of %j inside, the others beside`

- [x] service の中の domain の間の循環は、警告は出るが `cyclic` マークされない（自分自身へのエッジも同じ）
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies.test.ts` › `domains are warned about and not marked, an edge to itself too`

次の 2 項目は、service がどの `system` にも入らないモデルを使う:

```krs
service Cart {
  -> Payment "charge"
}
service Payment {
  -> Cart "confirm"
}
deploy Production {
  oci cart { realizes Cart }
  oci payment { realizes Payment }
}
```

- [x] どの `system` にも入らない node の間の循環も、`cyclic` マークされ、警告が 1 件出る。system の図、deploy の図、すべての図をまとめた書き出しで赤く描かれる（[#4446](https://github.com/kompiro/karasu/issues/4446)）
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-outside-systems.test.ts` › `is marked and gives one warning, at the edge that closes it`
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-outside-systems.test.ts` › `in the system view and in the deploy view`
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-outside-systems.test.ts` › `in both of them in the export of every view`

- [x] 2 つの service を `system` で囲んでも、マークと警告は変わらない
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-outside-systems.test.ts` › `a random model gives the same marks and groups as it does inside a system`

次の 3 項目は、service が domain の呼び出しだけで呼び合うモデルを使う:

```krs
system Shop {
  service Cart {
    domain Basket { -> Billing }
    domain Coupon {}
  }
  service Payment {
    domain Billing {}
    domain Refund { -> Coupon }
  }
}
```

- [x] 警告が 1 件出て、文が元の domain のエッジ（`Cart.Basket → Payment.Billing` と `Payment.Refund → Cart.Coupon`）を挙げる。`cyclic` マークは付かず、system の図で 2 つの service を結ぶ、両端に矢印のある 1 本の線（向きの逆な 2 本のエッジをまとめたもの）は琥珀色のまま（[#4417](https://github.com/kompiro/karasu/issues/4417)）。`system` で囲まなくても、マークと警告は変わらない
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-through-domains.test.ts` › `a cycle through the domains of two services is reported`、`packages/i18n/src/render-warning.test.ts` › `names the edges behind the steps that are written nowhere`

- [x] 片方の向きだけが service の間に書いたエッジの循環と、別の node の中を指すエッジが入る循環も、警告だけが出て、system の図、deploy の図、すべての図をまとめた書き出しのどれでも赤くならない
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-through-domains.test.ts` › `an edge between the services one way and a domain call back`、`an edge into another node`

- [x] 直接書いた循環に domain の呼び出しがつながると、警告は合わせて 1 件になり、system の図で赤いのは直接書いた循環の線だけになる
> ✅ Automated — `packages/core/src/parser/cyclic-dependencies-through-domains.test.ts` › `written cycles that domain calls join`

### AC-3: async edge は循環判定に含まれない

Setup:

```krs
system ECommerce {
  service OrderService {}
  service PaymentService {}

  OrderService --> PaymentService
  PaymentService --> OrderService
}
```

- [x] async cycle (`A --> B --> A`) は `cyclic-dependency` 警告を出さない
> ✅ Automated — `packages/e2e/tests/at-0045-cyclic-dependency-detection.spec.ts` › `async-only cycle does not emit a cyclic-dependency warning`

- [ ] 両エッジがデフォルトの dashed async スタイルで描画される（赤くない）

> 視覚的判定のため AI / 人間レビューに残す。

### AC-4: ユーザースタイルでの上書き

Setup: `.krs.style` に以下を追加:

```krs.style
edge[cyclic] {
  color: #F97316;
  stroke-width: 4px;
}
```

- [x] 循環エッジがオレンジ (`#F97316`) かつ stroke-width 4 で描画される
> ✅ Automated — `packages/core/src/resolver/style-resolver.test.ts` › `user edge[cyclic] rule overrides the builtin cyclic color and width`

- [x] 非循環エッジは影響を受けない
> ✅ Automated — `packages/core/src/resolver/style-resolver.test.ts` › `user edge[cyclic] rule overrides the builtin cyclic color and width`
