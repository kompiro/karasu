---
id: TPL-1417
title: "構造化メッセージ（Warning / Diagnostic）の文字列化は単一の renderer に集約する"
status: active
date: 2026-05-19
applicable_to:
  - "WarningKind / DiagnosticCode のような discriminated union を、表示用文字列へ変換する関数を追加・変更するとき"
  - "同じ構造化データを複数の consumer（app / lsp / cli）が別経路で文字列化しているとき"
  - "i18n 対応や locale 追従を、一部の consumer にだけ入れるとき"
related_to:
  - TPL-1207
  - TPL-2536
discovered_from:
  - issue: "#1417"
  - root_cause_adr: "ADR-34"
topic: core-concepts
scope:
  packages:
    - core
    - i18n
    - app
    - lsp
    - cli
---

# TPL-1417: 構造化メッセージ（Warning / Diagnostic）の文字列化は単一の renderer に集約する

## 観点

karasu の `Warning` / `Diagnostic` は `kind` / `code` + `params` の構造化データで、
**表示文字列を持たない**（言語非依存）。これを人間可読な文字列へ変換する処理は
**単一の renderer に集約する**。`WarningKind` / `DiagnosticCode` を `switch` で
文字列化する関数が 2 つ以上存在すると、片方の文言・言語を更新しても他方に伝播せず、
consumer ごとに表示が割れる。

これは TPL-1207（`.krs` テキストを single source of truth にする）の
「表示文字列版」にあたる原則 — **同じ意味の出力は 1 箇所からしか生成しない**。

## 想定される失敗モード

実際に #1417 で起きた事故: i18n ロールアウト（ADR-34）で app は
`renderWarning`（`@karasu-tools/i18n`）に移行した一方、lsp / cli は core の
互換ブリッジ `formatWarning()` を使い続けた。ブリッジは `WarningKind` ごとに
文字列をハードコードしており、一部のブランチが英語・一部が日本語のまま正規化
されず放置された。結果、VS Code の Problems パネルに英語と日本語の警告が混在した。

一般化すると、文字列化経路が複数あると次が起きる:

- 片方の renderer にだけ新しい `kind` / `code` のブランチを足し、もう片方が
  実行時に `undefined` / 例外 / 旧文言を出す
- 片方だけ i18n 化され、もう片方が言語ハードコードのまま取り残される（#1417）
- 文言の修正が片方にだけ入り、consumer によって文言が食い違う

## チェックリスト

新しく構造化メッセージの文字列化を書く / 触るときに確認する:

- [ ] `WarningKind` / `DiagnosticCode` を `switch` で文字列化する関数が、その用途
      （ユーザー向け表示）について 1 つだけか。2 つ目を足そうとしていないか [guard: `scripts/ci/structured-message-renderers.test.ts`]
- [ ] 新しい consumer（app / lsp / cli / その他）は、既存の共有 renderer
      （`@karasu-tools/i18n` の `renderWarning` / `renderDiagnostic`）を呼んでいるか。
      独自の文字列化を再実装していないか
- [ ] `@karasu-tools/i18n` を呼べない場所（core 内部のエラーメッセージ、
      core のテストなど。core は i18n に依存できない）で `kind` / `code` を
      参照したくなったとき、文字列化関数を再実装していないか。`d.code` /
      `d.params` を直接使う（内部エラーなら `code` を出す、テストなら `code` /
      `params` を assert する）こと
- [ ] union に `kind` / `code` を追加したとき、すべての renderer が網羅性チェック
      （`satisfies Record<…>` や `never` 検査など）で更新漏れを検出できるか [guard: `packages/i18n/src/render-warning.test.ts`, `packages/i18n/src/render-diagnostic.test.ts`]

## 既知の対処パターン

- **共有 renderer に集約**: `@karasu-tools/i18n` の `renderWarning(w, t)` /
  `renderDiagnostic(d, t)` が `Warning` / `Diagnostic` の唯一のユーザー向け
  文字列化経路。app は React フック、lsp は `initialize` の locale、cli は
  `LC_ALL` / `LC_MESSAGES` / `LANG` でそれぞれ `t` を束ねて同じ renderer を呼ぶ。
- **網羅性の強制**: 規則の種類ごとの renderer の表を束ねる object に
  `satisfies Record<WarningKind, unknown>`（`DiagnosticCode` も同じ）を付け、`kind` / `code` 追加時にコンパイルエラーで更新漏れを検出する。
