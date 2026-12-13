---
id: ADR-3883
title: プレビューの図をペインの縦にも収め、「全体を表示」で戻せるようにする
status: accepted
date: 2026-12-13
topic: app-ui
related_to: [ADR-2317, ADR-2593, ADR-1411, ADR-3022, ADR-9009]
scope:
  packages: [app, i18n]
  concerns: [accessibility]
assumptions:
  - "symbol: packages/app/src/hooks/usePaneTransform.ts :: usePaneTransform"
  - "symbol: packages/app/src/utils/pane-transform.ts :: shrinkToFit"
  - "symbol: packages/app/src/utils/pane-transform.ts :: zoomAt"
  - "symbol: packages/app/src/utils/pane-transform.ts :: keepDrawnSize"
  - "symbol: packages/app/src/utils/pane-transform.ts :: movedPastClick"
  - "grep: packages/app/src/styles/layout.css :: \\.preview-zoom-clip"
  - "grep: packages/app/src/styles/layout.css :: \\.preview-zoom-layer"
  - "grep: packages/app/src/components/PreviewColumn.tsx :: view\\.fitToScreen"
  - "grep: packages/app/src/components/PreviewColumn.tsx :: shift\\+1"
---

# ADR-3883: プレビューの図をペインの縦にも収め、「全体を表示」で戻せるようにする

