---
id: TPL-976
title: "E2E テストは fixture が状態 / 環境 / 後始末をすべて所有し、リーク経路を post-merge で監視する"
status: active
date: 2026-05-10
applicable_to:
  - "Playwright や VS Code ExTester 等を使った E2E テストの追加・修正"
  - "テスト間で共有される storage（OPFS / localStorage / cookie / 一時ファイル）に書き込むフロー"
  - "navigator.language / timezone / 環境変数など runner 依存の変数に挙動が左右される assertion"
  - "アプリが外部ホスト（Web フォント・CDN など）へ出すリクエストに、ページの load 完了が左右される E2E"
known_consumers:
  - opfs-fixture
  - editor-fixture
  - network-fixture
related_to:
  - TPL-219
discovered_from:
  - issue: "#976"
  - issue: "#1006"
  - issue: "#1007"
  - issue: "#1271"
  - issue: "#3249"
  - root_cause_file: "packages/e2e/fixtures/opfs.ts"
  - root_cause_file: "packages/app/src/styles/web-fonts.css"
topic: testing
scope:
  packages:
    - e2e
    - vscode-e2e
---

# TPL-976: E2E テストは fixture が状態 / 環境 / 後始末をすべて所有し、リーク経路を post-merge で監視する

## 観点

E2E スイートが「個別実行では通るが full-run で落ちる」状態になる主因は **テスト間でのリーク**。具体的には:

1. **共有 storage の状態リーク** — OPFS / localStorage / cookie / 一時ディレクトリなど、worker を跨いで残るストレージに前のテストの残骸が残る
2. **環境変数のドリフト** — `navigator.language` / timezone / locale など runner ごとに異なる値が assertion に紛れ込む。runner から外部ホストへの通信も同じ軸の環境値で、応答の遅れがそのままテストの失敗になる
3. **可視化されない flake** — PR-gated でしか E2E が動かないと、main にマージ後の flake 増加が誰にも見えない

karasu の `opfs` fixture は `wipe()` / `seed()` を提供しているのに、72 箇所の `page.goto("/")` が fixture を経由せずブートしていた（#1006）。`anthropic` fixture（Chat の E2E 用。#3978 で撤去）は `karasu-locale=en` を pin していたが `opfs` fixture には同等の処理が無く、`navigator.language=ja` の runner で英語文字列の assertion が落ちていた（#1007）。両方とも「fixture に集約すべき責務が個別 spec に分散していた」結果。

#3249 では、アプリが CSS の `@import` で Google Fonts を読んでいたため、runner からの通信が詰まった 1 回でページの `load` イベントが 15 秒を超えても発火せず、フォントと無関係なテストが `page.goto` で落ちた。外部ホストへの通信を fixture が持っていなかった（どの spec も止めていなかった）のが原因で、上の 2 件と同じ形をしている。

## 想定される失敗モード

- **個別実行では通り、full-run で落ちる**（実行順序や直前テストの残骸に依存）
- **特定の runner / OS / locale でだけ落ちる** が、開発者の手元では再現しない
- 失敗が **`flaky` として retry-pass で隠蔽** され、`failed` カウントには現れない（実は壊れているのに見えない）
- post-merge には CI が走らないため、flake が **時間とともに静かに蓄積** する

## チェックリスト

E2E テスト / 共通 fixture を追加・修正するとき、以下を確認する:

- [ ] テスト本体が **`page.goto()` 直接呼び出しではなく fixture 経由** でブートしているか（必ず `wipe()` → `seed()` のライフサイクルに乗る） [guard: `scripts/lint/no-direct-page-goto.test.ts`]
- [ ] runner 依存の環境値（`navigator.language` / locale / timezone / 認証 token / feature flag / 外部ホストへの通信）が **fixture 側で pin** されているか。i18n 等を意図的に test する spec のみが opt-out できる構造か
- [ ] テスト終了時に fixture が **状態を破棄** するか（次のテストが前のテストの状態を見ない保証がある）。`afterEach(cleanup)` を含む
- [ ] flake が `flaky` retry-pass として **隠蔽されていない** か。CI ログで retry 発生数を可視化しているか [guard: `scripts/ci/e2e-retries-policy.test.ts`, `scripts/ci/e2e-commands-policy.test.ts`, `scripts/ci/playwright-flaky-summary.ts`]
- [ ] **post-merge / nightly** で E2E が走る経路があるか。PR-gated だけだと main の flake が見えなくなる [guard: `scripts/ci/e2e-suite-nightly-policy.test.ts`]

## 既知の対処パターン

