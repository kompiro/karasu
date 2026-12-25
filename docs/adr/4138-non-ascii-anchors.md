---
id: ADR-4138
title: ドリルダウンのアンカーは全言語の文字と数字を残し、2 つの id が共有するアンカーは最初のレベルだけが持つ
status: accepted
date: 2026-12-22
topic: navigation
refines: [ADR-1827]
related_to: [ADR-1094, ADR-2917, ADR-3113, ADR-4241]
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/renderer/svg-renderer.ts :: sanitizeId"
  - "symbol: packages/core/src/renderer/anchor-owner.ts :: systemAnchorOwners"
  - "symbol: packages/core/src/renderer/anchor-owner.ts :: orgAnchorOwner"
  - "symbol: packages/core/src/renderer/anchor-ids.ts :: modelAnchorIds"
  - "symbol: packages/core/src/renderer/anchor-ids.ts :: anchorIdIndex"
  - "symbol: packages/core/src/renderer/anchor-ids.ts :: anchorPathIndex"
  - "grep: docs/spec/diagnostics.md :: drill-anchor-shared"
  - "file: docs/spec/permalink.md"
  - "file: docs/acceptance/4138-non-ascii-anchors.md"
---

# ADR-4138: ドリルダウンのアンカーは全言語の文字と数字を残し、2 つの id が共有するアンカーは最初のレベルだけが持つ

