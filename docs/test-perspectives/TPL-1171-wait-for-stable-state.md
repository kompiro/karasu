---
id: TPL-1171
title: "E2E の async UI 操作は要求した state ではなく到達した stable state を待ってから assert / 操作する"
status: active
date: 2026-05-10
applicable_to:
  - "Playwright / ExTester で SVG / DOM の状態変化を assertion する E2E テスト"
  - "click / fill / type など input 系の操作と、その結果として再描画される要素の assertion を連鎖させるシーケンス"
  - "Monaco Editor のように非同期 mount / 内部状態が settle する前に keystroke を送るテスト"
known_consumers:
  - editor-fixture
  - playwright-tests
related_to:
  - TPL-1032
  - TPL-2789
  - TPL-976
discovered_from:
  - issue: "#1171"
  - issue: "#976"
  - root_cause_file: "packages/e2e/tests/at-0014-memory-project-mode-unification.spec.ts:Clicking a deploy container switches to System"
  - root_cause_file: "packages/e2e/fixtures/editor.ts"
  - issue: "#2850"
  - root_cause_file: "packages/e2e/tests/at-1479-svg-theming.spec.ts:the diagram follows a theme switch and returns on switching back"
topic: testing
scope:
  packages:
    - e2e
---

# TPL-1171: E2E の async UI 操作は要求した state ではなく到達した stable state を待ってから assert / 操作する

## 観点

E2E で「操作 → 再描画 → assertion」のシーケンスを書くとき、**操作と再描画の間に "stable に達した" シグナル** を挟まないと、再描画途中の transient state を観測してしまい、間欠的に失敗する（flake する）。

代表的な落とし穴:

- `click()` 後すぐに `toHaveClass(...)` する → 再描画完了前に assertion が走り、class がまだ付いていない / 付いてから剥がれた瞬間を見る
- Monaco Editor に `Ctrl+A` → `Delete` → `insertText` を一気に流す → mount / 値の同期が完了する前にキー入力を送り、入力が drop / 重複する（→ TPL-1053 と地続き）
- ナビ後の URL 変化を待たずに次の要素を assert する → 旧画面の DOM を観測する

`expect(locator).toHaveCount(1)` のような Playwright の **auto-retry assertion** は短い揺らぎを吸収できるが、**5s タイムアウトを使い切って落ちる場合は「到達不能」か「再描画で剥がれて戻る race」のどちらか**。timeout を伸ばすのは fix ではなく、stable state の定義 / 待機が間違っているサイン。

#1171 では Deploy → System のクロスナビ後に `[data-node-id="Web"].karasu-highlighted` が toHaveCount(1) で 5s タイムアウトしていた。highlight class が付いて剥がれて再付与される race か、付与経路自体が走っていないかのどちらか。`retries=2` 時代は 3 回目で通っていた事実が「stable state を待っていない」ことの証拠。

## 想定される失敗モード

- **toHaveCount / toHaveClass の auto-retry がタイムアウト** で落ちる（短い flake ではなく決定的な timeout）
- 個別実行・低負荷環境では通り、CI worker 並列度が高いと落ちる
- `retries=2 → 1 → 0` と retry を絞った瞬間に flake が表面化する
- Monaco / 大きな React tree など **mount コストが高い** UI で顕著

## チェックリスト

E2E で UI 状態の assertion / 連鎖操作を書くとき、以下を確認する:

- [ ] click / nav / fill の **直前と直後** に「想定 state に到達した」signal を待っているか（`waitForURL` / `getByRole(..., { name }).waitFor()` / 特定要素の `toBeVisible()` など） [judgment]
- [ ] auto-retry が効く assertion（`toHaveCount` / `toHaveClass` / `toHaveText`）で **timeout を伸ばさず** に通るか。伸ばさないと通らないなら待機点が間違っている可能性が高い [guard: `packages/e2e/fixtures/expect.ts`]
- [ ] Monaco Editor 等の async mount コンポーネントに対しては、**fixture が「ready」を保証する helper** を提供しているか（直接 keystroke を送らない）
- [ ] 「class が付いた瞬間」のような **transient な state** を assertion せず、「**stable な後続状態**」（次の操作が enabled になっている等）で代替できないか検討したか [judgment]
- [ ] retry を 2 → 1 → 0 と段階的に絞ったときに通り続けるか。`retries=0` で通らないテストは **隠れ flake** を抱えている [guard: `scripts/ci/e2e-retries-policy.test.ts`, `scripts/ci/e2e-commands-policy.test.ts`, `scripts/ci/playwright-flaky-summary.ts`]

