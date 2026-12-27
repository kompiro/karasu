---
id: ADR-4384
title: Dependabot トリアージ 2026-12-25：7 件をすべて採用し、TypeScript 7.1 は差し替え PR で、12 月のリリースの前に入れる
status: accepted
date: 2026-12-27
topic: build
related_to:
  - ADR-4230
  - ADR-3196
  - ADR-2474
  - ADR-1862
  - ADR-784
scope:
  packages: [app, cli, core, e2e, i18n, lsp, nest, vscode, vscode-e2e]
  concerns: [ci, dependencies, security]
---

# ADR-4384: Dependabot トリアージ 2026-12-25：7 件をすべて採用し、TypeScript 7.1 は差し替え PR で、12 月のリリースの前に入れる

- **日付**: 2026-12-27
- **ステータス**: 決定済み
- **関連**:
  - 対象 Dependabot PR: [#4312](https://github.com/kompiro/karasu/pull/4312)、[#4313](https://github.com/kompiro/karasu/pull/4313)、[#4315](https://github.com/kompiro/karasu/pull/4315) 〜 [#4319](https://github.com/kompiro/karasu/pull/4319)（7 件）
  - 差し替え PR: [#4386](https://github.com/kompiro/karasu/pull/4386)（`typescript`）
  - 前回トリアージ: [ADR-4230](./4230-dependabot-triage-2026-12-21.md)（マージの条件、rebase で版が動いたときの扱い、差し替え PR の前例）
  - TypeScript 7 の採用: [ADR-1862](./1862-typescript-7-native-compiler.md)
  - Radix を group で結んだ判断: [ADR-3196](./3196-dependabot-triage-2026-10-14.md)
  - 判定語彙: [ADR-2474](./2474-dependabot-replacement-pr-vocabulary.md)
  - cooldown 7 日: [ADR-784](./784-update-dependencies-20260421.md)
  - リリーストレイン: [#4382](https://github.com/kompiro/karasu/issues/4382)
  - TPL: [TPL-2643](../test-perspectives/TPL-2643-skip-reports-success-without-running.md)（走らずに success を報告する gate。`pages.yml` は PR で走らない）

## 決定

1. **7 件をすべて採用する。** 6 件は bot PR のままマージし、#4315 は close して差し替え PR #4386 で入れる。
   `@dependabot ignore` はどれにも設定しない
2. **12-27 のリリースより先に入れる。** Design Doc（[#4384](https://github.com/kompiro/karasu/pull/4384) の
   `073a047ce`。main には入っていない）は「リリースの後」を推奨したが、kompiro が 2026-12-27 に、リリースの準備を
   やり直す前に取り込むと決めた
3. **#4386 は、PR での CodeRabbit のレビューを待たずにマージする。** 05:45 UTC の時点で、レビュー枠が
   rate limit で 06:19 まで空かなかったため、kompiro が 2026-12-27 に決めた。この PR に限った判断で、High の PR の手順は変えない

| PR    | 依存                               | from → to                                                                                    | 種別  | 対象                   | リスク | 判断 | 反映                                        |
| ----- | ---------------------------------- | -------------------------------------------------------------------------------------------- | ----- | ---------------------- | ------ | ---- | ------------------------------------------- |
| #4312 | `actions/upload-pages-artifact`    | 5.0.0 → 5.0.1                                                                                | patch | `pages.yml`            | low    | 採用 | そのままマージ                              |
| #4313 | `@radix-ui/*`（radix group、4 件） | dialog 1.3.4 → 1.3.6、dropdown-menu 2.2.4 → 2.3.1、tabs 1.2.4 → 1.2.6、tooltip 1.4.4 → 1.5.1 | minor | app（runtime）         | low    | 採用 | 作り直し後にマージ                          |
| #4315 | `typescript`                       | 7.0.2 → 7.1.2                                                                                | minor | root・9 package（dev） | low    | 採用 | close し、#4386 で差し替え                  |
| #4316 | `@playwright/test`                 | 1.66.0 → 1.66.1                                                                              | patch | root・e2e（dev）       | low    | 採用 | rebase 後にマージ                           |
| #4317 | `lucide-react`                     | 1.91.0 → 1.94.0                                                                              | minor | app（runtime）         | low    | 採用 | rebase 後にマージ                           |
| #4318 | `@vscode/test-electron`            | 3.1.0 → 4.0.0                                                                                | major | vscode-e2e（dev）      | low    | 採用 | 作り直し後にマージ                          |
| #4319 | `knip`                             | 6.56.0 → **6.57.0**                                                                          | minor | root（dev）            | low    | 採用 | 作り直し後にマージ（6.56.2 から繰り上がり） |

## 背景

2026-12-25（金）に Dependabot の version update の PR が 7 件起票された（npm 6 件、github-actions 1 件）。月曜ではないが、open な
security alert は 0 件で、security update ではない。同じ日に `.github/dependabot.yml` を変えた
[#4306](https://github.com/kompiro/karasu/pull/4306) がマージされていて、設定の変更で Dependabot が走り直したと見ている（推測）。

6 件は CI が green で、#4315（`typescript`）だけが Check と Validate で落ちた。

### リスク分析の方法

手順は ADR-4230 と同じ。bump 種別を問わず 7 件すべてを見た。

1. **lock の依存エッジ**: main と各 head の `pnpm-lock.yaml` から、peer suffix を落とした `<owner> <dep> <version>` の集合を作って比べた
2. **registry のメタデータ**: 新しく入る 54 版（うち platform binding が 21 版）について、公開日時、publisher、lifecycle script、
   `repository`、maintainers、依存の増減を、lock にある前の版と比べた
3. **provenance の出どころ**: provenance を持つ 28 版について、ビルド元のリポジトリ・workflow・ref を読んだ
4. **tarball の差分**: platform binding を除く 33 組で `npm diff` を取り、`child_process`・`eval`・ネットワーク API・token の名前・長い
   base64 などが追加行に出るかを調べ、出たものは文脈を読んだ
5. **advisory**: 54 版すべてを npm の advisory API に問い合わせた。該当は 0 件
6. **karasu での使い方**: CI が確かめない挙動は手元で動かした

全体の結果は次のとおり。

- 公開からの経過は、54 版すべてが起票の時点で 7.3 日以上（最も新しいのは `@floating-ui/*`、12-18 06:55 UTC）
- install 系の lifecycle script の追加・変更、publisher・maintainers・`repository` の変化は無い
- provenance の無い 26 版（`typescript` と binding 21 個、`knip`、`@vscode/test-electron`、`ansi-regex`、`react-remove-scroll-bar`）は、
  前の版がある 25 版では前の版も provenance が無く、publisher も同じ
- lock に無かったパッケージ名は `@typescript/typescript-android-arm64` だけ。`typescript` 本体が `optionalDependencies` に足した
  binding で、publisher は本体と同じ `microsoft1es`

## 理由（PR ごとの分析）

7 件すべてを low と判断した。以下は起票時の版についての分析で、繰り上がった版は「結果」に書く。

### #4315 `typescript` 7.0.2 → 7.1.2（差し替え PR #4386）

7.1 で compiler API の入口が安定版になり、`typescript/unstable/sync` は `typescript/sync` に改名された。旧い入口は残っていない。
`scripts/ci/source-ast.ts` は tsconfig の `paths` を TypeScript 自身に読ませるためにこの API を使うので、型チェックと、これを import する
テスト 4 ファイルが落ちた。`typescript/sync` は 7.0.2 には無いため、main の側を先に直すことはできない。bot の diff でも直らないので、
`.claude/rules/dependabot.md` の差し替え PR の条件に当たる。

import の改名だけでは足りない。`API.updateSnapshot()` が private になったので、代わりを 2 つ比べた。repo の tsconfig 21 個と、壊れた
もの・空のもの 4 個を、7.0.2 の結果と突き合わせた。

| 代わりの API                                                   | 7.0.2 との違い                                                 |
| -------------------------------------------------------------- | -------------------------------------------------------------- |
| `createSnapshot({ openProjects })` と `getConfiguredProject()` | 無し。`paths`・`pathsBasePath`・診断コードが 25 個すべてで同じ |
| `parseConfigFile()`                                            | tsconfig の構文エラー（TS1005）が結果に出ない                  |

[source-ast.ts](../../scripts/ci/source-ast.ts) は「エラーのある tsconfig では throw する」ことを約束しているので、`createSnapshot` を使う。`parseConfigFile` のほうが
短く書けるが、壊れた tsconfig を黙って読み進めるようになる。

手元で確かめたこと:

- `typecheck`・`lint`・`format:check`・`check:cycles`・`knip`・`test:scripts`（3090 件）と、docs-site・nest・lsp・i18n のテストが通る。
  core・app・cli・vscode のテストと e2e は手元では走らせず、差し替え PR の CI で確かめた
- `packages/core`・`packages/i18n` を 7.0.2 と 7.1.2 でビルドし、`.js` と `.d.ts`（285 個ずつ）がすべて同一。npm に公開する
  `@karasu-tools/core` の中身は変わらない。違いは source map の `sourceRoot` の有無だけ

供給側: npm の publisher は前の版と同じ `microsoft1es`。`npm diff` に出た `child_process`・`atob`・`fromCharCode` は、`tsc --api` の
起動と、API の通信の符号化である。

既知の問題: `tsc --api` がまれに最長 60 秒応答しない（`microsoft/TypeScript#65871`、Go ランタイムの不具合）。7.0.2 でも起きるので、
この bump で悪くなるものではない。報告は async API のもので、karasu が使う sync API では確かめられていない。karasu は tsconfig ごとに数回呼ぶだけなので、踏む見込みは小さい。

`madge` 8.0.0 の peer（`typescript ^5.4.4`）は満たさないが、7.0.2 でも同じで、`check:cycles` は通る。

### #4313 `@radix-ui/*`（runtime）

新しく入る `@radix-ui/*` 20 版はすべて provenance を持ち、`radix-ui/primitives` の `publish.yml`（`stable`）から、`@floating-ui/*` は
`floating-ui/floating-ui` の `release-floating-ui.yml` から出ていて、前の版と同じ。

変更は、入れ子の layer と portal の順序・focus の扱い、popper と tooltip の再描画を減らす書き換え、opt-in の `collisionStrategy`。
karasu が使う 4 つの component の既定の挙動は変わらない。portal の書き換えで 1.3.5 の世代に入った regression（modal の中で layer が
同時に開く場合）は、今回の 1.3.6 の世代で直っている。`packages/app` のテストと Playwright の全件は green。

12-25 に次の世代（dialog 1.3.7、tooltip 1.5.2 など）が出ている。shadow root と別ウィンドウの修正が中心で、今回の版の regression の
修正は挙がっていない。cooldown を抜けるのは 2027-01-01 なので、作り直しても今回の版のまま入った。

### #4318 `@vscode/test-electron` 3.1.0 → 4.0.0（major）

major になった理由は Node の下限（`>=22` → `>=24.5`）。CI の Node は 24 の最新で、devcontainer は 24.18 なので満たす。dev 依存で、
公開する `karasu` の `engines.node`（`>=22.12`）には関係しない。

中身は、proxy の扱いを Node 組み込みに替えたこと（`http-proxy-agent`・`https-proxy-agent` への依存が外れる）と、stream・mkdir の
書き換え。利用者は vscode-e2e の extension host のテストと `scripts/demo-video` で、呼び方は変わらない。#4318 の CI は cache が無い
状態から VS Code 1.151.1 を落として 12 件が通り、手元（linux-arm64）でも、まだ無い階層の `cachePath` へのダウンロードと展開が通った。

lock の巻き込みは `ansi-regex` 6.2.2 → 6.6.0（正規表現の書き直し。publisher は前と同じ `sindresorhus`）と、lock にすでにある
`jszip` 3.10.2・`get-east-asian-width` 1.7.0 への一本化。

### #4312 `actions/upload-pages-artifact` 5.0.0 → 5.0.1

`action.yml` の変更は、内部で使う `actions/upload-artifact` の SHA を 7.0.0 から 7.0.1 に替える 1 行だけ。7.0.1 の `dist` の差分は
`@typespec/ts-http-runtime` 0.3.3 → 0.3.5 で、別 origin への redirect を既定でたどらなくなった。`actions.lock` の差分は同じ PR に
含まれ、SHA は upstream のタグが指す commit と一致する。公開は 12-17。

`pages.yml` は main への push でだけ走るので、**PR の green はこの action を動かした結果ではない**（TPL-2643）。`pages.yml` 自身が
`paths` に入っているため、マージすると deploy が走る。マージの直後の run が成功したことを確かめた。

### #4316 `@playwright/test` 1.66.0 → 1.66.1

`microsoft/playwright` の `publish_manual.yml`（`release-1.66`）から provenance 付き。Chromium が 160 から 161 に上がるほか、Firefox と
WebKit の更新と修正。karasu のブラウザは CI の `playwright install` で入る。Playwright の check は green。

### #4317 `lucide-react` 1.91.0 → 1.94.0（runtime）

provenance（`lucide-icons/lucide` の `ci.yml`、`main`）は前の版と同じ。アイコンのファイルを比べると、増えたものが 15 個、消えたものと
描き直されたものは 0 個。app が使う 5 個も変わらない。`npm diff` の `wallet` と base64 は、アイコン名と JSDoc の SVG プレビュー。

### #4319 `knip` 6.56.0 → 6.56.2（入ったのは 6.57.0。「結果」を参照）

plugin の検出の修正。`strip-json-comments` が 5.1.0 から 5.0.3 に下がるのは、upstream が Node 20 の互換を保つために戻したもの
（リリースノート「Downgrade strip-json-comments to maintain node 20 compat」）で、5.1.0 に問題が見つかったためではない。

## 結果

ADR-4230 と同じ条件で、1 本ずつ squash マージした。kompiro の許可を受けて、差し替え PR も Claude がマージした。2026-12-27 04:13 から
06:34 UTC までかかった。

- **マージの条件**: npm の PR は、merge-base と、その時点の `origin/main` とで、`pnpm-lock.yaml`・`pnpm-workspace.yaml`・ルートと
  `packages/*` の `package.json` が同一であること。required check が green で、head は `--match-head-commit` で固定した
- **版の照合**: 新しい head が足す版が、分析した版であること。外側の版は分析し直し、low なら続ける。low でない版か新しいパッケージ名が
  出たら止めて kompiro に確認する（今回は該当なし）
- **事後の照合**: マージでできた main の commit の lock が、PR の head の lock と同一であること。npm の 6 本すべてで同一だった

順序は #4312・#4316・#4317・#4318・#4319・#4313・#4386。予定では #4312 の次に #4386 を入れることにしていたが、
CodeRabbit の枠を待つあいだに、Dependabot が作り直しを済ませた PR から入れた。待たないと決めた後も、
先に main に載っていた #4319・#4313 を入れ、#4386 を最後にした。マージは CI を待って 06:34 になった。

#4312 のマージで走った Pages の deploy は成功した。

トリアージの基点（`8ed8de186`）と、すべてを入れた後の main（`8b3171c0b`）の lock を比べると、今回の 7 件で増えたのは 56 版で、すべて
分析済みだった。残りの 8 版は同じ日に入った [#4375](https://github.com/kompiro/karasu/pull/4375) のもので、今回の対象ではない。open な
security alert は 0 件のままだった。

### 繰り上がった版

#4319 は、頼まないうちに Dependabot が rebase して `knip` 6.57.0 に繰り上がり、`globster` 1.0.2 と `tinyexec` 1.6.0
（`knip` の推移依存）も入った。トリアージと同じ手順で分析し直し、low だった。advisory の該当と install 系の lifecycle script は無く、新しいパッケージ名も無い。どれも 12-19 の公開で、
7 日以上たっていた。

- `knip` 6.57.0 と `globster` 1.0.2: 前の版と同じく provenance は無く、publisher（`webpro`）と `repository` も同じ。差分は plugin の
  検出の修正と追加（`babel-node`・`cloudflare`）、cache のキーの扱い、`ENOTDIR` を無視する修正
- `tinyexec` 1.6.0: `tinylibs/tinyexec` の `npm-publish.yml`（tag `1.6.0`）から provenance 付きで、前の版と同じ。差分は Windows での
  `%` の escape、`stdin` を渡さないときに閉じる変更、`persist` の扱い

### 差し替え PR のレビュー

#4386 には、実装の文脈を持たない subagent のレビュー（security を含む）、`/code-review high`、CodeRabbit CLI を当て、指摘は 0 件だった。
main を取り込むたびに 7 日の `minimumReleaseAge` で lock を解決し直し、入る版が分析した 22 版だけであることを確かめた。

### Dependabot の rebase の動き

`@dependabot rebase` への反応は、今回も安定しなかった。#4313 は 40 分以上反応が無く、`recreate` を頼むと作り直された。
次の `recreate` には 18 分反応が無く、もう一度頼んだ。#4316 と #4319 は、頼まなくても Dependabot が rebase した。

## 却下した案

### リリースの後にマージする

**却下**。Design Doc の推奨だった。CLI は app を同梱するので、`@radix-ui/*` と `lucide-react` はリリースの直前に UI の依存を変えることになる、
というのが理由だった。リリース PR が `packages/*/package.json` の版を変えるので、先に入れても残りの PR は rebase し直しになる、
という理由もあった。kompiro がリリースの準備をこの 7 件の後にやり直すと決めたので、リリースブランチを切った後に依存が変わる心配は無くなった。

### `source-ast.ts` で `parseConfigFile()` を使う

**却下**。短く書けるが、tsconfig の構文エラー（TS1005）が結果に出ず、壊れた tsconfig を黙って読み進める。

### `typescript` を 7.0.2 のままにする

**却下**。急ぐ理由は無かったが、`typescript/unstable/sync` は 7.1 で消えているので、いつ上げても同じ修正が要る。
