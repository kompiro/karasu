---
type: feature
---

# AT-1385: same-id `database` / `queue` / `storage` blocks merge across files

- **日付**: 2026-05-14
- **関連 Issue**: [#1385](https://github.com/kompiro/karasu/issues/1385)
- **対象ファイル**:
  - `packages/core/src/types/ast.ts`（`DiagnosticSeverity` に `"info"` 追加 + `infra-redeclared-across-files` 診断追加）
  - `packages/core/src/fs/node-arrival.ts`（`mergeInfraBody` / `landTopLevelInfra`、system-nested children の error → info 格下げ。#3846 で `import-resolver.ts` から移した）
  - `packages/app/src/i18n/{types,en,ja,format-diagnostic}.ts`（新診断の wiring）
  - `packages/lsp/src/server.ts`（LSP `Information` への severity マッピング）
  - `packages/app/src/components/DiagnosticsPanel.tsx` / `packages/app/src/styles/components/preview.css`（info を表示、warning より控えめなスタイル）
  - `docs/spec/syntax.md` / `docs/spec/syntax.ja.md` §「Multi-file import semantics」に **S4.5** 追加
- **Spec**: `docs/spec/syntax.md` §「Multi-file import semantics」 S4.5
- **TPL**: [TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md)
- **ADR**: [ADR-1381](../adr/1381-multi-file-import-semantics.md)（系列）

## 受け入れ条件

- [ ] AT-A: 複数ファイルで同名 `database` を宣言したら、`duplicate-node-in-system` error ではなく `infra-redeclared-across-files` (severity: `info`) が 1 件だけ発火する
  > ✅ Automated — `import-resolver.test.ts` `"S4.5: same-id 'database' declared in multiple files merges with an info diagnostic"`

- [ ] AT-B: DAG 経由（A → infra, index → infra）で同じ infra を 2 経路から到達しても info 診断は発火しない（同一インスタンス dedup）
  > ✅ Automated — `import-resolver.test.ts` `"S4.5: same 'database' declaration reached via DAG re-arrival does not emit an info"`

- [ ] AT-C: ファイル root（top-level）で同名 `database` を 2 ファイルが宣言した場合も union merge + info 診断（system-nested と同じ shape）
  > ✅ Automated — `import-resolver.test.ts` `"S4.5: same-id at file-root (top-level 'database') also merges + info"`

- [ ] AT-D: infra body のリーフが同 `(id, kind)` で衝突（例: `database UserDB { table users { ... } }` を 2 ファイルで宣言、内部の table 本体が異なる）した場合、`infra-leaf-redeclared-silently` (severity: `info`) が 1 件発火し、先勝ちで後ろの宣言は drop される
  > ✅ Automated — `import-resolver.test.ts` `"S4.5: same-id leaf inside an infra body keeps the first and emits infra-leaf-redeclared-silently info"`

- [ ] AT-E: `queue` / `storage` についても同じルールが適用される（観点としては code path 共通 — `mergeInfraBody` が kind-agnostic）
  > 🧑 Manual — `database` を `queue` / `storage` に置換した同等 fixture でメッセージ内容と merge 結果を目視確認

- [ ] AT-F: App / VS Code 拡張で同名 `database` を宣言した複数ファイルを開いて（app の一覧は `info` だけだと閉じて始まるので、見出しを押して開く）、`info` 診断が `warning` より控えめに描画される（color / opacity）
  > 🧑 Manual — App / Editor で目視

- [ ] AT-G: entry が `database D {}` と空でも、import した側の `label` / `description`・タグ・アノテーション・`link` が入る（#4234）
  > ✅ Automated — `packages/core/src/fs/infra-reopen-properties.test.ts` › `an entry that declares it empty takes everything the imported file says`

- [ ] AT-H: 2 段下のファイルと 1 段下のファイルが同じ infra を宣言したら、`import` の行の順によらず 1 段下の `label` が勝ち、タグは両方が残る（#4234）
  > ✅ Automated — `packages/core/src/fs/infra-reopen-properties.test.ts` › `a file one level down beats one two levels down, imports %j`

## 関連

- `info` severity 採用の経緯: [#1388](https://github.com/kompiro/karasu/issues/1388)
- フォローアップ Issue: [#1386](https://github.com/kompiro/karasu/issues/1386) — 既存 `domain-dispersal` warning を info に再分類するか