- 既存 fixture（`opfs.ts` の locale pin。#1007 で Chat 用の `anthropic` fixture に倣って足した）を**テンプレートとして他 fixture にコピー**する。新しい環境変数 / 状態軸を追加するときは、すべての fixture に同期して入れる（→ TPL-219 の parallel-implementation parity と同じ思想）
- アプリが外部ホストへ出すリクエスト（Web フォント等）は、全 fixture の土台になる auto fixture で `context.route()` して空の応答を返す（`packages/e2e/fixtures/network.ts`、#3249）。新しい fixture は `@playwright/test` ではなくこの土台を extend する
- `page.goto("/")` の直接利用を **lint で禁止** し、fixture 経由必須にする（migration が完了したらルール化する）
- retry-pass を `failed` と同等に扱う集計を追加し、「retry で通ったが flake である」テストに早めに気付く
- nightly cron で main を E2E 実行する。flake が累積する前に検知できる（#976 が `ci: nightly-e2e` ラベルに言及）
- 個別 fixture に閉じない storage（system-level の OPFS / 一時 dir）は **playwright worker 単位の isolation** を再確認する（worker pool 内での同時アクセス事故を防ぐ）

## 関連テスト

- `packages/e2e/fixtures/opfs.ts` / `opfs.smoke.spec.ts`
- `packages/e2e/fixtures/network.ts` / `tests/fixtures/network.smoke.spec.ts` — Google Fonts へのリクエストがスタブで答えられることを確認する
- `packages/e2e/fixtures/README.md` — fixture 利用方針
- `scripts/ci/playwright-flaky-summary.ts` — Playwright JSON report を解析して retry-pass（flaky）テストの数を `$GITHUB_STEP_SUMMARY` の表と `::error::` annotation に出す。再試行が 1 回でもあった、再試行を設定した project がある、report が読めない、のどれかなら失敗する（チェックリスト項目 4）。`e2e.yml` / `e2e-nightly.yml` の "Surface flaky retry-passes" ステップから、キャンセルされていない run で実行。nightly の tracker は、これが失敗した run では閉じない（gap GT13-2 / #1271）
- `scripts/ci/e2e-retries-policy.test.ts` — E2E の root（test runner に依存する、root 以外の package と、runner の設定ファイルの置き場。repo の root に設定ファイルがあれば
  repo 全体）にある追跡ファイルと root の package.json を構文木で読む（YAML は key で読む）。
  `retries` の key（引用符付きも含む）・呼び出し・代入が literal の 0 で終わらなければ落とす。変数・式・shorthand・
  `0 || 2` も落とし、runner 以外の helper の option でも落とす（定数で `test.describe.configure` へ運べるため）。
  ちょうど `retries` だけの文字列も、変数で key へ運べるので落とす。
  `testInfo.retry` や `currentRetry()` のように、何回目の実行かを property から読むコードも root の中では落とす（再試行のときだけ通る
  テストを書けないように）。
  `testInfo.retries` のような設定の読み出しだけは通す。repo のすべての追跡ファイル（散文を除く）で `--retries` の 0 以外の値と
  `--last-failed` を、workflow で retry の action（`uses:` の名前に `retry`、`max_attempts` / `retry_on`）と run の
  再実行（`gh run rerun`、`rerun-failed-jobs` / `/rerun` の API）を落とす。`??=`・`+=`・`++` のような書き込みも落とす。
  実行しないと分からない key と、走査の外のモジュールから import した設定は読めない。Playwright では
  `playwright-flaky-summary.ts` が実行結果から捕まえ、Mocha（vscode-e2e）には届かない（チェックリスト項目 4）
  retry が常に 0 なら retry-pass は起きず、数える retry も無い。`toPass` や vscode-e2e の「File: Open File...」の 3 回の再試行のような、テストの中の操作の
  再試行は見ない
- `scripts/ci/e2e-commands-policy.test.ts` — CI が E2E を 1 回だけ走らせることを固定する。workflow と composite action の step のうち、
  E2E の package・そのディレクトリ・runner の名前を書いたものと、全 package のテストを走らせるものは、この test に並べた
  コマンドと完全に一致しなければ落とす（`cmd || cmd`、ループ、`working-directory` からの実行、scope を省いた `--filter e2e` も落ちる）。action の入力、`env:`、matrix の値に起動のコマンドを書くことも許さない。suite は 1 job に 1 つまでで、
  job と step に `continue-on-error` を許さない。Playwright の後には `playwright-flaky-summary.ts` が
  `if: ${{ !cancelled() }}` で走ること、package の script が決めたとおりで、runner のファイルの起動がループや条件の中に無いこと、ほかの追跡ファイル（散文と test を除く）が
  E2E の package 名やディレクトリを書くときは一覧に足させ、その中に起動のコマンドが無いことも見る。どの名前も書かず、実行時に組み立てたコマンドには届かない（チェックリスト項目 4）
- `scripts/lint/no-direct-page-goto.ts` — `packages/e2e/tests` / `packages/vscode-e2e/tests` 配下の `page.goto(...)` 直接呼び出しを検出して fail させる lint（fixture 経由のブートを強制。チェックリスト項目 1）
- `scripts/lint/no-direct-page-goto.test.ts` — 上記 lint の scanner テスト：実 repo の両ディレクトリに違反が 0 件であること、`page.goto` の各表記を検出し `pages.goto` やコメントは誤検出しないこと（`regression rehearsal`）、`packages/e2e/fixtures` は走査対象外であること（`fixture exemption`）
