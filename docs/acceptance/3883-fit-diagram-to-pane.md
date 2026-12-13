---
type: product
---

# AT: 図がペインに縦横とも収まって開き、「全体を表示」で戻れる（#3883）

- **日付**: 2026-12-13
- **関連 Issue**: [#3883](https://github.com/kompiro/karasu/issues/3883)、[#3177](https://github.com/kompiro/karasu/issues/3177)
- **関連 ADR**: [ADR-3883](../adr/3883-fit-diagram-to-pane.md)
- **Related TPLs**: [TPL-2800](../test-perspectives/TPL-2800-diagram-pane-shared-viewer-affordances.md)、[TPL-1419](../test-perspectives/TPL-1419-global-shortcut-text-input-inhibition.md)、[TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)
- **対象ファイル**: `packages/app/src/hooks/usePaneTransform.ts`、`packages/app/src/utils/pane-transform.ts`、`packages/app/src/components/PreviewPane.tsx`、`packages/app/src/components/PreviewColumn.tsx`、`packages/app/src/components/PreviewToolbar.tsx`、`packages/app/src/components/focus-canvas/node-focus.ts`

> プレビューは図をペインの幅にだけ合わせていたので、縦長の図は上下が切れて開いた。縦横とも収まる大きさで開くようにし、ズームやパンのあとにその状態へ戻すボタンとショートカットを置く。縦長の図は小さく開くようになるので、そこから寄る操作（原寸の 5 倍まで、カーソルの下を動かさないズーム）と、小さいカードの上の **⇄ 関係** も合わせて確かめる。

## 受け入れ条件

### AC-1: 図の全体が見える状態で開く

- [x] AT-A: ペインより縦に長い図が、システム・entity・組織ツリー・チーム依存のどのペインでも、全体が収まって開く

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 a tall diagram opens whole in every pane` › `the system view (AT-A)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 a tall diagram opens whole in every pane` › `the entity view (AT-A)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 a tall diagram opens whole in every pane` › `the org tree (AT-A)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 a tall diagram opens whole in every pane` › `the team dependencies (AT-A)`

- [x] AT-B: ペインより小さい図は、拡大されずに原寸で開く

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 a tall diagram opens whole in every pane` › `a diagram smaller than the pane is not enlarged (AT-B)`

### AC-2: 「全体を表示」で戻れる

- [x] AT-C: ズームしたあとに、ツールバーの **⤢ 全体を表示**、`Shift+1`、コマンドパレットのどれでも、全体が収まった状態へ戻る

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 fit to screen` › `the button and Shift+1 bring the whole diagram back (AT-C)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 fit to screen` › `the palette runs it (AT-C)`

- [x] AT-D: エディタにフォーカスがあるときの `Shift+1` は `!` を入力し、図のズームを変えない

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 fit to screen` › `Shift+1 in the editor types ! and leaves the zoom alone (AT-D)`

- [x] AT-E: ある domain の entity view を拡大してから別の domain の entity view へ移ると、全体が収まって開く

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 fit to screen` › `another domain's entity view starts whole (AT-E)`

- [x] AT-L: 全レイヤーの図が出ているあいだはボタンが押せず、コマンドも何もしない。その上に entity view、組織ツリー、チーム依存を開くと使える

  > ✅ Automated — `packages/app/src/components/PreviewColumn.test.tsx` › `Fit to screen (#3883)` › `is off while all layers are shown, and the command does nothing there`
  >
  > ✅ Automated — `packages/app/src/components/PreviewColumn.test.tsx` › `Fit to screen (#3883)` › `works in %s opened over the all-layers view`

### AC-3: 小さく開いた図に寄れる

- [x] AT-F: 40 service の鎖を、原寸より大きく拡大できる。上限は原寸の 5 倍

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 zooming into a diagram that opened small` › `goes past the natural size and keeps the card under the cursor (AT-F, AT-G)`
  >
  > ✅ Automated — `packages/app/src/hooks/usePaneTransform.test.tsx` › `usePaneTransform (#3883)` › `lets a shrunk diagram be zoomed to five times its natural size`

- [x] AT-G: ズームしても、カーソルの下のカードが動かない

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 zooming into a diagram that opened small` › `goes past the natural size and keeps the card under the cursor (AT-F, AT-G)`

- [x] AT-H: カードがペインの外に出るまで拡大しても、パンをしても、ペインのスクロールできる範囲が変わらない

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 zooming into a diagram that opened small` › `neither a zoom nor a pan changes what the pane scrolls (AT-H)`

- [x] AT-I: 拡大してから折りたたむと、カードの見かけの大きさが残る。描き直した図がペインから外れるときは全体が収まった状態に戻り、収まったまま折りたたむと、クリック中にマウスが少し動いても収まったままになる

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 zooming into a diagram that opened small` › `a collapse keeps the size it was zoomed to (AT-I)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 zooming into a diagram that opened small` › `a collapse that leaves nothing on screen shows the whole diagram (AT-I)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 zooming into a diagram that opened small` › `a click that moves the mouse a pixel leaves the diagram fitted (AT-I)`

- [x] AT-M: ツアーの途中で拡大してから次の場面へ進んでも、その場面のノードがペインの中にある

  > ✅ Automated — `packages/e2e/tests/at-3563-first-run-experience.spec.ts` › `AT-3563 the tour on a zoomed diagram (#3883)` › `Next shows the step's node to a visitor who zoomed in before it`

### AC-4: ⇄ 関係 が図を覆わず、届かなくもならない

- [x] AT-J: **⇄ 関係** より低く描かれたカードには出さない。カーソルを動かさずに拡大すると出て、パンのあいだは消え、離すと出る。ペインの大きさが変わってもカードに付いている。**⇄ 関係** の上でもホイールのズームが効く

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `stays off a card drawn lower than itself, and comes with the zoom (AT-J)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `lets the wheel through (AT-J)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `stays on its card when the pane changes size under a still pointer (AT-J)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `stays through a resize on the card a drill-down put under the pointer (AT-J)`

- [x] AT-K: ペインより大きく拡大したカードでも、上端だけがペインに残ったカードでも、**⇄ 関係** がペインの中にあり、押すと関係が開く

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `is inside the pane and opens the relations on a card larger than it (AT-K)`
  >
  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `is inside the pane on a card whose top is all that is left of it (AT-K)`

- [x] AT-N: **⇄ 関係** で開いた画面が図を覆っているあいだは「全体を表示」が効かず、閉じると図のズームがそのまま残っている

  > ✅ Automated — `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `AT-3883 the Relations pill on a zoomed diagram` › `an open Relations canvas keeps the zoom of the diagram under it (AT-N)`

## 手動確認

N/A — 自動テストですべて覆っている
