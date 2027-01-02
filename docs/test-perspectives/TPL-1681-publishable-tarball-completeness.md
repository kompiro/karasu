---
id: TPL-1681
title: "publish するパッケージの tarball は実行に必要な build 成果物だけを含み、テスト・型・sourcemap を除外する"
status: active
date: 2026-06-18
applicable_to:
  - "npm / レジストリに publish するパッケージ（CLI・ライブラリ・拡張など、外部に配布される成果物）"
  - "`files` ホワイトリスト / `.npmignore` で配布物の中身を制御するパッケージ"
  - "build 出力ディレクトリ（`dist/` 等）が gitignore され、test / 型 emit と混在しうるパッケージ"
known_consumers:
  - karasu-cli
discovered_from:
  - issue: "#1681"
  - root_cause_file: "packages/cli/package.json"
  - issue: "#3017"
  - issue: "#3138"
  - issue: "#3015"
related_to:
  - TPL-1024
topic: build
scope:
  packages:
    - cli
    - core
    - vscode
---

# TPL-1681: publish するパッケージの tarball は実行に必要な build 成果物だけを含み、テスト・型・sourcemap を除外する

## 観点

外部に配布されるパッケージは、**「ソースに何があるか」ではなく「tarball に何が入るか」** で評価する。配布物には実行に必要な build 成果物（バンドル / コンパイル済み JS / 必要な型定義・アセット）が**漏れなく**含まれ、かつテスト JS（`*.test.js`）・テスト専用の型定義・sourcemap・dev 専用ファイルは**含まれない**必要がある。

特に build 出力ディレクトリ（`dist/` / `out/`）を `files: ["dist"]` のように**ディレクトリまるごと** glob で指定するのは危険。その glob は「`dist/` の中身が配布物そのものである」ことを暗黙に信用しているが、`dist/` は gitignore された作業ディレクトリであり、`tsc`（`--noEmit` 抜き）や IDE が混ぜ込んだ stale な emit が紛れ込むと、それも一緒に publish される。配布物が単一バンドルなら `files` を**その 1 ファイル**に固定し、複数成果物でも emit の種別（`*.js` のみ等）まで絞って、`dist/` の hygiene に依存しない**決定論的**な配布面にする。

publish 前の `npm pack --dry-run`（Tarball Contents）が、配布面の唯一の信頼できる検証手段。

## 想定される失敗モード

- build を含めず publish してしまい、`npx <pkg>` が `could not determine executable to run` で失敗する（#1681 の `karasu@0.0.1`: tarball が `package.json` + `README` のみ）
- `files: ["dist"]` のまま、手元 / CI の `dist/` に残った `*.test.js` / `*.d.ts` / `*.map` が tarball に混入する。利用者のインストールサイズが膨らみ、テストコードや内部実装が意図せず配布される
- ローカルでは `npm pack` が正しく見えるのに、別環境（stale dist が残った CI / 開発機）で publish すると中身が変わる — **環境依存で非決定的**な配布面
- `bin` / `main` / `exports` が指す先が `files` に含まれず、install しても entry point が存在しない

## チェックリスト

publish 対象パッケージを追加・変更するとき、以下を確認する:

- [ ] `npm pack --dry-run` の Tarball Contents を実際に確認したか（ソースの存在ではなく tarball の中身で判断する） [judgment]
- [ ] `files` がディレクトリまるごとの glob（`["dist"]`）になっていないか。単一バンドルなら `dist/index.js` のように成果物そのものを列挙する
- [ ] `bin` / `main` / `module` / `exports` / `types` が指す全ファイルが `files` に含まれているか
- [ ] tarball にテスト JS（`*.test.js`）・テスト型定義・不要な sourcemap・dev 専用ファイルが含まれていないか [guard: `scripts/ci/publishable-tarball-policy.test.ts`]
- [ ] `dist/` に stale な emit を混ぜた状態で `npm pack --dry-run` しても、配布物が変わらないか（決定論性） [guard: `scripts/ci/publishable-tarball-policy.test.ts`]

## 既知の対処パターン

