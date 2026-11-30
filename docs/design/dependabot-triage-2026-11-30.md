# Dependabot トリアージ 2026-11-30

- **日付**: 2026-11-30
- **ステータス**: 検討中
- **関連**:
  - 対象 Dependabot PR: [#3950](https://github.com/kompiro/karasu/pull/3950) 〜 [#3964](https://github.com/kompiro/karasu/pull/3964)（15 件）
  - 前回トリアージ: [ADR-3915](../adr/3915-dependabot-triage-2026-11-23.md)（rebase で版が繰り上がった 3 本を分析し直した記録を含む）
  - `dompurify` の override の経緯: [ADR-2115](../adr/2115-dependabot-security-2026-07-22-second-batch.md)、[ADR-2404](../adr/2404-dependabot-security-2026-08-08.md)、[ADR-3002](../adr/3002-dependabot-security-2026-09-30.md)、ADR-3915（#3917 で floor を `^3.4.18` に上げた）
  - VS Code floor の方針: [ADR-2562](../adr/2562-dependabot-triage-2026-08-17.md)、[ADR-2782](../adr/2782-vscode-floor-capped-by-extester.md)（ExTester の `vscode-max` を上限にする）、追随方針の見直し: [#3070](https://github.com/kompiro/karasu/issues/3070)
  - SDK の assumptions: [ADR-2671](../adr/2671-dependabot-triage-2026-08-31.md)（`^1.`）
  - `@babel/parser` の assumptions: ADR-3915（`^8.`）
  - lint の bump に修正を同梱した前例: [ADR-2333](../adr/2333-dependabot-triage-2026-08-04.md)、[ADR-2773](../adr/2773-dependabot-triage-2026-09-08.md)（同梱を一度却下し「この却下は誤りだった」と記録）
  - 判定語彙: [ADR-2474](../adr/2474-dependabot-replacement-pr-vocabulary.md)

## 背景・課題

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

## リスク分析の方法

bump 種別を問わず 15 件すべてで次を確かめた。15 件の merge-base はすべて現在の main（`a54315d0`）と一致する。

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
- **公開からの経過時間**: to 版の公開はどれも 2026-11-23 18:41 UTC 以前で、起票時点で 7 日の cooldown を抜けている

## 一覧

| PR    | 依存                                            | from → to          | 種別         | 対象                      | CI    | リスク | 推奨                                        |
| ----- | ----------------------------------------------- | ------------------ | ------------ | ------------------------- | ----- | ------ | ------------------------------------------- |
| #3950 | `actions/create-github-app-token`               | 3.3.0 → 3.4.0      | minor        | workflow（low-pr-merger） | green | low    | 採用（そのままマージ）                      |
| #3951 | lsp group（`vscode-languageserver` 他）         | 11.0.0 → 11.0.1 他 | patch        | lsp / vscode（runtime）   | green | low    | 採用（そのままマージ）                      |
| #3952 | vitest group（`vitest`、`@vitest/coverage-v8`） | 5.1.0 → 5.1.1      | patch        | 全 package（dev）         | green | low    | 採用（そのままマージ）                      |
| #3953 | `tailwind-merge`                                | 3.7.0 → 3.7.1      | patch        | app（runtime）            | green | low    | 採用（そのままマージ）                      |
| #3954 | `dompurify`                                     | 3.4.18 → 3.5.0     | minor        | app（runtime）            | green | low    | 採用（**差し替え PR**、floor も上げる）     |
| #3955 | `oxfmt`                                         | 0.79.0 → 0.80.0    | minor        | root（dev）               | green | low    | 採用（そのままマージ）                      |
| #3956 | `knip`                                          | 6.45.1 → 6.48.0    | minor        | root（dev）               | red   | low    | 採用（**差し替え PR**、`knip.json` も直す） |
| #3957 | `astro`                                         | 7.4.12 → 7.4.13    | patch        | docs-site（dev）          | green | low    | 採用（そのままマージ）                      |
| #3958 | `lucide-react`                                  | 1.76.0 → 1.78.0    | minor        | app（runtime）            | green | low    | 採用（そのままマージ）                      |
| #3959 | `@anthropic-ai/sdk`                             | 1.9.0 → 1.13.0     | minor        | app（runtime）            | green | low    | 採用（そのままマージ）                      |
| #3960 | `monaco-editor`                                 | 0.57.0 → 0.58.0    | minor（0.x） | app（runtime）            | green | low    | 採用（そのままマージ）                      |
| #3961 | `@babel/parser`                                 | 8.1.2 → 8.1.3      | patch        | root（dev）               | green | low    | 採用（そのままマージ）                      |
| #3962 | `oxlint`                                        | 1.94.0 → 1.95.0    | minor        | root（dev）               | red   | low    | 採用（**差し替え PR**、11 件の修正を同梱）  |
| #3963 | `vscode-extension-tester`                       | 8.28.1 → 8.29.0    | minor        | vscode-e2e（dev）         | green | low    | 採用（そのままマージ）                      |
| #3964 | `@testing-library/user-event`                   | 14.6.12 → 14.6.13  | patch        | app（dev）                | green | low    | 採用（そのままマージ）                      |

サプライチェーンの観点では 15 件すべて low。推奨が「そのままマージ」でないのは、CI を通すのに bot の diff の外側の変更が要る
3 件（#3954・#3956・#3962）だけである。

## PR ごとの分析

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
入れる**ことを推奨する。`@dependabot ignore` は設定しない。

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
1 コミットにした差し替え PR で入れる**ことを推奨する。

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

### #3958 `lucide-react` 1.76.0 → 1.78.0

provenance 付き（`lucide-icons/lucide`）。icon の追加（`box-dashed` / `graph-path` など）と、global icon config の `size` /
`strokeWidth` に文字列を許す修正。増えたファイルは icon のモジュールだけ。

### #3959 `@anthropic-ai/sdk` 1.9.0 → 1.13.0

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
bump を 1 コミットにした差し替え PR で入れる**ことを推奨する。`@dependabot ignore` は設定しない。修正が app の挙動に触れるので、
この差し替え PR は依存更新の PR の中でも app のテスト・E2E を確かめてからマージする。

ADR-2773 で同梱が強制になった理由は、oxlint の設定（`.oxlintrc.json`）を新しい版でしか通らない形に変える必要があったことだった。
今回は設定を変えずに済む見込みで、その場合は修正だけを先に別 PR で入れ（1.94 の lint も通る）、その後 #3962 をそのままマージする
順序も取れる。これを代案とする（下記「未解決の問い」）。今回は保留しない。保留すると、次の oxlint の bump でも同じ 11 件で
落ちるだけで、判断を先送りするにすぎない。

### #3963 `vscode-extension-tester` 8.28.1 → 8.29.0

vscode-e2e の dev 依存。8.29.0 から trusted publishing に移った（attestation は `redhat-developer/vscode-extension-tester` の
`auto-release.yml`）。機能は TypeScript のテストを optional peer の `tsx` で走らせる対応と `EXTENSION_DEV_PATH` の検証。
`child_process` の 4 件増はパッケージに同梱されたテスト（`out/test/typescript.test.js`）の `spawnSync` で、実行時のコードではない。

`supportedVersions` が `1.138.0–1.140.0` から `1.145.3–1.147.0` に動く。karasu の ExTester は `downloadCode("max")` で
`vscode-max` を取るので、WebView E2E は 1.147.0 で走るようになる。`engines.vscode`（`^1.140.0`）は `vscode-max` 以下なので
ADR-2782 の柵（`scripts/ci/vscode-version-policy.test.ts`）は成立し、Validate も ExTester も green。ただし floor の 1.140 は
ExTester の `vscode-min` を下回り、floor の版では E2E が走らなくなる。これは #3070（floor を `vscode-max` に追随させる）への
入力として記録する。8.30.0（11-27 公開）は cooldown の内側にある。

transitive で動くもの:

- `glob` 13.0.6 → 14.0.6、`minimatch` 11.0.9（新しい版）、`path-scurry` 3.0.0、`tar` 7.5.23: isaacs のパッケージで、`glob` /
  `minimatch` / `tar` は今回から trusted publishing。`glob` 14.0.6 は GHSA-3g3m-2fjr-6pw4 のどちらのレンジの外にもあり（lock に残る
  13.0.6 / 10.5.0 は「背景・課題」）、
  `minimatch` 11.0.9 は GHSA-g3hv-75wg-m249（alert #106）の範囲の外
- **`@isaacs/nonrecursive-glob-match` 1.1.0（新しいパッケージ名）**: `minimatch` 11.x が新たに依存する、ReDoS を避けた 1 path
  segment 用の glob matcher。npm での初版は 2026-10-26 と若く、単独 maintainer（`isaacs`）・provenance なし・package.json に
  `repository` が無い。一方で、GitHub の `isaacs/nonrecursive-glob-match` が 2026-03 から存在し、`minimatch` の `v11.0.9` の tag の
  `package.json` がこのパッケージを `^1.1.0` で宣言しており、その `minimatch` は `isaacs/minimatch` の release workflow から
  provenance 付きで出ている。tarball は `dist/`（commonjs / esm）と `src/` の TypeScript だけで、dependencies は無い。lifecycle script は
  `prepare`（`tshy && bash scripts/build.sh`）だけで、registry install では走らない。JS に`child_process` / `eval` / ネットワークの参照は無い。入るのは vscode-e2e の dev 依存の下だけ
- `js-yaml` 5.4.3 → 5.5.0 と `argparse` 3.0.4（`vitaly`）: `js-yaml@5` は override（`js-yaml@4` だけ）の対象外。`fromCharCode` の
  増加は YAML の escape の処理
- `selenium-webdriver` 4.49.0 → 4.54.0、`@redhat-developer/page-objects` / `locators` 1.26.0、`got` 16.2.0、`ws` 8.23.0、
  `brace-expansion` 5.1.0、`yargs` 18.2.0 ほか: パターンの増加は selenium の BiDi の仕様 URL・新 API、got の RFC 参照で、
  いずれも upstream の機能追加。`ws` 8.23.0 は override `ws: ^8.21.0` の内側、`brace-expansion` 5.1.0 は override
  `brace-expansion@5: ^5.0.12` の内側で、どちらも既知の advisory の範囲の外

### #3964 `@testing-library/user-event` 14.6.12 → 14.6.13

provenance 付き（`testing-library/user-event`）。number input 1 つの form で Enter が submit する修正だけ。

## 現時点の方針

1. **そのままマージ（12 件）**: #3950・#3951・#3952・#3953・#3955・#3957・#3958・#3959・#3960・#3961・#3963・#3964
2. **差し替え PR で採用（3 件）**:
   - #3954 → `dompurify` を `^3.5.0` に上げ、`pnpm-workspace.yaml` の override の floor も `^3.5.0` に上げる
   - #3956 → `knip` を `^6.48.0` に上げ、`knip.json` の `ignoreBinaries` から `fc-list` を外す
   - #3962 → `oxlint` を `1.95.0`（exact pin のまま）に上げ、app の 7 ファイルの 11 件を直す

### マージの手順

前回（ADR-3870・ADR-3915）の教訓に従い、ADR-3915 が実際に使った条件で 1 本ずつマージする:

- **マージの条件**: PR の merge-base と、その時点の `origin/main`（毎回 `git fetch` した後）とで、`pnpm-lock.yaml`・
  `pnpm-workspace.yaml`・ルートと `packages/*` の `package.json` が同一であること。squash は PR の lock をそのまま main に置くので、
  同一なら分析した lock が main に入る。違えば `@dependabot rebase` を頼み、新しい head の CI を待つ
- **版の照合**: Dependabot の rebase は版を解決し直す。新しい head が main の lock に無い版を足すとき、それが今回分析した 109 版の
  内側にあること。外側の版があればマージを止め、同じ手順で分析し直して kompiro に確認する（12-01 以降に cooldown を抜ける版、
  たとえば `vscode-extension-tester` 8.30.0 が入りうる）
- head は `--match-head-commit` で固定し、マージの直前にもう一度 fetch して上の条件を確かめ直す。required check が green で、
  mergeStateStatus が `CLEAN` であることも前提にする
- `--match-head-commit` が固定するのは PR の head だけで、main は固定しない。`main` の ruleset は PR に最新の main を
  含めることを求めない（strict でない）ので、最後の fetch とマージの間に別の PR が lock を動かしても、git が conflict なく
  合わせればマージは通る。これは事前の確認では防げないので、**マージのたびに事後に確かめる**: マージでできた main の commit の
  `pnpm-lock.yaml` が PR の head の lock と同一であること（`git diff <PR の head> <マージの commit> -- pnpm-lock.yaml` が空）。
  違えば次の PR に進まず、その main で `pnpm install --frozen-lockfile` を通し、増えた版を今回の 109 版と照合してから続ける
- 差し替え PR 3 本は bot PR を全部入れた後に `origin/main` を merge して lock を作り直し、`--frozen-lockfile` が通ること、
  `--lockfile-only` で lock が動かないことを確かめる
- 全部を入れた後の main で `pnpm install --frozen-lockfile` と docs-site のビルドをやり直す

## 未解決の問い

- **#3962 `oxlint` の扱い**: 推奨は前例（ADR-2333・ADR-2773）どおり、11 件の修正と bump を 1 本の差し替え PR にして今回入れること。
  代案は修正だけを先に入れ、その後 #3962 をそのままマージすること（設定を変えずに済む今回は取れる）。どちらにするかは kompiro の
  判断を仰ぐ
- **#3963 で ExTester の E2E が 1.147 で走るようになる件**: floor（1.140）の版では E2E が走らなくなる。今回の bump は採用し、
  floor の扱いは #3070 で決める、という切り分けでよいか
