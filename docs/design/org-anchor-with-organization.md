# org のアンカーに organization を入れ、同じ id の team がそれぞれ自分のリンクを持つ

- **日付**: 2026-12-24
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4241](https://github.com/kompiro/karasu/issues/4241)（organization を名乗るアンカーを足すことは [PR #4239 のコメント](https://github.com/kompiro/karasu/pull/4239#issuecomment-7972414618)で決定済み）
  - 前提の PR: [#4254](https://github.com/kompiro/karasu/pull/4254)（#4237。team のキーに organization を入れる）。実装はこのマージ後に始める
  - 関連 ADR: [ADR-1827](../adr/1827-permalink-deep-element.md)（アンカーの文法は 1 つ）、[ADR-4138](../adr/4138-non-ascii-anchors.md)（`sanitizeId` と、共有されるアンカーの扱い）、[ADR-2714](../adr/2714-deploy-container-id-injective.md)（衝突したときだけ綴りを変える案の却下）、[ADR-2917](../adr/2917-multi-system-root-same-id-nodes.md)（system ビューのアンカーに path を入れる案の先送り）、[ADR-2088](../adr/2088-node-reference-path-notation.md)（`.` でつなぐノード参照）
  - 関連 TPL: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md)、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)、[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)、[TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)
  - コード: `packages/core/src/renderer/{svg-renderer,anchor-ids,anchor-owner,drill-down-svg}.ts`、`packages/core/src/share/synthesize.ts`、`packages/app/src/hooks/{history-hash,useHistoryNavigation,useShareDialog,useAppViews}.ts`、`packages/app/src/utils/inline-share.ts`、`packages/app/src/render/share-page.ts`

## 背景・課題

team の id が一意なのは 1 つの organization の中だけである。2 つの organization がそれぞれ team `T` を持つと、どちらのアンカーも `#krs-org-T` になる。

```krs
organization A { team T { member x {} } }
organization B { team T { member y {} } }
```

`main`（`27296b761`）で確かめた。

| 操作                                     | 結果                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| app で `A` の `T` を開いて再読み込みする | `#krs-org-T`。`x` が出る（正しい）                                                                           |
| app で `B` の `T` を開いて再読み込みする | `#krs-org-T`。開いたときは `y`、再読み込みの後は `x`                                                         |
| 静的バンドルの階層                       | `krs-org-root` と `krs-org-T`（中身は `x`）だけ。`B` の `T` のカードにリンクは無く、`y` はどの階層にも出ない |

同じ形のアンカーから、もう 1 つ症状が出る。`organization A { team tree { … } team root { … } }` で、app で `tree` を開くと URL は `#krs-org-tree` に、`root` を開くと `#krs-org-root` になる。再読み込みすると、前者は Tree View、後者は最上位が開く。

## 制約・前提

- 今ある `#krs-org-<id>` のリンクは、今開く team を、app でも静的 SVG でも開き続ける
- app と静的 SVG は同じ形を読み書きする（TPL-1827）
- 静的 SVG は JavaScript を持たず、fragment と要素の `id` の一致だけで階層を選ぶ
- `sanitizeId` を通した id に残る文字は、全言語の文字・結合文字・数字と `-` と `_` である。`:` は highlight、`?` は `?file=` の区切りに使っている
- team の id は、入れ子の team も含めて organization 内で一意（`duplicate-team-id`、error）
- #4254 の `teamKey(path)` は、organization から始まる full path を、同じ id の有無によらずすべての team のキーにする。アンカーの形と規則はこれと矛盾させない
- 範囲外: style・badge・所有者の引き方（#4237）、`:<highlight>` に path を持たせること（#2935）

## 決めること 1: 形

**`#krs-org-<organization>.<team>`。** `<organization>` と `<team>` は、それぞれ `sanitizeId` を通した id である。上の例なら `#krs-org-A.T` と `#krs-org-B.T` になる。

- `.` は `sanitizeId` の後の id に残らないので、id に何が入っていても区切りは 1 通りに読める。karasu が書く `#krs-org-<id>` が `.` を含むことも無いので、書かれた 2 つの形は重ならない（手で書いた綴りの例外は「影響範囲」）
- `.` は `.krs` のノード参照（`Shop.Api`）とカードの `data-node-path`（`B.T`）が使う区切りで、読み手が知っている書き方になる。URL の fragment の中でパーセントエンコードもされない
- 途中の team は書かない（`organization B { team P { team T {} } }` でも `#krs-org-B.T`）。organization と id で team が 1 つに決まり、別の親の下へ移してもリンクが切れない。`teamKey` とは、アンカーが team を 1 つ選び、その full path から `teamKey` を作る関係になる

