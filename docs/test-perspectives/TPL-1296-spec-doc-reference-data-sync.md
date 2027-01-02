---
id: TPL-1296
title: "人間向け spec ドキュメントと in-app reference データは片方向 smoke test で同期を縛る"
status: active
date: 2026-05-11
applicable_to:
  - "`docs/spec/*.md` に新しいキーワード / プロパティ / タグ / アノテーション / ノード種別を足すとき"
  - "parser / 文法（`LOGICAL_KEYWORDS`、infra ブロック、トークン種別等）や `getReference()` 側に先にキーワードを足すとき — 同じ PR で `docs/spec/*.md` に節を足したか確認するため"
  - "`getReference()`（`packages/core/src/builtins/reference.ts`）や `ReferencePanel` など、spec の内容を手で複製している UI / データを変更するとき"
  - "`docs/spec/glossary.md` のように、concepts / spec の定義を再掲する用語集・索引ページを追加 / 編集するとき（curated なので双方向 subset は縛らないが、各項目はリンク先の正典と矛盾してはならない）"
  - "ある仕様の「正典」と「それを再掲する別表現」が複数あって、片方だけ更新されがちなとき"
known_consumers:
  - reference-panel
  - get-reference
  - glossary
discovered_from:
  - issue: "#1296"
  - issue: "#1327"
  - issue: "#1492"
  - issue: "#1586"
related_to:
  - TPL-219
  - TPL-74
topic: build
scope:
  packages:
    - core
    - app
---

# TPL-1296: 人間向け spec ドキュメントと in-app reference データは片方向 smoke test で同期を縛る

## 観点

karasu には「同じ仕様を 2 箇所で手書きしている」構造がある。`docs/spec/{syntax,style,tags-annotations}.md` が人間向けの正典、`packages/core/src/builtins/reference.ts`（`getReference()`）+ `packages/app/src/components/ReferenceContent.tsx` がアプリ内 Reference パネルの再掲。片方（多くは spec doc）に新しい style プロパティ / shape / タグ / アノテーション / ノード種別が landed しても、もう一方は更新されず、パネルが静かに古くなる。

この種の drift は **「正典から再掲側への片方向 subset チェック」を smoke test で固定する** ことで防げる。すなわち「spec doc が記述している keyword は、すべて reference データに存在する」を assert する（`docs/spec/style.md` の `css` fence のプロパティ宣言、各テーブルの第 1 列コードスパンを抽出して `getReference()` と突き合わせる）。逆向き（reference の全エントリが doc に記述されている）は assert しない — reference が doc より先行している（あるいは doc 側が追いついていない）ことは別系統の gap で、片方向に絞ると test が脆くならない。

この縛りは **再掲側が「キーワードの表」だけでなく「コードスニペット / 派生表」のときも同じ** 。#1586 で Reference パネルの Syntax / Styles タブのコードスニペットと Selector Specificity 表を、アプリの branched JSX から `getReference()` ペイロード（`syntaxByView` / `styleSelectorExamplesByView` / `selectorSpecificity`）へ移した。スニペットは *例示* なので逆向き（spec の全 keyword がスニペットに登場する）は縛らないが、(1) スニペットが参照する style プロパティはすべて `styleProperties` に存在する、(2) `selectorSpecificity` の各行のスコアは `docs/spec/style.md`「Specificity rules (cascade)」表と一致する、の 2 つを `reference-spec-sync.test.ts` で前向きに縛る。スニペットが spec から落ちたプロパティ / セレクタを参照し続ける drift を検出するため。

**例外: 入力を受理する validator スキーマ（`PROPERTY_SCHEMAS`）は逆向きも縛る。** reference データが doc に先行するのは過渡期の gap で済むが、validator スキーマが doc に先行すると「警告なしで受理されるのに、どこにも文書化されておらず、resolver も消費しない」入力が生まれる — `stroke-style` がスキーマにだけ存在した #1492 のゴーストプロパティがこれ。スキーマのエントリは「受理する」という対外的な約束なので、`PROPERTY_SCHEMAS ⊆ spec doc` の subset チェックを assert してよい（`reference-spec-sync.test.ts` の `every PROPERTY_SCHEMAS entry is documented` テスト）。

これは #1234 / TPL-74 item 5 が parser に対してやっていることの reference データ版であり、TPL-219（並列関数ファミリの parameter parity）の「並列に存在するものは drift する」という観察を doc ↔ data の軸に広げたもの。

## 想定される失敗モード

- spec doc に `label-position` / `label-offset` / `column` のような新 style プロパティを足したが `reference.ts` に追記し忘れ、Reference パネルの Styles タブが古いプロパティ一覧のまま（#1296 で実際に発生）。
- 新しいノード種別 / タグ / アノテーションが spec に landed したのに Syntax / Tags タブに出てこない。
- 逆向き: parser / `reference.ts` 側に先にキーワードが landed したのに `docs/spec/*.md` に節がなく、`getReference()` / `ReferencePanel` 経由でしか辿れない状態が続く（infra-layer ノード種別 `database` / `queue` / `storage` / `table` / `queue-item` / `bucket` が ADR-316 以降ずっと spec doc 未記載だった #1327 で実際に発生）。`scripts/lint/krs-fences.ts` の `krs` fence チェックは構文の *使用例* は縛れても *節の存在* は縛れない点に注意。
- 逆に reference 側を直しても英日どちらかの説明文を足し忘れ、片言語だけ `undefined` が表示される（#1336 までの `STRINGS_EN` / `STRINGS_JA` の形。いまは `reference-data.ts` の型が両方を要求する）。
- 「reference にあるが doc にない」を厳密に双方向チェックしてしまい、doc が追いついていない過渡期に無関係な test 失敗が出続けて test がミュートされる。

