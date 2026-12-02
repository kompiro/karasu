---
id: ADR-3965
title: Dependabot トリアージ 2026-11-30：15 件をすべて採用し dompurify・knip・oxlint は差し替え PR で入れ、rebase で動いた 6 版は分析し直してマージする
status: accepted
date: 2026-12-02
topic: build
related_to:
  - ADR-3915
  - ADR-3870
  - ADR-2773
  - ADR-2333
  - ADR-2782
  - ADR-2562
  - ADR-2671
  - ADR-2115
  - ADR-2404
  - ADR-3002
  - ADR-2474
scope:
  packages: [app, docs-site, lsp, vscode, vscode-e2e]
  concerns: [ci, dependencies, security]
---

# ADR-3965: Dependabot トリアージ 2026-11-30：15 件をすべて採用し dompurify・knip・oxlint は差し替え PR で入れ、rebase で動いた 6 版は分析し直してマージする

- **日付**: 2026-12-02
- **ステータス**: 決定済み
- **関連**:
  - Design Doc PR: [#3965](https://github.com/kompiro/karasu/pull/3965)（本 ADR に昇格し削除）
  - 対象 Dependabot PR: [#3950](https://github.com/kompiro/karasu/pull/3950) 〜 [#3964](https://github.com/kompiro/karasu/pull/3964)（15 件）
  - 差し替え PR: [#3972](https://github.com/kompiro/karasu/pull/3972)（`dompurify` 3.5.0 と override の floor）、[#3973](https://github.com/kompiro/karasu/pull/3973)（`knip` 6.48.0 と `knip.json`）、[#3976](https://github.com/kompiro/karasu/pull/3976)（`oxlint` 1.95.0 と app の修正）
  - 差し替え PR のローカルレビューから回した Issue: [#3974](https://github.com/kompiro/karasu/issues/3974)、[#3975](https://github.com/kompiro/karasu/issues/3975)
  - 前回トリアージ: [ADR-3915](./3915-dependabot-triage-2026-11-23.md)（rebase で版が繰り上がった 3 本を分析し直した記録を含む）
  - `dompurify` の override の経緯: [ADR-2115](./2115-dependabot-security-2026-07-22-second-batch.md)、[ADR-2404](./2404-dependabot-security-2026-08-08.md)、[ADR-3002](./3002-dependabot-security-2026-09-30.md)、ADR-3915（#3917 で floor を `^3.4.18` に上げた）
  - VS Code floor の方針: [ADR-2562](./2562-dependabot-triage-2026-08-17.md)、[ADR-2782](./2782-vscode-floor-capped-by-extester.md)（ExTester の `vscode-max` を上限にする）、追随方針の見直し: [#3070](https://github.com/kompiro/karasu/issues/3070)
  - SDK の assumptions: [ADR-2671](./2671-dependabot-triage-2026-08-31.md)（`^1.`）
  - `@babel/parser` の assumptions: ADR-3915（`^8.`）
  - lint の bump に修正を同梱した前例: [ADR-2333](./2333-dependabot-triage-2026-08-04.md)、[ADR-2773](./2773-dependabot-triage-2026-09-08.md)（同梱を一度却下し「この却下は誤りだった」と記録）
  - 判定語彙: [ADR-2474](./2474-dependabot-replacement-pr-vocabulary.md)

## 決定

**15 件をすべて採用した。** 12 件は bot PR をそのままマージし、#3954（`dompurify`）・#3956（`knip`）・#3962（`oxlint`）は
close して差し替え PR #3972・#3973・#3976 で入れた。どれにも `@dependabot ignore` は設定していない。#3962 を差し替え PR 1 本に
するか、修正を先に入れて bot PR をそのままマージするかは kompiro が前者を選んだ。#3963（ExTester 8.29）は採用し、VS Code の
floor の扱いは #3070 で決める、と kompiro が決めた。

マージの途中で Dependabot の rebase が 6 版を分析の外から持ち込んだ。トリアージと同じ手順で分析し直し、どれも low だったので
そのままマージした。最初の 2 版で kompiro に確認し、「low なら続け、low でない版か新しいパッケージ名が出たら止める」と決めた
（下記「結果」）。

| PR    | 依存                                    | from → to           | 種別         | 対象                      | リスク | 判断 | 反映                                             |
| ----- | --------------------------------------- | ------------------- | ------------ | ------------------------- | ------ | ---- | ------------------------------------------------ |
| #3950 | `actions/create-github-app-token`       | 3.3.0 → 3.4.0       | minor        | workflow（low-pr-merger） | low    | 採用 | そのままマージ                                   |
| #3951 | lsp group（`vscode-languageserver` 他） | 11.0.0 → 11.0.1 他  | patch        | lsp / vscode（runtime）   | low    | 採用 | そのままマージ                                   |
| #3952 | vitest group                            | 5.1.0 → 5.1.1       | patch        | 全 package（dev）         | low    | 採用 | rebase 後にマージ（transitive 2 版が繰り上がり） |
| #3953 | `tailwind-merge`                        | 3.7.0 → 3.7.1       | patch        | app（runtime）            | low    | 採用 | rebase 後にマージ                                |
| #3955 | `oxfmt`                                 | 0.79.0 → 0.80.0     | minor        | root（dev）               | low    | 採用 | rebase 後にマージ                                |
| #3957 | `astro`                                 | 7.4.12 → 7.4.13     | patch        | docs-site（dev）          | low    | 採用 | rebase 後にマージ（`devalue` が繰り上がり）      |
| #3958 | `lucide-react`                          | 1.76.0 → **1.80.0** | minor        | app（runtime）            | low    | 採用 | rebase 後にマージ（1.78.0 から繰り上がり）       |
| #3959 | `@anthropic-ai/sdk`                     | 1.9.0 → **1.14.0**  | minor        | app（runtime）            | low    | 採用 | rebase 後にマージ（1.13.0 から繰り上がり）       |
| #3960 | `monaco-editor`                         | 0.57.0 → 0.58.0     | minor（0.x） | app（runtime）            | low    | 採用 | rebase 後にマージ                                |
| #3961 | `@babel/parser`                         | 8.1.2 → 8.1.3       | patch        | root（dev）               | low    | 採用 | rebase 後にマージ                                |
| #3963 | `vscode-extension-tester`               | 8.28.1 → 8.29.0     | minor        | vscode-e2e（dev）         | low    | 採用 | rebase 後にマージ（`@types/node` が繰り上がり）  |
| #3964 | `@testing-library/user-event`           | 14.6.12 → 14.6.13   | patch        | app（dev）                | low    | 採用 | rebase 後にマージ                                |
| #3972 | `dompurify`（#3954 の差し替え）         | 3.4.18 → 3.5.0      | minor        | app（runtime）            | low    | 採用 | 差し替え PR（override の floor も上げる）        |
| #3973 | `knip`（#3956 の差し替え）              | 6.45.1 → 6.48.0     | minor        | root（dev）               | low    | 採用 | 差し替え PR（`knip.json` も直す）                |
| #3976 | `oxlint`（#3962 の差し替え）            | 1.94.0 → 1.95.0     | minor        | root（dev）               | low    | 採用 | 差し替え PR（app の 11 件の修正を同梱）          |

表は bot PR をマージした順に並べ、差し替え PR はその後に置いた。#3958 と #3959 の to はトリアージ時点でそれぞれ 1.78.0 と
1.13.0、マージした版は 1.80.0 と 1.14.0。

## 背景

2026-11-30（月）21:44–21:51 UTC に週次の Dependabot PR が 15 件起票された（npm 14 件、github-actions 1 件）。security update の
起票は無い。open な security alert は #106（`minimatch`、GHSA-g3hv-75wg-m249、`>= 7.0.0, < 11.0.1`）の 1 件で、lock に残る
`minimatch` 10.2.6 / 9.0.9 は今回の bump では動かないので、解消しない。

alert にはまだなっていないが、`glob` の GHSA-3g3m-2fjr-6pw4（moderate、AbortSignal の取り消しが効かない）は
`>= 9.0.0, < 13.0.7` と `>= 14.0.0, <= 14.0.1` の 2 つのレンジを持ち、lock の `glob` 13.0.6（`@vscode/test-cli`・`mocha@12`・
`test-exclude` の下）と 10.5.0（`mocha@11` の下）は前者に入る。どれも dev / test の依存で、今回の bump では動かない（#3963 が
`vscode-extension-tester` の下だけを 14.0.6 にする）。advisory は 11-30 に更新されたので、近く alert になる見込みで、そのとき
`security-alert` の手順で扱う。

13 件は CI green。red は 2 件で、どちらも bot が作れる diff だけでは CI を通せない:

- #3956（`knip` 6.45.1 → 6.48.0）: Check の Knip が `Configuration hints (1): fc-list  Remove from knip.json → ignoreBinaries`
  で落ちた。knip が `fc-list` を既知のシステムバイナリとして扱うようになり、`knip.json` の `ignoreBinaries` に残る
  `fc-list`（`scripts/demo-video/record.mts` が呼ぶ）が不要な設定として報告される
- #3962（`oxlint` 1.94.0 → 1.95.0）: Check の Lint が `--deny-warnings` の下で error 2 件・warning 9 件で落ちた（下記「#3962」）

rollup に並ぶ「Review tier」の `CANCELLED` は前回と同じく同じ head に対する重複の run で、15 件すべてで同じ head に success の
run がある。rerun は要らない。

### リスク分析の方法

bump 種別を問わず 15 件すべてで次を確かめた。15 件の merge-base はすべてトリアージ時点の main（`a54315d0`）と一致する。

- **依存エッジ**: lock の snapshot を peer suffix を落として merge-base と各 PR ヘッドで突き合わせた（`security-alert` skill の
  edges 手順）。加えて `packages:` のキーを `名前@版` で比べ、main の lock に無かった版を全部書き出した。全 PR の和で 109 版
  （うち platform binding が 54 版: `@oxlint/binding-*` / `@oxfmt/binding-*` / `@rolldown/binding-*`）。main の lock に無い
  **パッケージ名**が新しく入るのは 2 件だけ:
  - `@vscode/diff` 0.0.2-145（#3960 `monaco-editor`）
  - `@isaacs/nonrecursive-glob-match` 1.1.0（#3963 `vscode-extension-tester` → `glob` 14 → `minimatch` 11）

  どちらも個別に調べた（各 PR の節）。意図した bump 以外に解決が動いたものは各 PR の節に書いた。

- **publisher / provenance**: 直接 bump の to 版と、動いた transitive の to 版を registry で from 版と比べた。provenance 付きの
  ものは、attestation が指す workflow の repo が upstream の repo であることを全件開いて確かめた（`vitest-dev/vitest`、
  `tinylibs/tinybench`、`dcastil/tailwind-merge`、`oxc-project/oxc`、`withastro/astro`、`rolldown/rolldown`、`nodejs/undici`、
  `lucide-icons/lucide`、`anthropics/anthropic-sdk-typescript`、`standard-webhooks/standard-webhooks`、`babel/babel`、
  `testing-library/user-event`、`redhat-developer/vscode-extension-tester`、`SeleniumHQ/selenium`、`isaacs/node-glob`、
  `isaacs/minimatch`、`isaacs/node-tar`、`yargs/yargs`）。provenance なしは従来どおりで、`vscode-languageserver*` /
  `vscode-jsonrpc` / `monaco-editor` / `@vscode/diff`（`microsoft1es`）、`dompurify`（`cure53`）、`knip` / `unbash`（`webpro`）、
  `@jridgewell/resolve-uri`（`jridgewell`）、`hast-util-to-html` / `stringify-entities`（`wooorm`）、`js-yaml` / `argparse`
  （`vitaly`）、`path-scurry` / `@isaacs/nonrecursive-glob-match`（`isaacs`）、`got` 他 sindresorhus のパッケージ、`ws`
  （`lpinca`）、`brace-expansion`（`juliangruber`）。publisher の変化は**手動 publish から trusted publishing への移行**だけで、
  `vscode-extension-tester` / `@redhat-developer/*`（`rhdevelopers-ci` → GitHub Actions）、`glob` / `minimatch` / `tar`（`isaacs`
  → GitHub Actions）、`yargs`（`shadowspawn` → GitHub Actions）。どれも attestation が upstream の repo を指すので、配布主体は
  変わっていない
- **lifecycle script**: to 版で追加・変更された `preinstall` / `install` / `postinstall` / `prepare` はゼロ。既存の `prepare`
  を持つもの（`dompurify`、`undici`、`glob`、`minimatch`、`tar`、`standardwebhooks` など）は registry install では走らない
- **maintainer**: to 版の `maintainers` に新顔は無い
- **コード差分**: from / to の tarball を registry から取り（実行はしない）、JS ファイル中の `child_process` / `eval(` /
  `new Function(` / `process.env` / URL のホスト / `fromCharCode` / `atob(` / base64 の `Buffer.from` の出現数を比べた。増えたものは
  全件開いた。どれも機能追加に伴うもので、不審なものは無い（各 PR の節）
- **advisory**: GitHub Advisory DB を 20 パッケージで引き、加えて `dompurify` は upstream の repository advisory を見た
- **公開からの経過時間**: トリアージ時点の to 版の公開はどれも 2026-11-23 18:41 UTC 以前で、起票時点で 7 日の cooldown を抜けている
  （rebase で繰り上がった版は「結果」に書いた）

## 理由（PR ごとの分析）

### #3950 `actions/create-github-app-token` 3.3.0 → 3.4.0

`low-pr-merger.yml` の 1 箇所と `actions.lock`。lock の commit `f418cff3…` は upstream の tag `v3.4.0` が指す commit と一致する。
v3.3.0 からの 7 commit は release-please の版上げ、upstream 自身の workflow の `setup-node` 6 → 7 / `stale` 10 → 11 /
`git-auto-commit-action` 7.2.1 の bump、`undici` の bump 2 本と `dist/` の再ビルド、テストの snapshot から ANSI escape を除く修正で、
action の入力・出力は変わらない。

### #3951 lsp group: `vscode-languageserver` / `vscode-languageclient` 11.0.0 → 11.0.1 ほか

group の直接 bump は `vscode-languageserver` / `vscode-languageclient` 11.0.1 と `vscode-languageserver-protocol` 3.18.6 の 3 つで、
`vscode-jsonrpc` 10.0.1、`vscode-languageserver-types` 3.18.6 が連動して動く。
どれも `microsoft/vscode-languageserver-node` の同じ 1 リリースで、publisher（`microsoft1es`）、dependencies の名前、ファイル数は
from 版と同じ。パターンの出現数も変わらない。`semver` の解決が 7.8.5 → 7.8.6 に動くが、これは `vscode-languageclient` の
既存の依存先で、7.8.6 は既に lock にある版。

### #3952 vitest group: `vitest` / `@vitest/coverage-v8` 5.1.0 → 5.1.1

5.1.1 は fixture の teardown、retry 時の expect の状態、`--shard` の適用順、coverage の修正など。transitive で `tinybench`
6.2.3 → 6.2.5（provenance 付き）と `@jridgewell/resolve-uri` 3.1.2 → 3.1.3 が動く。

`@jridgewell/resolve-uri` 3.1.3 は 2024-02 以来の初めてのリリースで、単独 maintainer・provenance なし。休眠していた
パッケージの突然のリリースは乗っ取りの典型なので中身を開いた。差分は URL の正規表現が IPv6 の `[...]` を host として扱うように
なった修正と README の typo の修正だけで、upstream に `v3.1.3` の tag がある。

### #3953 `tailwind-merge` 3.7.0 → 3.7.1

provenance 付き（`dcastil/tailwind-merge`）。差分は Tailwind のクラス定義の追加（`https://tailwindcss.com` の doc 参照が 4 件増える）
で、dependencies は無いまま。

### #3954 `dompurify` 3.4.18 → 3.5.0（差し替え PR で採用）

app の runtime 依存で、`ChatPane` / `NodeDetailPanel` / `EdgeDetailPanel` が `marked` の出力を `DOMPurify.sanitize(raw)`（既定の
設定）で通す。3.5.0 は `SAFE_FOR_TEMPLATES` の bypass の修正、`IN_PLACE` の fail-closed の強化、`CUSTOM_ELEMENT_HANDLING` の
namespace check の修正など。behavior change は DOM 入力・`IN_PLACE`・`CUSTOM_ELEMENT_HANDLING`・hook 内の `sanitize()` に限られ、
文字列入力を既定の設定で通す karasu の使い方には当たらない。upstream は「3.4.x のリリースはもう出さない」と書いている。

upstream の repository advisory **GHSA-hrxw-jjj6-2g2j**（low、`< 3.5.0` → 3.5.0、2026-11-23 公開）は GitHub の global DB にまだ
載っておらず、Dependabot alert になっていない。前回 ADR-3915 で記録したとおり、`pnpm-workspace.yaml` の
`overrides:` の `dompurify: ^3.4.18` は この advisory の範囲と交差している。

bot の diff は app の宣言（`^3.5.0`）と lock だけを動かし、override の floor を `^3.4.18` に残す。workspace の override は
宣言を置き換えるので、#3954 の lock でも `packages/app` の importer の `specifier` は `^3.4.18` のままである。実解決は 3.5.0 に
なるが、実効レンジの floor が脆弱範囲に残る（`.claude/rules/dependabot.md`「Security alert 時は advisory の脆弱範囲を override / 宣言レンジと
突き合わせる」）。ADR-3915 の #3917 と同じく、**#3954 を close し、宣言と override の floor を `^3.5.0` に上げる差し替え PR で
入れた**（#3972）。`@dependabot ignore` は設定していない。

なお `monaco-editor` は DOMPurify を自前の ESM（`esm/vs/base/browser/dompurify/dompurify.js`）に同梱しており、override は
その同梱物に届かない。0.58.0 の同梱は 3.4.17（0.57.0 は 3.4.15）で、monaco はこれを `SAFE_FOR_TEMPLATES` なしで markdown の
描画に使う。karasu の app は Monaco の hover provider も markdown の diff editor も登録していない。

### #3955 `oxfmt` 0.79.0 → 0.80.0

provenance 付き（`oxc-project/oxc`）。Angular template の整形と sort imports の tie-break の追加、CSS / markdown の修正。
binding 19 版が連動する。JS の wrapper のファイル構成は rolldown の chunk 名が変わっただけで、パターンの出現数は同じ。CI の
format check は green。

### #3956 `knip` 6.45.1 → 6.48.0（差し替え PR で採用）

6.46.0〜6.48.0 は plugin の追加（Rslint / Ember / Firebase / ts-node-dev など）と、ラップされたコマンドの追跡の改善。
transitive は `unbash` 6.0.4 → 6.0.5（同じ作者）だけ。provenance なし（`webpro`）は従来どおりで、パターンの出現数は変わらない。

CI の失敗は knip の設定ヒントで、`knip.json` の `ignoreBinaries` から `fc-list` を外せば消える（knip が `fc-list` を既知の
システムバイナリとして扱うようになった）。bot はこの設定変更を作れないので、**#3956 を close し、bump と `knip.json` の 1 行を
1 コミットにした差し替え PR で入れた**（#3973）。

### #3957 `astro` 7.4.12 → 7.4.13

docs-site の dev 依存。`@astrojs/runtime` 0.1.1 → 0.1.2 が連動し、astro が `rolldown` を `~1.3.2` で指すようになるので、
docs-site の astro の下でだけ `rolldown` 1.3.3（と binding）が入る。vite の下は 1.2.19 のまま。ほかに `hast-util-to-html`
9.0.7、`stringify-entities` 4.0.5、`undici` 8.13.1、`@oxc-project/types` 0.159.0 が入る。

- `undici` 8.13.1 は override `undici@8: ^8.12.2` の内側で、GHSA-4w7w-5xrc-9h26 / GHSA-2m5v-pch6-74hx の修正版より新しい
- `stringify-entities` 4.0.5 は 2024-04 以来の初めてのリリースで provenance なし。中身は型と JSDoc の整理、`.d.ts.map` の追加で、
  upstream に `4.0.5` の tag がある
- `rolldown` 1.3.3 の `fromCharCode` の 1 件増は、bytes を base64 に変換する処理（`btoa(String.fromCharCode(...))`）

astro の advisory（GHSA-mh32-jxcr-mh9f ほか）はどれも 7.4.7 以前が対象。

bot の PR では docs-site のビルドの job が走らずに success を返す（TPL-2643）ので、#3957 の head を手元で
`pnpm install --frozen-lockfile` してから docs-site をビルドした。astro 7.4.13 で 81 ページを出力して成功し、WARN は前回
（ADR-3915）と同じ 2 件（`i18n` collection が空、`404` の entry が無い）だった。

### #3958 `lucide-react` 1.76.0 → 1.78.0（マージしたのは 1.80.0）

provenance 付き（`lucide-icons/lucide`）。icon の追加（`box-dashed` / `graph-path` など）と、global icon config の `size` /
`strokeWidth` に文字列を許す修正。増えたファイルは icon のモジュールだけ。

### #3959 `@anthropic-ai/sdk` 1.9.0 → 1.13.0（マージしたのは 1.14.0）

provenance 付き（`anthropics/anthropic-sdk-typescript`）。API の error code・Admin API の endpoint・webhook event の追加、
tool runner の修正、大きい streaming event の高速化。app が使うのは `claude-sonnet-4-6` の Messages API で、1.13.0 で deprecated
になったのは Claude Opus 4.5 なので当たらない。`standardwebhooks` 1.1.1 → 1.3.0 と `@babel/runtime` 7.29.15 が連動する
（どちらも provenance 付き）。増えた URL ホストは `token.actions.githubusercontent.com`（Admin API の federation issuer の
JSDoc の例）と `gateway.example.com`（JSDoc の例）。ADR-2671 の assumptions（`^1.`）はそのまま成立する。

### #3960 `monaco-editor` 0.57.0 → 0.58.0

0.x の minor で、changelog に breaking change が 1 件ある: editor が描画する markdown（hover・suggestion の詳細など）が既定で
remote の画像を読まなくなった。karasu の app は hover provider を登録しておらず、markdown に画像を出す経路が無いので当たらない。

新しい dependency `@vscode/diff` 0.0.2-145 は `microsoft/vscode-packages` から `microsoft1es` が publish している diff
アルゴリズムの実装で、2026-05 から 171 版の prerelease が出ている。tarball に lifecycle script も dependencies も無い。
monaco は自前の ESM の `esm/external/@vscode/diff/dist/` に `api.js` と `defaultLinesDiffComputer.js` を同梱しており、
同梱物に wasm は無い（changelog も「standalone editor では TypeScript の backend を使う」と書く）。npm の dependency として入る
`@vscode/diff` パッケージは app のビルドからは参照されない。

monaco 0.58.0 は npm の dependency として `dompurify: 3.4.17` を宣言し、override（`^3.4.18`）がそれを 3.5.0 に解決し直すので、
#3960 は lock に `dompurify@3.5.0` を足す。app 自身の `dompurify` は 3.4.18 のままなので、#3960 だけを入れると lock に 3.4.18 と
3.5.0 が並ぶ（#3954 の差し替え PR で 3.5.0 の 1 版に戻る）。monaco の ESM には `dompurify` の bare import が無く、同梱の
DOMPurify を使うので、実害は無い。その同梱の DOMPurify は 3.4.15 → 3.4.17 に上がる（#3954 の節）。パターンの出現数は全体に減り（ビルドの
作り直し）、新しい URL ホストは無い。CI の Playwright は green。

### #3961 `@babel/parser` 8.1.2 → 8.1.3

provenance 付き（`babel/babel`）。`@babel/types` / `@babel/helper-string-parser` 8.1.3 が連動する。parser 自体の差分は小さく、
リリースの主な修正は transform plugin 側。ADR-3915 の assumption（`"@babel/parser": "^8.`）は成立する。Pages Functions の
import の柵（`scripts/review/function-imports.ts`）のテストは Validate で green。

### #3962 `oxlint` 1.94.0 → 1.95.0（差し替え PR で採用）

サプライチェーンの観点では low（provenance 付き、`oxc-project/oxc`、binding 19 版が連動、wrapper のパターンの出現数は同じ）。

CI の失敗は lint の厳格化による。1.95.0 で `react/exhaustive-deps` が member expression 越しの setter や `as` で cast した
`useState` を拾うようになり、react-compiler の検証が ESLint の抑止コメント（`/* eslint-disable react-hooks/exhaustive-deps */`）
を無視するようになった（oxc #29655）。その結果 app で次が出る（7 ファイルのうち 4 つは `hooks/`、3 つは component）:

- error 2 件: `useResolvedCompareSource.ts:33`（effect の中で同期的に setState）、`useDebouncedCompile.ts:218`（render 中に
  `recompileCounter.current` を読む。effect の依存配列に ref の値を入れている）
- warning 9 件（`--deny-warnings` で error 扱い）: `useResolvedCompareSource.ts`、`useDebouncedCompile.ts`、
  `useHistoryNavigation.ts`（3 件）、`useViewSvg.ts`、`viewer/mount-viewer.tsx`、`MemoryModeApp.tsx`、`ServeModeApp.tsx` の
  依存配列

直すには 7 ファイルの依存配列と effect の書き方を変える必要があり、app の挙動（再コンパイルのタイミング、履歴の
ナビゲーション）に触れる。

この形は前例がある。ADR-2333 は lint / format の bump で出た修正を bump と同じコミットに載せる差し替え PR にした。ADR-2773 は
oxlint 1.76 の bump で「ツールチェーンの bump と React 実装の変更が同じ diff に混ざる」ことを理由に同梱を一度却下し、
実装に着手してから「この却下は誤りだった」と記録して差し替え PR（#2784）に切り替えた。そこで**#3962 を close し、11 件の修正と
bump を 1 本にした差し替え PR で入れた**（#3976、kompiro の判断）。`@dependabot ignore` は設定していない。

ADR-2773 で同梱が強制になった理由は、oxlint の設定（`.oxlintrc.json`）を新しい版でしか通らない形に変える必要があったことだった。
今回は設定を変えずに済む見込みで、その場合は修正だけを先に別 PR で入れ（1.94 の lint も通る）、その後 #3962 をそのままマージする
順序も取れた。これは代案として kompiro に示し、kompiro は差し替え PR 1 本を選んだ（下記「却下した案」）。保留はしなかった。保留すると、次の oxlint の bump でも同じ 11 件で
落ちるだけで、判断を先送りするにすぎない。

### #3963 `vscode-extension-tester` 8.28.1 → 8.29.0

vscode-e2e の dev 依存。8.29.0 から trusted publishing に移った（attestation は `redhat-developer/vscode-extension-tester` の
`auto-release.yml`）。機能は TypeScript のテストを optional peer の `tsx` で走らせる対応と `EXTENSION_DEV_PATH` の検証。
`child_process` の 4 件増はパッケージに同梱されたテスト（`out/test/typescript.test.js`）の `spawnSync` で、実行時のコードではない。

`supportedVersions` が `1.138.0–1.140.0` から `1.145.3–1.147.0` に動く。karasu の ExTester は `downloadCode("max")` で
`vscode-max` を取るので、WebView E2E は 1.147.0 で走るようになる。`engines.vscode`（`^1.140.0`）は `vscode-max` 以下なので
ADR-2782 の柵（`scripts/ci/vscode-version-policy.test.ts`）は成立し、Validate も ExTester も green。ただし floor の 1.140 は
ExTester の `vscode-min` を下回り、floor の版では E2E が走らなくなる。これは #3070（floor を `vscode-max` に追随させる）への
入力として記録する。kompiro の判断で、今回の bump は採用し、floor の扱いは #3070 で決める。8.30.0（11-27 公開）は cooldown の内側にある。

transitive で動くもの:

- `glob` 13.0.6 → 14.0.6、`minimatch` 11.0.9（新しい版）、`path-scurry` 3.0.0、`tar` 7.5.23: isaacs のパッケージで、`glob` /
  `minimatch` / `tar` は今回から trusted publishing。`glob` 14.0.6 は GHSA-3g3m-2fjr-6pw4 のどちらのレンジの外にもあり（lock に残る
  13.0.6 / 10.5.0 は「背景」）、
  `minimatch` 11.0.9 は GHSA-g3hv-75wg-m249（alert #106）の範囲の外
- **`@isaacs/nonrecursive-glob-match` 1.1.0（新しいパッケージ名）**: `minimatch` 11.x が新たに依存する、ReDoS を避けた 1 path
  segment 用の glob matcher。npm での初版は 2026-10-26 と若く、単独 maintainer（`isaacs`）・provenance なし・package.json に
  `repository` が無い。一方で、GitHub の `isaacs/nonrecursive-glob-match` が 2026-03 から存在し、`minimatch` の `v11.0.9` の tag の
  `package.json` がこのパッケージを `^1.1.0` で宣言しており、その `minimatch` は `isaacs/minimatch` の release workflow から
  provenance 付きで出ている。tarball は `dist/`（commonjs / esm）と `src/` の TypeScript だけで、dependencies は無い。install 時の lifecycle
  script は `prepare`（`tshy && bash scripts/build.sh`）だけで、registry install では走らない。JS に`child_process` / `eval` / ネットワークの参照は無い。入るのは vscode-e2e の dev 依存の下だけ
- `js-yaml` 5.4.3 → 5.5.0 と `argparse` 3.0.4（`vitaly`）: `js-yaml@5` は override（`js-yaml@4` だけ）の対象外。`fromCharCode` の
  増加は YAML の escape の処理
- `selenium-webdriver` 4.49.0 → 4.54.0、`@redhat-developer/page-objects` / `locators` 1.26.0、`got` 16.2.0、`ws` 8.23.0、
  `brace-expansion` 5.1.0、`yargs` 18.2.0 ほか: パターンの増加は selenium の BiDi の仕様 URL・新 API、got の RFC 参照で、
  いずれも upstream の機能追加。`ws` 8.23.0 は override `ws: ^8.21.0` の内側、`brace-expansion` 5.1.0 は override
  `brace-expansion@5: ^5.0.12` の内側で、どちらも既知の advisory の範囲の外

### #3964 `@testing-library/user-event` 14.6.12 → 14.6.13

provenance 付き（`testing-library/user-event`）。number input 1 つの form で Enter が submit する修正だけ。

## 結果

lock を触る bot PR が 11 本あるので、ADR-3915 と同じ条件で 1 本ずつマージした。

- **マージの条件**: PR の merge-base と、その時点の `origin/main`（毎回 `git fetch` した後）とで、`pnpm-lock.yaml`・
  `pnpm-workspace.yaml`・ルートと `packages/*` の `package.json` が同一であること。違えば `@dependabot rebase` を頼み、新しい
  head の CI を待った
- **版の照合**: 新しい head が main の lock に無い版を足すとき、それがトリアージで分析した版の内側にあること。外側の版が
  あればマージを止めて分析し直した
- head は `--match-head-commit` で固定し、マージの直前にもう一度 fetch して条件を確かめ直した。required check が green で、
  mergeStateStatus が `CLEAN` であることも前提にした
- **事後の照合**: `main` の ruleset は strict でないので、最後の fetch とマージの間に main の lock が動いてもマージは通る。
  マージのたびに、マージでできた main の commit の `pnpm-lock.yaml` が PR の head の lock と同一であることを確かめた
  （Design Doc の PR で CodeRabbit の指摘から足した手順）。12 本すべてで同一だった

条件の確認、rebase の依頼、CI の待ち、マージ、事後の照合はスクリプトで 1 本ずつ回し、条件を 1 つでも外れたら止めた。#3950 は
lock を動かさないので rebase なしで入り、#3951 もその後 rebase なしで入った。残りの 10 本は前の PR が lock を動かしたので
rebase した。12-02 の 10:50 から 15:23 UTC までかかった。

bot PR 12 本を入れた後の main（`ee8f3127`）で `pnpm install --frozen-lockfile` が通った。rebase で docs-site の transitive の版
（`devalue`）が動いたので、同じ main で docs-site のビルドもやり直し、81 ページを出力して成功した（WARN はトリアージ時と同じ
2 件）。

### rebase で動いた 6 版

Dependabot の rebase は、その時点の registry で版を解決し直す。11-24 から 11-25 に公開された版が 7 日の cooldown を抜け、
5 本で分析した版の外側の版が入った。どれもトリアージと同じ手順（publisher / provenance、lifecycle script、dependencies、
maintainer、tarball の差分、パターンの出現数）で分析し直した。

| PR    | 版                                                 | 経路                                                         | 公開  | 分析の結論                                                                                                                                                                                                                                        |
| ----- | -------------------------------------------------- | ------------------------------------------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #3952 | `tinyexec` 1.3.1 → 1.4.0                           | `vitest` の下                                                | 11-24 | trusted publishing（provenance は `tinylibs/tinyexec` の `npm-publish.yml`、tag `1.4.0`）は同じ。依存・lifecycle script の増減なし。`inheritEnv` オプションと行単位の出力の追加                                                                   |
| #3952 | `@types/estree` 1.0.10 → 1.0.11                    | `estree-walker` の下                                         | 11-25 | DefinitelyTyped の `types` が publish。`sourceType` の型を `SourceTypeMap` に切り出しただけ                                                                                                                                                       |
| #3957 | `devalue` 6.0.3 → 6.0.4                            | `astro` の下（docs-site）                                    | 11-24 | trusted publishing（`sveltejs/devalue` の `release.yml`）は同じ。`String.prototype.isWellFormed` が無いエンジン向けの代替処理とそのテストだけ。既知の advisory はどれも 5.9.2 以前                                                                |
| #3958 | `lucide-react` 1.78.0 → 1.80.0（直接の bump）      | app                                                          | 11-25 | 1.79.0・1.80.0 とも trusted publishing（`lucide-icons/lucide` の `ci.yml`）。中核の module（`Icon`・`createLucideIcon`・`context`・`DynamicIcon`）の差分は版とライセンスの banner だけで、増えたのは icon の module                               |
| #3959 | `@anthropic-ai/sdk` 1.13.0 → 1.14.0（直接の bump） | app                                                          | 11-24 | trusted publishing（`anthropics/anthropic-sdk-typescript` の `publish-npm.yml`）と maintainers は同じ。beta の compliance と Google 側のデータ管理の resource、対応する beta のエラークラスの追加だけ。ADR-2671 の assumptions（`^1.`）は成立する |
| #3963 | `@types/node` 26.6.6 → 26.6.10                     | vscode-e2e の `@types/selenium-webdriver` / `@types/ws` の下 | 11-25 | DefinitelyTyped。型定義の修正だけ（`readonly KeyUsage[]` など）。root の `@types/node` は 26.6.6 のまま                                                                                                                                           |

最初の #3952 で kompiro に確認し、「同じ手順で分析して low ならマージを続け、low でない版か新しいパッケージ名が出たら止める」と
決めた。残りの 4 本はこの判断で分析してマージした。新しいパッケージ名は出なかった。

Dependabot が rebase の依頼に答えないことが 3 回あった（#3955・#3961・#3963）。もう一度頼むと rebase された。

### 差し替え PR の lock

3 本とも bot PR を全部入れた後の main を merge して lock を作った。

- #3972（`dompurify`）: main の lock から `pnpm install --lockfile-only` で作り直した。新しく入る版は無く、`dompurify@3.4.18`
  だけが消えた（3.5.0 は #3960 の `monaco-editor` 経由で既に lock にあった）
- #3973（`knip`）: `--lockfile-only` で作り直すと、`^6.48.0` が cooldown の内側の `knip` 6.49.0（11-27 公開）と `oxc-parser`
  0.160.0 系に解決された。ADR-3915 の #3916 と同じく、bot PR #3956 の lock の差分を main の lock に 3-way で当てた
  （`git merge-file`）。新しく入る版は分析した `knip` 6.48.0 と `unbash` 6.0.5 だけ
- #3976（`oxlint`）: 同じく #3962 の lock の差分を当てた。新しく入る版は `oxlint` 1.95.0 とその binding だけ

3 本とも `--frozen-lockfile` が通り、`--lockfile-only` で lock が動かないことを確かめた。

### #3976 の修正と Design Doc とのずれ

Design Doc は「直すには 7 ファイルの依存配列と effect の書き方を変える必要があり、app の挙動に触れる」と見込んでいた。実際の
修正は次のとおりで、挙動が変わるのは error 2 件の書き換えとバグの修正 1 件だけだった。

- warning 9 件のうち 8 件は `exhaustive-effect-dependencies` だった。6 件は依存を意図して省き `react-hooks/exhaustive-deps` を
  抑止していた箇所で、1.95 は同じ箇所を新しい規則名で報告するので、抑止に新しい規則名を足した（#2784 と同じ形）。
  `useHistoryNavigation` の 2 件は、本体では読まずに再実行のきっかけとして依存に置いた `fileWaitEnded` を「余分な依存」と
  報告したもので、理由を書いて抑止した。`.oxlintrc.json` は変えていない
- error 2 件は書き換えた。`useDebouncedCompile` は render 中に ref を読んでいた再コンパイルの counter を state にした。
  `useResolvedCompareSource` は I/O の要らない解決（source なし、file の source）を effect からではなく render 中に合わせる
  ようにした。snapshot の読み込みは effect に残した
- 残る warning（`memo-dependencies`、`useViewSvg`）は、抑止コメントに隠れた本物のバグだった。entity view の memo が
  `selectedFacets` を依存に持たず、facet の選択を変えても開いている entity view が古い overlay のままだった。直して回帰テストと
  `karasu` の patch の changeset を付けた
- ローカルレビューで、足した `selectedFacets` が呼び出し側（`useSystemView`）で render ごとに作り直される配列だと分かった。
  そのままでは entity view が打鍵のたびに作り直されるので、path と同じく中身の文字列（`selectedFacetsKey`）を依存にした。
  同じ問題を持つ All-layers の memo と export の getter は差分の外なので #3974 に、`useResolvedCompareSource` の doc comment
  の食い違いは #3975 に回した

## 却下した案

### #3962 を保留する

**却下**。ADR-2773 が誤りだったと記録した理由と同じで、保留しても次の oxlint の bump で同じ 11 件で落ちるだけになる。

### 修正だけを先に別 PR で入れ、その後 #3962 をそのままマージする

**却下**（kompiro の判断）。`.oxlintrc.json` を変えずに済んだ今回は取れる順序だったが、前例（ADR-2333・#2784）どおり、bump と
修正を 1 本の差し替え PR にした。

### #3954 を bot PR のままマージし、override の floor は後で上げる

**却下**。override が宣言を置き換えるので、bot PR だけでは実効レンジの floor が GHSA-hrxw-jjj6-2g2j（`< 3.5.0`）の範囲に残る
（ADR-3915 の #3899 と同じ）。

### #3973 の lock を `--lockfile-only` で解決し直す

**却下**。cooldown の内側の `knip` 6.49.0 が入り、分析した版から外れる。

### rebase で繰り上がった版を、分析した版に戻す差し替え PR で入れる

**却下**。ADR-3915 と同じ理由。繰り上がった版はどれも cooldown を抜けており、分析し直した結果は low だった。

## 対象外の観測

- トリアージの後に security alert が続けて開いた（#109 が 12-01、#110〜#131 が 12-02）。ADR の時点で open な alert は 23 件で、
  どれも今回の bump では解消しない。app と CLI の runtime に入る経路は無い。`minimatch` だけは VS Code 拡張の runtime に入る
  （下記）。ほかは dev 依存（vscode-e2e の ExTester・`@vscode/test-cli`、`c8`、`mocha` など）からだけ入る:
  - `tar` 7.5.23（ExTester の下）: high 17 件と medium 1 件（#110・#115〜#131、多くは `< 8.0.0`）。#3963 は `tar` を 7.5.22 から
    7.5.23 に動かしたが、どちらも範囲の内側にある
  - `cross-spawn` 7.0.6（`execa` 経由の `clipboardy` / `run-jxa`、`foreground-child` 経由の `c8` / `glob` 10）: critical 1 件（#112、
    `>= 7.0.0, < 7.1.0`）
  - `glob` 13.0.6 / 10.5.0: #109（GHSA-qxr8-q827-836c）と #111（トリアージで書いた GHSA-3g3m-2fjr-6pw4）
  - `minimatch` 10.2.6 / 9.0.9: #106 と #113。10.2.6 は `vscode-languageclient` 11.0.1 の依存でもあり、`vscode-languageclient` は
    packages/vscode の `dependencies` で拡張に bundle されるので、この経路は VS Code 拡張の runtime に届く
  - `tar` の修正版（8.0.0 以降、#125 は 8.0.2 以降。#123 だけは 7.x の 7.5.24 で直り、11-26 公開）と `cross-spawn` の修正版
    （7.1.0 以降、11-28 以降の公開）は、まだ 7 日の cooldown の内側にある。`glob` と `minimatch` は cooldown を抜けた修正版
    （`glob` 13.0.7 / 14.0.6、`minimatch` 11.0.8 以降）が既にある。#111 の `glob` 13.0.6 の経路は lock を更新すれば 13.0.7 に
    上がるが、#109 は 14.0.6 が要り、`glob` 10.5.0 と `minimatch` 9.x / 10.x の経路は利用側の major のレンジが止めている。
    どれも `/hane:security-alert` で扱う
- #3963 は `ws` を 8.21.3 から 8.23.0 に動かし、その時点で開いていた alert #114（GHSA-37g9-w4hg-h9qr、`>= 8.0.0, < 8.23.0`）が
  解消した。`pnpm-workspace.yaml` の override `ws: ^8.21.0` の floor はこの範囲と交差しているので、`.claude/rules/dependabot.md`
  「Security alert 時は advisory の脆弱範囲を override / 宣言レンジと突き合わせる」に従い、上の alert と合わせて floor を上げる
- `vscode-extension-tester` 8.29.0 で WebView E2E は VS Code 1.147 で走り、`engines.vscode` の floor 1.140 では走らなくなった。
  floor の扱いは #3070 で決める
- cooldown の内側にあった版（`knip` 6.49.0、`vscode-extension-tester` 8.30.0）は次回以降の bump になる
- Dependabot の rebase が版を解決し直すので、今回も 12 本中 5 本で分析の外の版が入った。ADR-3915 の観測と同じで、マージに
  時間がかかるほど外れやすい
