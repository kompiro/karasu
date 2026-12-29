---
id: TPL-2920
title: "1 つのキャンバスに同じ要素 id が 2 つ以上描かれる面では、最初の要素を返す API の着地点を決めて記録する"
status: active
date: 2026-09-27
applicable_to:
  - "同じ `data-node-id`（または同種の要素 id 属性）が 1 つの SVG / DOM に複数回現れうる描画面を作る・触るとき"
  - "`querySelector` / `getElementById` / Playwright の locator など『最初の 1 要素』を返す API で要素 id から要素を引く消費側"
  - "要素 id から別の表（`nodePathIndex` / `nodeMetadata`）を引いてドリル先やリンク先を決める消費側"
known_consumers:
  - preview-pane-highlight
  - outline-select
  - drill-down-svg-child-links
  - playwright-node-locators
discovered_from:
  - root_cause_adr: "ADR-2818"
  - root_cause_file: "docs/spec/permalink.md"
  - issue: "#2917"
  - issue: "#2933"
  - issue: "#4149"
  - issue: "#4241"
  - issue: "#2935"
  - issue: "#4383"
related_to:
  - TPL-1352
  - TPL-1583
  - TPL-2818
topic: navigation
scope:
  packages:
    - core
    - app
    - e2e
---

# TPL-2920: 1 つのキャンバスに同じ要素 id が 2 つ以上描かれる面では、最初の要素を返す API の着地点を決めて記録する

## 観点

要素 id（`data-node-id`）は author-given な id で、permalink の `<id>` も同じ値を使う
（`docs/spec/permalink.md`）。single-system の各レベルでは同一親内の重複が parser エラーなので
id は 1 要素に決まるが、**複数 system のルートビュー**は 2 つの system が同じ bare id の
service を持てる（`node-id-multiple-locations` は warning）。モデルの上では同じ id の
ノードが 1 つのキャンバスに 2 つ属する。描画側がそれを両方描くと（#2917 の修正後。修正前は
bare id の key で片方が上書きされ、1 つしか描かれない）、同じ `data-node-id` の要素が 2 つ
並ぶ。

このとき「id → 要素」を引く消費側は複数の系統に分かれ、着地点がそれぞれ別に決まる:

- **最初の要素を返す API**（`querySelector`、Playwright の non-strict locator）: DOM 順で最初、つまり**先に配置された system** の要素
- **1:1 の index**（SPA の `nodePathIndex` → `nodeMetadata.viewPath`、hash の解決）:
  `@migration_target` 優先・同点は宣言順の**勝者**（TPL-1583）
- **静的 SVG のドリル**: anchor id ごとにレベルを 1 つだけ出し、その中身は SPA と同じ
  `nodePathIndex` の**勝者**（#2933）。勝者でない同名のカードはリンクを持たない。#2933 までは
  同名のカードがすべて同じ anchor にリンクし、同じ id のレベルが複数出て、CSS `:target` が
  DOM 順で最初のもの（中身は最初の所有 system）を表示していた。後の system が
  `@migration_target` を持つと SPA とは別のノードに着いた。org ビューだけは、アンカーが
  organization を名乗るので（#4241）、同じ id の team がそれぞれ自分のレベルを持つ
  （organization の id が記号だけ違ってアンカーを共有するときは、最初の team だけ）。以前の形の
  `#krs-org-<team>` は、中身のある最初の team に着く
- **path を持つ消費側**（`data-node-path` を読む click delegation。#2917 の設計）: 曖昧さなく
  自分のノードに着く

観点は 1 つ: **同じ id が複数要素に付く面を作るなら、その面で id から要素を引く消費側を
列挙し、それぞれがどちらの着地点を取るかを決めて記録する。** 「どれかに当たる」ままにすると、
ハイライトとドリルが別の system に着く形が黙って残る。

## 想定される失敗モード

- 描画側が Map の key を bare id にしていて、同名ノードの片方を**描かずに**消す
  （#2917: 後の system が前の system を上書きし、枠が空になる）。TPL-1352 の失敗を、
  「重複を許す面」で起こした形
- 同名ノードを両方描いたあと、ハイライト（DOM 順で最初）とドリル（index の勝者）が別の
  system に着き、どちらが正しいのかを誰も決めていない
- Playwright の strict locator（`page.locator('[data-node-id="X"]').click()`）が
  「resolved to 2 elements」で落ちる。同名 id のモデルを fixture にした spec だけが落ちる
  ので、CI では見えず、そのモデルで初めて出る
- permalink の anchor（`#krs-system-<id>`）は 1 つのレベルしか指せない（静的 SVG は CSS
  `:target` で 1 要素を選び、SPA は hash を parse して `nodePathIndex` の勝者に着地する）のに、
  描画側が同名ノードごとの anchor を期待する。permalink のテストを DOM 順の着地点で検証しない

## チェックリスト

同じ要素 id が複数要素に付きうる面を作る / 触るとき:

- [ ] その面で **id が一意でなくなる条件**（どの診断が出るモデルか）を 1 文で言えるか。
      言えないなら、まず一意であるべきかを決める（TPL-1352） [judgment]
