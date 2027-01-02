---
type: product
---

# AT: 別の organization にある同じ id の team が、それぞれ自分の中身を開く（#4149）

- **日付**: 2026-12-22
- **関連 Issue**: [#4149](https://github.com/kompiro/karasu/issues/4149)
- **Related TPLs**: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（team のパスが organization の次元を運ぶ）、[TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md)（静的バンドルと app が同じ team を開く）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id のカードが 2 枚あるときの着地点）、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)（`buildDrillDownSvgOrg` と `buildAllViewsSvg` の両方で同じ検査）
- **対象ファイル**: `packages/core/src/view/org-view-extract.ts`（org のパスの読み方と、id からパスを引く索引）、`packages/core/src/renderer/org-renderer.ts`（カードのパスとリンク）、`packages/core/src/diff/org-view-diff.ts`（比較する team の組）、`packages/app/src/hooks/`（`useAppViews`・`useBreadcrumbs`・`useOutline`）

> team の id が一意なのは 1 つの organization の中だけである。org view は team を organization の無いパス（`["T"]`）で引いていたので、2 つ目の organization の `T` はどこからも開けず、カードを開くと 1 つ目の中身が出ていた。

## 入力

```krs
organization A { team T { member x {} } }
organization B { team T { member y {} } }
```

## 受け入れ条件

### AC-1: app で、どちらの team も自分の中身を開く

- [x] AT-A: org view の `B` の `T` のカードを開くと `y` だけが描かれ、パンくずの根元は `B` になる。`A` の `T` のカードを開くと `x` だけが描かれる

  > ✅ Automated — `packages/e2e/tests/at-4149-same-id-teams.spec.ts` › `each team's card opens its own contents`

- [x] AT-B: Outline の行を開くと、その行の organization の team が開く

  > ✅ Automated — `packages/app/src/hooks/useOutline.test.ts` › `org: drills %s under %j to %j`

### AC-2: 静的バンドルのカードは、自分の階層にだけリンクする

- [x] AT-C: `A` の `T` の階層は `x` を、`B` の `T` の階層は `y` を描き、カードはそれぞれ自分の階層にリンクする（[#4241](https://github.com/kompiro/karasu/issues/4241) でアンカーが organization を名乗るまでは、階層は 1 つで `B` の `T` のカードはリンクを持たなかった）。`B` の `T` の下にある team の戻るボタンは `B` の `T` に戻る

  > ✅ Automated — `packages/core/src/renderer/org-same-id-teams.test.ts` › `links each card to its own level only (%s)`

- [x] AT-D: 全階層を縦に並べた SVG は、両方の team の中身を、organization の名前の付いた帯に描く

  > ✅ Automated — `packages/core/src/renderer/org-same-id-teams.test.ts` › `stacks each team's own contents, in a band that names its organization`

### AC-3: app と静的バンドルが、同じアンカーで同じ team を開く

- [x] AT-E: 2 つの team が共有するアンカーは、静的バンドルが階層を出した team（walk 順で最初の、中身のある team）を指す

  > ✅ Automated — `packages/core/src/renderer/org-same-id-teams.test.ts` › `names the level the static bundle opens, by either form: %s`

- [x] AT-F: `A` の `T` を開いて再読み込みすると、`#krs-org-A.T` から同じ `x` の階層が開く

  > ✅ Automated — `packages/e2e/tests/at-4149-same-id-teams.spec.ts` › `the first team reopens after a reload`

### AC-4: 比較でも、team を自分自身と比べる

- [x] AT-G: `B` の `T` だけを変えた 2 つの版を比べると、`A` の `T` は変更なし、`B` の `T` だけが変更ありになる

  > ✅ Automated — `packages/core/src/renderer/org-same-id-teams.test.ts` › `compares each team with itself, not with the other organization's`

- [x] AT-H: organization の名前を変えただけの team は、変更なしのまま比べられる

  > ✅ Automated — `packages/core/src/renderer/org-same-id-teams.test.ts` › `still compares a team whose organization was renamed or that moved`

## 手動確認

N/A — 自動テストですべて覆っている
