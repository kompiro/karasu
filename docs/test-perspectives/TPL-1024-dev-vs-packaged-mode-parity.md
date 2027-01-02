---
id: TPL-1024
title: "dev tree のレイアウトに依存するパス / 設定は packaged / installed モードでも動くことを確認する"
status: active
date: 2026-05-10
applicable_to:
  - "拡張機能 / CLI / バンドルアプリなど、配布物がリポジトリの構造とは別レイアウトでインストールされる成果物"
  - "monorepo の `packages/foo` から `packages/bar` を参照する relative path / sibling 解決"
  - "dev サーバー / debug 起動と production 起動で挙動が分岐する初期化コード"
known_consumers:
  - vscode-extension
  - vscode-lsp
  - karasu-cli-serve
related_to:
  - TPL-976
discovered_from:
  - issue: "#1024"
  - root_cause_file: "packages/vscode/src/packaged-assets.ts:assetCandidates"
  - issue: "#3017"
  - root_cause_file: "packages/cli/src/serve.ts"
  - issue: "#3303"
  - root_cause_file: "packages/e2e/scripts/start-serve.ts"
topic: vscode
scope:
  packages:
    - vscode
    - lsp
    - cli
---

# TPL-1024: dev tree のレイアウトに依存するパス / 設定は packaged / installed モードでも動くことを確認する

## 観点

karasu の VS Code 拡張や CLI のように **配布物としてユーザー環境にインストールされるパッケージ** は、開発時の monorepo レイアウト（`packages/vscode/` の隣に `packages/lsp/` がある、など）と、インストール後のレイアウト（`<extensions-root>/karasu.karasu-vscode-X.Y.Z/` の隣には `lsp/` など存在しない）で **ファイル配置が根本的に違う**。

dev tree の relative path（`asAbsolutePath(path.join("..", "lsp", "out", "server.js"))` のような `..` を含む参照）は dev では通るが packaged では破綻する。型エラーにも実行時例外にもならず、**「特定の機能だけサイレントに動かない」** という形で観測されるのが厄介。

#1024 では LSP server の path が dev 配置を前提にしていたため、`.vsix` 配布された拡張で LSP client が起動できず、Cmd+Click → editor jump（TC-03/TC-04）が無反応になっていた。E2E テスト（WebView ExTester）でようやく検出された。

## 想定される失敗モード

- 開発者の手元（`F5` での Extension Development Host）では完全に動くが、`.vsix` をインストールしたユーザー環境で **特定機能だけ動かない**
- エラーログにも何も出ず、「機能が存在するボタンを押しても何も起きない」形で観測される（LSP の起動失敗 → request の Promise が resolve しない → silent return）
- CI が dev tree でしか動かしていない場合、回帰が 0 件として通る
- 修正後に dev mode が動かなくなる（packaged 用パスを優先したが dev tree でその場所にファイルが無い）逆方向の事故も起きやすい

## チェックリスト

配布物に含まれる拡張機能 / CLI / アプリを実装・修正するとき、以下を確認する:

- [ ] dev tree 前提の relative path（`..` を含む `asAbsolutePath` / `path.resolve` / sibling package 参照）が無いか grep し、見つけたら **dev / packaged 両方の候補パス** を試す解決ロジックに置き換えているか
<!-- absent-path-next-line: illustrative copy target, not a path this repo has -->
- [ ] 別 package のビルド成果物（`packages/lsp/out/`）を参照している場合、packaging ステップで **拡張内 (`packages/vscode/lsp/` 等) にコピー** するスクリプトを持っているか
- [ ] **dev mode と packaged mode の両方で同じテストが走る** 経路があるか（拡張なら ExTester で実 `.vsix` を install して動かすテスト） [judgment]
- [ ] パス解決が失敗したときに **明示的なエラーログ** を出しているか（silent fallback で「動いているように見える」状態を作らない）
- [ ] バージョンアップで配布物の構造を変える PR では、dev / packaged の両方の path 解決が壊れていないことを差分でチェック [judgment]

## 既知の対処パターン

