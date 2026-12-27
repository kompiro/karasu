# Dependabot トリアージ 2026-12-25：7 件をすべて採用し、TypeScript 7.1 は差し替え PR で入れ、マージは 12-27 のリリースの後にする（推奨）

- **日付**: 2026-12-27
- **ステータス**: 検討中
- **関連**:
  - 対象 Dependabot PR: [#4312](https://github.com/kompiro/karasu/pull/4312)、[#4313](https://github.com/kompiro/karasu/pull/4313)、[#4315](https://github.com/kompiro/karasu/pull/4315) 〜 [#4319](https://github.com/kompiro/karasu/pull/4319)（7 件）
  - 前回トリアージ: [ADR-4230](../adr/4230-dependabot-triage-2026-12-21.md)（マージの条件、rebase で版が動いたときの扱い、差し替え PR の前例）
  - TypeScript 7 の採用: [ADR-1862](../adr/1862-typescript-7-native-compiler.md)
  - Radix を group で結んだ判断: [ADR-3196](../adr/3196-dependabot-triage-2026-10-14.md)
  - 判定語彙: [ADR-2474](../adr/2474-dependabot-replacement-pr-vocabulary.md)
  - リリーストレイン: [#4382](https://github.com/kompiro/karasu/issues/4382)
  - TPL: [TPL-2643](../test-perspectives/TPL-2643-skip-reports-success-without-running.md)（走らずに success を報告する gate。`pages.yml` は PR で走らないので、#4312 の green は更新した action を動かした結果ではない）
  - コード: [scripts/ci/source-ast.ts](../../scripts/ci/source-ast.ts)

## 背景・課題

2026-12-25（金）に Dependabot の version update の PR が 7 件起票された（npm 6 件、github-actions 1 件）。月曜ではないが、open な
security alert は 0 件で、security update ではない。同じ日に `.github/dependabot.yml` を変えた
[#4306](https://github.com/kompiro/karasu/pull/4306) がマージされていて、設定の変更で Dependabot が走り直したと見ている（推測）。

6 件は CI が green で、#4315（`typescript`）だけが Check と Validate で落ちている。

起票時の base は `8ed8de186` で、いまの `origin/main`（`a926948b0`）では `package.json`・`packages/cli/package.json`・
`packages/core/package.json` が動いている。npm の 6 件は、マージの前に rebase が要る。

また、12-27 のリリーストレインがリリースブランチ `chore/release-2026-12-27` を切っていて、リリース PR はまだ開かれていない。

## リスク分析の方法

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

## 一覧

| PR | 依存 | from → to | 種別 | 対象 | CI | リスク | 推奨 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #4312 | `actions/upload-pages-artifact` | 5.0.0 → 5.0.1 | patch | `pages.yml` | green（action は未実行） | low | 採用 |
| #4313 | `@radix-ui/*`（radix group、4 件） | dialog 1.3.4 → 1.3.6、dropdown-menu 2.2.4 → 2.3.1、tabs 1.2.4 → 1.2.6、tooltip 1.4.4 → 1.5.1 | minor | app（runtime） | green | low | 採用 |
| #4315 | `typescript` | 7.0.2 → 7.1.2 | minor | root・9 package（dev） | red | low | 採用（差し替え PR） |
| #4316 | `@playwright/test` | 1.66.0 → 1.66.1 | patch | root・e2e（dev） | green | low | 採用 |
| #4317 | `lucide-react` | 1.91.0 → 1.94.0 | minor | app（runtime） | green | low | 採用 |
| #4318 | `@vscode/test-electron` | 3.1.0 → 4.0.0 | major | vscode-e2e（dev） | green | low | 採用 |
| #4319 | `knip` | 6.56.0 → 6.56.2 | patch | root（dev） | green | low | 採用 |

## PR ごとの分析

### #4315 `typescript` 7.0.2 → 7.1.2（差し替え PR）

7.1 で compiler API の入口が安定版になり、`typescript/unstable/sync` は `typescript/sync` に改名された。旧い入口は残っていない。
`scripts/ci/source-ast.ts` は tsconfig の `paths` を TypeScript 自身に読ませるためにこの API を使うので、型チェックと、これを import する
テスト 4 ファイルが落ちた。`typescript/sync` は 7.0.2 には無いため、main の側を先に直すことはできない。bot の diff でも直らないので、
`.claude/rules/dependabot.md` の差し替え PR の条件に当たる。

import の改名だけでは足りない。`API.updateSnapshot()` が private になったので、代わりを 2 つ比べた。repo の tsconfig 21 個と、壊れた
もの・空のもの 4 個を、7.0.2 の結果と突き合わせた。

| 代わりの API | 7.0.2 との違い |
| --- | --- |
| `createSnapshot({ openProjects })` と `getConfiguredProject()` | 無し。`paths`・`pathsBasePath`・診断コードが 25 個すべてで同じ |
| `parseConfigFile()` | tsconfig の構文エラー（TS1005）が結果に出ない |

`source-ast.ts` は「エラーのある tsconfig では throw する」ことを約束しているので、`createSnapshot` を使う。`parseConfigFile` のほうが
短く書けるが、壊れた tsconfig を黙って読み進めるようになる。

手元（`chore/typescript-7-1`、未 push）で確かめたこと:

- `typecheck`・`lint`・`format:check`・`check:cycles`・`knip`・`test:scripts`（3090 件）と、docs-site・nest・lsp・i18n のテストが通る。
  core・app・cli・vscode のテストと e2e は手元では走らせておらず、差し替え PR の CI で確かめる
- `packages/core`・`packages/i18n` を 7.0.2 と 7.1.2 でビルドし、`.js` と `.d.ts`（285 個ずつ）がすべて同一。npm に公開する
  `@karasu-tools/core` の中身は変わらない。違いは source map の `sourceRoot` の有無だけ

供給側: npm の publisher は前の版と同じ `microsoft1es`。`npm diff` に出た `child_process`・`atob`・`fromCharCode` は、`tsc --api` の
起動と、API の通信の符号化である。

既知の問題: `tsc --api` がまれに最長 60 秒応答しない（[microsoft/TypeScript#65871](https://github.com/microsoft/TypeScript/issues/65871)、
Go ランタイムの不具合）。7.0.2 でも起きるので、この bump で悪くなるものではない。報告は async API のもので、karasu が使う sync API では
確かめられていない。karasu は tsconfig ごとに数回呼ぶだけなので、踏む見込みは小さい。

`madge` 8.0.0 の peer（`typescript ^5.4.4`）は満たさないが、7.0.2 でも同じで、`check:cycles` は通る。

### #4313 `@radix-ui/*`（runtime）

新しく入る `@radix-ui/*` 20 版はすべて provenance を持ち、`radix-ui/primitives` の `publish.yml`（`stable`）から、`@floating-ui/*` は
`floating-ui/floating-ui` の `release-floating-ui.yml` から出ていて、前の版と同じ。

変更は、入れ子の layer と portal の順序・focus の扱い、popper と tooltip の再描画を減らす書き換え、opt-in の `collisionStrategy`。
karasu が使う 4 つの component の既定の挙動は変わらない。portal の書き換えで 1.3.5 の世代に入った regression（modal の中で layer が
同時に開く場合）は、今回の 1.3.6 の世代で直っている。`packages/app` のテストと Playwright の全件は green。

12-25 に次の世代（dialog 1.3.7、tooltip 1.5.2 など）が出ている。shadow root と別ウィンドウの修正が中心で、今回の版の regression の
修正は挙がっていない。cooldown を抜けるのは 2027-01-01 なので、それより前に rebase すれば今回の版のまま入る。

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
`paths` に入っているため、マージすると deploy が走る。その run が成功することを確かめ、落ちたら revert する。

### #4316 `@playwright/test` 1.66.0 → 1.66.1

`microsoft/playwright` の `publish_manual.yml`（`release-1.66`）から provenance 付き。Chromium が 160 から 161 に上がるほか、Firefox と
WebKit の更新と修正。karasu のブラウザは CI の `playwright install` で入る。Playwright の check は green。

### #4317 `lucide-react` 1.91.0 → 1.94.0（runtime）

provenance（`lucide-icons/lucide` の `ci.yml`、`main`）は前の版と同じ。アイコンのファイルを比べると、増えたものが 15 個、消えたものと
描き直されたものは 0 個。app が使う 5 個も変わらない。`npm diff` の `wallet` と base64 は、アイコン名と JSDoc の SVG プレビュー。

### #4319 `knip` 6.56.0 → 6.56.2

plugin の検出の修正。`strip-json-comments` が 5.1.0 から 5.0.3 に下がるのは、upstream が Node 20 の互換を保つために戻したもの
（リリースノート「Downgrade strip-json-comments to maintain node 20 compat」）で、5.1.0 に問題が見つかったためではない。

## 現時点の方針

**7 件すべてを採用する。** 6 件は bot PR のままマージし、#4315 は close して差し替え PR（`typescript` 7.1.2 と `source-ast.ts` の修正）で
入れる。`@dependabot ignore` はどれにも設定しない。

### マージはリリースの後にする

12-27 のリリース PR がマージされてから始める。

- CLI は app を同梱するので、`@radix-ui/*` と `lucide-react` は `karasu serve` の利用者に届く。リリースブランチを切った後に入れると、
  リリースの直前に UI の依存が変わる
- リリース PR は `packages/*/package.json` の版を変えるので、先に入れても後の PR は rebase し直しになる

急いで入れる理由（security）はどれにも無い。

### マージの手順

ADR-4230 と同じ条件で 1 本ずつ squash マージする。

- **マージの条件**: npm の PR は、merge-base と、その時点の `origin/main` とで、`pnpm-lock.yaml`・`pnpm-workspace.yaml`・ルートと
  `packages/*` の `package.json` が同一であること。違えば `@dependabot rebase` を頼み、新しい head の CI を待つ
- **版の照合**: 新しい head が足す版が、本 Design Doc で分析した版であること。外側の版は同じ手順で分析し直す。low なら続け、low で
  ない版か新しいパッケージ名が出たら止めて kompiro に確認する
- head は `--match-head-commit` で固定し、required check が green で mergeStateStatus が `CLEAN` であること
- **事後の照合**: マージでできた main の commit の lock が、PR の head の lock と同一であること

順番は、#4312 → 差し替え PR → #4313 → #4317 → #4316 → #4318 → #4319。lock を動かさない #4312 を先に入れ、続けて版を固定できる
差し替え PR、利用者に届く runtime の 2 件、dev 依存の順にする。#4319 は次の版の分析が要るので最後に置く。Dependabot が rebase に反応しないときは、準備のできた
ものから入れる。差し替え PR の lock は、マージの直前に main の lock から 7 日の `minimumReleaseAge` で解決し直す。

12-28（月）には週次の実行があり、rebase を頼まなくても版が繰り上がることと、新しい PR が増えることがありうる。繰り上がった版には
「版の照合」をかける。新しい PR は今回に含めず、次のトリアージで扱う。

open の [#4359](https://github.com/kompiro/karasu/pull/4359)（lock・`pnpm-workspace.yaml`・`actions.lock`）と
[#4375](https://github.com/kompiro/karasu/pull/4375)（lock・`packages/app/package.json`）も同じファイルを変える。この 2 件との
順番は決めずに、途中で入ったら残りの PR を rebase し直す。

繰り上がりうる版（cooldown を抜ける時刻、UTC）:

| PR | 次の版 |
| --- | --- |
| #4319 | `knip` 6.57.0（抜けている。`globster` 1.0.2 も入る）、6.58.0（12-30 18:16） |
| #4317 | `lucide-react` 1.95.0（12-29 06:12）、1.96.0（12-30 06:14） |
| #4313 | `@radix-ui/react-dialog` 1.3.7 など（2027-01-01 21:31） |

## 未解決の問い

1. **マージをリリースの後に始めてよいか**: 上の理由で後を推奨する。リリースに UI の依存の更新を含めたいなら、#4313 と #4317 を先に
   入れることもできるが、リリースブランチを作り直すかどうかの判断も要る
2. **#4315 を差し替え PR で入れ、上の条件で Claude がマージしてよいか**: ADR-4230 では、kompiro の許可を受けて差し替え PR も Claude が
   マージした。今回も同じ形を推奨する。入れない場合は、7.0.2 のままにして #4315 を保留にする。7.0.2 に脆弱性の報告は無いので
   急がないが、`unstable` の入口は 7.1 で消えているため、いつ上げても同じ修正が要る
