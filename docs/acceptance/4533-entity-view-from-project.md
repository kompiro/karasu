---
type: product
---

# AT: エンティティビューを、`import` したファイルも含めて描く（#4533）

- **日付**: 2027-01-01
- **関連 Issue**: [#4533](https://github.com/kompiro/karasu/issues/4533)、親は [#4447](https://github.com/kompiro/karasu/issues/4447)
- **関連 ADR**: [ADR-1870](../adr/1870-domain-entity-modeling.md)、[ADR-1911](../adr/1911-cross-domain-ghost-entities.md)、[ADR-4532](../adr/4532-entity-detail-panel.md)
- **Related TPLs**: [TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)、[TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md)、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)

> エンティティビューは、開いているファイル 1 本の文字列だけから描いていた。別のファイルのドメインには切り替えボタンが出ず、別のファイルの entity への関連は警告もなく消えた。

## 入力

`index.krs`:

```krs
import "./crm.krs"

system Shop {
  service Web {
    domain Local {
      usecase Browse {}
      entity Cart { Cart -> Customers.Customer "owned by" }
    }
  }
}
```

`crm.krs`:

```krs
system Shop {
  service Crm {
    domain Customers {
      usecase Register {}
      entity Customer {}
    }
  }
}
```

## 受け入れ条件

- [x] AT-A: `import` したファイルのドメイン `Customers` を開くと切り替えボタンが出て、押すと entity `Customer` が描かれる

  > ✅ Automated — `packages/e2e/tests/at-4533-entity-view-from-project.spec.ts` › `a domain of an imported file has the toggle, its entities and a link (AT-A, AT-C)`
  >
  > ✅ Automated — `packages/core/src/compile/entity-view.test.ts` › `draws the entities of a domain that an imported file declares`

- [x] AT-B: 別のファイルの entity への関連に、両方のドメインで ghost が出る。1 ファイルのモデルでは、どの表示の設定でも今までと同じ図になる

  > ✅ Automated — `packages/core/src/compile/entity-view.test.ts` › `draws a ghost card for a relation to an entity of another file, both ways`
  >
  > ✅ Automated — `packages/core/src/compile/entity-view.test.ts` › `draws %j as renderEntityView does (${name})`

- [x] AT-C: `#krs-entity-Customers` の URL を複数ファイルのモデルで開くと、エンティティビューで開く

  > ✅ Automated — `packages/e2e/tests/at-4533-entity-view-from-project.spec.ts` › `a domain of an imported file has the toggle, its entities and a link (AT-A, AT-C)`

- [x] AT-D: ghost を押して移る間に usecase ビューが挟まらず、切り替えボタンも消えない

  > ✅ Automated — `packages/e2e/tests/at-4533-entity-view-from-project.spec.ts` › `a ghost of another file opens its entity view, with nothing in between (AT-B, AT-D)`

- [x] AT-E: エンティティビューからサービスの階層へ、またその逆へ移っても、別の図や空の図が挟まらない。usecase ビューからリンクで別のドメインのエンティティビューへ移るときも同じ

  > ✅ Automated — `packages/e2e/tests/at-4533-entity-view-from-project.spec.ts` › `nothing else shows on the way up to the service and back down (AT-E)`
  >
  > ✅ Automated — `packages/e2e/tests/at-4533-entity-view-from-project.spec.ts` › `a link from a usecase view to another domain's entity view shows nothing in between (AT-E)`

- [x] AT-F: エラーがある間は最後の図が残り、エラーが一覧に出る。usecase ビューだけの警告は出ない。まだ描いていない階層は空になる。エラーと同時に最初の entity を足したときは、図が出せるまで切り替えボタンも出ない

  > ✅ Automated — `packages/e2e/tests/at-4533-entity-view-from-project.spec.ts` › `an error keeps the drawing and is listed, without the usecase view's findings (AT-F)`
  >
  > ✅ Automated — `packages/app/src/hooks/useEntityView.test.tsx` › `does the same for a syntax error`
  >
  > ✅ Automated — `packages/app/src/hooks/useEntityView.test.tsx` › `keeps it also when the error takes the entities out of the model`
  >
  > ✅ Automated — `packages/app/src/hooks/useEntityView.test.tsx` › `does not hold for entities added along with an error, which are not drawn`
  >
  > ✅ Automated — `packages/app/src/hooks/useEntityView.test.tsx` › `leaves a level empty that it has not drawn, and finds the other again`

- [x] AT-G: `karasu serve` と VS Code のプレビューでも同じになる（VS Code は app のビューアーを使う）

  > ✅ Automated — `packages/e2e/tests/at-4533-serve-entity-view.spec.ts` › `draws the entities of an imported file's domain (AT-G)`
  >
  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `draws the entity view of a domain that an imported file declares (#4533)`

- [x] AT-H: 比較では「後」の側の図を、差分の色を付けずに出す。「前」の側だけにエラーがあっても止まらない

  > ✅ Automated — `packages/app/src/hooks/useEntityView.test.tsx` › `draws the after side, without the marks of the compare`
  >
  > ✅ Automated — `packages/app/src/hooks/useEntityView.test.tsx` › `is not held back by an error of the before side, and remembers what it drew`

## 手動確認

N/A — 自動テストですべて覆っている
