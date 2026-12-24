---
type: product
---

# AT: 別の organization にある同じ id の team が、スタイル・バッジ・所有を共有しない（#4237）

- **日付**: 2026-12-23
- **関連 Issue**: [#4237](https://github.com/kompiro/karasu/issues/4237)、[#4250](https://github.com/kompiro/karasu/issues/4250)
- **設計 (ADR)**: [ADR-4237](../adr/4237-same-id-team-keys.md)、[ADR-2934](../adr/2934-same-id-per-node-maps.md)（論理構造のノードで決めた形を、team と member に当てる）
- **Related TPLs**: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（organization の次元をキーに含める）、[TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)（主オーナーの選び方は変えない）、[TPL-2161](../test-perspectives/TPL-2161-declared-membership-not-discarded-in-derived-index.md)（解決できない `owns` も索引に残す）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id のカードが 2 枚あるときの着地点）
- **対象ファイル**: `packages/core/src/types/group-key.ts`（team のキー）、`packages/core/src/parser/owner-index.ts`（所有）、`packages/core/src/resolver/`（パスごとのスタイル）、`packages/core/src/renderer/`（カード・枠・バッジ）、`packages/core/src/compile/diff-team-sides.ts`（比較）、`packages/app/src/`（Outline・定義へのジャンプ・組織の木・チップ）、`packages/vscode/src/` と `packages/lsp/src/`（定義へのジャンプ）、`packages/core/src/view/team-dependency-*.ts`（チーム間の依存）

> [#4149](https://github.com/kompiro/karasu/issues/4149) で、team のカードは自分の中身を開くようになった。スタイル・所有・ラベル・折りたたみは team の id だけで引いていたので、片方に付けたバッジが両方に出て、*Group by: Team* では 2 つの team のサービスが 1 つの枠に入っていた。
>
> selector（`#T`）と `#krs-org-T` が 2 つの team をどう呼び分けるかは、この AT の対象ではない。`#T` は両方に効き、`#krs-org-T` は最初の team を開く。

## 入力

```krs
system S {
  service P {}
  service Q {}
  P -> Q "calls"
}
organization A { team T { label "TA" owns P member x {} } }
organization B { team T @deprecated { label "TB" owns Q member y {} } }
```

## 受け入れ条件

### AC-1: スタイルとバッジは、付けた team にだけ出る

- [x] AT-A: org view で、`@deprecated` のバッジが `B` の `T` にだけ出る（shape と icon の両方）

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `badges only the annotated team (%s)`

- [x] AT-B: 組織の木でも、バッジは `B` の `T` にだけ出る

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `badges only the annotated team in the org tree`

- [x] AT-C: `#T` の規則は、これまでどおり両方の team に効く

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `keeps a selector by id on every team of the id`

### AC-2: サービスは、自分を所有する team の枠に入る

- [x] AT-D: *Group by: Team* で枠が 2 つ描かれ、それぞれ自分のラベルを持つ

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `draws one frame per team, each with its own label`

- [x] AT-E: app で片方の枠を畳むと、もう片方は開いたまま残る

  > ✅ Automated — `packages/e2e/tests/at-4237-same-id-team-keys.spec.ts` › `grouped by team, each team has its frame and folds alone`

- [x] AT-F: 両方の team が 1 つのノードを `owns` すると、共同所有として報告され、`@migration_target` の team が主オーナーになる

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `is reported as co-owned, and the @migration_target team wins`

### AC-3: 比較でも、2 つの team を分けて描く

- [x] AT-G: 削除されたサービスは、前の版で所有していた team の枠に入る

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `frames each team's nodes apart, a removed node under its former owner`

- [x] AT-H: organization の名前だけが変わった team は、1 つの枠のまま比べられる

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `keeps a removed node in the frame of a team whose organization was renamed`

- [x] AT-I: 削除された team のカードは、残った同じ id の team ではなく、自分の前の版のスタイルで描かれる

  > ✅ Automated — `packages/core/src/renderer/org-same-id-team-keys.test.ts` › `draws a removed team's card in its own before-side style`

### AC-4: app の操作は、押した team に届く

- [x] AT-J: Outline で `B` の `T` の行を押すと、`B` の `T` のカードが強調される

  > ✅ Automated — `packages/e2e/tests/at-4237-same-id-team-keys.spec.ts` › `an Outline row highlights its own organization's team`

- [x] AT-K: `B` の `T` のカードを Ctrl/Cmd を押しながらクリックすると、エディタのカーソルが `B` の `T` の宣言に移る

  > ✅ Automated — `packages/e2e/tests/at-4237-same-id-team-keys.spec.ts` › `Ctrl/Cmd+click on a card jumps to that team's definition`

- [x] AT-L: 組織の木で `B` の `T` を押すと、`B` の `T` だけが開く

  > ✅ Automated — `packages/e2e/tests/at-4237-same-id-team-keys.spec.ts` › `a click in the org tree expands that team alone`

- [x] AT-M: `Q` のチップを押すと、`B` の `T` のカードが強調される

  > ✅ Automated — `packages/e2e/tests/at-4237-same-id-team-keys.spec.ts` › `a service's team chip opens the org view on its own team`

### AC-5: VS Code のプレビューからのジャンプも、押した team に届く

- [x] AT-N: プレビューで `B` の `T` のカードを押すと、カードのパスが拡張に渡り、拡張はそれを受け取る

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `hands the host the path of the team that was clicked, among teams of one id (#4237)`
  > ✅ Automated — `packages/vscode/src/message-validation.test.ts` › `accepts %o`
  > ✅ Automated — `packages/vscode-e2e/tests/webview/at-2917-same-id-drill.test.ts` › `AT-4237 AT-N: Cmd/Ctrl+clicking B's team T moves the cursor to B's T, not A's`

- [x] AT-O: 言語サーバーは、パスの指す team や member の宣言の位置を返す

  > ✅ Automated — `packages/lsp/src/org-node-position.test.ts` › `finds %j on line %i`

### AC-6: チーム間の依存でも、2 つの team を分けて数える（[#4250](https://github.com/kompiro/karasu/issues/4250)）

入力は、上のモデルに `service R {}` と `Q -> R "calls"`、`B` の `team U { owns R }` を足し、2 つの `T` の `label` を外したもの。

- [x] AT-P: `A` の `T` から `B` の `T` へ、`B` の `T` から `U` への 2 本の依存が出る。入れ子かどうかは同じ organization の中でだけ判定する

  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `derives the dependency between them, and each one's own`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `reads a pair as nested only inside one organization`

- [x] AT-Q: 片方の team が、もう片方の持つノードの内側を所有すると、囲みを跨ぐ所有として出る

  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `reports the overlap when one owns a node inside the other's`

- [x] AT-R: Markdown と図は、id も表示名も同じ team だけを `A.T`（ラベルがあれば `ラベル (A.T)`）と書く。例外として、表示名がほかの team のパス付きの書き方（`A.T` や `ラベル (A.T)`）と同じに読める team にも、id が違ってもパスを付ける（自分のパスと同じだけのラベルには付けない）。パスの中で括弧を含む id は引用符で囲む（`A."X (B"."T)"`）ので、パスを付けた名前が 2 つの team で重なることはない。ほかの team の書き方は変わらない。パスを付けた名前が図のカードに入りきらないときは、名前の下に organization から team までのパスを書く。長いパスは 2 行に折り返し、それでも入らない分は切って、ツールチップに全体を出す

  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `writes the path only for the teams that share an id and a name`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `writes the path too for a name that reads like another team's path`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `writes the path too for a name that reads like another team's label and path`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `leaves a name that is the team's own path as it is`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `checks a label that is the team's own path against the other teams too`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `never gives a name that carries a path to two teams`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `puts the mark in the cell of the pair, and dashes only the diagonal`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `draws a card for each team, and the line between them`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `writes the path below the name when the name does not fit`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `tells two teams of one organization apart on a narrow card`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `tells two labels of one organization apart by the id on a narrow card`
  > ✅ Automated — `packages/core/src/view/team-dependency-same-id.test.ts` › `tells two long ids of one organization apart on a narrow card`

- [x] AT-S: CSV の既存の列は変わらず、末尾の `from_team_path` と `to_team_path` に、organization から始まるパスが入る

  > ✅ Automated — `packages/cli/src/team-dependencies.test.ts` › `keeps two teams of one id apart, in markdown and in csv (#4250)`

## 手動確認

N/A — 自動テストですべて覆っている
