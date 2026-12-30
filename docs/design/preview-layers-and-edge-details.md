# app の面の重なり方を決め、線の説明とリンクを focus canvas に載せる

- **日付**: 2026-12-30
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3932](https://github.com/kompiro/karasu/issues/3932)（面の重なり方）、[#3058](https://github.com/kompiro/karasu/issues/3058)（線の説明とリンク）
  - 関連 ADR: [ADR-3022](../adr/3022-edge-label-disclosure.md)（focus canvas。**決定 7 の「詳細パネルを開く edge は今までどおりパネルを開く」を変え、「残した問い」の 2 つ目に答える**）、[ADR-607](../adr/607-single-detail-panel-at-a-time.md)（詳細パネルは 1 つだけ。変えない）、[ADR-463](../adr/463-implicit-edge-detail-panel.md) と [ADR-2209](../adr/2209-edge-property-block.md)（線のクリックで `EdgeDetailPanel` を開く。**開く先を focus canvas に変える**）、[ADR-2632](../adr/2632-edge-hover-affordance.md)（決定の「property block を持つエッジは従来どおり detail panel を開く」を、**両端がカードの線について変える**）、[ADR-1468](../adr/1468-overlay-z-index-scale.md)（`--z-*`）、[ADR-3059](../adr/3059-focus-canvas-drill-down.md)
  - 関連 TPL: [TPL-1468](../test-perspectives/TPL-1468-overlay-z-index-scale.md)、[TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md)、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)、[TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)、[TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)
  - コード: `packages/app/src/components/PreviewPane.tsx`、`packages/app/src/components/focus-canvas/`、`packages/app/src/components/EdgeDetailPanel.tsx`、`packages/app/src/components/NodeDetailPanel.tsx`

## 背景・課題

2 つの Issue は、同じ 1 つの問い「図の上に開く面は、どれが何を見せ、どれの上に出るか」の両側である。

1. **面の上下が決まっていない（#3932）。** focus canvas を足したとき、詳細パネルとぶつからないように、開くときに
   相手を閉じる呼び出しを両方向に書いた。どちらが上か、何が閉じるかは、どこにも書いていない。次に面を足す人は、
   コードを読んでも見つけられない。
2. **線について読めることが 2 つの面に分かれている（#3058）。** ラベルだけの線を押すと focus canvas が、説明かリンクの
   ある線を押すと詳細パネルが開く。説明のある線からは focus canvas に届かず、focus canvas の中では説明があることも
   分からない。

## 現状（インベントリ）

| 面 | 重なり（`--z-*`） | 開くもの | 閉じるもの |
| --- | --- | --- | --- |
| facet の一覧 | `floating-panel` 100 | ツールバー | `×` |
| はじめてのツアー | `floating-panel` 100 | Welcome | パネルのボタン |
| 詳細パネル（node / 線） | `floating-panel` 100 | カード、線、キーボード（#3083） | `×`、図の背景のクリック、focus canvas を開くこと。Esc は**パネルの中に focus があるときだけ** |
| カードに hover すると出る `⇄ 関係` のボタン | `panel` 200 | カードの hover | 図から離れること、focus canvas を開くこと |
| focus canvas | `panel` 200 | 線、`⇄ 関係` | `✕ 閉じる`、背景、Esc、キーボードで詳細パネルを開くこと |
| 右クリックのメニュー | `context-menu` 1000 | 右クリック | Radix（Esc、外のクリック）。ファイルツリーのものは手書き |
| ダイアログ / メニュー / tooltip | 2000 / 3000 / 4000 | — | Radix |

調べて分かったこと:

- **メニューを Esc で閉じると、下の focus canvas も一緒に閉じる。** focus canvas を開いたままツールバーの
  メニューを開き、Esc を 1 回押すと両方閉じた（実際の app で再現）。共有ダイアログとコマンドパレットでは、focus が
  入力欄にあるあいだは起きない。focus canvas が入力欄の Esc を無視するからで、重なりを見ているわけではない
- Radix は Esc を capture で受け、閉じたら `preventDefault()` を呼ぶ。つまり、上の面が処理済みかは
  `event.defaultPrevented` で分かる
