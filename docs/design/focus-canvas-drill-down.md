# focus canvas の中のカードから下の階層へ降りる

- **日付**: 2026-12-29
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3059](https://github.com/kompiro/karasu/issues/3059)
  - 関連 ADR: [ADR-3022](../adr/3022-edge-label-disclosure.md)（focus canvas。「残した問い」の「focus canvas の中からの drill-down」が本件）, [ADR-4060](../adr/4060-pan-selects-nothing-and-focus-label-width.md)（ドラッグで動かす面と文字の選択）, [ADR-2935](../adr/2935-node-path-handovers.md)（カードが持つ node の path）
  - 関連 TPL: [TPL-3180](../test-perspectives/TPL-3180-svg-control-hit-area-is-its-region.md)（押せる要素は押せる領域を持つ）, [TPL-3437](../test-perspectives/TPL-3437-tap-target-needs-its-own-pressability-cue.md)（touch の tap が隣の押せる要素へ吸われない）, [TPL-1716](../test-perspectives/TPL-1716-user-facing-surface-docs-sync.md)（操作面と docs の同期）
  - コード: `packages/app/src/components/focus-canvas/`, `packages/app/src/components/PreviewPane.tsx`

## 背景・課題

focus canvas（ADR-3022）は、1 つの node とその接続先、または 1 組の node だけを、ラベル全文で描く
2 枚目の canvas である。中のカードのクリックは「その node を中心にした canvas へ移る」に使っている。
そのため、中で見つけた node の下の階層を見るには、canvas を閉じ、メインの canvas で同じカードを
探し直してクリックする。密な図でカードを探し直さずに済ませるのが focus canvas を開く理由なので、
降りるときだけその手間が戻ってくる。

## 現状

- メインの canvas では、カードのクリックで下の階層へ降りる。降りる先は `data-node-path`、降りられるかは
  `data-has-children` で決まる
- focus canvas のカードは複製で、`data-*` 属性をすべて外してある（ADR-3022 の決定 8）。複製は図のカードを
  探す query に当たらず、降りる先も持たない
- focus canvas を下の階層へ移ったまま残すことはない。表示する図が変わると閉じる（#4383）

## 制約・前提

- カードのクリックは、その node へ移る操作のまま変えない（Issue の受け入れ条件）
- マウス、touch、キーボードのどれでも使える。hover のときだけ出る操作は touch で届かない
- focus canvas の、押すと移動するカードと行は `role="button"` で、button の中に別の button は置けない
- 配置は図の属性から計算し、何とも重ならない（ADR-3022 の決定 8 と AC-3）

## 検討した選択肢

どちらも試作し、同じモデルで見え方を比べた（画像は PR に添付）。

### 案1: 降りられるカードごとに「↓ 下の階層へ」を付ける

子を持つカードの下辺の中央に、文字の入った小さなボタンを重ねる。押すと canvas が閉じ、その node の
階層が開く。

**メリット**

- 中心の node でも接続先でも、1 回で降りられる
- edge の canvas（1 組の node）でも同じに使える
- どのカードに下の階層があるかが、押す前に分かる。いまの focus canvas にはその手掛かりが無い

**デメリット**

- 接続先の多い node では、ボタンもその数だけ並ぶ（密な fixture の domain に子を足して試すと、`Identity` の canvas で
  14 枚のうち 13 枚に付いた）
- Tab で止まる場所が、降りられるカードの数だけ増える

### 案2: 見出しのバーに「↓ 下の階層へ」を 1 つ置く

中心の node に子があるときだけ、`✕ 閉じる` の隣に出す。

**メリット**

- 図の中に何も足さない。Tab で止まる場所も 1 つしか増えない

**デメリット**

- 接続先に降りるには、先にそのカードを押して中心を移すので 2 回かかる。「1 回で降りられる」という
  受け入れ条件を、接続先では満たさない
- edge の canvas では対象が 2 つあるので出せない
- どのカードに下の階層があるかは分からないままになる

### 案3: カードのクリックを、中心の node だけ drill-down にする

**デメリット**

- 同じ見た目のカードが、位置によって違う動きをする。接続先を押して中心にした直後にもう一度押すと、
  意図せず降りる

## 比較

| 観点 | 案1 | 案2 | 案3 |
| --- | --- | --- | --- |
| 中心の node から降りる | 1 回 | 1 回 | 1 回 |
| 接続先から降りる | 1 回 | 2 回 | 2 回 |
| edge の canvas | 使える | 使えない | 使えない |
| 降りられるカードが見て分かる | 分かる | 分からない | 分からない |
| 図に足すもの | 降りられるカードの数だけ | 無し | 無し |

## 現時点の方針

**案1 を採る。** focus canvas は接続先をたどるための面なので、降りたくなる相手は中心の node に限らない。
ボタンが増える分の見づらさは、カードの下辺に重ねてラベルにも線にも触れない位置に置くことで抑える。

1. **出す条件。** 子を持ち（`data-has-children="true"`）、自分の `data-node-path` を持つカードにだけ出す。
   compare で削除されたカードも、メインの canvas のクリックと同じく降りられる。ghost には出さない。ここだけは
   メインの canvas と違う。子を持つ ghost のクリックは、いま存在しない階層を開いてしまうためで、その移動先は
   [#4366](https://github.com/kompiro/karasu/issues/4366) で決める。drill-down の無い面（entity ビューなど）では、
   どのカードにも出さない
2. **見た目。** 高さ 20px の角丸のボタンを、カードが描く範囲（`FocusCard.box`）の下端の中央に、下端をまたいで置く。
   境界のタブ（`◇ <境界の名前>`。枠が届かない境界を下辺に示す）を持つカードでは、タブを隠さないように
   ボタンの全体を下端より下に置き、その高さを行と canvas の高さに足す。文字は「↓ 下の階層へ」
   （英語は「↓ Drill down」）。記号だけにせず文字を入れ、常に表示する。
   押せる領域は文字の形ではなくボタンの全面で、pointer が乗ると枠の色が変わる
3. **押したとき。** focus canvas を閉じ、メインの canvas でそのカードを押したときと同じ階層を開く。ハイライトと
   履歴の扱いも同じにする（ブラウザの「戻る」で元の階層へ戻る。focus canvas は開き直さない）
4. **キーボード。** カードの次に Tab で止まり、Enter / Space で押せる（中心のカードは押しても
   移動しないので、いまと同じく Tab で止まらず、ボタンにだけ止まる）。読み上げの名前は「↓ 下の階層へ:
   node の名前」とする。閉じた後の focus は、いまの閉じ方と同じく開く前の場所へ戻す
5. **実装。** カードの複製の中ではなく隣に、専用の目印（`data-focus-drill`）を持つ要素として描く。複製に
   `data-*` 属性を戻さない。降りる先は、図を読むときに `data-node-path` だけから控える。既存の
   `FocusCard.path` は ghost が指す node の path も持つので使わない。
   境界のタブは SVG に目印を持たないので、破線（`stroke-dasharray="5 3"`）の `rect` の直後に `◇` で始まる `text` が
   続く形で見分ける。`@planned` のバッジも `◇` の文字を持つので、文字だけでは決めない

### テスト

- component: 中心の node、接続先、edge の canvas のそれぞれで、ボタンを押すと canvas が閉じ、その node の
  path で drill-down が呼ばれる。同じ id の node が 2 つあるときも、押したカードの path になる
- component: 子の無いカード、子を持つ ghost、drill-down の無い面では、ボタンが出ない。compare で削除された、
  子を持つカードには出る
- component: カードのクリックは今までどおりその node へ移る（既存のテスト）。ボタンから始めたドラッグでは降りない
- component: Enter / Space で押せる
- unit: 密な fixture の全 node と全組で、ボタンがほかのカード、ラベル、線、ほかのボタンと重ならない。fixture の
  domain は子を持たず、そのままではボタンが 1 つも出ないので、テストの中で各 domain に子を足し、重なりを数える
  前にボタンの数を確かめる
- unit: 境界のタブと子を持つカードで、ボタンがタブと重ならず、下の行のカードとも重ならない。SVG は
  core で境界ごとにまとめて描いたものを使い、タブの描き方が変わったら落ちるようにする。`@planned` でタブの無い
  カードでは、ボタンは下端をまたいだままになる
- e2e: focus canvas から接続先の階層へ降り、パンくずがその node になる。マウスのクリックと、touch
  （`hasTouch` の tap）の両方で確かめる。クリックは
  文字の外側（ボタンの左端の近く）で行い、全面が押せることも見る

### AT と docs

- `docs/acceptance/edge-label-focus-canvas.md` に AC を足す（同じ機能なので新しいファイルにしない）
- `docs/tools/app.md` / `app.ja.md` の focus canvas の説明に、ボタンと、Tab で止まる場所が増えることを書く

### 影響範囲

app と i18n の文言だけで、core の出力は変えない。VS Code のプレビューは同じ部品を使うので、同じボタンが出る。
changeset は `karasu` と `karasu-vscode` を名指す（app と i18n は公開されないため）。

## 決めないこと

- ghost のカードからの移動（#4366 で扱う）
- 下の階層から戻ったときに focus canvas を開き直すこと
- 詳細パネル（ⓘ）を focus canvas の中から開くこと
