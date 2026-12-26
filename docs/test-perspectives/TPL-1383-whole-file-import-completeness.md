---
id: TPL-1383
title: "whole-file import は imported ファイルの全 top-level ノードと全 children を merged に流す"
status: active
date: 2026-05-14
applicable_to:
  - "`import \"path\"` 形式（wildcard）を持つ言語 / DSL の resolver"
  - "再帰的に展開した結果をキャッシュして再利用する import 解決"
known_consumers:
  - import-resolver
discovered_from:
  - root_cause_file: "docs/spec/syntax.md#multi-file-import-semantics"
  - issue: "#1381"
related_to:
  - TPL-1381
  - TPL-2168
topic: resolver
scope:
  packages:
    - core
---

# TPL-1383: whole-file import は imported ファイルの全 top-level ノードと全 children を merged に流す

## 観点

`import "p.krs"` は **p.krs を完全再帰展開した KrsFile を importer に取り込む**。完全展開とは「p.krs 自身の import を全部解決した後の最終形」であり、importer ごとに改めて計算する必要はなくファイル単位でメモ化できる。

メモ化と「再到達は空を返す」を取り違えると、ある importer が named import で先に p.krs を取り込んだ後、別の場所からの whole-file import が空になり、p.krs に宣言された他の top-level ノード（`system` / `service` / `database` / `legend` / `deploy` / `organization`）と children が消失する。

## 想定される失敗モード

- A.krs が `import { X } from "p.krs"` だけを書き、エントリ B.krs が `import "p.krs"` を書くと、B.krs から見た p.krs の中身が「named import で取り出した X だけ」になり、それ以外の宣言が静かに消える（#1381）
- imported ファイルの `database` / `queue` / `storage` infra ノードが消えると、その infra に依存する `usecase` の `resource` 参照が unresolved になり、edge やノードの二次的な消失を引き起こす
- spec で `deploy` / `organization` の伝搬を約束しているのに、whole-file import の実装が system しか流さないことで「物理 / 組織ビューが空」のサイレント失敗が起きる

## チェックリスト

新規 import 形式の追加、または既存 resolver の merge 経路の変更時に確認する:

- [ ] imported ファイルの top-level ノード（`system` / `service` / `client` / `database` / `queue` / `storage` / `legend` / `deploy` / `organization`）が **すべて** merged 結果に現れるテストがある [guard: `packages/core/src/fs/import-merge-tables.test.ts`]
- [ ] 同じファイルを named + whole-file 両方で import したとき、whole-file 側で imported ファイルの全内容が importer に流入することを assert している [guard: `packages/core/src/fs/import-merge-tables.test.ts`]
- [ ] memo / cache を導入する場合、再到達時に空でなく完全な resolved KrsFile を返すことを直接 assert している
- [ ] `@import` で参照されたスタイルシートも cascade に追加されることを確認している [guard: `packages/core/src/fs/import-merge-tables.test.ts`]

## 既知の対処パターン

- ファイル単位の `resolvedCache: Map<string, KrsFile>` を導入し、importer に依存しない「完全展開済みスナップショット」を保持する
- merge 側を idempotent にする（既存 system は id ごとの find-or-create で union、重複完全一致 edge は dedup）
- named import は cache から fetch した後で「指定 id のみ」を抽出するフィルタを適用する（cache 共有 + ビュー切り出し）

## 関連テスト

- `packages/core/src/fs/import-resolver.test.ts` — `multi-file import semantics (#1381)` の S2 / S4：named import が先に同じファイルへ到達した後でも whole-file import が top-level と入れ子の全ノードを merged に流すこと（`S2: whole-file import preserves all top-level + nested nodes after a named import preceded it`。再到達時に memo が空の KrsFile を返した #1381 の失敗モード）、`deploy` / `organization` も merge されること（`` S4: same-id `deploy` and `organization` blocks merge across files ``）、`examples/ja/multi-file-system` の実ファイルで system の children・database・deploy・organization がすべて揃うこと（`S2 + S4: end-to-end on the examples/ja/multi-file-system fixture`）を固定する
- `packages/core/src/fs/import-resolver.test.ts` — `style imports` › `resolves @import for style files`：`@import` で参照したスタイルシートが `styleSheets` に入ることを固定する（チェックリスト項目 4）
- `packages/core/src/fs/import-resolver.test.ts` — `style imports carried through the import graph (#3513, #3714)`：import した `.krs` が持つ `@import` も cascade に入ること、そのパスが宣言したファイルを基準に解決されることを whole-file / named / directory import で固定する（チェックリスト項目 4）

- `packages/core/src/fs/import-merge-tables.test.ts` — `every top-level KrsFile array reaches the importer`：`KrsFile` の配列のキーごとに 1 件ずつ宣言を持つ表 `TOP_LEVEL` を `satisfies Record<ArrayKeys<KrsFile>, …>` で型付けし、`createEmptyKrsFile()` のキーとも突き合わせる。`KrsFile` に配列を足すと、表に行を足すまで型検査が落ちる。各行を、ファイル全体を運ぶ形（whole-file / directory）1 回と、どの形も whole-file と組にした 2 回の到達（同じファイルの中で両方の順、2 経路の diamond）で import し、importer の配列が imported ファイル単体の配列とちょうど一致することを assert する（チェックリスト 1・2 項目目のガード。新しい top-level の配列に加え、import の形も `FORMS`（`satisfies Record<ImportForm, …>`）から作るので、形を足すと行を足すまで型検査が落ちる）。diamond と named が先の行では 2 回目の到達が既存のキャッシュ（`resolvedCache`）から返るので、それが空や一部を返すと落ちる。3 項目目には印を付けない。新しい箇所に当たるのは新しく入れるキャッシュで、テストの形の一覧が再到達させない経路（同じディレクトリの 2 回の import など）に置かれたキャッシュは捕まらない。
- 同じテストの `a sheet the imported file @imports is in the cascade, once`：どの import の形についても、1 回の到達と 2 回の到達で、imported ファイルの `@import` したシートが `styleSheets` にちょうど 1 枚入ることを assert する。形の一覧は resolver が switch する `ImportForm` から作るので、チェックリスト 4 項目目の「新しい import の形」もここに加わる（#3942）。4 項目目の印はこのテストを指す。限界: directory import の行は `.krs` が 1 つだけのディレクトリを使うので、複数のファイルを取り込むときだけ通る merge 経路を別に作ると、そこで落ちたシートは捕まらない。named import の行も id 1 つの形だけなので、パス形（`S.A`）だけが通る merge 経路を別に作ったときも同じ

## 派生元 spec

- `docs/spec/syntax.md` §「Multi-file import semantics」 S2
- `docs/spec/syntax.md` §「@import scope」