- ファイルツリーの右クリックのメニューも `document` で Esc を受けるが、`preventDefault()` を呼ばないので、同じ不具合がある
  （コードで確認）
- **集約された線は、focus canvas ではラベルが空になる。** `readFocusSource` は線の直下の `<text>` だけを読むが、
  集約された線の `N domain edges` は `<g data-domain-edges>` の中にある。node の canvas では今も空の行である
- focus canvas のカードの複製には ⓘ が描かれているが、押しても詳細は開かず、その node の canvas へ移る

## 制約・前提

- 詳細パネルは同時に 1 つ（ADR-607）。`DetailPanelState` の union が構造で保証している。これは変えない
- モーダルなダイアログは Radix に任せる（`.claude/rules/dialog.md`）。Esc や外のクリックの処理を重ねて書かない
- focus canvas の中では何も重ならず、ラベルは省略しない（ADR-3022、ADR-1554）
- 説明は markdown、リンクは信頼できない URL である。サニタイズ（DOMPurify）と `isSafeLinkUrl` を必ず通す
- 右クリックのメニュー（方向の変更）は変えない

## 検討した選択肢

### 問い 1: 詳細パネルと focus canvas の上下

| 案 | 内容 | 評価 |
| --- | --- | --- |
| **1a** | 詳細パネルは、**開いた元の面の 1 つ上**に出る。図から開いたパネルは、focus canvas が開くと閉じる。focus canvas から開いたパネルは、その上に出る | **採用**。focus canvas は読み続ける面なので、その上で node の詳細を見られる。両方を閉じずに済む |
| 1b | 今のまま、どちらかを開くともう一方を閉じる | 変更は最小だが、接続先の説明を読むたびに canvas を失う |
| 1c | 詳細パネルを常に focus canvas より上にする（`--z-*` を入れ替える） | 図のカードの横に置いたパネルが、関係の無い canvas の上に残る |

### 問い 2: 線の説明とリンクを出す場所

| 案 | 内容 | 評価 |
| --- | --- | --- |
| **2a** | 組の canvas の**絵の下に「詳細」の欄**（HTML）を置き、説明・リンク・集約の内訳を並べる。線のクリックは、いつも focus canvas を開く | **採用**。1 回のクリックで、線について分かることが全部見える。絵の配置と衝突 0 件に触れない |
| 2b | 説明を、行のラベルの下に SVG の文字として描く | markdown とリンクを SVG で組み直すことになる。長い説明で行の高さが伸び、線を読む面が文章で埋まる |
| 2c | 線の詳細パネルを残し、focus canvas への入口を足す（または canvas の上に線の詳細パネルを出す） | 線の情報が 2 つの面に分かれたままで、全部を読むのに 2 回押す |

## 現時点の方針

**1a と 2a を採用する。**

### 面の決まり

1. **重なりの順**は、下から、図 → 図の上のパネル（facet の一覧、ツアー、図から開いた詳細パネル）→ focus canvas と `⇄ 関係` のボタン →
   focus canvas から開いた詳細パネル → 右クリックのメニュー → ダイアログ → メニュー → tooltip とする。
   `--z-canvas-panel`（300）を足し、focus canvas から開いた詳細パネルだけがそれを使う
2. **詳細パネルは同時に 1 つ**（ADR-607）。`DetailPanelState` に「どの面から開いたか」を持たせる。
   - focus canvas を開くと、図から開いたパネルは閉じる（今と同じ）
   - focus canvas の中で別の node か組へ移るか、canvas を閉じると、そこから開いたパネルも閉じる
   - キーボードで詳細パネルを開くと focus canvas が閉じる動き（#3083 の AT-F）は変えない。Outline で選んだ node の
     カードは図にあり、そのカードの横に出すパネルだからである
