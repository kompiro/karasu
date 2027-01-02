---
type: product
---

# AT: ほかのドメインの entity が多いエンティティビューが、畳んで開く（#4541）

- **日付**: 2027-01-02
- **関連 Issue**: [#4541](https://github.com/kompiro/karasu/issues/4541)（親: [#2728](https://github.com/kompiro/karasu/issues/2728)）
- **Related TPLs**: [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-1886](../test-perspectives/TPL-1886-rekey-transform-preserves-per-element-decoration.md)、[TPL-1983](../test-perspectives/TPL-1983-view-state-gate-parity-across-surfaces.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)
- **対象ファイル**: `packages/core/src/compile/entity-view.ts`、`packages/core/src/renderer/ghost-fold.ts`、`packages/app/src/hooks/useEntityFolds.ts`、`packages/app/src/hooks/useCanvasFolds.ts`、`packages/app/src/hooks/useUnfoldHighlighted.ts`

> 中心になる entity を持つドメインには、ほかのドメインの entity から線が集まる。エンティティビューはそれを全部描くので、どの線がどこへ行くのかを目で追えなかった。

## 受け入れ条件

### AC-1: ほかのドメインの entity が多ければ、畳んで開く

- [x] 19 件なら全部の entity を描いて、20 件ならドメインごとのカードに畳んで開く

  > ✅ Automated — `packages/core/src/compile/entity-folds.test.ts` › `opens with every foreign entity at 19, and folded at 20`、`packages/app/src/hooks/useEntityFolds.test.tsx` › `opens with every foreign entity at 19, and folded at 20`

- [x] 畳んだカードへの線は、まとめた関連の数を示し、関連を失わない。見た目は、全部が確認済みのときだけ確認済みの色になる

  > ✅ Automated — `packages/core/src/compile/entity-folds.test.ts` › `looks confirmed only when every relation is`、`keeps the label of the only relation, and the two kinds of arrow apart`

### AC-2: 読み手が開き、その状態が残る

- [x] カードを押すとそのドメインだけが開き、⊖ で畳み直せる。ほかのドメインへ移って「戻る」で戻っても、開いたままになる

  > ✅ Automated — `packages/e2e/tests/at-4541-fold-dense-entity-view.spec.ts` › `opens folded, and a press opens one domain, kept over Back (AC-1, AC-2)`、`packages/app/src/hooks/useEntityFolds.test.tsx` › `opens the pressed domain alone, and folds it again`

- [x] 「すべて展開」で全部のドメインが開き、「すべて畳む」で畳む。ユースケースビューは変わらない

  > ✅ Automated — `packages/e2e/tests/at-4541-fold-dense-entity-view.spec.ts` › `“Expand all” opens every domain, and is there for the entity view alone (AC-2)`、`packages/app/src/components/PreviewColumn.test.tsx` › `expands all of the drawing on screen, and not of the other one`、`packages/app/src/hooks/useEntityFolds.test.tsx` › `leaves the folds of the other drawings of the level alone`

- [x] 編集で 20 件に達しても、一度表示したビューは畳まれない。まだ表示していないビューは、表示したときの件数で決まる。ファイルを開き直すか、比較に出入りすると判定し直す

  > ✅ Automated — `packages/app/src/hooks/useEntityFolds.test.tsx` › `does not fold what is on screen when an edit adds the 20th entity`、`decides by the entities there are when the reader turns it on`、`decides again on the way into a compare and out, and keeps what the reader opened`

- [x] 図が入れ替わる前の画面で押しても、次のファイルと階層の状態は変わらない

  > ✅ Automated — `packages/app/src/hooks/useEntityFolds.test.tsx` › `takes no press on the picture of the file or the level before`

- [x] パースエラーで前の図が残っている間は、押しても図が消えない。`[external]` の entity には、畳めない ⊖ が出ない

  > ✅ Automated — `packages/app/src/hooks/useEntityFolds.test.tsx` › `takes no press while the source has errors, and keeps the picture`、`packages/core/src/compile/entity-folds.test.ts` › `has no ⊖ for external entities, which it cannot fold`

### AC-3: 畳まれた entity を指すと、そのドメインだけが開く

- [x] 文書の中の id を押すと、今のエンティティビューのまま、その entity のドメインだけが開く

  > ✅ Automated — `packages/e2e/tests/at-4541-fold-dense-entity-view.spec.ts` › `an id in a document opens the domain of its entity alone (AC-3)`

- [x] 共有リンクを開くと、リンクが名指す entity のドメインだけが開き、そのカードがハイライトされる。同じ id の entity がほかにもあれば、どれか決まらないので開かない

  > ✅ Automated — `packages/e2e/tests/at-4541-fold-dense-entity-view.spec.ts` › `a shared link opens the domain of the entity it names (AC-3)`、`packages/app/src/hooks/useEntityFolds.test.tsx` › `is found by the id a shared link has, when one foreign entity alone has it`

- [x] ハイライトの指定（VS Code のカーソルもここを通る）で開き、読み手が畳み直せる。パースエラーの間は、エラーが無くなってから開く

  > ✅ Automated — `packages/app/src/hooks/useEntityFolds.test.tsx` › `opens its domain alone`、`ends the highlight when the reader folds the domain again`、`waits for a picture without errors`

### AC-4: 書き出したファイルに、全部の entity と線がある

- [x] 「Export SVG」のファイルは「すべて展開」の後に書き出したものと一致し、操作用のボタンが無く、画面は畳んだまま残る

  > ✅ Automated — `packages/e2e/tests/at-4541-fold-dense-entity-view.spec.ts` › `Export SVG writes every foreign entity, and leaves the screen folded (AC-4)`

- [x] 隠れた entity の `.krs.style` だけの変更も、ファイルに入る。パースエラーの間は、残っている図を全部開いて書く

  > ✅ Automated — `packages/app/src/hooks/useEntityFolds.test.tsx` › `has an edit that only a hidden entity shows`、`is the picture on screen while the source has errors`

- [x] CLI の出力と、複数のビューをまとめた書き出しは、全部の entity を含む

  > ✅ Automated — `packages/core/src/compile/entity-folds.test.ts` › `does when it is not asked to fold, as the CLI does`、`does in the files of several views`

## 手動確認

N/A — 自動テストですべて覆っている