- **`files` を成果物ファイル単位で列挙する**（#1681 の修正パターン）。esbuild 単一バンドルなら `files: ["dist/index.js", "THIRD_PARTY_NOTICES.md"]`。`dist/` の中身に依存せず決定論的になる
- `package.json` の `files` / `bin` を読み、退行を検出する**ユニットテスト**を置く（`packages/cli/src/packaging.test.ts`）。`files` が再びディレクトリ glob に戻る、bin の指す先が `files` から外れる、を assert で防ぐ
- build を `dist/` の clean から始める（`rm -rf dist && …`）と dev の hygiene は上がるが、`files` 限定ほど決定論性は強くない。両者は併用可。`files` をファイル単位で書けないパッケージ（core）は、`prepack` で空にしてから build する（#3797）
- 複数成果物を tsc で出すパッケージ（core 等）は `tsconfig.build.json` で `*.test.ts` を `exclude` し、emit 対象を絞る
- **配布用 build に専用 entry を持たせ、読まれない部品を build 時に締め出す**（#3138）。`karasu serve` はエディタを表示しないので、serve 用 build の entry（`packages/app/src/serve-main.tsx`）は Monaco を読まない。`vite.serve.config.ts` の plugin が module graph に `monaco-editor` が入ったら build を失敗させるので、import が 1 つ増えても黙って 16MB に戻らない

## 関連テスト

- `scripts/ci/publishable-tarball-policy.test.ts` — チェックリスト 4 のガード。private でない workspace パッケージを列挙し、`files` が出荷するディレクトリにテスト JS / TS・spec・テスト型定義・sourcemap の probe を置いて `pnpm pack --dry-run` に入るかを見る。覆うのはこの名前の付くファイル種別だけで、任意の dev 専用ファイル（スクリプト・設定など）は名前を置けないためガードの外（判断で確認する）。`karasu-vscode` は private で npm に出さず、`.vsix` の中身は `.vscodeignore` が決めるので、このガードの対象集合に入らない。チェックリスト 5 項目目（stale な emit）は、同じ列挙のうち git が無視するディレクトリ（build の出力）に、消えた module の emit に見立てたファイルを置いて見る。pack がそのディレクトリを空にしてから詰め直すパッケージだけを、理由つきの表で除く。`@karasu-tools/core` は `files` に `dist` をまるごと載せるので、`prepack` が `dist/` を空にしてから build し、テストは core の `prepack` を実際に走らせて確かめる（[#3797](https://github.com/kompiro/karasu/issues/3797)）。git が追跡するディレクトリ（`icons` など）は、残ったファイルが `git status` に出るので対象にしない。追跡するディレクトリの下にある無視されたディレクトリは見分けないので、build の出力は `files` に直接書く
- `packages/cli/src/packaging.test.ts` — `files` がバンドルとプレビュー app（`dist/app/`）と資料（`dist/reference/`、#3015）に固定され、`bin` がその成果物を指すことの回帰ガード
- `packages/cli/pack/serve-from-tarball.test.ts`（`pnpm --filter ./packages/cli run test:pack`）— 実際の tarball の中身を検査する（app が入る、sourcemap と Pages 専用ファイルと Monaco の worker が入らない）。#3017 では `karasu serve` が要る app の build が tarball に入っていなかった。#3015 からは、tarball の `karasu reference` がこのコミットの資料を出すことも見る
- `packages/sandbox-skill/pack/skill-from-zip.test.ts`（`pnpm --filter @karasu-tools/sandbox-skill run test:pack`）— 展開した skill の ZIP だけで、CLI・資料・`setup.mjs`・`handover.mjs`・ビューアーが動くことと、notices がビューアーの全パッケージを名指すことを見る（#4569）
- `scripts/skills/karasu-skills-package.test.ts` — `karasu-skills packed tarball` で実際に pack した tarball を検査し、plugin manifest と全 skill のソースが入ること、stamping script とそのバックアップが入らないことを assert する
- AT: `docs/acceptance/1681-cli-pack-only-bundle.md`（`files` の allowlist と `bin` を `packages/cli/src/packaging.test.ts` で確かめる。`npm pack --dry-run` の目視確認は置かない）

## 関連 TPL

- [TPL-1024](TPL-1024-dev-vs-packaged-mode-parity.md): dev tree と packaged レイアウトの parity。あちらは **packaged モードでの path 解決**（配布後にファイルがどこにあるか）を扱い、本 TPL は **tarball に何を入れる / 入れない**（配布物の中身そのもの）を扱う。配布物が dev 環境と乖離して壊れる、という同系統の失敗の表裏。