- **候補パス配列 + `find(fs.existsSync)`** で複数の配置パターンに耐える解決ロジック（#1024 の修正パターン）。dev 配置と packaged 配置の両方を候補に並べる
- packaging 直前に `cp packages/lsp/out/* packages/vscode/lsp/` のような **bundling step** を持つ。手動コピーではなく `npm run build` / `vsce package` の前段に組み込む
- E2E に **packaged mode のスモーク** を 1 件入れる（拡張なら `.vsix` を install → 主要機能 1 つを実行）。dev mode テストだけだと dev 配置にしか存在しないファイルへの依存を検出できない
- パス解決が想定外になったとき、**stderr / output channel に経路をログ** して debug 容易性を確保する

## 関連テスト

- `packages/vscode-e2e/tests/webview/at-0038-cmd-click-hint.test.ts` — installed extension で LSP が動くかの E2E
- `packages/vscode/src/extension-root-access.test.ts` — 拡張が自分のフォルダを読む経路（`asAbsolutePath` / `extensionUri` / `extensionPath` / `__dirname` / `import.meta` / `require.resolve` / `cwd`）を、ビルドと同じ esbuild で全ソースを parse して探し、`extension-assets.ts` の外に 1 つでもあれば落ちる（実行時に組み立てたメンバー名と、`cwd` を名指さずに `fs` へ渡す相対パスは見えない）。`extension-assets.ts` は名前を `PACKAGED_ASSETS`（`packages/vscode/src/packaged-assets.ts`）からしか引かないので、拡張が実行時に読むものはすべてこの表に載る
- `packages/vscode/src/packaged-assets.test.ts` — `PACKAGED_ASSETS` の全要素について、候補がどれも無いとき試した全パスを挙げて報告すること、packaged の候補が拡張フォルダの外（`..`）を指さないことを確かめる（それまでは language server だけが報告し、preview の bundle が無いと黙って白い画面になっていた）
- `packages/vscode/scripts/vsix-layout.test.ts` — 実物の `package.json` と `.vscodeignore` で vsce の `listFiles` に `PACKAGED_ASSETS` の全要素が載ることを確かめる。`packages/vscode/scripts/assert-packaged-assets.ts`（`postbuild`）はビルドが全要素を作ったことを確かめる。この 3 本で VS Code 拡張についてはチェックリスト 2 と 4 を新しい箇所でも赤くできるが、`karasu serve` の `findAppDistDir` のような CLI の解決箇所は閉じた集合に入っておらず覆わないため、どちらも印なしのまま関連テストに置く
- `packages/vscode/scripts/` — packaging 関連スクリプト（bundling step がここに入る）
- `packages/cli/pack/serve-from-tarball.test.ts`（`pnpm --filter ./packages/cli run test:pack`）— 実際の `prepack` を通した tarball を展開して `karasu serve` を起動する packaged mode のスモーク。#3017 では `serve` が app の build を monorepo 相対の `../../app/dist` で探し、npm 版で全リクエストが 503 になっていた
- `packages/sandbox-skill/pack/skill-from-zip.test.ts`（`pnpm --filter @karasu-tools/sandbox-skill run test:pack`）— skill の ZIP をリポジトリの外に展開し、ネットワークなしで、手順書のコマンドと渡す HTML を動かす（#4569）
- `packages/cli/src/serve.test.ts` › `findAppDistDir` — packaged（`dist/app/`）と dev（`packages/app/dist`）の候補探索、install 先の無関係な `node_modules/app` を拾わないこと
- `packages/e2e/tests/at-0032-cli-serve-mode.spec.ts` › `TC-02`（`serve` project）— `packages/e2e/scripts/start-serve.ts` が `build:app` で packaged と同じ serve build を `dist/app/` に置いてから起動し、TC-02 は通常 app にしか無い `/api/files` の mode 判定リクエストが出ないことを確かめる。#3303 では monorepo の fallback で通常 app の build を配信しており、冷えたサーバーで 200ms の判定が間に合わず OPFS mode で起動していた
