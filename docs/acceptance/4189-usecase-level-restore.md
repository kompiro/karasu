---
type: product
---

# AT: usecase の階層を再読み込みしても、URL を別のタブで開いても、その階層が開く（#4189）

- **日付**: 2026-12-21
- **関連 Issue**: [#4189](https://github.com/kompiro/karasu/issues/4189)
- **Related TPLs**: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md)、[TPL-1842](../test-perspectives/TPL-1842-restore-state-survive-later-reset.md)
- **対象ファイル**: `packages/core/src/renderer/system-anchor-paths.ts`（anchor が開く階層）、`packages/core/src/renderer/drill-down-svg.ts`（静的バンドルの anchor の持ち主）、`packages/app/src/hooks/useAppViews.ts`（hash の復元に使う索引）

> usecase の階層にドリルすると hash は `#krs-system-<usecaseId>` になる。app は hash の leaf の id から drill の path を `nodePathIndex` で引くが、index は service / domain / client（とトップレベルの infra）しか持たないので、usecase の階層は再読み込みでも別のタブでも system の最上位に戻っていた。index に無い id は、静的バンドルがその anchor に出す階層（walk 順で最初の階層）へ開く。

## 受け入れ条件

### AC-1: usecase の階層が hash から開き直せる

- [x] AT-A: `OrderService` → `Ordering` → `PlaceOrder` とドリルしてから再読み込みすると、`PlaceOrder` の階層（breadcrumb が `Shop` / `OrderService` / `Ordering` / `PlaceOrder`、resource の `OrderDB.Orders` が描かれる）が開き、hash は `#krs-system-PlaceOrder` のまま

  > ✅ Automated — `packages/e2e/tests/at-4189-usecase-level-restore.spec.ts` › `reloading a usecase level reopens it`

- [x] AT-B: 同じ階層の URL を別のタブで開くと、同じ `PlaceOrder` の階層が開く

  > ✅ Automated — `packages/e2e/tests/at-4189-usecase-level-restore.spec.ts` › `the usecase level's URL opens it in another tab`

### AC-2: app と静的バンドルが同じ階層を開く

- [x] AT-C: 同じ id の usecase が 2 か所にあるとき、anchor は walk 順で最初の階層を指し、静的バンドルもその階層だけを出す

  > ✅ Automated — `packages/core/src/renderer/system-anchor-paths.test.ts` › `names the first level the walk reaches for a shared usecase id, which the bundle shows`

- [x] AT-D: 同梱の例すべてで、静的バンドルが出す `#krs-system-<id>` の階層は、どれも app が hash から開ける

  > ✅ Automated — `packages/core/src/renderer/system-anchor-paths.test.ts` › `finds each anchor in the node-path index or the anchor paths`

## 手動確認

N/A — 自動テストですべて覆っている
