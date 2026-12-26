---
type: product
---

# AT: ファイルを開くたびに、そのファイルに描くもののあるタブで開く（#4289）

- **日付**: 2026-12-25
- **関連 Issue**: [#4289](https://github.com/kompiro/karasu/issues/4289)
- **設計 (ADR)**: [ADR-4289](../adr/4289-auto-switch-once-per-opening.md)、[ADR-766](../adr/766-auto-switch-empty-views.md)（タブの優先順位）
- **Related TPLs**: [TPL-1534](../test-perspectives/TPL-1534-cancel-stale-async-effect-results.md)（前のファイルの結果で判断しない）
- **対象ファイル**: `packages/app/src/hooks/`（`useAutoSwitchView.ts`・`useAppViews.ts`・`useSystemView.ts`・`useHistoryNavigation.ts`）、`packages/app/src/state/app-reducer.ts`

> organization だけのファイルの次に `system` のあるファイルを開くと、前のファイルの情報でタブを選び、空の Org タブで開いた。organization だけのファイルをもう一度開くと、空の System タブで開くことがあった。

## 入力

`index.krs`:

```krs
system Shop { service Orders {} }
```

`teams.krs`:

```krs
organization Acme { team Platform { member x {} } }
```

`prod.krs`:

```krs
deploy Production { oci "web" { realizes Storefront } }
```

## 受け入れ条件

### AC-1: どの順に開いても、描くもののあるタブで開く

- [x] AT-A: ファイルツリーで `teams.krs`、もう一度 `teams.krs`、`look.krs.style`、`index.krs`、`teams.krs`、`prod.krs`、`index.krs`、`prod.krs` の順にクリックすると、`teams.krs` と `look.krs.style` では Org、`index.krs` では System、`prod.krs` では Deploy のタブが開き、それぞれの図が出る

  > ✅ Automated — `packages/e2e/tests/at-4289-tab-on-each-opening.spec.ts` › `each opening of a file lands on a tab with something to show (AT-A)` ／ `packages/app/src/hooks/useAppViews.test.tsx` › `switches on each opening of a file with only the %s view`

- [x] AT-E: organization だけの `index.krs` を開いて削除し、`index.krs` を作り直して `system` を書くと、System タブに図が出る

  > ✅ Automated — `packages/e2e/tests/at-4289-tab-on-each-opening.spec.ts` › `a file made again under a deleted name opens on its own tab (AT-E)` ／ `packages/app/src/hooks/useAppViews.test.tsx` › `judges a file made again at the same path by its new content`

### AC-2: 自動で切り替えた後に利用者が選んだタブは、次にファイルを開くまで変えない

- [x] AT-B: organization だけのファイルで System タブを押すと、そのまま System タブに残る。Back で戻ったファイルでも同じ

  > ✅ Automated — `packages/e2e/tests/at-4289-tab-on-each-opening.spec.ts` › `the System tab chosen after Back stays (AT-B)` ／ `packages/app/src/hooks/useAppViews.test.tsx` › `switches on each opening of a file with only the %s view` ／ `packages/app/src/hooks/useAutoSwitchView.test.ts` › `switches again when the same file is opened again (ADR-4289)`、`has no switch left for an opening already on another tab`

### AC-3: ファイルを開いたときの自動の切り替えは、空のタブを履歴に残さない

- [x] AT-C: `index.krs` から `teams.krs` を開いて Back すると `index.krs` に戻り、Forward すると `teams.krs` の Org タブが出る。`teams.krs` をもう一度クリックしても履歴の項目は増えない。利用者が押した System タブは、今までどおり履歴に入る

  > ✅ Automated — `packages/e2e/tests/at-4289-tab-on-each-opening.spec.ts` › `Back from a file the app chose the tab for leaves the file (AT-C)` ／ `packages/app/src/hooks/useAppViews.test.tsx` › `leaves no entry for the empty System tab the switch left`、`adds no entry when the open file is opened again on the same tab`

- [x] AT-D: `teams.krs` を開いてすぐ、Org タブに切り替わる前に Back し、Forward すると、Org タブが出る

  > ✅ Automated — `packages/e2e/tests/at-4289-tab-on-each-opening.spec.ts` › `Forward to a file left before its tab was chosen lands on that tab (AT-D)` ／ `packages/app/src/hooks/useHistoryNavigation.test.ts` › `keeps the tab the app switched to before the index was in`

## 手動確認

N/A — 自動テストですべて覆っている
