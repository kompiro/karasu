---
id: ADR-4230
title: Dependabot トリアージ 2026-12-21：21 件をすべて採用し、4 件を 3 本の差し替え PR で入れ、VS Code の floor を 1.150 に上げる
status: accepted
date: 2026-12-22
topic: build
related_to:
  - ADR-4129
  - ADR-4005
  - ADR-3965
  - ADR-3915
  - ADR-3870
  - ADR-3751
  - ADR-3381
  - ADR-2782
  - ADR-2562
  - ADR-2474
  - ADR-784
scope:
  packages: [app, cli, docs-site, e2e, vscode, vscode-e2e]
  concerns: [ci, dependencies, security]
---

# ADR-4230: Dependabot トリアージ 2026-12-21：21 件をすべて採用し、4 件を 3 本の差し替え PR で入れ、VS Code の floor を 1.150 に上げる

- **日付**: 2026-12-22
- **ステータス**: 決定済み
- **関連**:
  - Design Doc PR: [#4230](https://github.com/kompiro/karasu/pull/4230)（本 ADR に昇格し削除）
  - 対象 Dependabot PR: [#4203](https://github.com/kompiro/karasu/pull/4203) 〜 [#4223](https://github.com/kompiro/karasu/pull/4223)（21 件）
  - 差し替え PR: [#4231](https://github.com/kompiro/karasu/pull/4231)（`oxfmt`）、[#4232](https://github.com/kompiro/karasu/pull/4232)（VS Code の floor と ExTester）、[#4233](https://github.com/kompiro/karasu/pull/4233)（`jsdom`）
  - 前回トリアージ: [ADR-4129](./4129-dependabot-triage-2026-12-14.md)、[ADR-4005](./4005-dependabot-triage-2026-12-07.md)（マージの条件、rebase で版が動いたときの扱い、差し替え PR の前例）
  - chokidar 6 を保留した判断: [ADR-3381](./3381-dependabot-triage-2026-10-26.md)
  - VS Code の floor: [ADR-2562](./2562-dependabot-triage-2026-08-17.md)（`@types/vscode` と `engines.vscode` を同値にして stable に追随）、[ADR-2782](./2782-vscode-floor-capped-by-extester.md)（ExTester の `vscode-max` を上限にする）、追随方針の見直し [#3070](https://github.com/kompiro/karasu/issues/3070)、floor を ExTester と一緒に上げた前例 [#3225](https://github.com/kompiro/karasu/pull/3225)
  - `@types/vscode` を close した前例: [ADR-3915](./3915-dependabot-triage-2026-11-23.md)、[ADR-3870](./3870-dependabot-triage-2026-11-16.md)、[ADR-3751](./3751-dependabot-triage-2026-11-09.md)
  - 判定語彙: [ADR-2474](./2474-dependabot-replacement-pr-vocabulary.md)
  - cooldown 7 日: [ADR-784](./784-update-dependencies-20260421.md)
  - TPL: TPL-1480（2 つの宣言の整合チェックは両側の変更で走る。`@types/vscode` と `engines.vscode`）、TPL-2643（走らずに success を報告する gate。bot PR では docs-site の `astro build` が CI で走らない）

## 決定

1. **21 件をすべて採用する。** 17 件は bot PR のままマージし、4 件は close して 3 本の差し替え PR で入れる。
   `@dependabot ignore` はどれにも設定しない
2. **VS Code の floor を 1.140 から 1.150 に上げる**（#4232）。ExTester 8.32.0 の `vscode-max` が 1.150.0 になり、`@types/vscode` と
   一致したため、ADR-2562 と ADR-2782 の両方を満たす。1.150 より古い VS Code には新しい karasu-vscode を入れられなくなる
3. **#4214（`jsdom`）は、テストの修正と bump を 1 本にした差し替え PR で入れる**（#4233）

kompiro は 2026-12-22 に 3 つともこの形で承認した。

| PR | 依存 | from → to | 種別 | 対象 | リスク | 判断 | 反映 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #4203 | `@types/react`（react group） | 19.3.3 → 19.3.4 | patch | app（dev） | low | 採用 | rebase 後にマージ |
| #4204 | `@playwright/test` | 1.65.2 → 1.66.0 | minor | root・e2e（dev） | low | 採用 | rebase 後にマージ |
| #4205 | `@changesets/cli` | 3.1.0 → 3.2.0 | minor | root（dev） | low | 採用 | rebase 後にマージ |
| #4206 | `chokidar` | 5.0.0 → 6.0.1 | major | cli（runtime） | low | 採用 | rebase 後にマージ |
| #4207 | `lefthook` | 2.3.2 → 2.3.3 | patch | root（dev） | low | 採用 | rebase 後にマージ |
| #4208 | `knip` | 6.55.0 → 6.56.0 | minor | root（dev） | low | 採用 | rebase 後にマージ |
| #4209 | `vscode-extension-tester` | 8.31.0 → 8.32.0 | minor | vscode-e2e（dev） | low | 採用 | close し、#4232 で差し替え |
| #4210 | `oxfmt` | 0.82.0 → 0.83.0 | minor | root（dev） | low | 採用 | close し、#4231 で差し替え |
| #4211 | `astro` | 7.4.14 → **7.5.2** | minor | docs-site（dev） | low | 採用 | rebase 後にマージ（7.5.1 から繰り上がり） |
| #4212 | `@types/vscode` | 1.140.0 → 1.150.0 | minor | vscode・vscode-e2e（dev） | low | 採用 | close し、#4232 で差し替え |
| #4213 | `@testing-library/user-event` | 14.6.14 → 14.6.15 | patch | app（dev） | low | 採用 | rebase 後にマージ |
| #4214 | `jsdom` | 31.0.1 → 31.3.0 | minor | app（dev） | low | 採用 | close し、#4233 で差し替え |
| #4215 | `lucide-react` | 1.88.0 → 1.91.0 | minor | app（runtime） | low | 採用 | そのままマージ |
| #4216 | `vite` | 8.4.1 → **8.4.4** | patch | app（dev） | low | 採用 | rebase 後にマージ（8.4.3 から繰り上がり） |
| #4217 | `oxlint` | 1.97.0 → 1.98.0 | minor | root（dev） | low | 採用 | rebase 後にマージ |
| #4218 | `tsx` | 4.23.15 → 4.23.16 | patch | root・docs-site（dev） | low | 採用 | rebase 後にマージ |
| #4219 | `@babel/parser` | 8.1.6 → **8.1.8** | patch | root（dev） | low | 採用 | rebase 後にマージ（8.1.7 から繰り上がり） |
| #4220 | `@vscode/test-cli` | 0.0.15 → 0.0.16 | patch | vscode-e2e（dev） | low | 採用 | rebase 後にマージ |
| #4221 | `@types/node` | 26.6.11 → 26.6.12 | patch | root・8 package（dev） | low | 採用 | rebase 後にマージ |
| #4222 | `marked` | 18.4.0 → **18.4.2** | patch | app（runtime） | low | 採用 | rebase 後にマージ（18.4.1 から繰り上がり） |
| #4223 | `@astrojs/starlight` | 0.43.2 → 0.43.3 | patch | docs-site（dev） | low | 採用 | rebase 後にマージ |

## 背景

2026-12-21（月）に週次の Dependabot PR が 21 件起票された（すべて npm）。security update の起票は無く、open な security alert も
0 件だった。

18 件は CI が green で、次の 3 件は required check が落ちていた。

| PR                    | 落ちた check              | 原因                                                                                                                                     |
| --------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| #4210 `oxfmt`         | Check（format）           | 0.83.0 が `.astro` を自前で整形するようになり、docs-site の 3 ファイルに整形の差分が出る                                                 |
| #4212 `@types/vscode` | Check・Validate・ExTester | `engines.vscode`（`^1.140.0`）と `@types/vscode`（`^1.150.0`）のずれ。`vscode-version-policy.test.ts` と vsce が止めた。前回までと同じ柵 |
| #4214 `jsdom`         | Check（app のテスト）     | 31.1.0 で `window.matchMedia` が入り、「jsdom には matchMedia が無い」前提のテスト 1 件が `light` を返すようになった                     |

#4210 と #4212 は、bot が作れる diff の形では CI を通せない（main の側で直せるものが無く、rebase しても直らない）。#4214 は、テストの
前提を main の側で直せば rebase で通る（「却下した案」を参照）。

起票時の base は `df0cde55a` で、トリアージの時点の `origin/main`（`216b0abee`）より古かった。その間に main の `pnpm-lock.yaml`・
`pnpm-workspace.yaml`・`package.json` は動いていなかった。

### リスク分析の方法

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

- 公開からの経過は、142 版すべてが起票の時点で 7.2 日以上、トリアージの時点で 7.9 日以上（最も新しいのは `@types/react` 19.3.4、12-14 16:42 UTC）
- install 系の lifecycle script の追加・変更は無い。`whatwg-url` 17.3.2 の `prepare` が `transform.js` から `transform.mjs` に変わったが、
  `prepare` は registry からの install では走らない
- publisher と maintainers が前の版から変わったものは無い。`repository` が変わったのは `unifont` だけ（下記）。`tapable` 2.3.6 は URL の
  スキームが ssh から https に変わっただけで、指すリポジトリは同じ
- provenance の無い 13 版（`@types/react`・`@types/node`・`@types/vscode`・`knip`・`strip-json-comments`・`js-yaml`・`got`・`ws`・
  `bcp-47`・`bcp-47-match`・`mdast-util-to-markdown`・`i18next`・`@vscode/test-cli`）は、前の版も provenance が無く、publisher も同じ
- lock に無かったパッケージ名は `esrap` の 1 つだけ（下記）
- `npm diff` で文脈を読んだ箇所は、どれもそのパッケージの機能に沿ったものだった（`oxfmt` の `ldd --version` による musl 判定、
  `vscode-extension-tester` の新しい editor 起動、`playwright-core` のブラウザ起動、`lucide-react` の `wallet` 系アイコンと JSDoc の
  SVG プレビュー、`es-module-lexer` に埋め込んだ wasm など）

## 理由（PR ごとの分析）

21 件すべてを low と判断した。以下は起票時の版についての分析で、rebase で入った版は「結果」に書く。

### #4209 `vscode-extension-tester` と #4212 `@types/vscode`（差し替え PR #4232：floor を 1.150 に上げる）

#4212 は ADR-3751・3870・3915 と同じ柵で落ちていた。前の 3 回は、ExTester の `vscode-max` が新しい `@types/vscode` より低く、floor を
動かせなかったので close した。今回は状況が違う。

- #4209 の `vscode-extension-tester` 8.32.0 は `supportedVersions` を `vscode-min 1.148.0` / `vscode-max 1.150.0` に上げた（8.31.0 は
  1.147〜1.149）
- `@types/vscode` 1.150.0 はこの `vscode-max` とちょうど一致する

したがって ADR-2562（floor は `@types/vscode` と同値で stable に追随）と ADR-2782（上限は `vscode-max`）の両方を満たして、floor を
1.150 に上げられる。#3070 の提案（ExTester の bump の triage で floor を `vscode-max` に合わせる）とも同じ結論になる。Dependabot は
`engines.vscode` を書き換えないので、#3225 と同じ形の差し替え PR で入れた。

- `packages/vscode/package.json` の `engines.vscode` と `@types/vscode`、`packages/vscode-e2e/package.json` の `@types/vscode` を
  `^1.150.0` に、`vscode-extension-tester` を `^8.32.0` にする
- lock は main の lock から 7 日の `minimumReleaseAge` で解決し直し、入る版を分析した版に留める
- `karasu-vscode` の利用者から見える変更なので changeset（minor）を付ける

供給側（`selenium-webdriver`・`tar`・`glob` 15・`path-scurry` 4・`got`・`ws` は #4209 の lock にあった版で、main には入っていない。
「結果」を参照）: `vscode-extension-tester` 8.32.0 と `@redhat-developer/page-objects`・`locators` 1.29.0 は `redhat-developer/vscode-extension-tester`
の `auto-release.yml` から provenance 付きで出ている。`selenium-webdriver` 4.55.0 は `SeleniumHQ/selenium` の `release.yml`。同梱の
`selenium-manager` の binary が差し替わるのは毎リリースのこと。`tar` 8.1.8・`glob` 15.0.5・`minimatch` 11.0.13・`path-scurry` 4.1.2 は
`isaacs` の各リポジトリの tag から出ている。`got` 16.3.2 と `ws` 8.23.2 は前の版と同じく provenance 無しで、publisher も同じ。
`@types/vscode` 1.150.0 は DefinitelyTyped の `types` の publish。

**利用者への影響**: VS Code 1.150 は 12-09 公開で、1.150 より古い VS Code では新しい karasu-vscode を入れられない（Marketplace は
互換のある古い版を出す）。VS Code 本体は自動更新されるので通常の利用者には影響が小さいが、VS Code を元にした別のエディタは本家より
遅れることがある。kompiro はこれを承知のうえで承認した。

なお ExTester 8.29 以降、`vscode-min` が floor（1.140）より上なので、floor の版では WebView E2E が走っていなかった（ADR-3965 に記録済み）。
floor を 1.150 にしたので、この食い違いも消えた。

### #4210 `oxfmt` 0.82.0 → 0.83.0（差し替え PR #4231）

provenance（`oxc-project/oxc` の `release_apps.yml`、`main`）と 19 個の binding の構成は前の版と同じ。0.83.0 の BREAKING は
「`.astro` を自前で整形する」で、`packages/docs-site/src/` の 3 ファイル（`RetroLayout.astro`、`retrospective/index.astro`、
`retrospective/v1.0/index.astro`）に差分が出る（490 行追加・460 行削除）。中身は CSS と `<style>` の字下げ、長い宣言の折り返し、
インライン要素の中の改行である。

インライン要素の中に改行が入ると見た目が変わりうるので、整形の前後で docs-site をビルドして HTML を比べた。違いは
`retrospective/index.html` のインライン script の空白（`.map(...)` の折り返し）だけで、本文・リンク・ボタンの HTML は同じだった
（Astro の `compressHTML` が空白を畳む）。

main の側でも直っていないので、rebase しても #4210 は green にならない。bump と 3 ファイルの再整形を 1 本にした差し替え PR で入れた。
ADR-3965・ADR-4129 の `oxlint` と同じ形である。

### #4214 `jsdom` 31.0.1 → 31.3.0（差し替え PR #4233）

provenance（`jsdom/jsdom` の `publish.yml`、tag `v31.3.0`）は前の版と同じ。31.1.0 で `window.matchMedia()`・`MediaQueryList` が入り、
`prefers-color-scheme` は既定で `light` に一致する。[theme-storage.test.ts](../../packages/app/src/theme/theme-storage.test.ts) の
「matchMedia が無いときは `system` を dark にする」テストは、コメントどおり「jsdom には matchMedia が無い」ことに頼っていたので、
`light` を受け取って落ちた。実装（`theme-storage.ts` は `typeof window.matchMedia !== "function"` を見る）は正しい。

テストの側で `matchMedia` を `undefined` に差し替えれば、jsdom の版に関係なく前提を自分で作れる。bump とこの修正を 1 本にした
差し替え PR で入れた。app の他のテストは 31.3.0 で green である（157 ファイルのうち落ちたのはこの 1 件）。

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
expressive-code が持つ shiki で描くので、出力は変わらない（このビルドの比較のとおり）。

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

## 結果

すべて ADR-4129 と同じ条件で、1 本ずつ squash マージした。kompiro の許可を受けて、差し替え PR 3 本も Claude がマージした。
2026-12-22 16:16 から 12-23 01:45 UTC までかかった。

- **マージの条件**: PR の merge-base と、その時点の `origin/main` とで、`pnpm-lock.yaml`・`pnpm-workspace.yaml`・ルートと
  `packages/*` の `package.json` が同一であること。required check が green で、head は `--match-head-commit` で固定した
- **版の照合**: 新しい head が足す版が、分析した版であること。外側の版は分析し直し、low なら続ける。low でない版か
  新しいパッケージ名が出たら止めて kompiro に確認する（今回は該当なし）
- **事後の照合**: マージでできた main の commit の lock が、PR の head の lock と同一であること。20 本すべてで同一だった

順序は #4215・#4203・#4216・#4221・#4204・#4208・#4207・#4217・#4211・#4218・#4223・#4205・#4219・#4222・#4231・#4232・#4233・
#4213・#4220・#4206。Design Doc では #4215 の後に #4211・#4208・#4204、次に差し替え PR を入れる予定だった。実際は、同じ文書の代替案どおり、
Dependabot が rebase を済ませた PR から取った。

トリアージの時点の main（`216b0abee`）と、すべてを入れた後の main（`a23826c99`）の lock を比べると、増えた 157 版はすべて分析済みで、
新しいパッケージ名は `esrap` だけだった。同じ main で `pnpm install --frozen-lockfile` が通り、docs-site のビルドも 81 ページを出力して
成功した。トリアージ時に出ていた 2 件の warning は出なくなっていた（理由は調べていない）。

### rebase で入った版

分析した版の外の版が、次の 6 本で入った。どれもトリアージと同じ手順で分析し直し、low だった。advisory の該当、install 系の lifecycle script の
追加、新しいパッケージ名は無く、どれも公開から 7 日以上たっていた。

| PR | 版 | 経路 | 公開（UTC） | 分析の結論 |
| --- | --- | --- | --- | --- |
| #4216 | `vite` 8.4.4、`rolldown` 1.5.0 と 16 個の binding | app（docs-site は #4211 のマージで同じ版に揃った） | 12-15、12-10 | trusted publishing のまま |
| #4211 | `astro` 7.5.2、`magic-string` 1.5.0 | docs-site | 12-15 | どちらも trusted publishing のまま。docs-site をビルドし、81 ページの HTML は main と同じ |
| #4223 | `i18next` 27.2.13 | docs-site の推移依存 | 12-15 | 前の版と同じく provenance は無く、publisher も同じ。81 ページの HTML は main と同じ |
| #4219 | `@babel/parser`・`@babel/types`・`@babel/helper-string-parser`・`@babel/helper-validator-identifier` 8.1.8 | root | 12-15 | trusted publishing（`release.yml`、tag `v8.1.8`）のまま。差分は構文解析の修正と、クラス定義の並べ替え |
| #4222 | `marked` 18.4.2 | app | 12-15 | trusted publishing のまま |
| #4220 | `enhanced-resolve` 5.27.3、`yargs-parser` 22.0.1 | 推移依存 | 12-15 | 下記 |

`yargs-parser` 22.0.1 は、公開のしかたが変わっていた。22.0.0（2025-05）は `oss-bot` の token で公開され provenance が無く、22.0.1 は
`yargs/yargs-parser` の `release-please.yml` から provenance 付きの trusted publishing で出ている。同じ org の `yargs` は、18.2.0（2026-09）で
先に trusted publishing に移っている。maintainers からは `oss-bot` が外れ、`shadowspawn` が加わった。`shadowspawn` はこのリポジトリに 2025-05 から
コミットしている。書式をそろえて比べると、差分は引数の解析の修正だけだった。

### 差し替え PR の lock

3 本とも、マージの直前に `origin/main` を取り込み、main の lock から解決し直した。

- **#4231**: `oxfmt` 0.83.0 の peer 依存が `@astrojs/compiler-rs` 0.6 を受け入れるので、astro と同じ 0.6.0 にまとまり、0.5.3 とその binding が
  lock から消えた。取り込みの後にも `format:check` は通った
- **#4232**: 入った版は `vscode-extension-tester` 8.32.0、`@redhat-developer/page-objects`・`locators` 1.29.0、`@types/vscode` 1.150.0 の
  4 つだけだった。#4209 の lock で上がっていた `selenium-webdriver`・`tar`・`glob` 15 などは、main にある版のままで依存の範囲を満たす
- **#4233**: 入った版は `jsdom` 31.3.0、`tough-cookie` 6.1.1、`whatwg-url` 17.3.2、`bcp-47` 3.0.1、`bcp-47-match` 3.0.0 の 5 つ

#3070 には floor が 1.150 に動いたことを書いた。`@types/vscode` の `ignore` と、ADR-2562 の追随方針を覆す ADR は、#3070 に残っている。

### Dependabot の rebase の動き

ADR-4129 と同じく、`@dependabot rebase` への反応は安定しなかった。#4205・#4219・#4222 は約 2 分で rebase されたが、#4206 と #4213 は 40 分以上
反応が無かった。main の lock と衝突していない PR は、Dependabot が自分から rebase することもない。最後の 3 本は、同時に頼んで準備のできた
ものから入れ、反応が無ければ 20 分ごとに `rebase` と `recreate` を交互に頼む形で進めた。

## 却下した案

### floor を 1.140 のままにし、#4212 を close する

**却下**。前の 3 回（ADR-3751・ADR-3870・ADR-3915）に close したのは、`vscode-max` が新しい `@types/vscode` より低かったからである。
今回はその理由が無い。

### `jsdom` のテストの修正を先に main へ入れ、#4214 を bot PR のままマージする

**却下**。修正は jsdom 31.0.1 でも通るので、この順序も取れた。`.claude/rules/dependabot.md` が差し替え PR の条件とする
「bot が作れる diff の形では正しい変更にならないとき」に厳密に従うなら、こちらになる。kompiro は、新しい版が求める修正は bump と
1 本にするという ADR-3965・ADR-4129 の前例に揃える形を承認した。

### rebase で繰り上がった版を、分析した版に戻す差し替え PR で入れる

**却下**。ADR-4129 と同じ理由。繰り上がった版はどれも cooldown を抜けており、分析し直した結果は low だった。

## 対象外の観測

- マージの途中で、`domutils` 3.2.2 の alert が 6 件（#137〜#142、うち high 2 件）開いた。advisory は 2026-12-22 に公開され、修正版は
  4.1.0 である。`domutils` は今回の bump では動いていない。`/hane:security-alert` で扱う