3. **Esc は、いちばん上の面を 1 つだけ閉じる。** プレビューの中の面の Esc は `PreviewPane` の 1 つのリスナーが
   `document` の bubble で受け（capture で受ける上の面より必ず後になる）、
   詳細パネル → focus canvas の順に、開いているいちばん上を閉じる。次のときは何もしない
   - `event.defaultPrevented`（上の Radix の面か、自分の Esc を持つ部品が処理済み）。ファイルツリーの
     メニューは、`document` の capture で受けて `preventDefault()` を呼ぶように直す（Radix と同じ形。登録の順に左右されない）。
     あわせて、メニューの外のクリックと右クリックも capture で受けて閉じる。今は、線を右クリックすると 2 つのメニューが
     並び、focus canvas や詳細パネルをクリックしても閉じない（それらがイベントを `document` まで通さないため。コードで確認）
   - focus が入力欄かエディタにある（今の focus canvas と同じ）
   - 開いているものが無い

   `FocusCanvas` の `document` のリスナーと、`NodeDetailPanel` の `onKeyDown` は消す。マウスで開いた詳細パネルも
   Esc で閉じるようになる
4. **focus canvas から開いた詳細パネルが出ているとき、focus canvas の絵か背景をクリックすると、パネルだけが閉じる。** その
   クリックはカードや行には届かず、背景をクリックしたときも canvas は残る。絵を動かすドラッグと文字の選択はクリックに
   数えず、パネルは残る（今の focus canvas の数え方と同じ）。絵の下の「詳細」の欄（下の節）は、リンクも文字の選択も
   スクロールもそのまま働き、パネルは残る。見出しの帯のボタン（`← 戻る`、`✕ 閉じる`）は 1 回目の
   押下でそのまま働き、パネルも一緒に閉じる。エディタや Outline など、プレビューの外の押下には何もしない
   （押した先がそのまま働き、パネルは残る）。図から開いた詳細パネルは今と同じで、図の背景を押すと閉じ、別のカードを
   押せばそのカードの動きになる

facet の一覧とツアーは、読みながら図を操作するための面なので、Esc でも外側のクリックでも閉じない（今と同じ）。

### focus canvas のカードの ⓘ

カードの複製に描かれている ⓘ を、メインの canvas と同じに働かせる。押すと、そのカードの node の詳細パネルが
focus canvas の上に開く。パネルの「⇄ 関係」は、パネルを閉じてその node の canvas へ移る（`← 戻る` で戻れる。
今の canvas の中心の node から開いたパネルなら、すでにその canvas なので「⇄ 関係」は出さない）。

- 押せるようにするのは、メインの canvas で詳細パネルが開く ⓘ だけである。ⓘ の無いカードと、ⓘ は描かれていても開く詳細の
  無いカード（compare の削除されたカード、詳細の情報を渡していない面）には何も足さず、Tab でも止まらない。カードの ⓘ 以外を押すと移る動きも変えない
- 押せる領域は「↓ 下の階層へ」と同じく、カードの複製の隣に、`data-focus-info` を持つ透明の要素として描く。複製に
  `data-*` は戻さない（ADR-3022 の決定 8、ADR-3059 の決定 5）
- キーボードではカード、ⓘ、「↓ 下の階層へ」の順に Tab で止まる。Enter / Space で開くと focus がパネルに移り、
  閉じると ⓘ に戻る。今の `return-place.ts` は `HTMLElement` にしか focus を戻さないので、SVG の要素にも戻せるようにする。
  パネルを開いているあいだに編集で絵が描き直されて ⓘ が無くなっていたら、同じカードの新しい ⓘ に、それも無ければ
  canvas のパネル自身に戻す。canvas が開いているあいだは Outline やタブには移さない。パネルの操作で表示が切り替わり、
  canvas も一緒に閉じたときは、canvas が覚えている戻り先、それも無ければ Outline の行かタブに戻す（#3083 の AT-I と同じ）

### 線の詳細の欄

1. **線のクリックは、いつも focus canvas を開く。** 説明やリンクのある線も、集約された線（`N domain edges`）も同じにする
2. 組の canvas では、説明・リンク・集約の内訳のどれかを持つ線があれば、絵の下に欄を出す。無ければ欄は出さず、
   今と同じ見た目になる

   ```
   ┌ Service A → Service D ───────────────── ✕ 閉じる ┐
   │  [Service A] ── streams settlements ──▶ [Service D] │
   ├──────────────────────────────────────────┤
   │ Service A ⇢ Service D  "streams settlements"        │
   │ At-least-once delivery. Retries are idempotent …    │
   │ Runbook ↗                                           │
   └──────────────────────────────────────────┘
   ```

   - 並びは絵の行と同じで、クリックした向きが先頭。詳細を持つ線だけを、`A → B "ラベル"` の見出しを付けて並べる
   - 集約された線では、今の詳細パネルと同じ内訳（`domain → domain "ラベル"` と、compare の `+` / `-`）を出す
   - 欄の高さはパネルの 4 割までとし、超えたら欄の中でスクロールする。文字の大きさは絵の倍率（#3181）に左右されない
