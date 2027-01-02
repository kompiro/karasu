---
type: product
---

# AT: 同じ id の team が、それぞれ自分のリンクを持つ（#4241）

- **日付**: 2026-12-24
- **関連 Issue**: [#4241](https://github.com/kompiro/karasu/issues/4241)
- **関連 ADR**: [ADR-1827](../adr/1827-permalink-deep-element.md)（アンカーの文法は 1 つ）、[ADR-4138](../adr/4138-non-ascii-anchors.md)（共有されるアンカーの扱い）、[ADR-4241](../adr/4241-org-anchor-with-organization.md)
- **関連 spec**: [`docs/spec/permalink.md`](../spec/permalink.md)
- **Related TPLs**: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md)（app と静的 SVG が同じ形を読み書きする）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（以前の形の着地点）、[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（アンカーが organization の次元を運ぶ）、[TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md)（書いたアンカーが同じ team に戻る）、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)（共有 payload の `organization` を検証する）
- **対象ファイル**: `packages/core/src/renderer/`（`svg-renderer.ts` の `orgAnchorId`、`anchor-ids.ts` の `buildOrgAnchorIndex`、`anchor-owner.ts`、`drill-down-svg.ts`）、`packages/app/src/hooks/`（`history-hash.ts`・`useHistoryNavigation.ts`・`useShareDialog.ts`・`useAppViews.ts`）、`packages/app/src/utils/inline-share.ts`、`packages/app/src/render/share-page.ts`

> team のアンカーは `#krs-org-<team>` だったので、`A` の `T` と `B` の `T` が同じリンクになり、`B` の `T` で再読み込みすると `A` の `T` が開いた。静的 SVG では `B` の `T` のカードにリンクが無かった。

## 入力

```krs
organization A { team T { member x {} } }
organization B { team T { member y {} } }
```

## 受け入れ条件

### AC-1: app で、どちらの team のリンクも自分の team を開く

- [x] AT-A: `B` の `T` を開くと URL が `#krs-org-B.T` になり、再読み込みでも、戻る・進むでも `y` が出る。再読み込みで履歴の項目は増えない

  > ✅ Automated — `packages/e2e/tests/at-4241-org-anchor.spec.ts` › `the second team reopens on a reload, and on Back and Forward (AT-A)`

- [x] AT-B: id が `tree` と `root` の team を開いて再読み込みすると、その team が出る（Tree View や最上位にならない）

  > ✅ Automated — `packages/e2e/tests/at-4241-org-anchor.spec.ts` › `a team whose id is ${id} reopens on a reload (AT-B)`

- [x] AT-C: `B` の `T` を開いたまま共有したリンクは、`B` の `T` を開く。`/s` の共有ページも、organization を含むアンカーを app に渡す

  > ✅ Automated — `packages/e2e/tests/at-4241-org-anchor.spec.ts` › `a shared link opens the team it was made on (AT-C, AT-D)` ／ `packages/app/src/render/share-page.test.ts` › `bounces #%s to the SPA with its anchor`

### AC-2: 今あるリンクは、今までと同じ team を開く

- [x] AT-D: app で `#krs-org-T` を開くと `x` が出て、URL は `#krs-org-A.T` に直り、履歴の項目は増えない。`organization` を持たない共有済みのリンクも `A` の `T` を開く

  > ✅ Automated — `packages/e2e/tests/at-4241-org-anchor.spec.ts` › `the older link opens the first team, and adds no entry (AT-D)` ／ … › `a shared link opens the team it was made on (AT-C, AT-D)` ／ `packages/app/src/hooks/useHistoryNavigation.test.ts` › `respells the older form Back lands on, and adds no entry`

- [x] AT-E: 静的 SVG を `#krs-org-T` で開くと、`A` の `T` の階層だけが出る

  > ✅ Automated — `packages/e2e/tests/at-4241-org-anchor.spec.ts` › `each card of the static SVG opens its own level, and so does an older link (AT-E, AT-F)` ／ `packages/core/src/renderer/org-same-id-teams.test.ts` › `keeps an older link on the level it opened` ／ `packages/cli/src/svgo-pipe.e2e.test.ts` › `keeps the bundled all-views output navigable (ids and <style> intact): %s`（`svgo` を通した後も残る）

### AC-3: 静的 SVG のどのカードも、自分の階層を開く

- [x] AT-F: `B` の `T` のカードを押すと `y` の階層が開き、戻るボタンで最上位に戻る

  > ✅ Automated — `packages/e2e/tests/at-4241-org-anchor.spec.ts` › `each card of the static SVG opens its own level, and so does an older link (AT-E, AT-F)` ／ `packages/core/src/renderer/org-same-id-teams.test.ts` › `links each card to its own level only (%s)`

- [x] AT-G: 同梱のすべての example で、静的 SVG が書く team のアンカーは app が書く hash と同じ文字列で、以前の形の要素は app が同じ形で開く team の階層にある

  > ✅ Automated — `packages/app/src/permalink-corpus.test.ts` › `emits for every element anchor the fragment the SPA builds for the same view and id` ／ … › `holds each older org anchor in the level of the team the SPA opens for it`

### AC-4: 記号だけが違う id は、どちらか分からないときに別の team を開かない

- [x] AT-H: `sanitizeId` を通すと organization と team の両方が同じになる 2 つの team では、app は最上位を開き、静的 SVG は最初の階層だけを書いて、もう一方を `drill-anchor-shared` で報告する。別々の organization にある `a/b` と `a_b` は、それぞれ自分の team を開く。以前の `#krs-org-<team>` が開く team では、app は URL をその形のまま書き、再読み込みで同じ team に戻る

  > ✅ Automated — `packages/core/src/renderer/anchor-ids.test.ts` › `opens the top level for an anchor %s share` ／ … › `tells apart ids that share the older form, in two organizations` ／ `packages/core/src/renderer/org-same-id-teams.test.ts` › `reports the team whose organization shares an anchor with another, and names it` ／ `packages/app/src/hooks/useHistoryNavigation.test.ts` › `writes the older form when only that one opens the team`

## 手動確認

N/A — 自動テストですべて覆っている