## 既知の対処パターン

- nav 後の assertion は **URL / aria 状態 / 主要要素の visible** を順に待つ。click 直後に深い DOM の class を見ない
- Monaco に対しては `replaceEditorContent(page, content)` のような **fixture helper** を導入し、内部で「editor が ready」「値が反映された」を待つ。各 spec が個別に Ctrl+A → Delete → insertText を書かない
- transient state を直接 assert したい場合は、**それが stable に維持される条件を作ってから** 観測する（例: 連続した nav の途中ではなく、最終的に止まった位置で highlight を見る）
- flake が出たテストは `test.fixme()` でロックし、**根本原因 issue を立てて hypothesis を 2-3 個書く**（#1171 のスタイル）。`fixme` を雑に外さない
- trace の URL（state を反映する hash）と DOM スナップショットを時系列で突き合わせる。DOM が一度 state を反映した後、hash が変わらないまま DOM だけがそれを失っていたなら、待機の問題ではない（1 枚のスナップショットで食い違っているだけなら、反映前の瞬間を見ている可能性がある）。#1171 と同じアサーションの再発（#2789）は、無関係な再レンダリングが SVG を流し込み直してハイライトを消していた（TPL-2789）
- 比較の**基準値**（操作前に 1 回読んで後で突き合わせる値）も `expect.poll` で「読める値」になるまで待ってから取る。preview が SVG subtree を差し替えた瞬間に detach した要素へ `getComputedStyle` すると `""` が返り、空文字を基準として捕まえると、以降の比較は本来の値と噛み合わず poll がタイムアウトするか（#2850: `at-1479-svg-theming.spec.ts` のテーマ往復）、読み取り失敗どうしの `"" === ""` で偽の一致になる。読めない値はどの判定帯も満たさない表現（例: 輝度を `NaN`）にして、poll が偽の成功で抜けないようにする
- `retries` を絞ったときに落ちるテストは、retry の数だけ「stable 待ちを忘れている」サインなので、retry を増やして治すのではなく fixture / helper を直す

## 関連テスト

- `scripts/lint/e2e-spec-conventions.test.ts` — `packages/e2e` の spec と fixture をすべて走査する。assertion の timeout の延長と直接の keystroke を静的に検出する。定数に入れた options や `keyboard.press` の連打には届かないので、チェックリストの印にはしない（項目 2 のガードは実行時に値を見る `packages/e2e/fixtures/expect.ts`）。
- `packages/e2e/fixtures/editor.ts` — `replaceEditorContent` 等の wait-for-ready helper
- `packages/e2e/tests/at-0014-memory-project-mode-unification.spec.ts`（`Clicking a deploy container switches to System` のテスト）
- `packages/e2e/playwright.config.ts` — retries 設定
- `scripts/ci/playwright-flaky-summary.ts` — `e2e.yml` と `e2e-nightly.yml` で E2E の後に走り、Playwright の JSON report に再試行が 1 回でもあった、再試行を設定した project がある、report が読めない、のどれかなら失敗する。再試行が無い実行では、再試行でしか通らないテストは E2E 自体を赤くする（項目 5 のガード）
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
  `playwright-flaky-summary.ts` が実行結果から捕まえ、Mocha（vscode-e2e）には届かない（項目 5 のガード）
- `scripts/ci/e2e-commands-policy.test.ts` — CI が E2E を 1 回だけ走らせることを固定する。workflow と composite action の step のうち、
  E2E の package・そのディレクトリ・runner の名前を書いたものと、全 package のテストを走らせるものは、この test に並べた
  コマンドと完全に一致しなければ落とす（`cmd || cmd`、ループ、`working-directory` からの実行、scope を省いた `--filter e2e` も落ちる）。action の入力、`env:`、matrix の値に起動のコマンドを書くことも許さない。suite は 1 job に 1 つまでで、
  job と step に `continue-on-error` を許さない。Playwright の後には `playwright-flaky-summary.ts` が
  `if: ${{ !cancelled() }}` で走ること、package の script が決めたとおりで、runner のファイルの起動がループや条件の中に無いこと、ほかの追跡ファイル（散文と test を除く）が
  E2E の package 名やディレクトリを書くときは一覧に足させ、その中に起動のコマンドが無いことも見る。どの名前も書かず、実行時に組み立てたコマンドには届かない（項目 5 のガード）
