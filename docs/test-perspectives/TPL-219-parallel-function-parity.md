---
id: TPL-219
title: "並列に存在する関数ファミリは parameter parity を保つ"
status: active
date: 2026-05-10
applicable_to:
  - "ビュー種別ごとに複製される関数群（per-view compile vs all-views bundle, drill-down vs multi-level, system view vs deploy view vs org view ...）"
  - "API 対称性のために宣言した optional parameter が、各関数で実際に挙動に反映されているか"
known_consumers:
  - drill-down-svg
  - multi-level-svg
  - compile-project
  - build-all-views-svg-project
  - org-tree-renderer
  - layout-single-vs-multi-system
related_to:
  - TPL-1001
  - TPL-2756
discovered_from:
  - issue: "#219"
  - issue: "#160"
  - issue: "#1273"
  - issue: "#1884"
  - issue: "#2033"
  - issue: "#2646"
  - issue: "#2911"
  - issue: "#2879"
  - issue: "#3097"
  - issue: "#3655"
  - root_cause_file: "packages/core/src/renderer/drill-down-svg.ts"
  - root_cause_file: "packages/core/src/compile/compile.ts:_compileFromPreparedInput"
  - root_cause_file: "packages/core/src/renderer/org-tree-renderer.ts:renderOrgTreeView"
  - root_cause_file: "packages/core/src/renderer/layout.ts"
  - root_cause_file: "packages/app/src/components/AppShell.tsx:groupByAxis"
  - root_cause_file: "packages/core/src/compile/compile-diff.ts"
topic: build
scope:
  packages:
    - core
---

# TPL-219: 並列に存在する関数ファミリは parameter parity を保つ

## 観点

karasu には「ビューごとに分かれた似た形の関数群」が複数ある。例:

- `compileProject` / `buildAllViewsSvgProject`（per-view の compile pipeline と all-views bundle の pipeline）
- `buildDrillDownSvg` / `buildAllLayersSvg` / `buildAllViewsSvg` と、前の 2 つの `*Org` 版
- `useSystemView` / `useDeployView` / `useOrgView` の hook 群

これらは **シグネチャが似ているが内部実装は独立している** ことが多い。片方の関数に新しい parameter（`displayMode`, `styleSource`, `systemSheetCount` など）を渡せるよう拡張したとき、**もう一方は古いまま** になりがち。型として optional なら呼び出し側はコンパイルが通るので、**「渡しているのに無視されている」** タイプの silent failure になる。

#219 では `buildDrillDownSvg` 系が `styleSource` を受け取りつつ内部で使っていなかった（API 対称性のためだけに宣言）。#160 では `compileProjectOrgView` が `analyze()` に `systemSheetCount` を渡し忘れていた（system view の compile では渡している）。どちらも同じ「parallel implementation の drift」パターン。`compileProjectOrgView` は #3346 で削除し、org view も `compileProject(entry, fs, { diagramType: "org" })` の 1 本に畳んだ。

## 想定される失敗モード

- 呼び出し側は parameter を渡しているのに、**特定の view / mode でだけ反映されない**
- family の途中まで導入された optional parameter が、後から追加された / 見落とされた兄弟関数に渡らない。2026-06-10 の spec 適合性監査では、empty-state ラベル注入（`emptyStateLabels` — i18n ポリシーの core 側受け口）が `deploy-renderer` / `org-renderer` / `all-layers-svg` には実装済みなのに `renderOrgTreeView()` だけオプションを持たず、"No teams defined" が英語固定になっていた
- 「system view では効くのに org view では効かない」「export SVG には反映されるが drill-down では反映されない」のような **view 種別依存の挙動差** が観測される
- **同一関数の分岐でも起きる**（別関数とは限らない）。#1884 では `layout()` の single-system 分岐が `groupBy` / `collapsedGroups` を消費する一方、multi-system 分岐（`layoutMultipleSystems`）はそれらを**引数に受け取ってすらいなかった**。呼び出し側は options を渡しているのに、system が 2 つ以上（root view）になった瞬間 grouping が黙って無効化された。dispatch する分岐にも「兄弟」があると考え、options を **全分岐へ** 通す
- TypeScript の型は通るので、PR レビューでも気づきにくい
- `analyze()` のような共通 helper を呼ぶ関数群で、**system sheet 数のような cross-cutting な情報** を渡し忘れると、warning の精度が view ごとに違うという形で表面化する

## チェックリスト

並列関数ファミリのいずれかを変更するとき、以下を確認する:

- [ ] 同じ family に属する **兄弟関数の一覧** が把握できているか（grep で関数名 / シグネチャの近さから機械的に洗い出す） [judgment]
- [ ] 追加・変更した parameter が、兄弟関数すべてで **実際に内部の振る舞いに繋がっている** か（型シグネチャだけでなく実装本体を見る）
- [ ] 共通 helper（`buildStyles`, `analyze`, `collectModelWarnings` など）に同じ引数を同じ意図で渡しているか（一方だけ default 値で呼んでいないか）。**検証ステップも同じく揃っているか**: per-view の `_compileFromPreparedInput` が走らせる model-level の検証（`validateProjectEdgeIdUniqueness` など）を all-views の経路も走らせているか（#2911: 既定の `karasu render` が `duplicate-edge-id` を出さず、`render --view system` の拒否するモデルを通していた。#1438 の `analyze()` 欠落も同じ形）。揃える場所は呼び出し側の契約で選ぶ。#2911 は CLI の入口 `buildAllViewsSvgProject` にだけ足し、`duplicate-edge-id` を投稿者の品質判断として通す gallery / share render が呼ぶ `buildAllViewsSvg` には足さなかった。この非対称は `all-views-project-edge-id.test.ts` で固定している。**diff の pipeline も兄弟である**: #2879 では `compile{System,Deploy,Org}Diff` / `buildAllViewsSvgDiffProject` が `analyze()` も `validateStyleValues()` も走らせず、`karasu diff` は warning を 1 件も出さなかった。per-view compile と同じ `collectModelWarnings()` を呼ぶ形に揃え、`compile-diff-warnings.test.ts` が両者の一致を view ごとに固定している。**入力も揃っているか**: #3097 では `buildAllViewsSvgProject` が import を解決しながら `resolved.styleSheets` を bundle builder に渡さず、既定の `karasu render` は `@import` した `.krs.style` を描画にも検証にも使っていなかった。検証の helper を共有していても、渡すシートが違えば結果は揃わない。bundle builder は import 済みのシートを受け取り、`collectModelWarnings()` と各 view のスタイル解決 warning を per-view compile と同じ形で返す。`all-views-project-styles.test.ts` が `compileProject` との一致を固定している
- [ ] family 共通の振る舞いを **共通ヘルパに抽出** できないか（重複させ続ける限り drift は再発する） [judgment]
- [ ] 全ページを 1 つの文書に束ねる経路で、**ページごとに数えた番号を `<defs>` の id にしていない**か。id は文書全体で 1 つで、ブラウザは最初の定義を使う。番号のままだと、ページごとにスタイルを決めた時点で、後のページの矢じりが前のページの色になる（#3655）。id は中身（色）から作る。テストで色を読むときも、最初の定義を使う
- [ ] family 横断の test（同じ入力を全 view 種別で compile し、振る舞いの一致を assert）が 1 件でもあるか

### 本観点の範囲外

**options を全分岐へ通しても直らないなら、渡し忘れではない。** 下流のステージが上流の成果物を
読まず同じ集合を元モデルから作り直している形は切り口が違うので、
[TPL-2756](TPL-2756-downstream-consumes-what-upstream-assembled.md) を見る（#2756 は
`layoutMultipleSystems` が抽出の成果物ではなく `sys.edges` から組み直していた例）。

## 既知の対処パターン

- **共通 helper への抽出** が最も確実。`buildStyles(displayMode, styleSource)` のような小さな関数に切り出して、family 全員に呼ばせる。今回 #219 の修正もこの形（drill-down と multi-level が同じ `buildStyles` を共有）
- 兄弟関数の差分を検出する単体テストを置く: 同じ入力で family 全員を呼び出し、共通すべき出力プロパティ（warning 数 / sheet 数 / scale など）が一致することを assert する
- どうしても family 内で振る舞いを分岐させる必要がある場合、その差は **コメントまたは Design Doc で明記** する。default で「全員揃える」、明示で「揃えない理由を残す」という方針

## 関連テスト

- `packages/core/src/renderer/drill-down-svg.test.ts`
- `packages/core/src/renderer/multi-level-svg.test.ts`
- `packages/core/src/compile/edge-drawn-once.test.ts` — 全ページを束ねたファイルの線と矢じりの色が、ページを単独で描いたときと同じこと（#3655、#4097）
- `packages/core/src/index.test.ts` — `compileProject` の `diagramType` ごとの経路
- `packages/core/src/svg-builder-family-parity.test.ts` — SVG builder family の family-wide parity meta-test。`SVG_BUILDER_FAMILY` に登録された全 builder を共通 fixture + 共通 styleSource / displayMode で呼び出し、出力に probe color が現れること（styleSource threading）と icon ↔ shape の出力が異なること（displayMode threading）を assert する（gap GB11-1 / #1273）。登録表は `index.ts` の export のうち family の署名に合うもの（型から導く `FamilyName`）を `satisfies Record<FamilyName, …>` で全部要求するので、同じ署名の公開 builder を足すと登録するまで typecheck が落ちる。ただしこれは SVG builder family 1 つの閉包で、チェックリスト 5 項目目が問う「変更する family に横断テストがあるか」は family ごとに違う（diff pipeline・per-view compile など）ので、5 項目目のガードではない
- `packages/core/src/exporter/drawio/drawio-exporter.test.ts` — 枠とカードがどちらも親の枠を基準にした座標で出力されること（#3884）。片方の分岐だけが親の原点を引いていた
- `packages/core/src/view/deploy-view-extract.test.ts` › `an edge written inside a service block (#4140)` — service ブロックに書いた edge を、deploy ビューが system スコープの edge と同じ規則で結ぶこと。起点の service 自身の子を指す id は、どちらの書き方でも結ばない
