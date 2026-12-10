---
id: ADR-4005
title: Dependabot トリアージ 2026-12-07：14 件すべてを bot PR のまま採用し、rebase で動いた 8 版は分析し直してマージする
status: accepted
date: 2026-12-10
topic: build
related_to:
  - ADR-3965
  - ADR-3915
  - ADR-2671
  - ADR-2474
  - ADR-784
scope:
  packages: [app, docs-site, vscode-e2e]
  concerns: [ci, dependencies, security]
---

# ADR-4005: Dependabot トリアージ 2026-12-07：14 件すべてを bot PR のまま採用し、rebase で動いた 8 版は分析し直してマージする

- **日付**: 2026-12-10
- **ステータス**: 決定済み
- **関連**:
  - Design Doc PR: [#4005](https://github.com/kompiro/karasu/pull/4005)（本 ADR に昇格し削除）
  - 対象 Dependabot PR: [#3989](https://github.com/kompiro/karasu/pull/3989) 〜 [#4002](https://github.com/kompiro/karasu/pull/4002)（14 件）
  - 前回トリアージ: [ADR-3965](./3965-dependabot-triage-2026-11-30.md)（マージの条件と、rebase で版が動いたときの扱いを本 ADR でも使った）、[ADR-3915](./3915-dependabot-triage-2026-11-23.md)
  - SDK の assumptions: [ADR-2671](./2671-dependabot-triage-2026-08-31.md)（`^1.`）
  - 判定語彙: [ADR-2474](./2474-dependabot-replacement-pr-vocabulary.md)
  - cooldown 7 日: [ADR-784](./784-update-dependencies-20260421.md)
  - 途中で見つけた workflow の不具合: [#4006](https://github.com/kompiro/karasu/issues/4006)

## 決定

**14 件をすべて採用し、bot PR のままマージした。** 差し替え PR は作らず、どれにも `@dependabot ignore` は設定していない。

マージの途中で Dependabot の rebase が 8 版を分析の外から持ち込んだ（うち 1 つは新しいパッケージ名 `globster`）。トリアージと同じ
手順で分析し直し、どれも low だった。ADR-3965 で決めた扱いどおり、low の版はそのまま続け、新しいパッケージ名が出た #3997 では
止めて kompiro に確認し、kompiro がマージを選んだ（下記「結果」）。

| PR    | 依存                          | from → to           | 種別  | 対象              | リスク | 判断 | 反映                                                          |
| ----- | ----------------------------- | ------------------- | ----- | ----------------- | ------ | ---- | ------------------------------------------------------------- |
| #4001 | `lucide-react`                | 1.80.0 → 1.84.0     | minor | app（runtime）    | low    | 採用 | そのままマージ                                                |
| #3998 | `marked`                      | 18.2.1 → 18.4.0     | minor | app（runtime）    | low    | 採用 | rebase 後にマージ                                             |
| #3994 | `@anthropic-ai/sdk`           | 1.14.0 → **1.16.0** | minor | app（runtime）    | low    | 採用 | rebase 後にマージ（1.15.0 から繰り上がり）                    |
| #3989 | `@types/react`（react group） | 19.3.0 → 19.3.3     | patch | app（dev）        | low    | 採用 | rebase 後にマージ                                             |
| #3993 | `@types/node`                 | 26.6.6 → 26.6.11    | patch | 9 package（dev）  | low    | 採用 | rebase 後にマージ                                             |
| #3990 | vitest group                  | 5.1.1 → 5.1.2       | patch | 全 package（dev） | low    | 採用 | rebase 後にマージ                                             |
| #4000 | `lefthook`                    | 2.2.2 → 2.2.4       | patch | root（dev）       | low    | 採用 | rebase 後にマージ                                             |
| #3995 | `oxfmt`                       | 0.80.0 → 0.81.0     | minor | root（dev）       | low    | 採用 | rebase 後にマージ                                             |
| #4002 | `oxlint`                      | 1.95.0 → 1.96.0     | minor | root（dev）       | low    | 採用 | rebase 後にマージ                                             |
| #3991 | `@changesets/cli`             | 3.0.3 → 3.1.0       | minor | root（dev）       | low    | 採用 | rebase 後にマージ（`sisteransi` が繰り上がり）                |
| #3997 | `knip`                        | 6.48.0 → **6.50.0** | minor | root（dev）       | low    | 採用 | rebase 後にマージ（6.49.0 から繰り上がり、`globster` が新規） |
| #3996 | `vite`                        | 8.3.8 → **8.4.1**   | minor | app（dev）        | low    | 採用 | rebase 後にマージ（8.4.0 から繰り上がり）                     |
| #3999 | `@astrojs/starlight`          | 0.43.1 → 0.43.2     | patch | docs-site（dev）  | low    | 採用 | rebase 後にマージ（docs-site の推移依存 2 版が繰り上がり）    |
| #3992 | `vscode-extension-tester`     | 8.29.0 → 8.30.0     | minor | vscode-e2e（dev） | low    | 採用 | rebase 後にマージ（`tar` が繰り上がり）                       |

表はマージした順に並べた。#3994・#3997・#3996 の to はトリアージ時点でそれぞれ 1.15.0・6.49.0・8.4.0 で、太字がマージした版。

## 背景

2026-12-07（月）に週次の Dependabot PR が 14 件起票された（すべて npm）。security update の起票は無い。

14 件とも CI（required check を含む）は green だった。#3990 だけ mergeStateStatus が `UNSTABLE` だったが、原因は重複した
`Review tier` の run 2 本の CANCELLED で、同じ check の成功した run がある。起票時の base は `d7faacecb` で、トリアージの時点の
`origin/main` より古かったが、その間に main の `pnpm-lock.yaml`・`pnpm-workspace.yaml`・`package.json` は動いていないので、
最初の 1 本は rebase なしで入る。2 本目以降は前の PR が lock を動かすので rebase が要る。

open な security alert は #132 の 1 件（`minimatch`、GHSA-3924-r96c-gp9w、low、`>= 11.0.6, <= 11.0.9`、12-07 起票）。
lock の `minimatch` 11.0.9 は `vscode-languageclient`・`@vscode/vsce`・`mocha` などが使っていて、今回の 14 件では動かない
（#3992 が足す 11.0.10 は `glob` 14.0.7 の下だけ）。本トリアージの対象外とした（下記「対象外の観測」）。

### リスク分析の方法

bump 種別を問わず、14 件すべてを同じ手順で見た。

1. **lock の依存エッジ**: PR の merge-base と head の `pnpm-lock.yaml` から、peer suffix を落とした
   `<owner> <dep> <version>` の集合を作って比べた（`/hane:security-alert` の snippet）。bot が書いた版の外で動いた
   推移依存と、新しく入るパッケージ名をここで拾った
2. **registry のメタデータ**: 新しく入る版のすべて（platform binding を含め 146 版）について、公開日時、`_npmUser`、
   provenance の有無、lifecycle script（`preinstall`・`install`・`postinstall`・`prepare`）、`repository`、`dependencies` の
   増減を、前の版と比べた
3. **provenance の出どころ**: provenance を持つ版はすべて、SLSA の predicate からビルド元のリポジトリ・workflow・ref を
   読み、upstream として想定するリポジトリと一致することを確かめた
4. **tarball の差分**: 直接の bump と主な推移依存の 31 組について `npm diff` を取り、追加行に `child_process`・`eval`・
   `new Function`・ネットワーク API・`base64`・`.npmrc` などが出るかを数え、出たものは文脈を読んだ
5. **リリースノート**: PR 本文の release notes と CHANGELOG を読み、karasu の使い方に当たる変更を探した
6. **公開からの経過**: すべての版がトリアージの時点（12-08）で公開から 7 日を過ぎている（最も新しいのは 11-30 公開の版で 8.2 日）

## 理由（PR ごとの分析）

差し替え PR が要るものは無かった。前回の `knip`・`oxlint` は新しい版が karasu のコードに新しい指摘を出したので差し替え PR に
したが、今回は #3997・#4002 とも lint / knip の job が green のまま通った。

### #3989 `@types/react` 19.3.0 → 19.3.3

DefinitelyTyped の `types` が publish（前の版と同じ）。型定義 4 ファイルの修正だけ。lock では `csstype` 3.2.3 → 3.2.4 が
一緒に動く。publisher は前の版と同じ `faddee`、`prepublish` script は前の版からあるもので、install 時には走らない。

### #3990 vitest group: `vitest` / `@vitest/coverage-v8` 5.1.1 → 5.1.2

trusted publishing（provenance は `vitest-dev/vitest` の `publish.yml`）は前の版と同じ。bug fix だけの patch。lock では
`@vitest/mocker`・`@vitest/spy` 5.1.2、`@vitest/istanbul-lib-coverage`・`@vitest/istanbul-lib-report` 2.1.1
（`vitest-dev/istanbuljs`）、`ast-v8-to-istanbul` 1.0.8（`AriPerkkio/ast-v8-to-istanbul`）が動く。どれも trusted publishing で、
lifecycle script と依存の増減は無い。

### #3991 `@changesets/cli` 3.0.3 → 3.1.0

14 個の `@changesets/*` が一緒に動く。13 個は `changesets/changesets` の `publish.yml` から 11-27 に trusted publishing で出た版で、
`@changesets/format` 0.1.3 だけは別リポジトリ `changesets/format` の `publish.yml` から 10-23 に出た版（これも trusted
publishing）。追加は Biome での整形、changeset の frontmatter を changelog 関数に渡す機能、`stagedPublishing`（npm の staged
publish を使う）の 3 つ。`stagedPublishing` は `.changeset/config.json` で有効にしたときだけ `npm stage publish` /
`pnpm stage publish` を実行する。karasu の config には無いので、挙動は変わらない。

推移依存では `cac` 7.1.1（`cacjs/cac`、tag `v7.1.1`）、`human-id` 4.2.2（前の版と同じ publisher）、`package-manager-detector`
1.10.0 が動き、`@clack/core` 1.5.0・`@clack/prompts` 1.8.0・`sisteransi` 1.0.5・`tinyexec` 1.3.1 が lock から消える
（`@clack/prompts` 1.9.0 と `tinyexec` 1.4.0 は既に lock にある）。`@changesets/write` は依存に `yaml` を足すが、同じ
2.9.1 が既に lock にある。

**`package-manager-detector` のリポジトリ移管**: 1.10.0 で `repository` が `antfu-collective/package-manager-detector` から
`made-in-common/package-manager-detector` に変わった。`made-in-common` は 11-20 に作られた org。次の点から正規の移管と
判断した。

- 移管のコミット（`abc269ce0`「chore: move to made-in-common」、11-24）と 1.10.0 のリリースのコミットは antfu 本人によるもの
- npm の maintainers は 1.8.0 から 1.10.0 まで antfu・benmccann・userquin で変わらない
- 1.10.0 の provenance は移管後のリポジトリの `release.yml`、tag `v1.10.0`
- 追加されたコード（`dist/config.mjs`）は `npm config get save-exact` などを `execFile` で読む設定リーダーで、
  `resolveCommand` の新機能から呼ばれる

### #3992 `vscode-extension-tester` 8.29.0 → 8.30.0

trusted publishing（`redhat-developer/vscode-extension-tester` の `auto-release.yml`）は前の版と同じ。破壊的変更が 3 件ある。

- workbench の起動と終了を Mocha の global setup / teardown に移した
- 失敗した hook の error を、スクリーンショットを撮る間も保持する
- Windows で `TextEditor.getFilePath` がドライブレターを大文字で返す

#3992 では `VS Code WebView (ExTester)` と `VS Code extension host` の両方の job が走って green。karasu の WebView E2E は
この変更の影響を受けていない。追加行の `child_process` / `execSync` はテスト内の stub（`CodeUtil.open` のテストで
`execSync` を差し替える）と、runner を `execFile` で起動する既存の処理の書き換え。

推移依存では `@redhat-developer/locators`・`page-objects` 1.27.0、`glob` 14.0.7、`minimatch` 11.0.10、`brace-expansion`
5.1.2、`path-scurry` 3.0.3、`lru-cache` 11.5.4、`ws` 8.23.1、`@types/node` 26.6.11 が入る。

- `glob` 14.0.7 とその下の `minimatch` 11.0.10・`path-scurry` 3.0.3・`brace-expansion` 5.1.2 は
  `vscode-extension-tester` の下だけ。他の利用者は `glob` 14.0.6・`minimatch` 11.0.9 のまま
- `lru-cache` と `path-scurry` は publisher が isaacs 個人から trusted publishing（`isaacs/node-lru-cache`・
  `isaacs/path-scurry` の `release.yml`、tag 付き）に変わった。配布主体の変化ではなく、provenance が付くようになった
- `brace-expansion` 5.1.2 は前の版と同じ juliangruber が publish（provenance なし）。`prepare: tshy` は lock にある 5.1.0 から
  変わらず、`prepare` は registry からの install では走らない
- `ws` 8.23.1 は前の版と同じ lpinca が publish。override の floor `ws: ^8.23.0` の内側
- override の floor（`glob@10`・`glob@13` → `^14.0.6`、`minimatch@9`・`minimatch@10` → `^11.0.8`、`brace-expansion@5` →
  `^5.0.12`）はどれも新しい版で満たされる

rebase で `tar` が 8.1.0 に繰り上がった（「結果」）。

### #3993 `@types/node` 26.6.6 → 26.6.11

DefinitelyTyped の `types` が publish。9 個の `package.json` の宣言を上げる。型定義の修正だけ。lock では 26.6.6 が消え、
26.6.11 が入る。トリアージの時点では docs-site の `sitemap`・`@types/sax` が使う 26.6.10 が残る見込みだったが、#3999 の rebase で
これも 26.6.11 になり、26.6.10 は lock から消えた。

### #3994 `@anthropic-ai/sdk` 1.14.0 → 1.15.0（マージしたのは 1.16.0）

trusted publishing（`anthropics/anthropic-sdk-typescript` の `publish-npm.yml`）は前の版と同じ。Admin API のエラーコードの
追加と、引退した Claude Sonnet 4.5 系のモデル ID の削除。karasu のコードはそのモデル ID を参照していない
（`packages/*/src` を grep して 0 件）。ADR-2671 の assumptions（`^1.`）は成り立つ。lock では `json-schema-to-ts` の下の
`@babel/runtime` が 7.29.15 → 7.29.16（`babel/babel` の `7.x` ブランチの `release.yml`）に動く。

rebase で 1.16.0 に繰り上がった（「結果」）。

### #3995 `oxfmt` 0.80.0 → 0.81.0

trusted publishing（`oxc-project/oxc` の `release_apps.yml`）は前の版と同じ。19 個の platform binding も同じ。破壊的変更が
3 件ある（Angular のテンプレートの整形器の置き換え、TOML の整形器の作り直し、拡張子の無い README を markdown として
整形しない）。karasu には Angular のファイルも拡張子の無い README も無い。TOML は `packages/docs-site/wrangler.toml` と
`packages/nest/wrangler.toml` が `format:check` の対象に入るが、#3995 の `Check` job（`pnpm run format:check`）は green で、
整形結果は変わらない。差分の大半は bundle と binding の再ビルドによるもの。

### #3996 `vite` 8.3.8 → 8.4.0（マージしたのは 8.4.1）

trusted publishing（`vitejs/vite` の `publish.yml`）は前の版と同じ。追加の中で karasu の設定に関わりうるのは
`server.fs.strict: 'extended'`（新しい選択値。app の `vite.config.ts` は `strict: false` のまま）と、
`css.devSourcemap` から `dev.sourcemap.css` への移行・`--configLoader=runner` の非推奨（どちらも karasu は使っていない）。

推移依存では `rolldown` 1.3.4 と 16 個の binding、`@oxc-project/types` 0.160.0、`postcss` 8.5.34、`source-map-js` 1.3.0、
新しいパッケージ `napi-windows-process-start-time` 0.1.0 が入る。

- **`napi-windows-process-start-time`**（11-13 に初版）: vite 8.4.0 の optionalDependencies で、`os: ["win32"]`。
  Linux / macOS には入らない。provenance は `sapphi-red/napi-windows-process-start-time`（Vite のコアメンバー）の
  `release.yml`、tag `v0.1.0`。lifecycle script は無い。「同じプロジェクトで動いている別プロセスを表示する」機能が使う
- `source-map-js` 1.3.0 は前の版と同じ 7rulnik が publish（provenance なし）。override の floor `^1.2.2` の内側
- `postcss` 8.5.34 は override の floor `^8.5.18` の内側
- vite 8.4.0 の bundle で `node:child_process` の import が新しく見えるのは chunk の名前が変わったためで、同じ import が
  旧 chunk 側で削除行に出ている
- 新しい vite に解決されるのは app の `vite`・`vitest` と、app の vite plugin（`@vitejs/plugin-react`・`@tailwindcss/vite`）の
  peer だけで、docs-site の `astro` と、app 以外の package の `vitest` は引き続き vite 8.3.8 に解決される（override
  `vite@8: ^8.3.3` の内側）。CI が新しい vite を通すのは app のビルドとテストになる

rebase で 8.4.1 に繰り上がった（「結果」）。

### #3997 `knip` 6.48.0 → 6.49.0（マージしたのは 6.50.0）

publisher は前の版と同じ webpro（provenance なし）。plugin の追加（git-hooks、oxc-node）と誤検出の修正。#3997 の knip の
job は green で、karasu に新しい指摘は出ない。

推移依存では `oxc-parser` 0.160.0 と 19 個の binding、`formatly` 0.12.3、`package-manager-detector` 1.10.0（#3991 と同じ版）、
`@oxc-project/types` 0.160.0（`oxc-parser` の下。#3996 と同じ版）が動き、新しいパッケージ名として `parse-standard-args` 0.3.0 と
`@standard-schema/spec` 1.1.0 が入る。

- `formatly` 0.12.3（`JoshuaKGoldberg/formatly`、trusted publishing）は依存に `zod`・`tinyexec`・`parse-standard-args` を
  足す。`zod` 4.6.7 と `tinyexec` 1.4.0 は既に lock にある。formatter を起動する処理が `node:child_process` の `spawn` を
  直接使うようになった（formatly の役割どおり）
- `parse-standard-args` 0.3.0（10-06 に初版）は formatly と同じ作者 JoshuaKGoldberg のリポジトリの `release.yaml` から
  trusted publishing。`prepare: husky` は registry からの install では走らない
- `@standard-schema/spec` 1.1.0 は 2025-12 の公開で、`standard-schema/standard-schema` から trusted publishing

rebase で 6.50.0 に繰り上がり、新しいパッケージ名 `globster` が入った（「結果」）。

### #3998 `marked` 18.2.1 → 18.4.0

trusted publishing（`markedjs/marked`）は前の版と同じ。18.3.0・18.4.0 とも CommonMark / GFM への適合の修正が中心で、
18.3.0 は隣接する inline link と GFM の autolink の 2 か所で二次時間の走査を直している。app は `marked` の出力を
`NodeDetailPanel`・`EdgeDetailPanel`・`ChatPane` のどれでも `DOMPurify.sanitize` に通してから描画しており、この
構成は変わらない。

### #3999 `@astrojs/starlight` 0.43.1 → 0.43.2

trusted publishing（`withastro/starlight` の `release.yml`）は前の版と同じ。変更は Tajik 語の追加だけ。

lock の解決し直しで、docs-site の推移依存が 13 版動く: `@astrojs/sitemap` 3.7.6、`@ctrl/tinycolor` 4.3.2、
`hast-util-select` 6.0.5、`hast-util-to-html` 9.0.7、`hast-util-to-text` 4.0.5、`i18next` 27.2.10、`mdast-util-directive`
3.2.1、`mdast-util-to-markdown` 2.2.5、`postcss` 8.5.34、`source-map-js` 1.3.0、`stringify-entities` 4.0.5、`@types/estree`
1.0.11、`@types/node` 26.6.11。

- publisher はどれも前の版と同じ（wooorm、adrai、trusted publishing のものは同じリポジトリ）。公開はすべて 11-29 以前
- `hast-util-to-html` 9.0.7・`stringify-entities` 4.0.5・`@types/estree` 1.0.11 は既に lock にある版への乗り換え
- CI は docs-site をビルドしない（bot PR では docs の preview も skip される）。トリアージの時点の #3999 の head で
  `pnpm install --frozen-lockfile` から docs-site の `astro build` までを手元で実行し、81 ページを出力して成功した。
  WARN は前回のトリアージと同じ 2 件（`i18n` collection が空、404 の entry が無い）

rebase で `@astrojs/sitemap` が 3.7.7 に、`@astrojs/internal-helpers` が 0.13.3 に繰り上がった（「結果」）。

### #4000 `lefthook` 2.2.2 → 2.2.4

publisher が mrexox 個人から trusted publishing（`evilmartians/lefthook` の `release.yml`、tag `v2.2.4`）に変わった。2.2.3 の
「packaging: publish npm packages in different actions」によるもので、11 個の platform binary も同じ provenance を持つ。
`postinstall`（`node postinstall.js`）は前の版からあり、`postinstall.js` 自体に差分は無い（差分は `package.json` の版、
`schema.json`、README だけ）。

### #4001 `lucide-react` 1.80.0 → 1.84.0

trusted publishing（`lucide-icons/lucide` の `ci.yml`）は前の版と同じ。icon の追加と 1 件の icon の描き直し
（`party-popper`）。削除は `@lucide/lab` 側だけで、`lucide-react` の export は減らない。パターン検査の出現数が多いのは
icon ごとの source map の base64。

### #4002 `oxlint` 1.95.0 → 1.96.0

trusted publishing（`oxc-project/oxc`）と binding は前の版と同じ。新しい rule（jest / vitest の padding 系、jsdoc の
`require-template-description`）は既定で無効。修正は suggestion と autofix の安全化が中心。#4002 の lint の job は green。

## 結果

lock を動かす PR が 14 本あるので、ADR-3965 と同じ条件で 1 本ずつマージした。

- **マージの条件**: PR の merge-base と、その時点の `origin/main`（毎回 `git fetch` した後）とで、`pnpm-lock.yaml`・
  `pnpm-workspace.yaml`・ルートと `packages/*` の `package.json` が同一であること。違えば `@dependabot rebase` を頼み、
  新しい head の CI を待った
- **版の照合**: 新しい head が main の lock に無い版を足すとき、それがトリアージで分析した版であること。外側の版が
  あればマージを止めて分析し直した
- head は `--match-head-commit` で固定し、マージの直前にもう一度 fetch して条件を確かめ直した。required check が green で、
  pending の check が無く、mergeStateStatus が `CLEAN` であることも前提にした。例外は #3997 の 1 本で、重複した run の
  CANCELLED で `UNSTABLE` のままだったので、kompiro の判断の後にスクリプトの外で同じ照合をしてマージした（下記）
- **事後の照合**: マージのたびに、マージでできた main の commit の `pnpm-lock.yaml` が PR の head の lock と同一であることを
  確かめた。14 本すべてで同一だった

条件の確認、rebase の依頼、CI の待ち、マージ、事後の照合はスクリプトで 1 本ずつ回し、条件を 1 つでも外れたら止めた。順序は
Design Doc で決めたとおり、同じ推移依存を共有する PR を続けて入れた: #4001・#3998・#3994・#3989 → #3993 →
#3990・#4000・#3995・#4002 → #3991 → #3997 → #3996 → #3999 → #3992。#4001 は rebase なしで入り、残りの 13 本は前の PR が
lock を動かしたので rebase した。12-09 の 13:05 UTC から 12-10 の 14:43 UTC までかかった。#3997 で止めて kompiro の確認を
待ったので、#3991 のマージ（12-09 17:21）から #3997 のマージ（12-10 13:20）まで間が空いた。

14 本を入れた後の main（`1d315c9b0`）で `pnpm install --frozen-lockfile` が通った。rebase で docs-site の推移依存が動いたので、
同じ main で docs-site のビルドもやり直し、81 ページを出力して成功した（WARN はトリアージ時と同じ 2 件）。

Design Doc の PR #4005 は、マージの途中の 12-09 15:34 UTC に kompiro がマージした。そのため本 ADR への昇格は、main から
切った別のブランチの PR で行った。

### rebase で動いた 8 版

Dependabot の rebase は、その時点の registry で版を解決し直す。12-01 から 12-02 に公開された版が 7 日の cooldown を抜け、
6 本で分析した版の外側の版が入った。どれもトリアージと同じ手順（publisher / provenance、lifecycle script、dependencies、
maintainer、tarball の差分、パターンの出現数、advisory）で分析し直し、low だった。

| PR    | 版                                                 | 経路                                                                           | 公開  | 分析の結論                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----- | -------------------------------------------------- | ------------------------------------------------------------------------------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #3994 | `@anthropic-ai/sdk` 1.15.0 → 1.16.0（直接の bump） | app                                                                            | 12-01 | trusted publishing（`publish-npm.yml`）は同じ。`package.json` の差分は版だけで、依存は増減なし。変更は Managed Agents の Amazon Bedrock 対応、`storage_not_ready` のエラーコード、tool runner の `maxConcurrentCalls`、`bash` tool の timeout と停止の扱い。app の Chat が使う messages の差分は型とコメントだけ。追加行に `child_process`・`eval`・新しい通信先は無い                                                        |
| #3991 | `sisteransi` 2.0.0 → 2.0.1                         | `@clack/core` 1.6.0・`@clack/prompts` 1.9.0 の下（`@changesets/cli`・`astro`） | 12-01 | trusted publishing（`terkelg/sisteransi` の `release.yml`）と唯一の maintainer terkelg は同じ。依存なし、script は `prepublishOnly` だけで変わらない。差分は `cursor.to` が `y === undefined` で分岐するようになったことと、`up`・`down`・`forward`・`backward` が 0 で空文字を返すことの 2 か所                                                                                                                              |
| #3997 | `knip` 6.49.0 → 6.50.0（直接の bump）              | root                                                                           | 12-01 | publisher は同じ webpro（provenance なし、従来どおり）。glob の処理を `tinyglobby` から同じ作者の `globster` に置き換え、plugin の修正を加えた。knip の job は green                                                                                                                                                                                                                                                          |
| #3997 | `globster` 1.0.0（**新しいパッケージ名**）         | `knip` 6.50.0 の下                                                             | 12-01 | 12-01 に初版。knip の monorepo の `packages/globster` にあり、コミットはすべて webpro。maintainer も webpro だけ。依存は `picomatch` だけで、lifecycle script は無い。tarball のコードが使うのは `node:fs`・`node:path`・`picomatch` だけで、通信、プロセスの起動、`eval` は無い                                                                                                                                              |
| #3996 | `vite` 8.4.0 → 8.4.1（直接の bump）                | app                                                                            | 12-02 | trusted publishing（`vitejs/vite` の `publish.yml`）は同じ。依存のレンジは `postcss` `^8.5.34`・`rolldown` `~1.3.4` で、どちらも分析した版。変更は CSS module のサイズを Rolldown に渡す機能、`mergeConfig` の環境ごとの設定の修正、dev での `this.resolve` の `external: false`、bundle した `@polka/compression` の更新など                                                                                                 |
| #3999 | `@astrojs/sitemap` 3.7.6 → 3.7.7                   | `@astrojs/starlight` の下（docs-site）                                         | 12-01 | trusted publishing（`withastro/astro` の `release.yml`）は同じ。依存は増減なし。`chunks` で URL を書き換えたときに元の URL が残る不具合の修正                                                                                                                                                                                                                                                                                 |
| #3999 | `@astrojs/internal-helpers` 0.13.2 → 0.13.3        | `@astrojs/markdown-satteri`・`@astrojs/mdx` の下（docs-site）                  | 12-01 | trusted publishing（`withastro/astro` の `release.yml`）は同じ。依存は増減なし、`prepublish` は前の版からあり publish 時にしか走らない。`image.domains`・`image.remotePatterns` で protocol の無い指定が data URI を通していた問題の修正。`astro` 本体は 0.13.2 のまま                                                                                                                                                        |
| #3992 | `tar` 8.0.4 → 8.1.0                                | `vscode-extension-tester` の下（vscode-e2e）                                   | 12-02 | trusted publishing（`isaacs/node-tar` の `release.yml`）と唯一の maintainer isaacs は同じ。依存なし、`prepare` は前の版からあり git からの install でしか走らない。変更は stat の `bigint` オプションと、アーカイブの解析の堅牢化（GNU sparse header を `TAR_BAD_ARCHIVE` で止める、PAX・ustar の prefix の修正、展開の順序）。12-02〜12-07 の `tar` の advisory の対象はどれも `< 8.0.2` の内側で、8.0.4・8.1.0 は含まれない |

`globster` で止めて kompiro に確認し、kompiro が #3997 のマージを選んだ。ほかの 7 版は low だったので、ADR-3965 の扱いどおり
そのまま続けた。

rebase がらみで次のことも起きた。

- #3994 で最初に頼んだ rebase（12-09 13:24 UTC）に Dependabot が答えず、同じ時刻には `minimatch` の security update の job が走って
  失敗していた。1 時間後に頼み直すと rebase された（ADR-3965 でも 3 回あった）
- #3990 と #3995 の rebase 後の head で、Playwright の job が `playwright install --with-deps` の段階で落ちた。apt が
  `security.ubuntu.com` から `libcups2t64` 2.4.7-1.2ubuntu7.16 を取ろうとして 404 を受けたためで、PR の変更とは関係ない。
  失敗した job を再実行すると通った
- #3997 は、重複した `Render equivalence`・`Review tier` の run が CANCELLED になったため mergeStateStatus が `UNSTABLE` のまま
  だった。同じ check の成功した run があり、required check は green だったので、そのままマージした

## 却下した案

### #3997 を保留する

**却下**（kompiro の判断）。新しいパッケージ名 `globster` は knip の作者が knip の monorepo で作ったもので、分析の結論は low だった。
保留しても次の knip の bump で同じ `globster` が入る。

### rebase で繰り上がった版を、分析した版に戻す差し替え PR で入れる

**却下**。ADR-3915・ADR-3965 と同じ理由。繰り上がった版はどれも cooldown を抜けており、分析し直した結果は low だった。

## 対象外の観測

- **alert #132（`minimatch` 11.0.9、low）は open のまま**。lock の `minimatch` 11.0.9 は `vscode-languageclient` 12.0.0 を通って
  VS Code 拡張の runtime に届く。ほかに `glob` 14.0.6・`@vscode/vsce`・`@vscode/test-cli`・`mocha`・`test-exclude`・
  `@typescript-eslint/typescript-estree` の下にもある。#3992 が足した 11.0.10 は `glob` 14.0.7 の下だけ。override の
  `minimatch@9`・`minimatch@10` → `^11.0.8` は脆弱範囲と交差するが、`vscode-languageclient`（`^11.0.9`）と `glob` 14.0.6
  （`^11.0.5`）は `minimatch` を `^11` で直接求めるので、`@9`・`@10` のキーは効かない。Dependabot の security update の job も
  `security_update_not_possible` で失敗している（推移依存なので bot は直せない）。`minimatch@11` のキーを足すか lock を
  解決し直す必要があり、`/hane:security-alert` で扱う
- マージの途中の 12-10 に、`css-what` の alert が 3 件開いた（#133〜#135、medium、`< 8.1.0`）。lock の `css-what` 7.0.0 は
  `css-select` 6.0.0 と `svgo` 4.1.0 の下にあり、今回の bump では動いていない。これも `/hane:security-alert` で扱う
- `Review request` workflow（`pull_request_target` で動く唯一の workflow）が、12-03 以降すべての PR で job が 0 件のまま
  `startup_failure` で終わっている。最後に成功した run（12-02）と最初の失敗（12-03）の間に `.github/` は変わっていない。ラベルの無い PR に `risk: high` が付かなくなる。
  #4006 に記録した
- `@changesets/cli` 3.1.0 の `stagedPublishing` で、npm の staged publish を changesets の設定 1 行で使えるようになった。
  段階的な npm publish の取り組み（#3240）と関係しうるが、本トリアージでは bump を入れただけで、設定は変えていない
- Dependabot の rebase が版を解決し直すので、今回も 14 本中 6 本で分析の外の版が入った（ADR-3915・ADR-3965 と同じ）。
  今回は #3997 の確認の待ちが夜をまたぎ、その間に `tar` 8.1.0（12-02 20:15 UTC 公開）が cooldown を抜けた
