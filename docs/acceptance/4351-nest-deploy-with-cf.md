---
type: tooling
---

# AT: karasu-nest を `cf` でデプロイする（#4351）

- **日付**: 2026-12-26
- **関連 Issue**: [#4351](https://github.com/kompiro/karasu/issues/4351)
- **Related TPLs**: [TPL-2993](../test-perspectives/TPL-2993-third-party-content-runs-outside-session-origin.md)（viewer の template をセッションの origin で単独のページとして配らない。設定の書き方が変わっても配信範囲を保つ）
- **対象ファイル**:
  - `packages/nest/cloudflare.config.ts`（デプロイするサービスの設定）
  - `packages/nest/wrangler.config.ts`（`cf` が bundler として呼ぶ Wrangler の設定）
  - `.github/workflows/nest-deploy.yml`

> 設定の置き場と CLI だけを変え、デプロイされる Worker の挙動は変えない。Pages の 2 つのプロジェクトは `cf` が対応していないので `wrangler-action` のまま残る。

## 受け入れ条件

### AC-1: 移行の前と同じ制約がデプロイの設定に残る

- [x] AT-A: `/assets/*` 以外のパスはすべて Worker に届き、viewer を置いたディレクトリが公開される

  > ✅ Automated — `scripts/ci/nest-viewer-assets.test.ts` › karasu-nest viewer assets › serves only /assets/* statically; everything else reaches the Worker first ／ publishes the directory the viewer is staged into

- [x] AT-B: 入口は barrel ではなく `src/worker.ts` で、CPU の上限が宣言されている

  > ✅ Automated — `scripts/lint/nest-worker-entry.test.ts` › the nest Worker entry › is what cloudflare.config.ts points at ／ declares the CPU limit the pipeline needs

### AC-2: デプロイの workflow が karasu-nest 専用の token を使い、viewer を置いてからデプロイする

- [x] AT-C: `cf deploy` の前に viewer を置き、token はほかのデプロイと共有しない

  > ✅ Automated — `scripts/ci/nest-viewer-assets.test.ts` › karasu-nest viewer assets › stages the viewer before the deploy step ／ `scripts/ci/nest-deploy-token.test.ts` › karasu-nest deploy credentials › deploys karasu-nest with its own token, not the shared one

## 手動確認

N/A — 自動テストですべて覆っている