- [ ] 「最初の要素を返す」消費側（URL からの復元など path の無いハイライト・locator）、「1:1 index を引く」
      消費側（permalink・静的リンク）、「path で 1 つのノードを引く」消費側（app のドリル・詳細パネル・
      アウトライン・エディタとの行き来）を**列挙**し、それぞれの着地点を
      設計と AT に書いたか。揃えないなら、揃えない理由を書く [judgment]
- [ ] 描画側の Map の key は、重複を許す次元（system）を含んでいるか。要素 id は key と
      別に、消費側が読む id 空間のまま出しているか（TPL-2818）
- [ ] 同名 id のモデルを fixture にするテストは、locator を `first()` / `nth()` /
      枠の矩形で**着地点を明示**しているか。strict モードに任せていないか
- [ ] 同名 id が描かれる面の contract test は「両方描かれる」と「着地点」の両方を
      見ているか。片方だけだと、もう片方の退行が黙って通る

## 既知の対処パターン

- **重複を許す面では Map の key を scope し、要素 id は bare のまま出す**（#2917、
  [ADR-2917](../adr/2917-multi-system-root-same-id-nodes.md)）。ADR-1884 が同じ
  関数の collapse stub に引いた線
- **1 ノードを指したい消費側には id ではなく path を手渡す**（`data-node-path`、
  `nodePathRefId` 形。#2917 の設計はドリルと詳細パネルをこれで引く）。bare id は集合を指す
  （ADR-2088）と読めば、同一 canvas の `data-node-id` の重複は矛盾ではなく、1 ノードを指す
  属性が別に要るという意味になる。アウトライン、エディタへのジャンプ、エディタのカーソル、1 つのノードを
  realize する deploy コンテナのクリックも path で引く（#2935）。カードの path がモデルの path とずれる場合（`resource`、top-level のノードの子）と、
  別の属性にある場合（ゴーストと外側の `user` の `data-source-node-path`）があるので、文字列の一致で書かず `packages/app/src/utils/node-card.ts` を通す
- **path を持てない消費側の着地点は仕様として AT に書く**: SPA の permalink と hash は
  `nodePathIndex` の勝者、hash から復元したハイライトは DOM 順で最初。`node-id-multiple-locations`
  が作者にその状態を伝える
- **1 つの id に 1 要素しか置けない面（静的バンドルのレベル）は、SPA と同じ index で 1 つを
  選び、別のノードに着くリンクは張らない**（#2933）。勝者でないノードもその下を
  たどり、一意な id の子孫は自分のレベルを持つ。戻るボタンは自分のノードを出すレベルを持つ
  最も近い祖先へ向ける

## 関連テスト

- `packages/core/src/renderer/multi-system-same-id.test.ts` › multi-system root draws both same-id
  nodes (#2917) › keeps one card per system for a shared bare id, each inside its own frame ／
  … › emits data-node-id twice and a distinct data-node-path per card（同じ id が 2 つ並ぶ面で、
  各カードが自分の path を持つ）
- `packages/core/src/renderer/multi-system-same-id.test.ts` › per-system lookups on the root
  (#2917) › does not bundle two systems' same-named parallel edges together ／ … › places each
  system's same-named external on its own frame's side ／ … › anchors a cross-system edge on the
  right two cards（bare id で引く内部 lookup を system の次元で分けた fence）
- `packages/app/src/components/PreviewPane.test.tsx` › data-node-path resolves the clicked card
  (#2917)（ドリルと詳細パネルが DOM 順や index の勝者ではなく、クリックしたカードの path に着く）
- `packages/vscode-e2e/tests/webview/at-2917-same-id-drill.test.ts` › AT-N-2 ／ AT-N-3（VS Code
  の preview は #3312 以降 app の viewer で、上の `PreviewPane` の path 解決をそのまま使う）
- `packages/core/src/renderer/static-bundle-same-id.test.ts` › … one level per anchor id (#2933) ›
  shows the node the SPA resolves the same anchor to, for every anchor ／ links and back buttons
  around a same-id node (#2933) › links only the card whose own level the anchor names（静的
  バンドルの着地点が SPA と一致し、別ノードに着くリンクが無い）
- `packages/e2e/tests/at-2917-multi-system-root-same-id.spec.ts`（ルートに同じ `data-node-id` が
  2 つ描かれ、2 枚目のクリックが自分の system に潜る。strict locator は `data-node-path` で着地点を
  明示する）
- `packages/core/src/renderer/org-same-id-teams.test.ts` › links each card to its own level only ／
  buildOrgAnchorIndex › names the level the static bundle opens, by either form（org view の同じ
  id の team。organization を含む path でカードを分ける、#4149。アンカーも分け、以前の形の着地点は
  変えない、#4241）
- `packages/e2e/tests/at-4241-org-anchor.spec.ts`（app の再読み込み・共有と静的 SVG で、同じ id の
  2 つの team が別々に開く）

- `packages/core/src/parser/node-path-index.test.ts`: `node-id-multiple-locations` と
  `nodePathIndex` の勝者規則（TPL-1583）
- `packages/app/src/components/PreviewPane.test.tsx` › `highlightedNodeId`: 1 属性で引く
  ハイライト（ADR-2818）。path の無いハイライトは DOM 順で最初の要素に着く
