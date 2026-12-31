---
id: ADR-3932
title: 図の上に開く面は開いた元の面の 1 つ上に出し、Esc は 1 つずつ閉じる。線の説明とリンクは focus canvas からも開く
status: accepted
date: 2026-12-31
topic: app-ui
authors: [kompiro]
related_to:
  - ADR-3022
  - ADR-3059
  - ADR-607
  - ADR-1468
  - ADR-463
  - ADR-2209
  - ADR-2632
  - ADR-1554
scope:
  packages: [app, i18n]
assumptions:
  - "file: .claude/rules/app-layers.md"
  - "grep: packages/app/src/styles/tokens.css :: --z-canvas-panel"
  - "symbol: packages/app/src/hooks/usePaneEscape.ts :: usePaneEscape"
  - "symbol: packages/app/src/hooks/useOverCanvas.ts :: useOverCanvas"
  - "symbol: packages/app/src/hooks/useEdgePanel.ts :: useEdgePanel"
  - "symbol: packages/app/src/components/focus-canvas/info-button.ts :: infoButton"
  - "symbol: packages/app/src/components/focus-canvas/info-button.ts :: lineInfoButton"
  - "file: packages/e2e/tests/at-3932-preview-layers.spec.ts"
  - "file: packages/e2e/tests/at-3058-edge-details-from-focus-canvas.spec.ts"
---

# ADR-3932: 図の上に開く面は開いた元の面の 1 つ上に出し、Esc は 1 つずつ閉じる。線の説明とリンクは focus canvas からも開く

- **日付**: 2026-12-31
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#3932](https://github.com/kompiro/karasu/issues/3932)（面の重なり方）、[#3058](https://github.com/kompiro/karasu/issues/3058)（線の説明とリンク）。Design PR [#4459](https://github.com/kompiro/karasu/pull/4459)、実装 PR [#4476](https://github.com/kompiro/karasu/pull/4476)・[#4496](https://github.com/kompiro/karasu/pull/4496)
  - [ADR-3022](3022-edge-label-disclosure.md)（focus canvas。**accepted のまま、決定 6 の閉じ方と移動の一部を変え、「残した問い」の「`description` / `link` を focus canvas に載せるか」に答える**）
  - [ADR-607](607-single-detail-panel-at-a-time.md)（詳細パネルは 1 つだけ）、[ADR-463](463-implicit-edge-detail-panel.md)・[ADR-2209](2209-edge-property-block.md)・[ADR-2632](2632-edge-hover-affordance.md)（線のクリックで開くもの）。どれも変えない
  - [ADR-1468](1468-overlay-z-index-scale.md)（`--z-*`）、[ADR-3059](3059-focus-canvas-drill-down.md)（カードの「↓ 下の階層へ」）、[ADR-1554](1554-edge-label-in-context-menu.md)（`data-edge-label`）
  - 規則: [.claude/rules/app-layers.md](../../.claude/rules/app-layers.md)
  - 関連 TPL: [TPL-1468](../test-perspectives/TPL-1468-overlay-z-index-scale.md)、[TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)、[TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)、[TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)
  - AT: [3932-preview-layers.md](../acceptance/3932-preview-layers.md)、[3058-edge-details-from-focus-canvas.md](../acceptance/3058-edge-details-from-focus-canvas.md)

## 背景

2 つの Issue は、「図の上に開く面は、どれが何を見せ、どれの上に出るか」という同じ問いの両側だった。

1. **面の上下が決まっていなかった（#3932）。** focus canvas と詳細パネルは、開くときに互いを閉じていた。どちらが上かはどこにも書いておらず、接続先の説明を読むたびに canvas を失った。ツールバーのメニューを Esc で閉じると、下の focus canvas も一緒に閉じた。
2. **線について読めることが 2 つの面に分かれていた（#3058）。** ラベルだけの線を押すと focus canvas が、説明かリンクのある線を押すと詳細パネルが開き、互いに行き来できなかった。focus canvas の中では、説明があることも分からなかった。

## 決定

**詳細パネルは、開いた元の面の 1 つ上に出す。Esc は、いちばん上の面を 1 つだけ閉じる。線を押したときに開くものは変えず、線の詳細パネルと focus canvas の間に両方向の入口を足す。**

### 面の決まり

1. **重なりの順は `.claude/rules/app-layers.md` の表が持つ。** 面ごとに、使う `--z-*`、閉じるもの、ほかの面との関係を 1 行で書く。面を足す PR は、同じ PR で表に行を足す。
2. **focus canvas から開いた詳細パネルは、その canvas の上に出る**（`--z-canvas-panel`）。詳細パネルは同時に 1 つのままである。図から開いたパネルは focus canvas を開くと閉じ、canvas から開いたパネルは、canvas が別の対象へ移るか閉じると一緒に閉じる。
3. **プレビューの中の Esc は `PreviewPane` の 1 つのリスナーが受ける。** 詳細パネル、focus canvas の順に、開いているいちばん上を閉じる。上の面が処理済み（`event.defaultPrevented`）のときと、入力欄かエディタに focus があるときは何もしない。マウスで開いた詳細パネルも Esc で閉じる。
4. **canvas の上にパネルが出ている間、canvas の絵か背景のクリックはパネルだけを閉じる。** 下のカードや行は押されない。見出しの帯のボタンは 1 回目で働く。ドラッグと文字の選択はクリックに数えない。

