---
type: product
---

# AT: ghost のカードをクリックすると、そのノードがある階層へ移る（#4366）

- **日付**: 2026-12-29
- **関連 Issue**: [#4366](https://github.com/kompiro/karasu/issues/4366)
- **関連 ADR**: [ADR-2935](../adr/2935-node-path-handovers.md)（ghost のカードが持つパス。決定 4 の「移る動きに置き換えるまで」がこの Issue）、[ADR-285](../adr/285-cross-system-service-references.md)（ghost のクリックを未決のまま残した）
- **Related TPLs**: [TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id のノードが 2 つあるときの着地点）、[TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)（タップが近くの edge に移らない）、[TPL-1716](../test-perspectives/TPL-1716-user-facing-surface-docs-sync.md)（操作の説明を en / ja の両方に書く）
- **対象ファイル**: `packages/app/src/hooks/useCrossNavigation.ts`（行き先の階層）、`packages/app/src/components/PreviewPane.tsx`（クリックの判定）、`packages/app/src/components/PreviewColumn.tsx`（エンティティ図への受け渡し）

> 子を持つ ghost のクリックは、今の階層の下に無いノードへ降りようとして、空のページを出していた。エンティティの ghost は何も起きなかった。

## 受け入れ条件

- [x] AT-A: 別の service の `domain`、別の system の `service`、`user`、`system` の外の `service` の ghost をクリックすると、そのノードがある階層が開き、そのノードのカードだけがハイライトされる。子の有無によらない。`service` が図の両側に出ているときは、どちらのクリックでも同じ

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `opens the level of %s and highlights it`

- [x] AT-B: `system` と `system` の外の `service` が同じ id を持つとき、ghost が写している側の階層が開く

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `opens the level of %s and highlights it` ／ `packages/app/src/hooks/useCrossNavigation.test.ts` › `handleGhostClick opens the level of %s (#4366)`

- [x] AT-C: エンティティ図の ghost をクリックすると、そのエンティティの `domain` のエンティティ図が開き、そのエンティティがハイライトされる。ブラウザの「戻る」で元のエンティティ図に戻る

  > ✅ Automated — `packages/e2e/tests/at-4366-ghost-click.spec.ts` › `a ghost entity opens the entity view of its domain, and Back returns`

- [x] AT-D: パンくずと URL が移動先になり、ブラウザの「戻る」で元の階層に戻る。ghost の上のカーソルは、子の有無によらず指の形になる

  > ✅ Automated — `packages/e2e/tests/at-4366-ghost-click.spec.ts` › `a click on the ghost of ${id} opens its service, and Back returns`

- [x] AT-E: ghost の上から始めたドラッグは表示範囲を動かすだけで、階層は変わらない。Cmd/Ctrl+クリックは定義へ飛び、ⓘ は詳細を開く。タッチのタップも、近くの edge に移らずに ghost に届く

  > ✅ Automated — `packages/e2e/tests/at-4366-ghost-click.spec.ts` › `a drag that starts on a ghost pans and stays on the level` ／ … › `a tap on a ghost opens its service, not the edge that ends at it` ／ `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `Ctrl/Cmd+click on the user outside an opened service opens its file` ／ … › `the ⓘ of that user opens its details, whose jump opens its file`

- [x] AT-F: compare で削除された `user` の ghost をクリックしても空のページにならず、移った先で、削除されたカードがハイライトされる

  > ✅ Automated — `packages/e2e/tests/at-4366-ghost-click.spec.ts` › `the ghost of a user that a compare removed opens the level it was on`

## 手動確認

N/A — 自動テストですべて覆っている