- **日付**: 2026-12-13
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3883](https://github.com/kompiro/karasu/issues/3883)（[#3177](https://github.com/kompiro/karasu/issues/3177) の「全体を表示」を含む）
  - 設計 PR [#4046](https://github.com/kompiro/karasu/pull/4046)、実装 PR [#4069](https://github.com/kompiro/karasu/pull/4069)
  - 折りたたみのあとの位置についての kompiro の決定: [#4069 のコメント](https://github.com/kompiro/karasu/pull/4069#issuecomment-7665317018)
  - 残した作業: [#4041](https://github.com/kompiro/karasu/issues/4041)（ショートカットを切る、変える手段）、[#4060](https://github.com/kompiro/karasu/issues/4060)（カードからパンを始めると文字が選択される。前からある不具合）
  - AT: [AT-3883](../acceptance/3883-fit-diagram-to-pane.md)
  - [ADR-2317](2317-preview-toolbar-density.md)（操作の置き場所とツールバーの 1 行。本 ADR は 1 か所だけ外れる）、[ADR-2593](2593-canvas-space-objective.md)（縦長の canvas を選べるレイアウト）、[ADR-1411](1411-app-keyboard-shortcuts.md)（コマンドレジストリ）、[ADR-3022](3022-edge-label-disclosure.md)（カードの hover に出る `Relations`。本 ADR は、小さく描かれたカードで出さないようにする）、[ADR-9009](9009-toolbar-icon-label.md)（ボタンはアイコンとラベル）
  - TPL: [TPL-2800](../test-perspectives/TPL-2800-diagram-pane-shared-viewer-affordances.md)、[TPL-1419](../test-perspectives/TPL-1419-global-shortcut-text-input-inhibition.md)、[TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-1223](../test-perspectives/TPL-1223-scoped-glance-drill-down.md)
  - コード: `packages/app/src/hooks/usePaneTransform.ts`、`packages/app/src/utils/pane-transform.ts`、`packages/app/src/components/focus-canvas/node-focus.ts`

## 背景

プレビューは図をペインの幅にだけ収めていた。ペインより縦に長い図は上下にはみ出し、先頭と末尾が見えない
状態で開いた。ペイン 640×619 で 12 service の鎖（320×2272）を開くと、見えるのは 4 つほどだった。
ADR-2593 で縦長の canvas を選べるようになり、この形の図は増えていた。ズームとパンを一度動かすと、
最初の状態へ戻す操作も無かった。

CSS には `max-height: 100%` があったが、図の親であるズーム層の高さが決まっていないので、効いていなかった。

## 決定

**図は縦横ともペインに収まった状態で開き、ツールバーの「⤢ 全体を表示」（en は「⤢ Fit」）、`Shift+1`、
コマンドパレットのどれからでも、その状態に戻せる。** ペインより小さい図は拡大しない。

system / deploy / org、entity、org tree、team dependencies の各ペインと、同じ部品を使う `karasu serve`、
ギャラリー、VS Code の webview のすべてで、収まって開き、ボタンで戻せる。ギャラリーと VS Code の webview には
コマンドパレットが無く、VS Code の webview ではショートカットも切ってある。

1. **収め方は CSS で決める。** ズーム層をペインと同じ大きさにし、`scale(1)` を「縦横とも収まった状態」にする。
   層は、はみ出しを切る枠で包む。枠が無いと、拡大やパンでスクロールバーが出てペインが狭くなり、収まった
   大きさも動く。
2. **ズームの上限は原寸の 5 倍。** 収まったときの縮尺を `s`（1 以下）として、`scale` の上限を `5 / s` にする。
   `scale` の上限を 5 のままにすると、40 service の鎖は原寸の 41% までしか拡大できず、前は読めていた図が
   読めなくなる。下限は、収まった大きさの 0.1 倍である。ズームした状態でペインの大きさを変えても `scale` と
   パンは変えないので、見かけの大きさはペインにつれて変わり、原寸の 5 倍を超えることもある。
3. **ホイールのズームは、カーソルの下の点を動かさない。**
4. **同じ図の描き直し（編集、group by、折りたたみ）では、原寸に対する大きさを保つ。** 収まっていた図は、
   描き直しても収まったままにする。描き直した図がペインから完全に外れるときだけ、収まった状態に戻す。
   別の図へ移ったら収まった状態で開く（#3178 の動きを、4 つのペインすべてに広げた）。
5. **`Relations` のピルは、カードの見えている部分に置く。** ピルの上でもホイールは効く。ピルより低く描かれた
   カードには出さない。ズーム、パン、ペインの大きさの変化のあとに、カーソルの下のカードを調べ直す。
   ADR-3022 の「カードに hover するとピルが出る」を、この 1 点で狭める。ピルの出ないカードの関係には、
   拡大すれば届く（TPL-3022）。カーソルを動かさなくてもピルが出る。拡大せずに届く道は、playground のメインの図で
   Outline からノードを選んでコマンドを実行するものだけである。Outline の無い画面（`karasu serve`、ギャラリー、
   VS Code の webview）と、entity、org tree、team dependencies のペインでは、拡大が要る。
6. **3px を超えて動くまでは、押してもパンを始めない。** 押した場所に戻って終わったパンは、クリックとして
   扱わない。クリックのときに手が 1px 動いただけで図が収まった状態から外れると、そのクリックで折りたたんだ図が
   収まらなくなる。
7. **「全体を表示」は、図が画面に無いあいだは押せない。** 全レイヤー表示、CRUD の表、`Relations` の canvas が
   図を覆っているあいだである。全レイヤー表示の上に entity view、org tree、team dependencies を開いているときは、
   見えているのがそのペインなので押せる。`Shift+1` とコマンドも同じ条件で効く。

Design Doc に無かったのは、6 の全体、5 の「ペインの大きさの変化のあと」、7 の `Relations` の canvas と、
全レイヤー表示の上に開いたペインの扱いである。実装のレビューで見つかり、実装 PR で足した。

### ADR-2317 の例外

ADR-2317 は、プレビューのツールバーを 960〜1680px の両言語で 1 行に保つと決めた。「全体を表示」を足すと、
**ja の 960px でだけ 2 行**（34px から 61px）になる。「全体表示」「フィット」と短いラベルにしても変わらなかった。
kompiro は、動く形で作った 3 案を触って比べたうえで、この 1 か所を例外として受け入れた。1100px 以上は
両言語とも 1 行である。

置き場所の分け方（図を変えるなら行、図を持ち出すならツールバー）は変えない。「全体を表示」はどちらでもなく、
描かれる図は同じで見え方だけが変わる。同じ性質の「フォーカス」がツールバーにあるので、見え方だけを変える操作は
ツールバーと読む。ADR-2317 は有効なままで、supersede しない。

## 理由

- **開いた時点で全体が見える。** 上下が切れた図では、どこを見ているのか分からない。横長の図は前から縮んで
  開いていたので、縦だけ別の扱いにする理由が無い。
- **CSS だけで収まるので、基準が 1 つで済む。** `scale(1)` がいつでも「収まった状態」なので、別の図へ移ったときも
  「全体を表示」も同じ値に戻すだけでよい。ズームしていない図は、ペインの大きさを変えても測り直しなしで追従する。
- **縮んだ図の拡大と復帰も同じ変更に入れる。** 縦長の図が小さく開くと、ズームの上限、描き直しでの大きさの跳ね、
  小さいカードを覆うピルが表に出る。収め方だけを入れると、読めていた図が読めなくなる。
- **`Shift+1` は、Figma や Excalidraw の「全体を表示」と同じ。** ブラウザや OS のキーを奪わない。

## 受け入れた制限

- **縦長の図は、字が読めない大きさで開くことがある。** 40 service の鎖ではカードの高さが約 5px になる。
  scoped glance の原則（TPL-1223）に反するが、原因は 1 列に伸びるレイアウトの側にあり、そちらは ADR-2593 と
  group by・折りたたみの役割である。読める大きさへは、カーソルの下へ寄るズームで届く。
- **タッチだけの端末では、縦長の図が前より読みにくくなる。** 前は原寸の一部が見えて開いたので、その部分は
  読めた。今は小さく開き、アプリの中に寄る手段が無い。ブラウザのピンチ操作でページごと拡大はできる。
  横長の図では前からこの状態だった。
- **`Shift+1` を切ることも変えることもできない。** 文字 1 つのショートカットは、音声入力や押し間違いで発火しうる
  （WCAG 2.1.4）。誤って発火しても失うのはズームとパンだけである。入力欄とエディタにフォーカスがあるときは
  発火しない。切る、変える手段は #4041 で検討する。VS Code の webview ではショートカットを切ってあるので、
  ボタンだけが使える。
- **拡大してから折りたたむと、図がペインの端に一部だけ残ることがある。** 収まった状態に戻すのは、図が完全に
  外れるときだけだからである。12 service の鎖で、グループの開閉ボタンに寄ってからそのボタンで折りたたむと、
  ホイール 8 段の拡大では図の 33%（高さ 45px）だけが見えた。6 段以下では全体が見え、10 段以上では完全に外れて
  収まった状態に戻った。「全体を表示」で戻せるので、kompiro は変えずに進めると決めた。
- **下限より小さくなる描き直しでは、原寸に対する大きさを保てない。** 描き直しのあとの `scale` も 0.1 で止める。
  止めないと、小さく縮めてあった図が、描き直しで数 px になりうる。

## 却下した案

### 縦の収め方

- **JS で測り、収まる `scale` を初期値にする**: 幅は CSS、縦は JS と仕組みが 2 つになる。初期値が図ごとに変わり、
  初期状態に戻すのも測り直しになる。
- **縮めずに、上端からスクロールできるようにする**: 字は読めるが、開いたときに全体が見えない。
- **ある縮尺で縮小を止め、残りをはみ出させる**: 縦長の図で、開いた時点で全体が見えるという求めを満たせない。

### ズームと描き直し

- **上限の数値だけを上げる**: 必要な値は図の大きさで変わり、小さい図では拡大しすぎる。
- **描き直しのたびに収まった状態へ戻す**: 編集のたびに見ていた場所を失い、#3178 の決定に反する。
- **タッチのズームも同じ PR に入れる**: 前からある不足で、縦の収まりとは別に足せる。

### 「全体を表示」の置き場所

- **ドリルパスの行**: 1100px（ja・en）と 960px（ja）で行が増える。コントロールが多いモデルほど、狭い幅で
  図を縮める。
- **図の右下に浮かせる**: 高さは増えないが、ボタンの下のノードを押せない。ADR-2317 が帯を却下したのと同じ理由。

### ショートカット

- **`Ctrl/Cmd+0`**: ブラウザの表示倍率のリセットを奪う。
- **`Ctrl/Cmd+Alt+0`**: 押しにくく、Windows の一部の配列では AltGr と重なる。
- **キーなし（パレットだけ）**: Issue がショートカットを求めている。

### 小さいカードのピル

- **ピルをカードの上へ逃がす**: 40 service の鎖ではカードの間隔がピルより狭く、隣のカードを覆う。