| 却下した形                        | 理由                                                              |
| --------------------------------- | ----------------------------------------------------------------- |
| `#krs-org-B-T`、`#krs-org-B_T`    | `-` と `_` は id に使えるので、id が `B-T` の team と区別できない |
| `#krs-org-B/T`                    | 区切りとしては使えるが、`.krs` と `data-node-path` の書き方と違う |
| `#krs-org-B.P.T`（full path）     | 途中の team は区別に要らず、team を移すとリンクが切れる           |
| `#krs-org-T?org=B`                | 静的 SVG は fragment 全体を要素の `id` と比べるので、開けない     |
| `teamKey` の文字列（`["B","T"]`） | 引用符と括弧が URL でエンコードされ、読めない                     |

## 決めること 2: いつ新しい形を書くか

どちらの案でも、両方の形を読む。違うのは、app の URL と共有リンク、静的 SVG のカードと戻るボタンが、どちらの形を書くかである。

### 案1: すべての team に、いつも新しい形を書く

**メリット**

- リンクの意味が、ほかの organization の増減で変わらない。短い形では、`A` の `T` のリンクを配った後に、`T` を持つ organization が前に加わると、同じリンクが別の team を開く
- app は path だけから URL を書ける（モデルを見なくてよい）
- `tree` と `root` の team も、再読み込みで自分の階層が開く
- `teamKey` と同じ規則になる（すべての team のキーに organization を入れる。衝突したときだけ綴りを変える案は ADR-2714 が却下している）

**デメリット**

- 同じ id の team が無いモデルでも、org ビューの URL が長くなる（`#krs-org-Platform` が `#krs-org-Acme.Platform` になる）
- organization の id を変えると、新しい形のリンクは切れる。短い形なら切れない
- 新しい app がコピーしたリンクを、前の版で書き出した SVG や前の版の `karasu serve` に付けると、その team は開かない（下の「どれにも当たらない」と同じ）

### 案2: 短い形が別のものを開くときだけ、新しい形を書く

**メリット**

- 同じ id の team が無いモデルでは、URL も SVG のリンクも変わらない

**デメリット**

- ある team の URL が、ほかの organization の中身で変わる。上の「別の team を開く」問題も残る
- app は URL を書くたびに、短い形が今どの team を開くかをモデルから引く。モデルは編集中に変わるので、URL バーの hash が表示中の team を指さなくなる時点ができ、そこで書き直すかも決める必要がある

### 比較

| 観点                                                           | 案1            | 案2                |
| -------------------------------------------------------------- | -------------- | ------------------ |
| 今あるリンク                                                   | そのまま開く   | そのまま開く       |
| 新しく配るリンクの行き先が、ほかの organization の追加で変わる | 変わらない     | 変わりうる         |
| 同じ id の team が無いモデルの URL                             | 長くなる       | 変わらない         |
| organization の改名                                            | リンクが切れる | 短い形なら切れない |
| app が URL を書くときに要るもの                                | path だけ      | path と今のモデル  |

**案1 を推奨する。** リンクは作られた先を指し続けることが要る。URL が長くなるのは、その代わりとして小さい。

## 決めること 3: 2 つの面で同じ形を読み書きする

### 読む規則

| アンカー                                          | app が開くもの                                | 静的 SVG が開くもの                                                                   |
| ------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| `#krs-org-B.T`                                    | `B` の `T`                                    | 中身があれば同じ。無ければ階層が無く、「どれにも当たらない」になる                    |
| `#krs-org-T`                                      | 今と同じ（`T` のうち、中身のある最初の team） | 同じ                                                                                  |
| `#krs-org-a_b`（`a/b` と `a_b` が共有する短い形） | 今と同じ（org の最上位）                      | 今と同じ（最初の階層）                                                                |
| `#krs-org-root`                                   | org の最上位                                  | 同じ                                                                                  |
| `#krs-org-tree`                                   | Tree View（今と同じ）                         | id が `tree` の team があればその階層（今と同じ）                                     |
| どれにも当たらない                                | org の最上位（今と同じ）                      | 今と同じ。org だけのバンドルは org の最上位、全ビューのバンドルは既定の system ビュー |

面ごとに違うところ（共有するアンカー、`tree`、中身の無い team、当たらないとき）は、どれも今からある違いで、この設計では変えない。

記号だけが違う id が新しい形でも同じになるとき（1 つの organization の `a/b` と `a_b`、organization `x/y` と `x_y` の `T`）は、ADR-4138 の決定のとおりに扱う。静的 SVG では最初の階層がアンカーを持ち、もう一方を `drill-anchor-shared` で報告する。app は最上位を開く。別々の organization にある `a/b` と `a_b` は、新しい形で分かれるので、どちらも階層を持ち、報告しない。id が `root` の team も同じである。これは org ビューについて、ADR-4138 の決定 3 と 4 が当たる範囲を狭める。

