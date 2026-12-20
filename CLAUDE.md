# karasu — CLAUDE.md

**karasu**（鴉）はテキストベースのアーキテクチャモデリングツールです。
C4 Modelに触発されつつも独自の語彙を持ち、論理構造と物理構造を分離して表現します。

> **作業開始時は必ず `docs/process.md` を読んでから着手すること。** 詳細手順は `docs/process.md` と `/hane:start-dev` スキル（`kompiro/hane` plugin）。
> パッケージ構成・技術スタックは `docs/README.md` にある。

## ドキュメント

| ドキュメント                                       | 場所                            |
| -------------------------------------------------- | ------------------------------- |
| .krs 構文リファレンス                               | `docs/spec/syntax.md`           |
| .krs.style 構文リファレンス                         | `docs/spec/style.md`            |
| タグ・アノテーション一覧                            | `docs/spec/tags-annotations.md` |
| Deep permalink アンカー contract                    | `docs/spec/permalink.md`        |
| 診断と規則のリファレンス（規則 ↔ 診断コードの対応）  | `docs/spec/diagnostics.md`      |
| i18n ポリシー（ユーザー向け文字列）                  | `docs/spec/i18n.md`             |
| コアコンセプト（論理/物理分離など）                 | `docs/concepts.md`              |
| ガイド（境界設計・オンボーディング・記法クックブック）— how-to       | `docs/guide/` |
| 設計判断の経緯（ADR）— 有効な決定一覧               | `docs/adr/effective.md` (auto-generated; see also `docs/adr/graph.md`) |
| 設計判断の経緯（ADR）— 全履歴                        | `docs/adr/`                     |
| 詳細技術設計 — どう作るか（制約・代替案・実装方針）。ADR 昇格を基本とする transient | `docs/design/`                  |
| 製品要件・方針（PRD）: 何を/なぜ。展開した Epic はその sub-issue（ADR-3571） | GitHub Issues（`prd` ラベル）     |
| 受け入れテスト基準                                  | `docs/acceptance/`              |
| テスト観点ライブラリ（過去 bug から抽出した再発防止観点） | `docs/test-perspectives/`       |
| 開発プロセス（ドキュメントライフサイクル・PR フロー） | `docs/process.md`               |
| 開発プロセスのトピック（作業を始めたときに読む。どれをいつ読むかは `docs/process.md`「規約の所在」） | `docs/process/` |
| リリース・依存更新の運用（リリース時・Dependabot 処理時に読む） | `docs/release.md`               |
| ロードマップ（全体方針 — 現在と次の一手のみ、完了内容は pruning）— living | `docs/roadmap.md`               |
| サンプル `.krs` ファイル（チュートリアル・AT用）     | `examples/`                     |

## 必ず守る制約

### ブランチ・worktree

- `main` への直接コミット・push は禁止。必ずブランチ + PR 経由でマージする
- worktree の作成先は必ず `.claude/worktrees/<branch-name>` とする（例: `git worktree add .claude/worktrees/feat/my-feature feat/my-feature`）
- ブランチ命名規則: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `spike/` + kebab-case。`spike/` の名前と寿命は `docs/process/spike.md`

### 言語

- Issue（タイトル・本文・コメント）、PR（タイトル・description）、commit メッセージの subject は英語で書く

### テスト観点ライブラリ（TPL）

Design Doc を書くとき・新機能を実装するとき・bug を直すときは、`docs/test-perspectives/README.md`「参照タイミング」に従って該当する TPL を確かめ、見つけた TPL の ID を Design Doc か PR description に書く。
