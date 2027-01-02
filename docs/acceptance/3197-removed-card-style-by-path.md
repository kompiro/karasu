---
type: product
---

# AT: compare モードで削除されたカードが、自分のスタイルで描かれる（#3197）

- **日付**: 2026-10-17
- **関連 Issue**: [#3197](https://github.com/kompiro/karasu/issues/3197)、[#4552](https://github.com/kompiro/karasu/issues/4552)（AC-2）
- **Related TPLs**: [TPL-3197](../test-perspectives/TPL-3197-removed-card-reads-every-per-node-value-from-before-by-path.md), [TPL-3126](../test-perspectives/TPL-3126-compare-pairs-revisions-by-identity-not-position.md)
- **対象ファイル**: `packages/core/src/compile/compile-diff.ts`（`compileSystemDiff`）、`packages/core/src/compile/diff-removed-styles.ts`、`packages/core/src/compile/diff-team-sides.ts`、`packages/core/src/compile/diff-boundary-sides.ts`、`packages/core/src/diff/view-diff.ts`（`diffSystemViewSlices`）、`packages/core/src/view/compare-slices.ts`（`extractComparedViews`）

> compare モードは after の model だけからスタイルを解決していたため、削除されたカードは bare id で引かれ、別の system の枠にある同名のカードのスタイルで描かれた。before の model も同じシートで解決し、削除されたカードの path にそのスタイルを補う。after に無いページは、before のページの枠と path で描く。

## 受け入れ条件

### AC-1: 削除されたカードは、自分が持っていたスタイルで描かれる

- [x] AT-A: `Shop.Mail`（無地）と `Admin.Mail [external]`（`service[external]` で赤）のうち `Admin.Mail` を削除すると、ルートの compare で削除された `Admin.Mail` は赤で、`Shop.Mail` は無地で描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed card keeps its own style in compare mode (#3197)` › `draws the removed card with the style it had, not a same-named card's`

- [x] AT-B: 逆に無地の `Shop.Mail` を削除すると、削除された `Shop.Mail` は無地のまま描かれ、生き残った `Admin.Mail` の赤を受け取らない

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed card keeps its own style in compare mode (#3197)` › `does not paint a removed card with a same-named card's style either way round`

### AC-2: 削除された `resource` のカードは、before のページと同じ見た目で描かれる（#4552）

- [x] AT-C: domain のページの compare で、before だけが参照するテーブルのカードが、before のページと同じ色・形・文字で描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed resource card looks as it does on before's page (#4552)` › `has the style of its kind when no other reference is left`

- [x] AT-D: 別の domain が同じテーブルを参照し続けていても、削除されたカードは before のページで出ていた色・バッジ・`column` のままで描かれ、残った参照のものに変わらない（消えた参照だけが `@deprecated` のときと、残った参照だけが `@deprecated` のとき）

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed resource card looks as it does on before's page (#4552)` › `has its own style and badge when another domain's reference is left` / `is placed by its own column hint, not by another reference's`

- [x] AT-E: entity を指す `resource` のカードは、削除されても before のページで出ていた色のままで、after にある entity の色に変わらない。別の domain にあった entity が、after で同じ domain に移っていても同じ

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed resource card looks as it does on before's page (#4552)` › `has the style of a resource, not of the entity it names`

- [x] AT-F: `usecase` に付いた `@deprecated` を受け継いで描かれていた `resource` のカードは、削除されてもその見た目のままで描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed resource card looks as it does on before's page (#4552)` › `has the style of the annotations it inherits from its usecase`

- [x] AT-G: after に残っている `resource` のカードは、after のページの見た目で描かれ、before の見た目にならない（before だけが `@deprecated` だったときと、指す entity が before では同じ domain にあったとき）

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `a removed resource card looks as it does on before's page (#4552)` › `leaves a card that is still there with after's look`

### AC-3: before にしか無いものは、どの種類でもどのページでも、before のページと同じ見た目で描かれる（#4552）

- [x] AT-H: 削除された usecase の id を、after で entity が使っていても、usecase のカードは before のページの色で描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `what only before has looks as it does on before's page (#4552)` › `is a usecase, where an entity has taken its id`

- [x] AT-I: 同じ場合に、削除された usecase のカードは、before で入っていた facet・boundary・team のまま描かれ、after の entity のものに入らない（boundary が 2 つ以上あったカードは、削除されると最初の 1 つの枠だけに戻る。ADR-1886 の補いを配置に使うときの前からの決まり）

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `what only before has looks as it does on before's page (#4552)` › `is a usecase that %s, where an entity has taken its id` / `is in its own %s, not in that of an entity of its id`

- [x] AT-J: サービスを使わなくなったユーザーのカードは、そのユーザーが after で別の見た目になっていても、before のページの色で描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `what only before has looks as it does on before's page (#4552)` › `is a user who no longer uses the service, and has changed since`

- [x] AT-K: after から消えた domain のページを compare で開くと、カードも、それを囲む枠（system・service・domain）も、before のページと同じように描かれる。最上位に置いた domain の外側の枠も同じ

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `what only before has looks as it does on before's page (#4552)` › `is a whole page, with its frames, when after no longer has the domain` / `is the page of a top-level domain, with the frame around the top level`

- [x] AT-L: そのページを囲む枠のうち、after にもまだある system と service は、after のラベルで描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `what only before has looks as it does on before's page (#4552)` › `leaves the frames after still has around that page with after's look`

- [x] AT-M: ルートの compare で、削除された system の枠は、その system の `grid-columns` のとおりに並ぶ

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `what only before has looks as it does on before's page (#4552)` › `is a removed system, with the columns it had`

- [x] AT-N: `examples/` のどのモデルのどのページでも、中身をすべて消した model と比べても、ページごと消えた model と比べても、削除されたカードはすべて before のページと同じ見た目で描かれる

  > ✅ Automated — `packages/core/src/renderer/removed-card-style-by-path.test.ts` › `removed cards of the examples (#4552)` › `look as they do on before's page when after has none of them, with or without the page`

## 手動確認

N/A — 自動テストですべて覆っている