### 静的 SVG

中身のある team は、すべて自分の階層を持つ。階層の `id` は新しい形にする。今 `#krs-org-T` で開く階層には、その短い形を `id` に持つ空の要素を入れて、今あるリンクを受ける。

```xml
<g id="krs-org-A.T" class="krs-view"><g id="krs-org-T" class="krs-anchor"/>…</g>
<g id="krs-org-B.T" class="krs-view">…</g>
```

```css
.krs-view:target,
.krs-view:has(> .krs-anchor:target) {
  display: block;
}
svg:not(:has(.krs-view:target, .krs-anchor:target)) .krs-root-level {
  display: block;
}
```

`:has()` は今のバンドルが既に使っている。この CSS を Chromium で試し、短い形・新しい形・日本語の id・存在しない id の fragment が、上の表のとおりの階層を開くことを、org だけのバンドルと同じ形の SVG で確かめた。短い形の階層を複製して 2 つ書く案は、ファイルの大きさが org の図の分だけ増え、中の要素も重複するので採らない。

`pnpm adr:check-permalinks` は、バンドルに出た `id="krs-…"` の一覧とアンカーを比べる。両方の `id` が出るので、`@kompiro/adr-tools` を変えずにどちらの形も通る。

### 共有リンク

- `ShareTarget` に `organization?: string` を足し、org ビューの `node` と一緒に organization の id を入れる。`node` は team の id のままにする。前の版の app が読むと `organization` を無視し、今と同じ team を開く
- `/s` の受け渡し（`share-page.ts`）は、hash を `^#(krs-[\w:%-]+)$` で読む。`.` を通さないので、**このままでは新しい形のアンカーが黙って捨てられ、最上位が開く。** 許す文字に `.` を足す。値は今までどおり `encodeURIComponent` を通し、app の `parseHash` が検証する

## 決めること 4: system ビューの同じ id のノード（#2933）は含めない

system ビューのノードの id は、兄弟の中でしか一意でない（`service A` と `service B` がどちらも `domain Core` を持てる）。system と id の 2 段では 1 つに決まらず、path をどこまで書くか、複数に当たるときどれを開くか、`entity` ビューをどうするかを決める必要がある。ADR-2917 はこれを別の計画に先送りしていて、この Issue で覆す理由は無い。

`.` は system ビューのアンカーにも現れないので、後で `#krs-system-Admin.Api` を足すときに同じ区切りを使える。

## 現時点の方針

形は `#krs-org-<organization>.<team>`、書くのは案1（いつも）、`#krs-org-<id>` は読むだけの形として残し、system ビューは含めない。

### 仕様に書くこと

`docs/spec/permalink.md` と `permalink.ja.md` に次を書く。

- 文法: `org` の `<id>` は `<organization>.<team>`。2 つの id をそれぞれ `sanitizeId` に通し、`.` でつなぐ。どちらの面もこの形を書く
- 短い形 `#krs-org-<team>` も読む。team が id を共有するときに開くのは、中身のある最初の team。`#krs-org-tree` は app では Tree View を開く
- organization の id を変えると、team の id を変えたときと同じくアンカーは切れる
- `target` の `organization`

`docs/spec/diagnostics.md` と `diagnostics.ja.md` の `drill-anchor-shared` には、org ビューでは organization と team の組で比べることを書く。

実装の PR は `share-page.ts` などで High になるので、文面の一致で段階を下げるブロック（`### 仕様の変更`）は置かない。

### 実装の指針

