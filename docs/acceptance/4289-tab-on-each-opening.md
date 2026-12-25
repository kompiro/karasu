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

### AC-2: 利用者が選んだタブは、次にファイルを開くまで変えない

- [x] AT-B: organization だけのファイルで System タブを押すと、そのまま System タブに残る

  > ✅ Automated — `packages/app/src/hooks/useAppViews.test.tsx` › `switches on each opening of a file with only the %s view` ／ `packages/app/src/hooks/useAutoSwitchView.test.ts` › `switches again when the same file is opened again (ADR-4289)`

### AC-3: 自動の切り替えは、空のタブを履歴に残さない

- [x] AT-C: `index.krs` から `teams.krs` を開いて Back すると `index.krs` に戻り、Forward すると `teams.krs` の Org タブが出る。利用者が押した System タブは、今までどおり履歴に入る

  > ✅ Automated — `packages/e2e/tests/at-4289-tab-on-each-opening.spec.ts` › `Back from a file the app chose the tab for leaves the file (AT-C)` ／ `packages/app/src/hooks/useAppViews.test.tsx` › `leaves no entry for the empty System tab the switch left`

## 手動確認

N/A — 自動テストですべて覆っている