## チェックリスト

`docs/spec/*.md` または `getReference()` / `ReferencePanel` を変更するときに確認する:

- [ ] spec doc に keyword（style プロパティ / shape / タグ / アノテーション / ノード種別）を足したら、同じ PR で `reference.ts` の対応する配列にエントリを足したか。 [guard: `packages/core/src/builtins/reference-spec-sync.test.ts`]
- [ ] 逆向きも忘れない: parser / 文法（`LOGICAL_KEYWORDS`、infra ブロック、トークン種別等）や `reference.ts` 側にキーワード（ノード種別含む）を先に足したら、同じ PR で `docs/spec/syntax.md`（必要なら `style.md` / `tags-annotations.md`）にその layer・用途・制約を記述する節を足したか。`scripts/lint/krs-fences.ts` の `krs` fence は使用例しか縛れないので、節の追加は人手で確認する。
- [ ] 新エントリの description を `en` と `ja` の **両方** で書いたか。`REFERENCE_DATA` は `satisfies ReferenceData` で、description の型 `LocalizedString` が両方の key を要求するので、片方が無ければ `pnpm run typecheck` が落ちる。 [guard: `.github/workflows/ci.yml`]
- [ ] `packages/core/src/builtins/reference-spec-sync.test.ts` が通るか（= spec doc が記述する keyword をすべて reference が含むか）。新カテゴリの doc テーブルを足したなら、その抽出も smoke test に加えたか。 [guard: `packages/core/src/builtins/reference-spec-sync.test.ts`]
- [ ] 双方向ではなく「spec → reference」の片方向 subset チェックに留めているか（reference に余分があってもよい）。 [judgment]
- [ ] `PROPERTY_SCHEMAS` にエントリを足したら、同じ PR で `docs/spec/style.md` / `style.ja.md` に記載し、resolver で実際に消費したか（受理するだけのゴーストプロパティを作らない — #1492）。 [guard: `packages/core/src/builtins/reference-spec-sync.test.ts`, `packages/core/src/style/property-schema-consumed.test.ts`]

## 既知の対処パターン

- **片方向 subset smoke test パターン**: 正典（doc）から keyword 集合を機械抽出し、再掲側（`getReference()`）の集合に subset 包含されることを assert する。抽出は markdown の fenced code block / テーブル第 1 列コードスパンを正規表現で拾うだけで十分（`packages/core/src/builtins/reference-spec-sync.test.ts` がこの形）。ドキュメントの `krs` fence を parser に通す `scripts/lint/krs-fences.ts`（#1251 / #2415）と同じ発想の data 版。
- **理想的には正典を 1 つにする**: `reference.ts` を `docs/spec/*` から生成してしまえば drift は構造的に消える（#1296 の Goal 3）。ただし spec doc は散文・表・コードブロックが混ざっていて機械生成が容易ではないため、当面は smoke test で「同期忘れに気づける」状態を担保する。

## 関連テスト

- `packages/core/src/builtins/reference-spec-sync.test.ts` — spec doc ↔ `getReference()` の片方向 subset チェック（本 TPL の主たる担保）。`PROPERTY_SCHEMAS ⊆ spec doc` の逆向き subset チェック（#1492）も同ファイル
- `scripts/lint/krs-fences.ts` — ドキュメントに埋まった `krs` fence ↔ parser（#1251 / #2415 / TPL-74 item 5）
- `packages/core/src/builtins/reference.test.ts` — `getReference()` のノード種別 / タグ / sampleKrs の内容チェック
- `packages/core/src/style/property-schema-consumed.test.ts` — `PROPERTY_SCHEMAS` の全キーにサンプル規則を要求し（集合一致）、各規則で描画した SVG が規則なしの描画と変わることを確かめる。受理するだけのゴーストプロパティ（#1492）はここで落ちる（チェックリスト項目 6）
- `scripts/reference/gen-docs.test.ts` — 全ノード種別が `syntax.md` の生成表（logical / infra）のちょうど 1 つに行を持つこと。`NodeKindData` は判別共用体で、infra 種別は表の列（`infraLayerLabel` / `infraIntendedUse`）を省けない。チェックリスト項目 2 のうちノード種別の表の行だけを縛り、ほかのキーワード（プロパティ・トークン種別）と、layer・用途・制約を述べる節の中身は縛らないので、項目 2 のガードではない
- `packages/core/src/builtins/reference-data.test.ts` — `REFERENCE_DATA`：各カテゴリ（ノード種別 / タグ / アノテーション / style プロパティ / shape など）の全エントリが en と ja の両方で空でない description を持つことを固定する（片方の locale が黙って `undefined` になる失敗モード。チェックリスト項目 3）

## 派生元 spec

- `docs/spec/style.md` §「stroke-style property (edges)」（#1492 / ADR-1492 で正式化）
- `docs/spec/glossary.md` / `glossary.ja.md`（#1712）— concepts / spec の定義を curated に再掲する用語集。正典は各リンク先で、用語集は索引。各項目の定義がリンク先と矛盾しないことを縛る（curated ゆえ「全 keyword が用語集にある」逆向きは縛らない）。