- **i18n を呼べない場所では構造化フィールドを直接使う**: core 内部のエラー
  メッセージや core のテストは `@karasu-tools/i18n` を呼べない（i18n が core
  に依存するため）。ここでは文字列化関数を再実装せず、`d.code` をそのまま
  出す / `d.code` ・ `d.params` を assert する。#1417 の stage 4 で core から
  `formatWarning` / `formatDiagnostic` を完全に撤去し、parser テストは
  `formatDiagnostic(d)).toContain(...)` を `code` / `params` の検証に置換した。

## 関連テスト

- `packages/i18n/src/render-warning.test.ts` — `WarningKind` 全件について
  en / ja 両方で空でない・プレースホルダ未解決でないことを検証
- `packages/lsp/src/diagnostics.test.ts` — locale ごとの出力差分（en / ja）
- `packages/cli/src/i18n.test.ts` — `resolveCliLocale` の locale 解決
- `scripts/ci/structured-message-renderers.test.ts` — packages と functions のソースを構文木で読み、`WarningKind` / `DiagnosticCode` の値を 3 つ以上、`case` のラベル・object のキー・`===` / `!==` の片側・tuple の先頭（`["domain-dispersal", "…", …]`、2 要素以上）・enum のキー・2 行以上の object の行からなる配列の行の値（`[{ kind: "…", text: "…" }, …]`）として書いたトップレベルの宣言（`as const`・`satisfies` を付けた値も数える）があると落ちる（kebab と camelCase の両方。JSON はキー（コメントと末尾のカンマがあれば JavaScript の parser で読む）、`.astro` は frontmatter とブラウザが JavaScript として実行する `<script>`（`type` が無いか空か JavaScript のもの。どちらも Astro の compiler で見つける）を構文木で読み、残り（テンプレートと JSON-LD などのデータの `<script>`）と `.html` は引用符の中の値を数え（同じ箇所を 2 度数えない）、読み方を知らない拡張子のファイルや解決できない import があれば落ちる。tsconfig の `paths` の別名は TypeScript が読んだ tsconfig から解決し、相対パスでも別名でも入っている package でもない specifier も落ちる。走査しないが実在するファイル（`../../../README.md?raw` など）は package と同じく外として扱う）。数える単位は宣言で、`const a = …, b = …` の変数は 1 つずつ、関数・class・enum は 1 つずつ、残りのトップレベルの文はファイルごとに 1 つ。通す単位も古さを確かめる単位も同じ宣言で、`packages/i18n/src/diagnostics/` の規則の種類ごとの renderer の表（2 つの renderer 関数が束ねる）と、値を文字列でないものに写す 4 つの宣言（`DIAGNOSTIC_IDS`・`DIAGNOSTIC_SEVERITY`・`diagnosticToWarning`・lsp の `SINGLE_DOCUMENT_CONTEXT`）だけ。どれも理由が要り（空の理由は落ちる）、値を 1 つも写さなくなった renderer の表と、3 値未満しか写さなくなった残りの 4 つは落ちる。同じファイルや同じ文でも、通している宣言の外に書いた写しは数える。値は `DIAGNOSTIC_IDS`（`Record<DiagnosticCode | WarningKind, …>` で型が全件を強制する）から読む。その表が合わせて全値を写していることも確かめるので、数え方が空振りすれば落ちる。core も同じ走査に入るので、core の test でないソースに 3 値以上の写しを書けば落ちる。読まないのは test のファイルと test 支援のファイルで、test 支援は一覧でなく import から決める: `fixtures/` か `testing/` の下にあり、test（と他の test 支援）だけが import し、どの `package.json` にも書かれていないファイル。product のファイルが import し始めた fixture はまた読む。見ないもの: 1〜2 値だけの写し（1 つの renderer を 3 値未満ずつの宣言に分けた形も）、別の綴り（組み立てた文字列、大文字、別の区切り）、`===` 以外の分岐（`startsWith`・正規表現）、1 行ずつ足す表（`rows.push({ kind, text })`）と 1 行だけの配列、通している宣言の中に足した 2 つ目の写し。3 つ目の項目（core の内部のメッセージと core の test で再実装しない）に印が無いのはこのため: core の test は項目のとおり `d.code === "…"` で assert するので、走査には再実装と区別できず、1 値だけの内部メッセージも閾値の下にある
