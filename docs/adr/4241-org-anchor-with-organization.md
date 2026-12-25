---
id: ADR-4241
title: team のアンカーは organization と team の id で書き、team の id だけの形は読むために残す
status: accepted
date: 2026-12-25
topic: navigation
authors: [kompiro]
refines: [ADR-1827, ADR-4138]
related_to: [ADR-766, ADR-2088, ADR-2714, ADR-2917, ADR-4237]
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/renderer/svg-renderer.ts :: orgAnchorId"
  - "symbol: packages/core/src/renderer/anchor-ids.ts :: buildOrgAnchorIndex"
  - "grep: packages/core/src/renderer/drill-down-svg.ts :: class=\"krs-anchor\""
  - "symbol: packages/app/src/hooks/useOrgHashRespelling.ts :: useOrgHashRespelling"
  - "symbol: packages/app/src/state/app-reducer.ts :: AUTO_SWITCH_VIEW"
  - "file: docs/acceptance/4241-org-anchor-with-organization.md"
---

# ADR-4241: team のアンカーは organization と team の id で書き、team の id だけの形は読むために残す

- **日付**: 2026-12-25
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4241](https://github.com/kompiro/karasu/issues/4241)。Design PR [#4264](https://github.com/kompiro/karasu/pull/4264)、実装 PR [#4290](https://github.com/kompiro/karasu/pull/4290)
  - kompiro の回答: [organization を名乗るアンカーを足す](https://github.com/kompiro/karasu/pull/4239#issuecomment-7972414618)、[実装で Design Doc から変えた 2 点](https://github.com/kompiro/karasu/pull/4290#issuecomment-8064107243)（決定 3 と 4）
  - [ADR-1827](1827-permalink-deep-element.md)（アンカーの文法）、[ADR-4138](4138-non-ascii-anchors.md)（共有されるアンカー。org ビューで当たる範囲を狭める）、[ADR-4237](4237-same-id-team-keys.md)（team のキー）、[ADR-2714](2714-deploy-container-id-injective.md)（衝突したときだけ id を変える案の却下）、[ADR-2917](2917-multi-system-root-same-id-nodes.md)（system ビューの同じ id のノード）、[ADR-2088](2088-node-reference-path-notation.md)（`.` でつなぐノード参照）、[ADR-766](766-auto-switch-empty-views.md)（タブの自動切り替え。決定 6 が条件を 1 つ足す）
  - TPL: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md)、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)、[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)、[TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md)
  - 仕様: `docs/spec/permalink.md`（+ `.ja.md`）。AT: [`docs/acceptance/4241-org-anchor-with-organization.md`](../acceptance/4241-org-anchor-with-organization.md)
  - 残した問題: [#4286](https://github.com/kompiro/karasu/issues/4286)（`svgo` を通すとリンクの `href` が消える）、[#4289](https://github.com/kompiro/karasu/issues/4289)（org だけのファイルの後に system のあるファイルを開くと空のタブになる）

## 背景

team の id が一意なのは 1 つの organization の中だけである。2 つの organization がそれぞれ team `T` を持つと、どちらのアンカーも `#krs-org-T` だった。

```krs
organization A { team T { member x {} } }
organization B { team T { member y {} } }
```

app で `B` の `T` を開いて再読み込みすると、`A` の `T` が開いた。静的 SVG では `B` の `T` のカードにリンクが無く、`y` はどの階層にも出なかった。id が `tree` や `root` の team も、再読み込みすると Tree View や最上位が開いた。

アンカーは外に配られるリンクの形なので、今ある `#krs-org-<id>` のリンクの行き先は変えられない。

## 決定

**team のアンカーは `#krs-org-<organization>.<team>` と書く。`#krs-org-<team>` は、今までと同じものを開く形として読み続ける。**

1. **形**: 2 つの id をそれぞれ `sanitizeId` に通し、`.` でつなぐ。途中の team は書かない。app の URL、共有リンク、静的 SVG の階層・カード・戻るボタンが同じ形を使う。共有リンクの payload には `ShareTarget.organization` を足し、`node` は team の id のままにする。`organization` の無い payload は、`#krs-org-<node>` と同じものを開く。
2. **いつ書くか**: 同じ id の team があるかどうかによらず、すべての team に書く。例外は決定 4 だけである。
3. **静的 SVG で以前のリンクを受ける場所**: 階層の `id` は新しい形にする。今まで `#krs-org-<team>` で開いていた階層だけは、その中で図を包むグループに `id="krs-org-<team>"` を付ける（同じ id の team が複数あれば、中身のある最初の 1 つ）。CSS は、そのグループが `:target` のときに外側の階層を出す。
4. **新しい形が 2 つの team を指すとき**: organization `x/y` と `x_y` がどちらも team `T` を持つと、新しい形はどちらも `#krs-org-x_y.T` になり、app では最上位が開く。以前の形がその team を開くなら、app は以前の形で書く。これに伴い、次の 2 つも決める。
   - app は URL を書くときに、開いているモデルを見る。編集で書く形が変わったときと、戻る・進むなどで以前の形に着いたときは、履歴に項目を足さずに URL を直す
   - URL が以前の形のときに作った共有リンクには、`ShareTarget.organization` を入れない
5. **ADR-4138 の決定 3 と 4 が org ビューで当たる範囲**: 新しい形のアンカーを共有するのは、organization と team の id が、`sanitizeId` の後に両方とも同じになる team だけである。別々の organization の `a/b` と `a_b`、id が `root` の team は、それぞれ階層を持ち、`drill-anchor-shared` で報告しない。以前の形を読むときの共有は、ADR-4138 のままである。
6. **system の無いファイルを開いたときのタブの自動切り替え**（`AUTO_SWITCH_VIEW`）: system 以外のタブがすでに開いていれば何もしない。リンクから復元した team の階層を、切り替えが消していたためである。
7. **system ビューは含めない**: 同じ id のノードのアンカーは、ADR-2917 が先送りしたままにする。

## 理由

- **いつも新しい形を書くのは、リンクの行き先をほかの organization の増減で変えないため。** 以前の形では、`A` の `T` のリンクを配った後に、`T` を持つ organization が前に加わると、同じリンクが別の team を開く。ADR-4237 が team のキーをいつもパスにしたのと同じ理由である。
- **区切りの `.` は、`sanitizeId` を通した id に残らない。** `-` と `_` は id に使えるので、区切りにすると id が `B-T` の team と区別できない。`.` は `.krs` のノード参照と同じ書き方でもある。
- **途中の team を書かないので、team を別の親の下へ移してもリンクが切れない。** team の id は organization の中で一意なので、organization と team の id で 1 つに決まる（例外は「影響」の最後）。
- **決定 3 で空の要素を使わないのは、`svgo` が空のグループを消すため。** Design Doc は空の要素で受ける形だった。`docs/tools/cli.md` は書き出した SVG を `svgo` に通す使い方を勧めているので、通した後に以前のリンクが開かなくなる。
- **決定 4 の例外は、開けるリンクを開けないリンクに書き換えないため。** いつも新しい形を書くと、`#krs-org-T` で開いた team の URL が、再読み込みで最上位を開くものに変わる。

## 却下した案

- **以前の形が別のものを開くときだけ、新しい形を書く**: URL は短いままだが、ある team の URL がほかの organization の中身で変わる
- **organization から team までのパスをすべて書く（`#krs-org-B.P.T`）**: 途中の team は区別に要らず、team を移すとリンクが切れる
- **`#krs-org-T?org=B`**: 静的 SVG は fragment の全体を要素の `id` と比べるので、開けない
- **`teamKey` の文字列（`["B","T"]`）をそのまま使う**: 引用符と括弧が URL でエンコードされ、読めない
- **以前の形の階層を複製して 2 つ書く**: 図の中の要素が重複し、ファイルが org の図の分だけ大きくなる

## 影響

- org ビューの URL と、静的 SVG の org の階層の `id` と `href` が、すべてのモデルで変わる。図の見た目は変わらない
- 書き出した SVG の `krs-org-<team>` をスクリプトや CSS で引くと、階層ではなく、その中で図を包むグループが見つかる（今まで見つかっていた team の分だけ）
- organization の id を変えると、新しい形のリンクは切れる
- 新しい形のリンクは、前の版の app や、前の版で書き出した SVG ではその team を開かない
- 手で書いた `#krs-org-A.T` は、id が `"A.T"` の team を開くことがあった。organization `A` に team `T` があれば、そちらを開くように変わる。karasu はこの綴りを書かない
- 残る制限: 新しい形も以前の形もその team を開かないとき（決定 4 の例で、もう一方の `T` など）、再読み込みすると、その team は開かない
- 残る制限: 1 つのファイルに同じ id の `organization` ブロックが 2 つあり、それぞれが team `T` を持つと、新しい形でも分けられず、最初のものを開く（PR [#4239](https://github.com/kompiro/karasu/pull/4239) で直さないと決めた）