3. **node の canvas では、詳細を持つ行のラベルの頭に `ⓘ` を付ける。** 行を押すとその組へ移る動きは今と同じで、
   移った先に欄がある。ラベルの無い行では `ⓘ` だけを描く。読み上げの名前には「詳細あり」を足す
4. 線の詳細は、絵と同じく画面上の SVG から毎回読む。編集すると開いたまま追従する（今の線の詳細パネルは追従しない）
5. **集約された線の行には、メインの canvas と同じ `N domain edges` を描く。** 今は空になっている（上の「現状」）
6. **focus canvas が描けない線だけは、今までどおり詳細パネルを開く。** 自分自身への線と、両端がカードでない線
   （枠に付く線）で、詳細を持つものである。中身の描画は欄と同じ部品を使い、2 通りに書かない。詳細を持たないものは、
   今と同じで何も開かない

### 仕様の変更

```diff file=.claude/rules/app-layers.md
@@
+---
+paths:
+  - "packages/app/**/*.tsx"
+  - "packages/app/**/*.css"
+---
+
+# App UI Rules — Layers
+
+**Outcome**: every surface that opens over the diagram has a row in the table
+below, and opening, closing and Esc behave as its row says. When a change adds
+a surface, or makes one open or close another, update the table in the same PR.
+
+From the bottom up. The `z-index` comes from the `--z-*` token named here
+(`packages/app/src/styles/tokens.css`, TPL-1468).
+
+| Surface | Token | What closes it | With the others |
+| --- | --- | --- | --- |
+| Facet overview, first-run tour | `--z-floating-panel` | Its own buttons only | Stay open while the reader uses the diagram |
+| Detail panel opened from the diagram | `--z-floating-panel` | ×, Esc, a click on the diagram's background | One detail panel at a time (ADR-607). Opening the focus canvas closes it |
+| `⇄ Relations` pill on a hovered card | `--z-panel` | Leaving the diagram, opening the focus canvas | Not shown while the focus canvas is open |
+| Focus canvas | `--z-panel` | Close, Esc, a click on its backdrop | One at a time. A detail panel the keyboard opens at a card of the diagram closes it |
+| Detail panel opened from the focus canvas | `--z-canvas-panel` | ×, Esc, a click on the canvas's drawing or backdrop, a move of the canvas, the canvas closing | The same single detail panel, above the canvas it came from |
+| Context menus | `--z-context-menu` | Esc, a click or right-click outside | One at a time |
+| Dialogs, menus, tooltips | `--z-dialog`, `--z-menu`, `--z-tooltip` | Radix (`dialog.md`) | Above everything in the preview |
+
+## Esc closes the top surface only
+
+- **In the preview pane, `PreviewPane` owns Esc.** One listener closes the top
+  open surface of the pane. A new surface there joins that listener's order; it
+  does not add a `keydown` listener of its own.
+- **The listener does nothing when `event.defaultPrevented` is true.** Radix
+  surfaces and fields that handle Esc themselves call `preventDefault()`, so one
+  press never closes two surfaces. A component with its own Esc does the same.
+- It also leaves Esc to an input or the editor that has focus.
+- A click outside a surface follows its row above. With a detail panel over the
+  focus canvas, a click on the canvas's drawing or backdrop closes the panel and
+  does not press what is under it. The canvas's Back and Close act at the first
+  press, and a click outside the preview pane does its own thing and leaves the
+  panel open. A drag that pans and a text selection are not clicks.
+
+## Adding a surface
+
+Before writing it, look for the nearest existing one by behaviour, not by name:
+what already sits over the diagram, what Esc closes, what clears the selection.
+Write in the Design Doc or the PR description its path, what stays open and what
+closes it, and whether the new surface reuses it, changes it, or stays separate
+because of a reason you name.
```

