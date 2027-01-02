# karasu — リポジトリの地図

パッケージ構成と技術スタック。ドキュメントの置き場は `CLAUDE.md` の表、作業の進め方は `docs/process.md` にある。

## リポジトリ構成

```
karasu/
├── CLAUDE.md
├── docs/
├── examples/          ← サンプル .krs ファイル（Getting Started・テーマ別シナリオ）
├── reports/           ← PoC の生成物（gitignore。README のみ追跡 — reports/README.md）
├── packages/
│   ├── core/          ← パーサー・スタイル解決・SVGレンダラー・translate（Pure TS）
│   ├── app/           ← Vite + React のプレビューUI
│   ├── cli/           ← karasu serve / render コマンド
│   ├── lsp/           ← Language Server Protocol 実装
│   ├── nest/          ← karasu-nest サービス（Cloudflare Workers。ローカルで reverse した .krs を預かるギャラリー。Pages app とは別デプロイ）
│   ├── mcp/           ← Web 版 MCP サーバー（Cloudflare Workers。手順書・検証・会話内の図。karasu-mcp.kompiro.dev。Pages app とは別デプロイ）
│   ├── sandbox-skill/ ← サーバーを使わずに、エージェントの sandbox の中でリポジトリを図にする skill の ZIP（CLI とビューアーを同梱）
│   ├── vscode/        ← VS Code 拡張
│   ├── skills/        ← Claude Code skill（karasu-author・reverse-architecture。karasu plugin として公開）
│   ├── i18n/          ← ユーザー向け文字列の i18n（warning メッセージ等）
│   ├── docs-site/     ← ドキュメントサイト（GitHub Pages）
│   ├── e2e/           ← Playwright E2E（app）
│   └── vscode-e2e/    ← ExTester による VS Code 拡張 E2E
├── package.json       ← pnpm workspaces 設定（pnpm-workspace.yaml）
└── tsconfig.json
```

## 技術スタック

| 用途                   | 技術                        |
| ---------------------- | --------------------------- |
| 言語                   | TypeScript                  |
| ビルド（app）          | Vite                        |
| UIフレームワーク       | React                       |
| エディタコンポーネント | Monaco Editor               |
| テスト                 | Vitest                      |
| CLI                    | commander                   |
| 言語サーバー           | LSP（vscode-languageserver） |