1. **core の文法**: `orgAnchorId(organizationId, teamId)` を `anchorId` の隣に置き、アンカーを書く側はすべてこれを通す
2. **core の索引**: organization のブロックから「アンカーの `<id>` → full path」を引く索引を 1 つ作り、新しい形と短い形の両方を入れる。team の walk は #4254 の `forEachTeam` を使う。短い形の行き先は今の `buildOrgPathIndex` と `anchorIdIndex` のまま変えない。引用符付きの id `"A.T"` の生の綴りと新しい形が重なるときは、新しい形を優先する
3. **静的バンドル**: org の階層・カードのリンク・戻るボタンを新しい形にし、短い形を空の要素で受ける。`buildAllViewsSvg` と `buildDrillDownSvgOrg` の両方の CSS を変える（TPL-219）
4. **app の `buildHash`**: org の path が 2 要素以上なら、先頭（organization）と末尾（team）から新しい形を書く。1 要素なら短い形を書く。共有済みの payload（`{ view: "org", node: "T" }`）は organization を持たず、`shareTargetToHash` が 1 要素の path で呼ぶので、これで今と同じ team を開く
5. **app の履歴**: `isSameHash` は `parseHash` が読んだ綴りを比べるので、短い形で来た hash と、app が書く新しい形を別の場所と見なし、履歴に項目を足しうる。両方の綴りが索引で空でない path に引けて、その path と、`parseHash` が返すほかの項目（view・Tree View・highlight・file）がすべて同じなら同じ場所とし、`pushState` ではなく `replaceState` で新しい形に直す。どちらかが引けないとき（索引がまだ空のとき、解決しない hash、空の path になる共有アンカー）は、今までどおり綴りで比べる。戻る・進むで短い形の項目に着いたときは、短い形が URL に残ってよい
6. **共有**: `ShareTarget.organization`、`sanitizeTarget`（文字列だけを通す）、`useShareDialog`、`share-page.ts` の正規表現
7. **テスト**
   - `permalink-corpus.test.ts`: 階層のアンカーは `buildHash` と一致し、短い形の要素は、app の索引が path を返すものなら、その階層の team に戻る（共有する短い形と `tree` は、上の表の違いのとおりになる）
   - 同じ id の team を持つモデルで、静的バンドルのアンカーを app の索引で引いた path の中身が、その階層の中身と同じになる（TPL-3113）
   - `/s` の受け渡しが新しい形のアンカーを保つ
   - 短い形の hash で開いたときも、戻る・進むで短い形に着いたときも、履歴の項目が増えない
   - `organization` を持たない共有済みの payload が、今と同じ team を開く
8. **AT**: `docs/acceptance/4241-org-anchor-with-organization.md`。すべて自動テストで判定する
   - app で `B` の `T` を開いて再読み込みすると、`y` が出る。戻る・進むでも同じ
   - `B` の `T` を開いて共有したリンクは、`B` の `T` を開く
   - 静的 SVG で `B` の `T` のカードを押すと `y` の階層が開き、戻るボタンで最上位に戻る
   - `#krs-org-T` は、app でも静的 SVG でも今と同じ `x` を開く。`organization` を持たない共有済みのリンクも同じ
   - id が `tree` と `root` の team を開いて再読み込みすると、その team が出る
9. **既存の AT とテスト**: 新しい形に合わせて直す
   - `4149-same-id-teams.md` の AT-C（`B` の `T` のカードはリンクを持たない）と AT-F（`#krs-org-T` から開き直す）。AT-E は文面を変えず、裏付ける `org-same-id-teams.test.ts` を直す（階層の `id` で `buildOrgPathIndex` を引いている）
   - org のアンカーを直接見ている `drill-down-svg.test.ts`（`#krs-org-Engineering`）と `useHistoryNavigation.test.ts`（`#krs-org-teamA`）
   - `0041-all-views-bundled-svg.md` の `#krs-org-Engineering` と、`at-0041-all-views-bundled-svg.spec.ts` の `#krs-org-Core`
   - `4138-non-ascii-anchors.md` の AT-L のうち org ビューの分（`root` の team も階層とリンクを持つ）と、AT-K・AT-L を裏付ける `anchor-non-ascii.test.ts`（階層の `id` を直接見ている）。AT-K の `#krs-org-a_b` が開く階層は変わらない
10. **TPL**: TPL-1827 と TPL-2920 に、org のアンカーの着地点と関連テストを足す
11. **ADR 昇格**: 実装のマージ後に ADR-4241 とし（`refines: [ADR-1827, ADR-4138]`）、同じ PR でこの Design Doc を消す

### 影響範囲・マイグレーション

- 今あるリンク: `#krs-org-<id>` も、共有済みの payload も、今と同じ team を開く
- 例外: app は id の生の綴りでも引くので、引用符付きの id の team `"A.T"` は、今は手で書いた `#krs-org-A.T` でも開く。organization `A` に team `T` もあるモデルでは、これが `A` の `T` を開くように変わる。karasu はこの綴りを書かず（`#krs-org-A_T` を書く）、静的 SVG では今も開かない
- org ビューの URL、静的 SVG の org の階層の `id` と `href` が、すべてのモデルで変わる。図の見た目は変わらない。書き出した SVG の `id="krs-org-…"` を自分のスクリプトや CSS で引いている利用者も、短い形の要素が残るので要素は見つかるが、それは階層ではなく空の要素になる
- 1 月のリリースに向けて実装する。実装は #4254 のマージ後に始め、PR のマージは 12/27 のリリース準備の後にする

## 未解決の問い / 決めないこと

- 同じ id の `organization` ブロックが 1 つのファイルに 2 つあり、それぞれが team `T` を持つとき、新しい形も 2 つを分けられない。今と同じく最初のものを開く（PR #4239 で直さないと決めた）
- org ビューの `:<highlight>` は id だけを持つので、最上位で同じ id のカードを強調すると、最初のカードが光る（#2935）