### 決まりの置き場所

重なり方の表は `.claude/rules/app-layers.md` に置く。`packages/app` の tsx か css を編集すると自動で読み込まれるので、
次に面を足す人が探さなくても目に入る。ADR や `docs/` に置くと、探した人しか見つけられない。#3932 は、似た機能を
探しても重なり方だけが見つからなかったことから始まっている。順序の数値は今までどおり `tokens.css` が持つ。

### 実装の指針

Issue ごとに 1 本ずつ、次の順の PR にする。1 本目だけでも、Esc の不具合が直り、今より悪くなる面は無い。
上の「仕様の変更」に載せたのは 1 本目のファイルだけである。2 本目は `docs/spec` と `docs/concepts` を変えるので High になる。

1. **#3932**: `.claude/rules/app-layers.md`、`--z-canvas-panel`、Esc の一本化、カードの ⓘ
   - `packages/e2e/tests/z-index-scale.spec.ts` に新しいトークンの場面を足す（足すまで落ちる）
   - AT は新しい `docs/acceptance/3932-preview-layers.md`。メニューを Esc で閉じても focus canvas が残る、
     パネル → canvas の順に 1 つずつ閉じる、canvas の上のパネルがいちばん手前に見える（`elementFromPoint`）、
     外側のクリックがカードを押さない、`← 戻る` が 1 回で働く、エディタを押してもパネルが残る、削除されたカードの ⓘ が Tab で止まらない、
     右クリックのメニューが 2 つ並ばない、ファイルツリーのメニューを Esc で閉じても canvas が残る、キーボードで開いたパネルの focus が ⓘ に戻る
   - `docs/tools/app.md`・`app.ja.md` の「node を焦点に」に、ⓘ で詳細を読めること、Tab の順、Esc がパネル → canvas の順に
     閉じることを書く
2. **#3058**: 線の詳細の欄と、行の `ⓘ`
   - `.claude/rules/app-layers.md` に、詳細の欄の中の操作は詳細パネルを閉じないことを足す
   - `FocusEdge` に、`readEdgeDetail` と `data-domain-edges` から読んだ詳細を持たせる
   - `EdgeDetailPanel` の中身を部品に分け、欄と、描けない線のパネルの両方で使う。サニタイズは部品の中に置く
   - AT: `edge-label-focus-canvas.md` の AC-1「集約 edge は今までどおりパネルを開く」と、`edge-property-block.md` の
     AT-K・AT-M・M-2 を新しい動きに書き換える。`0053-domain-to-domain-edges.md` と `0059-aggregated-implicit-diff.md` の
     線の詳細パネルの項目も同じ。`2632-edge-hover-affordance.md` の AT-F は「両端のカードが無く、description や link を持つなら
     detail panel が開く」に、`1186-edge-hover-highlight-dim.md` の AT-F のラベルのクリックは「focus canvas が開く」に直す
   - `docs/spec/syntax.md`・`docs/concepts.md`・`docs/guide/notation-cookbook.md` と、それぞれの `.ja.md` の「クリックで
     詳細パネルが開く」という文を、「focus canvas が開き、絵の下に説明・リンク・内訳が並ぶ」に直す。文面はこの PR で書く
   - `readFocusSource` で、集約された線のラベルを `<g data-domain-edges>` の中から読む
   - `docs/tools` の「edge を焦点に」に英日で書く。`examples/` の `edges.krs` のコメント（左クリックで読む）は正しいまま
3. ADR 昇格: 両方の実装後に `docs/adr/3932-preview-layers-and-edge-details.md` とし、本書は同じ PR で削除する

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: 説明のある線と集約された線を押したときの面が、詳細パネルから focus canvas に変わる。読める内容は
  減らない。モデルとスタイルの書き方は変わらない
- VS Code の webview とギャラリーは同じ部品なので、同じに変わる
- core の出力は変わらない

## 決めないこと

- Outline などのキーボードの操作で、focus canvas を残したまま詳細パネルを開くこと
- app の外の面（VS Code のパネル、静的なバンドルの説明の表示）の重なり方
- ファイルツリーの右クリックのメニューを Radix に移すこと