- **日付**: 2026-12-22
- **ステータス**: 決定済み
- **関連**:
  - Issue [#4138](https://github.com/kompiro/karasu/issues/4138)
  - 実装 PR [#4157](https://github.com/kompiro/karasu/pull/4157)
  - kompiro の判断: [comment 7912002337](https://github.com/kompiro/karasu/pull/4157#issuecomment-7912002337)、[comment 7914708286](https://github.com/kompiro/karasu/pull/4157#issuecomment-7914708286)
  - アンカー contract: `docs/spec/permalink.md`（+ `.ja.md`）、診断: `docs/spec/diagnostics.md` の `drill-anchor-shared`（KRS119）
  - 受け入れ条件: `docs/acceptance/4138-non-ascii-anchors.md`
  - 関連 ADR: [ADR-1827](1827-permalink-deep-element.md)（アンカーの文法）、[ADR-1094](1094-active-view-url-hash.md)（URL の hash）、[ADR-2917](2917-multi-system-root-same-id-nodes.md)・[ADR-3113](3113-top-level-same-id-drill.md)（同じ id のノード。静的バンドル側は #2933）
  - 関連 TPL: TPL-1827、TPL-1352、TPL-2075
  - 残した問題: #4149（2 つの organization が同じ id の team を持つ）、kompiro/adr-tools#43（percent-encode されたアンカーの検査）

## 背景

アンカー `#krs-<view>-<id>` は `sanitizeId` が id を書き換えて作る。`main` は ASCII の英数字と `_` `-` だけを残し、
ほかの文字を `_` にしていた。そのため同じ文字数の日本語の id（`編集` と `公開`）がどちらも `#krs-system-__` になり、
静的 SVG ではあるカードが別のカードの中身を開いた（`examples/ja/multi-file-system/` では 4 つのレベルが 1 つの
アンカーを共有していた）。

文字を残しても、記号だけが違う id（`a/b` と `a.b`、`受注・発注` と `受注/発注`）は同じアンカーになる。また app は
hash のアンカー形を id で引いていたので、記号を書き換えた id のリンクは開けなかった。

## 決定

1. **アンカーの文字**: `sanitizeId` は全言語の文字・結合記号・数字（`\p{L}\p{M}\p{N}`）と `_` `-` を残し、それ以外を
   `_` にする。ASCII だけの id のアンカーは変わらない。
2. **古いリンク**: 日本語の id が `_` になっていた古いリンク（`#krs-system-__`）は救済しない。そのアンカーを持つ id が
   モデルに 1 つだけあればそれを開き、そうでなければトップレベルを開く（kompiro、2026-12-16）。
3. **共有されるアンカー（静的 SVG）**: アンカーはビュー（system・entity・org）ごとに割り当て、最初に書かれるレベルが持つ。
   もう一方のカードはリンクなしで描く（#2933 の同じ id と同じ扱い）。最初のレベルを残すので、ASCII だけの id どうしが
   共有するアンカーの公開済みリンクは、静的 SVG では `main` と同じノードを開く。`main` で ASCII でない id と共有して
   いたアンカー（`a編集` と `a__` がどちらも `#krs-system-a__`）は、いまは ASCII の id（`a__`）だけが持つので、
   `main` で最初に書かれていた別のノードではなく、その id のノードを開く。`main` でも同じアンカーを 2 回書いていた場合（トップレベルと system の
   ノードが同じ path を持つ、id が `root` など）も 1 回にする。
4. **診断**: アンカーを失ってレベルが書かれないノードと、id が `root` のノードを `drill-anchor-shared`（KRS119、warning）
   で報告する。同じ id のノード（#2933）は報告しない（kompiro、2026-12-17）。
5. **app の解決**: core の `modelAnchorIds` がビューごとにモデルの全 id（`system` は usecase・entity を含む論理と物理の
   木、`org` は organization・team・member）を返し、`anchorIdIndex` がアンカーから id を引く。app は
   `anchorPathIndex` で、id そのものとアンカー形の両方で引ける索引を履歴の hook に渡す。2 つの id が共有するアンカーは
   トップレベルを開く。ASCII の `a_b` と `a/b` が並ぶモデルでも同じで、`main` が `a_b` を開いていたリンクは
   トップレベルを開く（kompiro、comment 7912002337 の (b) と comment 7914708286）。
6. **hash**: `location.hash` が percent-encode して返す id を `parseHash` が decode する。2 つの hash は `parseHash` が
   読んだ結果で比べ、encode された `:` は id の一部のままにする。

## 理由

- リンクが作られた先と違うノードを開かないことを優先した。静的 SVG ではアンカーを持たないカードにリンクを付けず、
  app では共有されたアンカーから 1 つを推測しない。推測すると、作られた先と違うノードを開くことがある。トップレベルなら少なくとも誤った中身は見せない。
- 最初のレベルを残すのは、ブラウザが `main` でもそのレベルを開いていたからで、記号だけが違う id どうしの公開済みリンクの行き先が変わらない。
- 書かれないレベルは黙って消えると気づけないので、診断で知らせる（TPL-2075）。
- id の一覧をビューごとに分けるのは、org の id と system の id を 1 つにすると、team とアンカー形が同じ service の
  リンクがトップレベルを開き、静的 SVG（service を開く）と食い違うため（TPL-1352）。

## 却下した案

- **ASCII だけを残し、日本語の id は別の形（ハッシュ値や連番）にする**: リンクを見ても行き先が読めない。kompiro が
  「全言語の文字と数字」を選んだ。
- **古い `__` のリンクを救済する**: どのノードを指していたかが失われているので、正しく復元できない。
- **app は `main` のまま、アンカー形を引かない**: 記号を書き換えた id のリンクが再読み込みで開けない。
- **`nodePathIndex` をアンカー形で引く**: usecase を持たない（#4189）ので、usecase のリンクが別の domain を開きうる。
- **org と system の id を 1 つの一覧にする**: 上の理由のとおり、別のビューの id がリンクを塞ぐ。
- **書かれないレベルにも `boundary-membership-not-drawn` を出し続ける**: 描画がファイルに無いのに描画の診断を出すことに
  なる。#2933 以来、同じ id のレベルもそうしている（kompiro、comment 7912002337）。
- **#4149 をこの決定に含める**: org ビューの path には organization の段が core（`extractOrgView`、ドリルの walk）にも
  app（`viewPath`、`orgPathIndex`、hash）にも無く、2 つの team を分けるにはリンクの文法の判断が要る。規模が大きいので
  #4149 に残した。
- **app にもバンドルの診断を出す**: app はバンドルの診断を捨てており、これは PR #4157 以前からすべてのバンドル診断に
  当てはまる。`karasu check` と `karasu render` が報告するので、この決定では扱わない。
