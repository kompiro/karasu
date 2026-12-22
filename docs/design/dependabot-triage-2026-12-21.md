# Dependabot トリアージ 2026-12-21：21 件をすべて採用し、4 件を 3 本の差し替え PR で入れ、VS Code の floor を 1.150 に上げる（推奨）

- **日付**: 2026-12-22
- **ステータス**: 検討中
- **関連**:
  - 対象 Dependabot PR: [#4203](https://github.com/kompiro/karasu/pull/4203) 〜 [#4223](https://github.com/kompiro/karasu/pull/4223)（21 件）
  - 前回トリアージ: [ADR-4129](../adr/4129-dependabot-triage-2026-12-14.md)、[ADR-4005](../adr/4005-dependabot-triage-2026-12-07.md)（マージの条件、rebase で版が動いたときの扱い、差し替え PR の前例）
  - chokidar 6 を保留した判断: [ADR-3381](../adr/3381-dependabot-triage-2026-10-26.md)
  - VS Code の floor: [ADR-2562](../adr/2562-dependabot-triage-2026-08-17.md)（`@types/vscode` と `engines.vscode` を同値にして stable に追随）、[ADR-2782](../adr/2782-vscode-floor-capped-by-extester.md)（ExTester の `vscode-max` を上限にする）、追随方針の見直し [#3070](https://github.com/kompiro/karasu/issues/3070)、floor を ExTester と一緒に上げた前例 [#3225](https://github.com/kompiro/karasu/pull/3225)
  - `@types/vscode` を close した前例: [ADR-3915](../adr/3915-dependabot-triage-2026-11-23.md)、[ADR-3870](../adr/3870-dependabot-triage-2026-11-16.md)、[ADR-3751](../adr/3751-dependabot-triage-2026-11-09.md)
  - 判定語彙: [ADR-2474](../adr/2474-dependabot-replacement-pr-vocabulary.md)
  - cooldown 7 日: [ADR-784](../adr/784-update-dependencies-20260421.md)
  - TPL: TPL-1480（2 つの宣言の整合チェックは両側の変更で走る。`@types/vscode` と `engines.vscode`）、TPL-2643（走らずに success を報告する gate。bot PR では docs-site の `astro build` が CI で走らない）

## 背景・課題

2026-12-21（月）に週次の Dependabot PR が 21 件起票された（すべて npm）。security update の起票は無く、open な security alert も
0 件である。

18 件は CI が green で、次の 3 件は required check が落ちている。

| PR                    | 落ちた check              | 原因                                                                                                                                     |
| --------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| #4210 `oxfmt`         | Check（format）           | 0.83.0 が `.astro` を自前で整形するようになり、docs-site の 3 ファイルに整形の差分が出る                                                 |
| #4212 `@types/vscode` | Check・Validate・ExTester | `engines.vscode`（`^1.140.0`）と `@types/vscode`（`^1.150.0`）のずれ。`vscode-version-policy.test.ts` と vsce が止めた。前回までと同じ柵 |
| #4214 `jsdom`         | Check（app のテスト）     | 31.1.0 で `window.matchMedia` が入り、「jsdom には matchMedia が無い」前提のテスト 1 件が `light` を返すようになった                     |

#4210 と #4212 は、bot が作れる diff の形では CI を通せない（main の側で直せるものが無く、rebase しても直らない）。#4214 は、テストの
前提を main の側で直せば rebase で通る（下の #4214 の節と「未解決の問い」2）。

起票時の base は `df0cde55a` で、いまの `origin/main`（`216b0abee`）より古い。その間に main の `pnpm-lock.yaml`・
`pnpm-workspace.yaml`・`package.json` は動いていない。

## リスク分析の方法

bump 種別を問わず、21 件すべてを見た。手順は ADR-4129 と同じ。

1. **lock の依存エッジ**: base と各 head の `pnpm-lock.yaml` から、peer suffix を落とした `<owner> <dep> <version>` の集合を作って比べた
2. **registry のメタデータ**: 新しく入る 142 版（うち platform binding が 78 版）のすべてについて、公開日時、publisher、lifecycle script、
   `repository`、maintainers、依存の増減を、lock にある前の版と比べた
3. **provenance の出どころ**: provenance を持つ 129 版について、ビルド元のリポジトリ・workflow・ref を読んだ
4. **tarball の差分**: platform binding を除く 63 組で `npm diff` を取り、追加行に `child_process`・`eval`・`new Function`・ネットワーク API・
   token の名前・長い base64 などが出るかを数え、出たものは文脈を読んだ。lock に無かった `esrap` は中身をそのまま調べた
5. **advisory**: 142 版すべてを npm の advisory API に問い合わせた。該当は 0 件
6. **karasu での使い方**: リリースノートの変更のうち karasu に当たるものを探し、CI が確かめない挙動は手元で動かした（`chokidar` の監視、
   docs-site のビルド、`oxfmt` の整形結果、`lefthook`、`lucide-react` のアイコン）

全体の結果は次のとおり。

- 公開からの経過は、142 版すべてが起票の時点で 7.2 日以上、いまの時点で 7.9 日以上（最も新しいのは `@types/react` 19.3.4、12-14 16:42 UTC）
- install 系の lifecycle script の追加・変更は無い。`whatwg-url` 17.3.2 の `prepare` が `transform.js` から `transform.mjs` に変わったが、
  `prepare` は registry からの install では走らない
- publisher と maintainers が前の版から変わったものは無い。`repository` が変わったのは `unifont` だけ（下記）。`tapable` 2.3.6 は URL の
  書き方が `git+ssh://` から `git+https://` に変わっただけで、指すリポジトリは同じ
- provenance の無い 13 版（`@types/react`・`@types/node`・`@types/vscode`・`knip`・`strip-json-comments`・`js-yaml`・`got`・`ws`・
  `bcp-47`・`bcp-47-match`・`mdast-util-to-markdown`・`i18next`・`@vscode/test-cli`）は、前の版も provenance が無く、publisher も同じ
- lock に無かったパッケージ名は `esrap` の 1 つだけ（下記）
- `npm diff` で文脈を読んだ箇所は、どれもそのパッケージの機能に沿ったものだった（`oxfmt` の `ldd --version` による musl 判定、
  `vscode-extension-tester` の新しい editor 起動、`playwright-core` のブラウザ起動、`lucide-react` の `wallet` 系アイコンと JSDoc の
  SVG プレビュー、`es-module-lexer` に埋め込んだ wasm など）

## 一覧

| PR    | 依存                          | from → to         | 種別  | 対象                      | CI    | リスク | 推奨                         |
| ----- | ----------------------------- | ----------------- | ----- | ------------------------- | ----- | ------ | ---------------------------- |
| #4203 | `@types/react`（react group） | 19.3.3 → 19.3.4   | patch | app（dev）                | green | low    | 採用                         |
| #4204 | `@playwright/test`            | 1.65.2 → 1.66.0   | minor | root・e2e（dev）          | green | low    | 採用                         |
| #4205 | `@changesets/cli`             | 3.1.0 → 3.2.0     | minor | root（dev）               | green | low    | 採用                         |
| #4206 | `chokidar`                    | 5.0.0 → 6.0.1     | major | cli（runtime）            | green | low    | 採用                         |
| #4207 | `lefthook`                    | 2.3.2 → 2.3.3     | patch | root（dev）               | green | low    | 採用                         |
| #4208 | `knip`                        | 6.55.0 → 6.56.0   | minor | root（dev）               | green | low    | 採用                         |
| #4209 | `vscode-extension-tester`     | 8.31.0 → 8.32.0   | minor | vscode-e2e（dev）         | green | low    | 採用（差し替え PR A に畳む） |
| #4210 | `oxfmt`                       | 0.82.0 → 0.83.0   | minor | root（dev）               | red   | low    | 採用（差し替え PR B）        |
| #4211 | `astro`                       | 7.4.14 → 7.5.1    | minor | docs-site（dev）          | green | low    | 採用                         |
| #4212 | `@types/vscode`               | 1.140.0 → 1.150.0 | minor | vscode・vscode-e2e（dev） | red   | low    | 採用（差し替え PR A に畳む） |
| #4213 | `@testing-library/user-event` | 14.6.14 → 14.6.15 | patch | app（dev）                | green | low    | 採用                         |
| #4214 | `jsdom`                       | 31.0.1 → 31.3.0   | minor | app（dev）                | red   | low    | 採用（差し替え PR C）        |
| #4215 | `lucide-react`                | 1.88.0 → 1.91.0   | minor | app（runtime）            | green | low    | 採用                         |
| #4216 | `vite`                        | 8.4.1 → 8.4.3     | patch | app（dev）                | green | low    | 採用                         |
| #4217 | `oxlint`                      | 1.97.0 → 1.98.0   | minor | root（dev）               | green | low    | 採用                         |
| #4218 | `tsx`                         | 4.23.15 → 4.23.16 | patch | root・docs-site（dev）    | green | low    | 採用                         |
| #4219 | `@babel/parser`               | 8.1.6 → 8.1.7     | patch | root（dev）               | green | low    | 採用                         |
| #4220 | `@vscode/test-cli`            | 0.0.15 → 0.0.16   | patch | vscode-e2e（dev）         | green | low    | 採用                         |
| #4221 | `@types/node`                 | 26.6.11 → 26.6.12 | patch | root・8 package（dev）    | green | low    | 採用                         |
| #4222 | `marked`                      | 18.4.0 → 18.4.1   | patch | app（runtime）            | green | low    | 採用                         |
| #4223 | `@astrojs/starlight`          | 0.43.2 → 0.43.3   | patch | docs-site（dev）          | green | low    | 採用                         |

## PR ごとのリスク分析

### #4209 `vscode-extension-tester` と #4212 `@types/vscode`（差し替え PR A：floor を 1.150 に上げる）

#4212 は ADR-3751・3870・3915 と同じ柵で落ちている。前の 3 回は、ExTester の `vscode-max` が新しい `@types/vscode` より低く、floor を
動かせなかったので close した。今回は状況が違う。

- #4209 の `vscode-extension-tester` 8.32.0 は `supportedVersions` を `vscode-min 1.148.0` / `vscode-max 1.150.0` に上げた（8.31.0 は
  1.147〜1.149）
- `@types/vscode` 1.150.0 はこの `vscode-max` とちょうど一致する

したがって ADR-2562（floor は `@types/vscode` と同値で stable に追随）と ADR-2782（上限は `vscode-max`）の両方を満たして、floor を
1.150 に上げられる。#3070 の提案（ExTester の bump の triage で floor を `vscode-max` に合わせる）とも同じ結論になる。Dependabot は
`engines.vscode` を書き換えないので、#3225 と同じ形の差し替え PR で入れる。

- `packages/vscode/package.json` の `engines.vscode` と `@types/vscode`、`packages/vscode-e2e/package.json` の `@types/vscode` を
  `^1.150.0` に、`vscode-extension-tester` を `^8.32.0` にする
- lock は #4209 の bot ブランチの lock から作り、推移依存を本 Design Doc で分析した版に留める
- `karasu-vscode` の利用者から見える変更なので changeset（minor）を付ける

供給側: `vscode-extension-tester` 8.32.0 と `@redhat-developer/page-objects`・`locators` 1.29.0 は `redhat-developer/vscode-extension-tester`
の `auto-release.yml` から provenance 付きで出ている。`selenium-webdriver` 4.55.0 は `SeleniumHQ/selenium` の `release.yml`。同梱の
`selenium-manager` の binary が差し替わるのは毎リリースのこと。`tar` 8.1.8・`glob` 15.0.5・`minimatch` 11.0.13・`path-scurry` 4.1.2 は
`isaacs` の各リポジトリの tag から出ている。`got` 16.3.2 と `ws` 8.23.2 は前の版と同じく provenance 無しで、publisher も同じ。
`@types/vscode` 1.150.0 は DefinitelyTyped の `types` の publish。

**利用者への影響**: VS Code 1.150 は 12-09 公開で、1.150 より古い VS Code では新しい karasu-vscode を入れられない（Marketplace は
互換のある古い版を出す）。VS Code 本体は自動更新されるので通常の利用者には影響が小さいが、VS Code を元にした別のエディタは本家より
遅れることがある。これは kompiro の判断が要る（「未解決の問い」1）。

なお ExTester 8.29 以降、`vscode-min` が floor（1.140）より上なので、floor の版では WebView E2E が走っていない（ADR-3965 に記録済み）。
floor を 1.150 にすると、この食い違いも消える。

### #4210 `oxfmt` 0.82.0 → 0.83.0（差し替え PR B）

provenance（`oxc-project/oxc` の `release_apps.yml`、`main`）と 19 個の binding の構成は前の版と同じ。0.83.0 の BREAKING は
「`.astro` を自前で整形する」で、`packages/docs-site/src/` の 3 ファイル（`RetroLayout.astro`、`retrospective/index.astro`、
`retrospective/v1.0/index.astro`）に差分が出る（490 行追加・460 行削除）。中身は CSS と `<style>` の字下げ、長い宣言の折り返し、
インライン要素の中の改行である。

インライン要素の中に改行が入ると見た目が変わりうるので、整形の前後で docs-site をビルドして HTML を比べた。違いは
`retrospective/index.html` のインライン script の空白（`.map(...)` の折り返し）だけで、本文・リンク・ボタンの HTML は同じだった
（Astro の `compressHTML` が空白を畳む）。

main の側でも直っていないので、rebase しても #4210 は green にならない。bump と 3 ファイルの再整形を 1 本にした差し替え PR で入れる。
ADR-3965・ADR-4129 の `oxlint` と同じ形である。

### #4214 `jsdom` 31.0.1 → 31.3.0（差し替え PR C）

provenance（`jsdom/jsdom` の `publish.yml`、tag `v31.3.0`）は前の版と同じ。31.1.0 で `window.matchMedia()`・`MediaQueryList` が入り、
`prefers-color-scheme` は既定で `light` に一致する。[theme-storage.test.ts](../../packages/app/src/theme/theme-storage.test.ts) の
「matchMedia が無いときは `system` を dark にする」テストは、コメントどおり「jsdom には matchMedia が無い」ことに頼っていたので、
`light` を受け取って落ちた。実装（`theme-storage.ts` は `typeof window.matchMedia !== "function"` を見る）は正しい。

テストの側で `matchMedia` を `undefined` に差し替えれば、jsdom の版に関係なく前提を自分で作れる。bump とこの修正を 1 本にした
差し替え PR で入れる。app の他のテストは 31.3.0 で green である（157 ファイルのうち落ちたのはこの 1 件）。

ほかの変更（XPath、cookie の `__Host-` の扱い、`iframe` の viewport、`DOMMatrix` の追加など）は karasu のテストに当たらない。
新しく入る `bcp-47`・`bcp-47-match`（`wooorm`、前の版と同じ publisher）は `:lang()` の照合のための依存。

### #4206 `chokidar` 5.0.0 → 6.0.1（major、runtime）

ADR-3381 で 6.0.0 を保留した理由は 2 つあり、どちらも解消している。

1. **Node の下限**: 6.0.1 は `engines.node` を `>= 22.22` から `>= 20.19.0` に戻した（リリースノート「Lower required Node.js from
   22.22 to 20.19」）。karasu の `>=22.12` と食い違わないので、ADR-3381 が予定した Node 下限の sweep は要らない。bot PR のままでよい
2. **6.0.0 の regression**: upstream #1496 は 6.0.1 で直った。#1497（`pollingInterval: 0`）と #1498（Windows の初回スキャンの `add` が
   `BigIntStats` を持つ）は open のままだが、karasu は polling を使わず、`ignoreInitial: true` で初回スキャンの `add` を受けず、
   stats も読まない

`packages/cli/src/watcher.ts` は `watch(dir, { ignoreInitial: true, persistent: true })` の `change`・`add`・`unlink` とパスだけを使う。
`watcher.test.ts` は chokidar を mock するので、CI は実物を動かさない。そこで同じ使い方を 5.0.0 と 6.0.1 で動かし、`.krs` の変更、
`.krs` の追加、サブディレクトリの `.krs.style` の変更、新しいサブディレクトリの中の `.krs` の追加、`.krs` の削除の 5 つで、
イベントの種類・順序・相対パスが同じになることを確かめた。確かめたのは Linux（devcontainer）だけである。6.0 の `auto` backend は
macOS と Windows で `fs.watch({ recursive: true })` を使い、Linux ではディレクトリごとの監視を使うので、macOS と Windows の
backend はこの確認の外にある。karasu の使い方は upstream のテストが覆う基本の 3 イベントだけなので、low の判断は変えない。

`--external:chokidar` なので利用者の環境に入るのは chokidar 6 そのもの。provenance（`paulmillr/chokidar` の `release.yml`、tag `6.0.1`）
と `readdirp` 5.1.1（同じく `paulmillr/readdirp`）は 5.0.0 と同じ配布経路。lock の `chokidar` 5.0.0 は vitest などが使うので残る。

### #4211 `astro` 7.4.14 → 7.5.1 と #4223 `@astrojs/starlight` 0.43.2 → 0.43.3

PR の CI は docs-site の `astro build` を走らせない（`reference-docs-check.yml` は `check-links` と `site-map.test.ts` だけ）ので、
手元でビルドした。main・#4211 の head・#4223 の head のそれぞれで docs-site をビルドし、81 ページの HTML を、ハッシュ付きの asset 名と
`generator` の meta を除いて比べた。違いは 0 ページ。warning は main と同じ 2 件（`i18n` collection が空、`404` の entry が無い）。

lock では `shiki` 4.6.0 系が外れる（astro 7.5 は `@astrojs/markdown-satteri` 0.5.0 経由で使わなくなった）。Starlight のコードブロックは
expressive-code が持つ shiki で描くので、出力は変わらない（上の比較のとおり）。

新しい名前の `esrap` 2.4.2 は `@astrojs/compiler-rs` 0.6.0 の新しい依存。`sveltejs/esrap`（2023-09 から 65 版、maintainers は
`rich_harris`・`svelte-admin`）の `release.yml` から provenance 付きで出ていて、11-17 公開。

`unifont` 1.1.0 は `repository` が `unjs/unifont` から `made-in-common/unifont` に変わった。旧 URL は新しいリポジトリに転送され、
リポジトリの作成日（2024-04）は移管前と同じ。npm の maintainers（`danielroe`・`florian-lefebvre`）と trusted publishing の approver
（`danielroe`）は前の版と同じで、変わったのは移管に伴う OIDC 設定の ID だけ。`made-in-common` は magic-string・taze・ni などの既存の
リポジトリを預かる共同管理の org（2026-11 作成）である。依存からは `std-env` が外れた。low と判断する。

### #4215 `lucide-react` 1.88.0 → 1.91.0（runtime）

provenance（`lucide-icons/lucide` の `ci.yml`、`main`）は前の版と同じ。export は 9 個増え、消えたものは無い。全 2,506 アイコンの
`__iconNode` を 1.88.0 と比べ、描き直されたアイコンは 0 件。app が使う 5 個（`Compass`・`GitCompareArrows`・`Split`・`ChevronRight`・`X`）
も変わらない。`npm diff` の `wallet` と base64 はアイコン名と JSDoc の SVG プレビューである。

### #4207 `lefthook` 2.3.2 → 2.3.3

provenance（`evilmartians/lefthook` の `release.yml`、tag `v2.3.3`）は前の版と同じで、`postinstall` に差分は無い。変更は summary の
数え方、ファイル名の扱い、`{0}`/`{N}` テンプレートの shell escape などの修正と、opt-in の OpenTelemetry 出力（既定では無効、
build tag の内側）。karasu の `lefthook.yml` は `{0}`/`{N}` を使わない。2.3.3 で `lefthook validate` が通ることを手元で確かめた。

### #4204 `@playwright/test` 1.65.2 → 1.66.0

`microsoft/playwright` の `publish_manual.yml`（`release-1.66`）から provenance 付き。Breaking Changes のうち、`locator.waitForFunction()` の
async predicate、aria snapshot の `[required]`、cookie の既定 path は、karasu の e2e が使わない（`page.waitForFunction` を同期の predicate で
2 か所使うだけ）。CI は `playwright install` でブラウザを入れるので、版の固定は他に無い。Playwright の check は green。

### #4220 `@vscode/test-cli` 0.0.15 → 0.0.16

変更は mocha 12 への更新と coverage ディレクトリの掃除の retry。lock から mocha 11.8.0 とその依存 16 個が外れ、karasu が直接使う mocha
12.0.3 に揃う。`@vscode/test-cli` は前の版も provenance 無しで、publisher（`microsoft1es`）も同じ。VS Code extension host の check の
件数は main と同じ（23 passing / 11 passing）。

### その他（#4203・#4205・#4208・#4213・#4216・#4217・#4218・#4219・#4221・#4222）

どれも provenance か publisher が前の版と同じで、CI は green。

- #4205 `@changesets/cli` 3.2.0: `status` と `version` に `--allow-no-changes` が付き、`version` が workspace root の `.changeset/` を
  探すようになった。karasu の呼び方は変わらない
- #4208 `knip` 6.56.0: plugin の整理。`oxc-parser` 0.162.0 と binding 19 個が `oxc-project/oxc` の `main` から provenance 付き
- #4216 `vite` 8.4.3: rolldown の import map と bundled-dev の修正。app の build と e2e は green
- #4217 `oxlint` 1.98.0: 最新の main に当てても指摘は 0 件（CI の Lint が green）
- #4218 `tsx` 4.23.16: cache の権限とディレクトリの扱いの修正
- #4222 `marked` 18.4.1: パーサの修正。lock では `@vscode/vsce` の下の `marked` も 18.2.1 から 18.4.0 に揃う

## 現時点の方針

**21 件すべてを採用する。** 17 件は bot PR のままマージし、4 件は 3 本の差し替え PR で入れる。`@dependabot ignore` はどれにも設定しない。
floor を上げない判断（「未解決の問い」1）なら、#4212 は却下して close し（ignore なし）、#4209 は bot PR のままマージする。採用は 20 件になる。

| 差し替え PR | 中身                                                                                               | close する bot PR |
| ----------- | -------------------------------------------------------------------------------------------------- | ----------------- |
| A           | `vscode-extension-tester` 8.32.0 + `@types/vscode` 1.150.0 + `engines.vscode ^1.150.0` + changeset | #4209・#4212      |
| B           | `oxfmt` 0.83.0 + docs-site の 3 ファイルの再整形                                                   | #4210             |
| C           | `jsdom` 31.3.0 + `theme-storage.test.ts` で `matchMedia` を `undefined` にする                     | #4214             |

差し替え PR の lock は bot ブランチの lock から作り、推移依存を本 Design Doc で分析した版に留める。手順 3 の時点では先に入れた
bot PR で main の lock が動いているので、マージの直前に `origin/main` を merge し、lock は main の lock から 7 日の
`minimumReleaseAge` で解決し直す（#3225 で使った手順）。そのうえで下の「版の照合」をかける。

差し替え PR A が入ったら、#3070 に「ExTester の triage で floor を `vscode-max` に合わせた」ことを書く。#3070 の残り（`@types/vscode`
の `ignore`、ADR-2562 を覆す ADR）は本トリアージでは決めず、#3070 に残す。

### マージの手順

ADR-4129 と同じ条件で 1 本ずつマージする。

- **マージの条件**: PR の merge-base と、その時点の `origin/main` とで、`pnpm-lock.yaml`・`pnpm-workspace.yaml`・ルートと
  `packages/*` の `package.json` が同一であること。違えば `@dependabot rebase` を頼み、新しい head の CI を待つ
- **版の照合**: 新しい head が足す版が、本 Design Doc で分析した版であること。外側の版があれば同じ手順で分析し直す。low なら
  続け、low でない版か新しいパッケージ名が出たら止めて kompiro に確認する
- head は `--match-head-commit` で固定し、required check が green で mergeStateStatus が `CLEAN` であることを前提にする
- **事後の照合**: マージでできた main の commit の `pnpm-lock.yaml` が、PR の head の lock と同一であることを確かめる

rebase は、その時点で cooldown を抜けている最新の版で解決し直す。直接の bump の次の版は次のとおり（cooldown を抜ける時刻、UTC）。

| PR    | 次の版                                                                                  |
| ----- | --------------------------------------------------------------------------------------- |
| #4215 | `lucide-react` 1.92.0（抜けている）、1.93.0（12-23 06:11）、1.94.0（12-24 06:11）       |
| #4216 | `vite` 8.4.4（抜けている）                                                              |
| #4219 | `@babel/parser` 8.1.8（抜けている）                                                     |
| #4222 | `marked` 18.4.2（抜けている）                                                           |
| #4211 | `astro` 7.5.2（12-22 18:52）                                                            |
| #4208 | `knip` 6.56.1・6.56.2（12-23 09:26）                                                    |
| #4204 | `@playwright/test` 1.66.1（12-24 23:42）                                                |
| A     | `vscode-extension-tester` 8.33.0（12-25 22:28。差し替え PR は版を指定するので動かない） |

順番は次のとおり。

1. #4215（lock を動かす最初の 1 本にして、rebase なしで 1.91.0 のまま入れる）
2. #4211 → #4208 → #4204（次の版が近い順）。`@dependabot rebase` に反応が無いときは、ADR-4129 と同じく、Dependabot が自分で
   rebase した PR から入れる。どちらの場合も「版の照合」は同じにかける
3. 差し替え PR A・B・C
4. 残りの bot PR。#4216・#4219・#4222 は rebase で次の版が入るので、「版の照合」で分析し直す

すべて入れた後の main で `pnpm install --frozen-lockfile` と docs-site のビルドを通す。

## 未解決の問い

1. **VS Code の floor を 1.150 に上げてよいか（差し替え PR A）**: ADR-2562・ADR-2782・#3070 のどれに従っても 1.150 になり、#3225 と
   同じ形で入れられる。代わりに、1.150 より古い VS Code と、それを元にした別のエディタの利用者は新しい karasu-vscode を入れられなくなる。
   上げない場合は #4209 を bot PR のままマージし、#4212 を前回までと同じく close する（ignore なし）
2. **#4214 は差し替え PR でよいか**: テストの修正は jsdom 31.0.1 でも通るので、先に main へ入れて bot PR を rebase する形も取れる。
   ADR-3965・ADR-4129 の前例（新しい版が求める修正は bump と 1 本にする）に揃えて差し替え PR を推奨する。ただし #4214 は、
   `.claude/rules/dependabot.md` の「bot が作れる diff の形では正しい変更にならないとき」に当たるとは言い切れない（テストを先に直せば
   bot の diff で正しくなる）。規則に厳密に従うなら、テストの修正を先に main へ入れて bot PR をマージする
