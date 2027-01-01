---
type: product
---

# AT: entity の詳細パネルから、対応するテーブルの文書を開く（#4532）

- **日付**: 2027-01-02
- **関連 Issue**: [#4532](https://github.com/kompiro/karasu/issues/4532)、親は [#4447](https://github.com/kompiro/karasu/issues/4447)
- **関連 ADR**: [ADR-1870](../adr/1870-domain-entity-modeling.md)、[ADR-2366](../adr/2366-node-chrome-and-ports.md)、[ADR-4532](../adr/4532-entity-detail-panel.md)
- **Related TPLs**: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md)、[TPL-1882](../test-perspectives/TPL-1882-entity-carries-no-attributes.md)、[TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md)、[TPL-1399](../test-perspectives/TPL-1399-control-a11y-contract-survives-migration.md)

> エンティティビューのカードは、押しても何も開かなかった。テーブル定義などの文書を `table` に `link` しても、entity からは届かなかった。

## 入力

`index.krs`:

```krs
import "./db.krs"

system Shop {
  service Web {
    domain Sales {
      usecase Place {
        resource Order { operations create }
      }
      entity Order {
        label "Sales order"
        table OrderDB.orders
        link "./notes/order.md" "Order notes"
        Order -> Line "has" {
          link "./notes/line.md" "Why lines"
        }
        Order -> Stock.Item "reserves"
      }
      entity Line {}
    }
    domain Stock {
      entity Item { table OrderDB.items }
    }
  }
}
```

`db.krs`:

```krs
system Shop {
  database OrderDB {
    table orders { link "./notes/orders-table.md" "orders definition" }
    table items { link "./notes/items-table.md" "items definition" }
  }
}
```

## 受け入れ条件

- [x] AT-A: entity を押すとパネルが開き、別のファイルに書いた `table` の文書を図の横に開ける

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `the panel names the table and opens the document of it beside the diagram (AT-A)`

- [x] AT-B: entity と、関連に書いた文書が開く。無いファイルは `link-file-not-found` になり、📖 が出ない

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `the documents of an entity and of a relation open, and a missing one is named (AT-B)`
  >
  > ✅ Automated — `packages/core/src/compile/entity-documents.test.ts` › `has no 📖 for a file that is not there, and says so`

- [x] AT-C: 同じ id の `resource` と entity が、それぞれ自分のパネルを開く

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `a resource and an entity of one id open their own panels (AT-C)`

- [x] AT-D: entity とテーブルが同じ文書を `link` すると、📖 は 1 本として直接開く

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `a document that the entity and its table share opens at once (AT-D)`

- [x] AT-E: `table` が無ければテーブルの節を出さない。指す先が無ければ「モデルに見つからない」と出し、`[external]` の entity では参照だけを出す。`link` が無ければ参照とラベルだけを出す。カラムと説明は出さない

  > ✅ Automated — `packages/core/src/compile/entity-documents.test.ts` › ``is absent without a `table`, and bare where the table says nothing``
  >
  > ✅ Automated — `packages/core/src/compile/entity-documents.test.ts` › `says that a reference finds nothing, except for an external entity`
  >
  > ✅ Automated — `packages/app/src/components/NodeDetailPanel.test.tsx` › `a reference that is %s reads %j`

- [x] AT-F: ghost の本体を押すと移動し、📖 と ⓘ を押すと移動せずに開く

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `a ghost's card moves, and its 📖 does not (AT-F)`

- [x] AT-G: 同じ id の `resource` がある usecase ビューから、Outline でキーボードだけを使って entity のパネルを開き、閉じると元の場所へ戻る。別の階層からも開く

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `the Outline opens the panel of an entity with the keyboard alone (AT-G)`

- [x] AT-H: `karasu serve` と VS Code のプレビューでも開く（VS Code は app のビューアーを使う）

  > ✅ Automated — `packages/e2e/tests/at-4532-serve-entity-details.spec.ts` › `opens the panel of an entity and the document of its table (AT-H)`
  >
  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `opens the document of an entity's table, of another file (#4532)`

- [x] AT-I: 「Export SVG」で書き出した図に、ⓘ・🔗・📖 のボタンが残らない。線はボタンの有無で動かない

  > ✅ Automated — `packages/e2e/tests/at-4532-entity-details.spec.ts` › `Export SVG leaves the buttons out (AT-I)`
  >
  > ✅ Automated — `packages/core/src/compile/entity-documents.test.ts` › `is placed for where it is not drawn, so that no line moves (ADR-2366)`

## 手動確認

N/A — 自動テストですべて覆っている
