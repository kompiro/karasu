---
type: product
---

# AT: 日本語の id を持つノードが、それぞれ自分のリンクを持つ（#4138）

- **日付**: 2026-12-16
- **関連 Issue**: [#4138](https://github.com/kompiro/karasu/issues/4138)
- **関連 ADR**: [ADR-1827](../adr/1827-permalink-deep-element.md)（アンカー文法は `anchorId` 1 つ）
- **関連 spec**: [`docs/spec/permalink.md`](../spec/permalink.md)
- **Related TPLs**: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md)（静的 SVG とアプリで 1 つの文法。AC-1・AC-3）、[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（外へ出すキーのエンコードが別の id を同じ文字列にしない。AC-1）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（1 つのアンカーを 2 つのノードが名乗るときの着地点。AC-1）、[TPL-1842](../test-perspectives/TPL-1842-restore-state-survive-later-reset.md)（hash からの復元。AC-3）
- **対象ファイル**:
  - `packages/core/src/renderer/svg-renderer.ts`（`sanitizeId`）
  - `packages/core/src/renderer/anchor-owner.ts`（1 つのアンカーを持つノードの決定）、`packages/core/src/renderer/drill-down-plan.ts`（書き出すレベルの一覧）
  - `packages/app/src/hooks/history-hash.ts`（`buildHash`・`parseHash`・`isSameHash`）、`packages/app/src/hooks/useHistoryNavigation.ts`
  - `packages/app/src/render/share-page.ts`（`/s` からアプリへのアンカーの受け渡し）

> `sanitizeId` は ASCII の英数字と `-` `_` 以外をすべて `_` に置き換えていたので、`編集` と `公開` がどちらも `#krs-system-__` になり、静的 SVG では `公開` のカードが `編集` の中身を開いた。アプリでは、日本語の id のノードに入って再読み込みすると最上位に戻った。すべての言語の文字と数字を残し、ブラウザがエンコードした形も読む。ASCII だけの id のリンクは変わらない。

## 受け入れ条件

### AC-1: 静的 SVG のカードは自分の中身を開く

- [x] AT-A: 文字数が同じ日本語の id の domain を 2 つ持つモデルで、カードのリンクとレベルのアンカーが別々になり、それぞれのレベルが自分の中身を出す。entity ビューと org の team も同じ

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › buildDrillDownSvg: non-ASCII ids of one length (#4138) › opens each card's own level ／ buildAllViewsSvg: … › opens each card's own level ／ … › gives the entity views their own anchors too ／ opens each team's own level in the org view (#4138)

- [x] AT-B: ブラウザで全ビューの SVG を開き、`公開` のカードを押すと `公開` の中身、`編集` のカードを押すと `編集` の中身だけが見える

  > ✅ Automated — `packages/e2e/tests/at-4138-non-ascii-anchors.spec.ts` › each card of the static SVG opens its own level (AT-B)

- [x] AT-C: 同梱のすべての example で、1 つの SVG の中に同じアンカーが 2 回出ない。`ja/multi-file-system/index.krs` の `編集` と `公開` は別のアンカーを持つ

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › every shipped example › emits each anchor once ／ … › ja/multi-file-system: the domains that shared #krs-system-__ have their own levels

- [x] AT-D: 記号だけが違う id（`受注/発注` と `受注・発注`）は 1 つのアンカーを共有するが、レベルは 1 つで、もう一方のカードはリンクを持たずに描かれる（別のノードの中身を開かない）

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › buildDrillDownSvg: non-ASCII ids of one length (#4138) › never links a card to the level of an id that differs only in symbols ／ buildAllViewsSvg: … › never links a card to the level of an id that differs only in symbols

- [x] AT-J: 記号だけが違う id のノードがあっても、entity ビューは自分の `#krs-entity-…` を失わない。戻るボタンは自分の親のレベルへ向く

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › buildDrillDownSvg: non-ASCII ids of one length (#4138) › keeps the entity view of a domain whose anchor %s would share ／ … › points the back button of an entity view at a level of its own path ／ buildAllViewsSvg: 同じ 2 件

- [x] AT-M: 階層を持つはずのノード（子や entity を持ち、ドリルダウンで開けるノード）が自分のレベルを持たないとき、`drill-anchor-shared` の警告で報告する（system・entity・org のどのビューでも）。記号だけが違う id の組では、最初に書いた階層を持つ方は報告せず、レベルを書かれなかった方を報告する。id が `root` の system・entity のノードは常に報告する。もともと階層を持たないノードは、アンカーを共有していても報告しない。同じ id のノード（#2933）は報告しない

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › buildDrillDownSvg: non-ASCII ids of one length (#4138) › never links a card to the level of an id that differs only in symbols ／ … › keeps #krs-system-q on the node it named when an id repeats at two depths ／ opens each team's own level in the org view (#4138) ／ leaves a node whose id is root without a level of its own ／ writes each anchor once for %s ／ `packages/i18n/src/render-diagnostic.test.ts` › drill-anchor-shared with the top level › names the top level in %s

### AC-2: ASCII だけの id のリンクは変わらない

- [x] AT-I: ASCII の id のアンカーが、公開済みのリンクと同じ文字列になる（`order/svc` は `order_svc`、`Edit a draft` は `Edit_a_draft` など）。ASCII の 128 文字すべてで、置き換わるかどうかが今までと同じ

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › sanitizeId › leaves the anchor of the ASCII id %s as it was ／ … › maps each ASCII character as it always has

- [x] AT-K: 記号だけが違う ASCII の id が別々の深さにあるとき、共有する `#krs-system-a_b`・`#krs-org-a_b` は今までと同じレベルを開く

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › buildDrillDownSvg: non-ASCII ids of one length (#4138) › leaves a shared ASCII anchor on the level it opened, whatever the depth ／ buildAllViewsSvg: … 同じ ／ leaves a shared ASCII anchor of two teams on the level it opened (#4138)

- [x] AT-L: 1 つの SVG に同じアンカーを 2 回書かない。トップレベルのノードとシステムの中のノードが同じ経路になるとき、トップレベルに同じ id のノードが 2 つあるとき、深さの違う同じ id の team でも、最初に書いていたレベルだけを残す。id が `root` のノードはレベルもカードのリンクも持たない（`#krs-system-root`・`#krs-entity-root` はアプリでも最上位を開く）。org の team は、アンカーが organization を名乗るので、id が `root` でも自分のレベルを持つ（[#4241](https://github.com/kompiro/karasu/issues/4241)）

  > ✅ Automated — `packages/core/src/renderer/anchor-non-ascii.test.ts` › writes each anchor once for %s ／ leaves a node whose id is root without a level of its own ／ writes the anchor of two teams of one id at two depths once

### AC-3: アプリは日本語の id のリンクを開く

- [x] AT-E: `公開` に入って再読み込みすると `公開` のまま開き、戻ると親、進むと `公開` が開く。再読み込みで履歴の項目は増えない

  > ✅ Automated — `packages/e2e/tests/at-4138-non-ascii-anchors.spec.ts` › a reload, Back and Forward keep the drilled domain (AT-E) ／ `packages/app/src/hooks/useHistoryNavigation.test.ts` › a drill into a non-ASCII id (#4138) › is restored from its hash without a history entry ／ … › adds one entry, and none when the same place is written again

- [x] AT-F: `公開` に入ったまま「現在の表示へのリンク」を共有すると、開いた先も `公開` になる

  > ✅ Automated — `packages/e2e/tests/at-4138-non-ascii-anchors.spec.ts` › a link shared while drilled in opens the same domain (AT-F)

- [x] AT-G: `/s` の共有ページは、エンコードされた日本語のアンカーをアプリに渡す

  > ✅ Automated — `packages/app/src/render/share-page.test.ts` › buildSharePage › bounces #%s to the SPA with its anchor

- [x] AT-H: 記号が置き換わったリンク（`#krs-system-受注_発注`）は、再読み込みでも戻る・進むでも、元の id（`受注・発注`）のノードを開く。org view でも同じ。モデルのほかの id（usecase を含む）が同じアンカーを持つときは、別のノードを開かずに最上位を開く。以前の形のリンク（`#krs-system-__`）も、アンカーの形が `__` になる id がちょうど 1 つある場合を除き、最上位を開く。壊れたエンコードでも例外を出さない

  > ✅ Automated — `packages/app/src/hooks/useHistoryNavigation.test.ts` › a drill into a non-ASCII id (#4138) › %s with the ids %j opens %j ／ opens a node with a symbol on Back and Forward, and in the org view ／ a hash with a non-ASCII id (#4138) › keeps a % that starts no valid sequence instead of throwing ／ `packages/app/src/hooks/useAppViews.test.tsx` › useAppViews — a hash with a replaced symbol › restores %s to %j ／ `packages/core/src/renderer/anchor-ids.test.ts` › anchorIdIndex › finds the id of every element anchor the example bundles draw

## 手動確認

N/A — 自動テストですべて覆っている。