### 線とカードの詳細への入口

5. **focus canvas のカードの ⓘ は、その node の詳細パネルを canvas の上に開く。** ⓘ の無いカードと、開く詳細の無いカードには何も足さない。
6. **線の詳細パネルと集約の内訳のパネルに `⇄ 関係 N` を足す。** その線の両端の canvas を、押した線の向きを先頭にして開く。N はその canvas に描く線の数である。canvas が描けない線（自分自身への線、枠に付く線）と、すでにその canvas の上にあるパネルには出さない。
7. **focus canvas の線のうち、説明・許可されたリンク・集約の内訳のどれかを持つものに ⓘ を付ける。** ラベルの前に置き、押すと詳細パネルが canvas の上に開く。線のそれ以外の所を押したときの動きは変えない。
8. **集約された線は、focus canvas でも `N domain edges` を描く。** それまではラベルが空だった。書かれたラベルを持つ線（compare で起きる）では、そのラベルの全文を描く。
9. **ⓘ のボタンは複製の中ではなく隣に描く。** ADR-3022 の決定 8 と ADR-3059 の決定 5 と同じで、複製に `data-*` は戻さない。キーボードで開いたパネルを閉じると、focus は押した ⓘ に戻る。絵が描き直されていれば同じカードか同じ線の ⓘ に、それも無ければ canvas に戻る。マウスで開いたときは canvas に置く。

### 実装の途中で決めたこと

Design Doc に無かったか、どちらにも読めたか、Design Doc と違う形になった点について、kompiro が決めた（[#4476](https://github.com/kompiro/karasu/pull/4476#issuecomment-8237797097)、[#4496](https://github.com/kompiro/karasu/pull/4496#issuecomment-8243292855)）。

10. **線の ⓘ の押せる領域は、平行な線が多いと角が欠けてよい。** Design Doc は隣の行と重ならないとしていた。同じ 2 つの node の間に 6 本ほどより多いと、線が入る側の node の canvas で、24 px 四方の角が隣の線の領域になる。描いた円は欠けない。preview で測った欠けは、8 本で面積の約 4%、12 本で約 13% だった。
11. **`⇄ 関係 N` は、開いた線が編集で消えたら、逆向きの線が残っていても消してよい。** 開いている canvas が閉じる条件と同じである。
12. **規則は `.ts` にも読み込ませ、`⇄ 関係` のボタンは図を押しても消えると表に書く。** どちらも Design Doc に載せた規則の文面には無かった。
13. **ⓘ にはテキストラベルを付けない。** 規則としては [#4495](https://github.com/kompiro/karasu/issues/4495) で記録する。

## 理由

- **focus canvas は読み続ける面である。** その上で詳細を読めれば、接続先を 1 つずつ確かめても canvas を失わない
- **Esc のリスナーが 1 つなら、順序は 1 か所で決まる。** 面ごとに受けると、1 回の Esc が 2 つの面を閉じる
- **規則は編集するときに読み込まれる場所に置く。** #3932 は、似た機能を探しても重なり方だけが見つからなかったことから始まった。ADR や `docs/` に表を置くと、探した人しか見つけられない
- **線を押したときに開くものを変えなければ、`docs/spec` と既存の AT がそのまま残る。** 線について全部を読むには 2 回押すが、どちらの面からも 1 回でもう一方へ行ける

## 却下した案

- **開くときに互いを閉じるままにする。** 変更は最小だが、接続先の説明を読むたびに canvas を失う
- **詳細パネルを常に focus canvas より上にする。** 図のカードの横に置いたパネルが、関係の無い canvas の上に残る
- **組の canvas の下に「詳細」の欄を置き、線のクリックはいつも focus canvas を開く。** 1 回で全部読めるが、説明のある線と集約された線のクリックの行き先が変わる。kompiro の判断で採らない
- **説明を行のラベルの下に SVG の文字で描く。** markdown とリンクを SVG で組み直すことになり、長い説明で行の高さが伸びる

## 残したもの

- 線の詳細パネルの中身は、開いたあとの編集に追従しない
- Outline などからキーボードで詳細パネルを開くと、focus canvas は閉じる
- app の外の面（VS Code のパネル、静的なバンドルの説明の表示）の重なり方は決めていない
- ファイルツリーの右クリックのメニューは Radix に移していない。Esc と外のクリックを capture で受け、Esc では `preventDefault()` を呼ぶ形に揃えた
- 細いパネルがカードから離れて開く問題は [#4494](https://github.com/kompiro/karasu/issues/4494) で直す
