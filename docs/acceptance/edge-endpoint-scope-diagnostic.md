---
type: product
---

# AT: 宣言スコープで描画できない edge endpoint の診断（#2075、#3655、#4036、#4038、#4050、#4052、#4062）

- **日付**: 2026-07-30
- **関連 Issue**: [#2075](https://github.com/kompiro/karasu/issues/2075)、[#3655](https://github.com/kompiro/karasu/issues/3655)、[#4036](https://github.com/kompiro/karasu/issues/4036)、[#4038](https://github.com/kompiro/karasu/issues/4038)、[#4050](https://github.com/kompiro/karasu/issues/4050)、[#4052](https://github.com/kompiro/karasu/issues/4052)、[#4062](https://github.com/kompiro/karasu/issues/4062)
- **関連 ADR**: [ADR-3655](../adr/3655-edge-target-settled-once.md)、[ADR-4050](../adr/4050-block-draws-edges-between-its-children.md)
- **Related TPLs**: [TPL-2075](../test-perspectives/TPL-2075-parsed-construct-renders-or-warns.md)（parse を通った構造は描画されるか診断される）, [TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md)（同じ状態を表す配置は同じ診断を出す）, [TPL-1936](../test-perspectives/TPL-1936-cross-domain-entity-reference-qualified.md)（cross-domain entity 参照は限定子付き）, [TPL-1522](../test-perspectives/TPL-1522-style-coupled-diagnostics-sheetless-context.md)（LSP 単一ドキュメント文脈での挙動を明示的に決めて記録する）
- **対象ファイル**:
  - `packages/core/src/types/warnings.ts`（`edge-endpoint-not-at-scope` の kind / params）
  - `packages/core/src/resolver/edge-scope-warnings.ts`（`detectEdgeEndpointsNotAtScope`）/ `edge-scope-hint.ts`（直し方）/ `edge-endpoint.ts`（描く範囲）
  - `packages/i18n/src/diagnostics/edges.ts`（メッセージ）
  - `docs/spec/syntax.md` / `syntax.ja.md`（§ Endpoint scope / §端点のスコープ）
  - `docs/spec/diagnostics.md` / `diagnostics.ja.md`（カタログ 1 行）

> 論理ビュー（system の図・その下のブロックの図・entity の図）は、edge を、それを宣言したブロックを描画するビューに描く。endpoint がそのスコープの peer でない edge は、このあとに挙げる配置を除いて、どの論理ビューにも描かれないため、`edge-endpoint-not-at-scope`（warning）で報告する。deploy の図は、そうした edge を描くことがある（AT-AA）。実際に描画される配置（cross-service の domain→domain / 限定子付き entity 関連 / 宣言したブロックの子どうし（AT-W）など。全体は `drawsEdgeTarget` が決める）では発火しない。

## 受け入れ条件

### AC-1: silent drop していた配置が診断される

- [x] AT-A: `system` スコープの `A -> B`（A, B は service 配下の domain）で warning が出る。params が endpoint / owner / scope を伴う

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning › warns when a system-scope edge names a domain nested in a service

- [x] AT-B: 残る 5 配置（service スコープ→他 service の domain / domain スコープ→usecase / system スコープ→nested usecase / dotted 無しの cross-system service 参照 / bare id の cross-domain entity 関連）でも同じ診断が出る

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning（warns … の 5 ケース）

### AC-2: 描画される配置では発火しない（false positive 防止）

- [x] AT-C: 正準形の domain-anchored edge、cross-service の domain→domain、限定子付き cross-domain entity 関連で warning が出ない

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning（does not warn … の 3 ケース）

- [x] AT-D: 別ファイルでの `system` 再オープン（S3）を**実際の ImportResolver でマージした後**は warning が出ない。一方、同一ファイル内の同 id `system` ブロック 2 つはマージされないため warning が出る（peer はブロック単位）

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › edge-endpoint-not-at-scope across a system reopen (#2075)（cross-file 2 ケース）／ `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning › warns across a same-file reopened system block

- [x] AT-D2: 同じ `domain` id が 2 つの service に分散しているとき、別インスタンス配下の entity への bare 参照が warning になる（peer をインスタンス単位で数えている）

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning › warns when a dispersed domain id makes a bare entity relation look local

- [x] AT-D3: トップレベル orphan の service は peer ではない（warning が出る）。`system` ブロックに書いた、orphan の domain を端に持つエッジは、両端が peer であるか、その domain が起点で参照先が丸ごとの path であれば、システムビューに描画されず、warning も出ない（spec に書いた例外）。それ以外は warning が出る

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning › warns when a system-scope edge names a top-level orphan service ／ does not warn when a system-scope edge names a top-level orphan domain ／ `packages/core/src/view/edge-target-render-or-warn.test.ts` › an edge declared in a system, at a top-level domain

- [x] AT-E: 描画される dotted ref では発火せず、モデルに存在しない id は `unresolved-edge-endpoint` のみが担当する（二重報告しない）

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › edge-endpoint-not-at-scope warning › does not warn for a dotted cross-system ref ／ leaves an endpoint absent from the model to unresolved-edge-endpoint

- [x] AT-F: 既存の examples / spec の `.krs` が新たに警告しない（examples は実際の `ImportResolver` でマージしてから判定する）

  > ✅ Automated — `packages/core/src/examples.test.ts` › examples: every shipped .krs is free of edge endpoint diagnostics／ `scripts/lint/krs-fences.test.ts`

### AC-3: 診断が全レイヤーに配線されている

- [x] AT-G: en / ja のメッセージが未解決プレースホルダなしで描画され、ja が en と異なる

  > ✅ Automated — `packages/i18n/src/render-warning.test.ts` › kind: edge-endpoint-not-at-scope

- [x] AT-H: 診断カタログ（`docs/spec/diagnostics.md` / `.ja.md`）に項目がある

  > ✅ Automated — `packages/core/src/types/diagnostics-catalog.test.ts` › diagnostics catalog completeness (TPL-1623)

- [x] AT-I: severity が `warning` レジスタである

  > ✅ Automated — `packages/core/src/resolver/warnings.test.ts` › warningSeverity › edge-endpoint-not-at-scope → warning

- [x] AT-J: LSP の単一ドキュメント文脈で、同一ドキュメント内に解決する endpoint には発火し、別ファイル宣言の endpoint（import 結合）には発火しない（TPL-1522 の side を記録・検証）

  > ✅ Automated — `packages/lsp/src/diagnostics.test.ts` › surfaces edge-endpoint-not-at-scope when the endpoint resolves in this document ／ stays silent when the edge's endpoint lives in another file (import-coupled)

### AC-4: 参照先のあるエッジは、論理ビューに描画されるか診断されるかのどちらかになる（#3655、#4038）

- [x] AT-K: すべてのノード種別のブロック × 参照先の綴り（bare・途中からの path・丸ごとの path・存在しない id）の組で、いずれかの論理ビューに描画されるか、1 件だけ診断されるかのどちらか一方になる。AT-D3 の例外は除く

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › an edge declared in: … › to … is drawn or reported, not both

- [x] AT-L: `edge-endpoint-not-at-scope` のヒントのとおりに直すと、エッジが描画される。直した結果が AT-D3 の例外になる組は除く

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › an edge declared in: … › is drawn after the hint is followed

- [x] AT-M: `domain` の中に丸ごとの path で書いた同じ system の domain へのエッジが、bare id で書いたときと同じ図になる。同じ id の domain が 2 つのサービスにあっても、path が名指した方に届く

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › a domain edge spelled as a whole path (#4038) ／ `packages/core/src/compile/whole-path-edge-style.test.ts` › a domain edge is drawn alike as a bare id and as a whole path

- [x] AT-R: サービスの中まで指す path（`Api -> Shop.Web.Catalog`）が、root のビューと、その system のページの両方で、そのサービスのカードへのエッジとして描画され、同じカードに着くほかのエッジとスタイルや比較の状態が混ざらない

  > ✅ Automated — `packages/core/src/compile/deep-path-edge.test.ts` › a path into a service, on the system's view

- [x] AT-S: ドットを含む引用符つきの区切りのある path（`Shop."a.b".Core`）が、ドットのない id と同じように描画され、診断が出ない

  > ✅ Automated — `packages/core/src/compile/quoted-segment-edge.test.ts` › a path with a quoted segment that holds a dot

- [x] AT-T: 同じエッジを bare id で書いても丸ごとの path で書いても、system のビュー・配置図・まとめ出力・draw.io・比較モード・警告が一致する。同じ 2 つのカードを同じ種別のエッジが 2 本結ぶときも、スタイルが外れない

  > ✅ Automated — `packages/core/src/compile/edge-spelling.test.ts` › an edge is the same as a bare id and as a whole path

- [x] AT-U: あるファイルの `A -> B` と別のファイルの `A -> Shop.B` が、import のあと 1 本のエッジになる。名前を指定した import は、その子を指すエッジを、描けない綴りでも運んで診断に出す

  > ✅ Automated — `packages/core/src/fs/import-resolver.test.ts` › is one edge when one file writes … and another … (#3655) ／ brings an edge that names the child as …, which no view draws, to be reported (#3655)

- [x] AT-V: draw.io の 1 ページで、同じ 2 つのカードを結ぶエッジがそれぞれ別のセル id を持つ

  > ✅ Automated — `packages/core/src/exporter/drawio/drawio-exporter.test.ts` › gives each of several edges between two cards a cell id, keeping the first one's

- [x] AT-W: `database` の `table` どうしのように、ブロックの子どうしを結ぶエッジをそのブロックに書くと、ブロック自身のビューに描画され、診断が出ない。子がブロックと同じ id を持つときも同じ（#4050）

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › an edge between two children of the block that declares it

- [x] AT-X: 起点がよそのブロックにあるエッジを `system` / `client` / `database` / `usecase` に書いたとき、ヒントのとおりに 1 回直せば描画される。同じ id のブロックがいくつかあれば、書かれた起点のままエッジを持てるブロックを示す（#4052）。直した結果が AT-D3 の例外になる組は除く

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › an edge written in a …, outside its source block › with its id as the source

- [x] AT-Y: 起点を引用符つきの path で書いたエッジ（`"Shop.Api" -> Web`）が描画されずに報告され、ヒントのとおりに直すと描画される（#4062）。直した結果が AT-D3 の例外になる組は除く

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › an edge written in a …, outside its source block › with a path as the source

- [x] AT-Z: ヒントが示す entity の綴りが、空白やドットを含む domain の id を引用符で囲み、そのまま書くと描画される（#4052）

  > ✅ Automated — `packages/core/src/view/edge-target-render-or-warn.test.ts` › the hint for an edge that its source block has to declare › quotes the domain … of an entity, and the respelling is drawn

### AC-5: 診断の文面が図と一致する（#4036）

- [x] AT-N: `cross-system-ref-unresolved` の文面が「どの論理ビューにも描画されない」と伝え、実際の SVG にもエッジと参照先のノードが無い

  > ✅ Automated — `packages/i18n/src/render-warning.test.ts` › cross-system-ref-unresolved says what the diagram shows

- [x] AT-O: 別ファイルに宣言された dotted の参照先について、LSP の単一ドキュメント文脈では発火しない

  > ✅ Automated — `packages/lsp/src/diagnostics.test.ts` › stays silent when a dotted endpoint lives in another file (#3726)

- [x] AT-AA: 論理ビューに描かれず、deploy ビューだけが描くエッジについて、診断の文面とヒントが en / ja とも「どのビューにも描画されない」とは言わず、論理ビューに限って言う（#4524）

  > ✅ Automated — `packages/i18n/src/render-warning.test.ts` › an edge that only the deploy view draws ／ edge-endpoint-not-at-scope names the fix the detector chose › speaks of the logical views only

### AC-6: 両向きの矢印を片方向に読み替えない（#3655）

- [x] AT-P: `A <-> B` と `A <--> B` が `two-way-edge` エラーになり、範囲が矢印を指す

  > ✅ Automated — `packages/core/src/parser/two-way-edge.test.ts` › a two-way arrow is refused

- [x] AT-Q: `karasu fmt` が両向きの矢印のあるファイルの整形を断り、ファイルを変えない

  > ✅ Automated — `packages/cli/src/fmt.test.ts` › refuses a two-way arrow instead of writing it back one-way (#3655)

### 手動確認

- [ ] M-1: Issue の再現 `.krs`（`system T { service S { domain A … domain B … } A -> B }`）を `karasu render` にかけると warning が 2 件（endpoint ごと）出力され、exit code は 0 のまま（warn-don't-error）
- [ ] M-2: 正準形（`domain A { -> B }`）では warning が出ず、service ドリルダウンに矢印が描画される
- [ ] M-3: app の診断パネル（閉じていれば見出しを押して開く）に当該 warning が表示され、詳細行に修正ヒント（source ブロックに書く／限定子を付ける）が出る
- [ ] M-4: locale を ja にしたとき、メッセージとヒントが日本語で表示され、識別子の前後の空白が崩れていない
- [ ] M-5: VS Code 拡張（LSP 経由）で同じ warning が該当行に表示される
