# Dependabot トリアージ 2026-12-29：11 件をすべて bot PR のまま採用する（推奨）

- **日付**: 2026-12-29
- **ステータス**: 検討中
- **関連**:
  - 対象 Dependabot PR: [#4396](https://github.com/kompiro/karasu/pull/4396) 〜 [#4399](https://github.com/kompiro/karasu/pull/4399)、[#4424](https://github.com/kompiro/karasu/pull/4424) 〜 [#4430](https://github.com/kompiro/karasu/pull/4430)（11 件）
  - 前回トリアージ: [ADR-4384](../adr/4384-dependabot-triage-2026-12-25.md)、[ADR-4230](../adr/4230-dependabot-triage-2026-12-21.md)（マージの条件、rebase で版が動いたときの扱い）
  - VS Code の floor: [ADR-3070](../adr/3070-vscode-floor-follows-extester.md)
  - karasu-nest のデプロイを `cf` に替えた PR: [#4359](https://github.com/kompiro/karasu/pull/4359)
  - 判定語彙: [ADR-2474](../adr/2474-dependabot-replacement-pr-vocabulary.md)
  - cooldown 7 日: [ADR-784](../adr/784-update-dependencies-20260421.md)
  - TPL: TPL-2643（走らずに success を報告する gate。PR の CI は、2 つの action、karasu-nest のデプロイ、docs-site の `astro build` を動かさない）

## 背景・課題

Dependabot の version update の PR が 11 件 open になっている。4 件（#4396 〜 #4399）は 12-27（日）、7 件（#4424 〜 #4430）は 12-28（月）の
起票である。open な security alert は 0 件で、security update ではない。日曜の 4 件は、`.github/dependabot.yml` を変えた #4359 の
マージの 1〜3 分後に起票されているので、設定の変更で Dependabot が走り直したと見ている（推測）。

9 件は CI が green で、#4398 と #4424 は required check の Check が落ちた。落ちたのはどちらも
`packages/nest/src/redact/redact-rules-contract.test.ts` の「scans a run of … in linear time」で、処理時間を測るテストである。
2 件とも `packages/nest` に触れず、手元では同じファイルが 6 回とも通った。更新の中身とは関係が無いと判断し、
[#4434](https://github.com/kompiro/karasu/issues/4434) に起票して、2 件の job を走らせ直した。2 件とも通った。

## リスク分析の方法

手順は ADR-4384 と同じ。bump 種別を問わず 11 件すべてを見た。

1. **lock の依存エッジ**: 各 head とその merge-base の `pnpm-lock.yaml` から、peer suffix を落とした `<owner> <dep> <version>` の集合を作って比べた
2. **registry のメタデータ**: 新しく入る 101 版（うち platform binding が 54 版）について、公開日時、publisher、lifecycle script、
   `repository`、maintainers、依存の増減を、lock にある前の版と比べた
3. **provenance の出どころ**: provenance を持つ 93 版について、ビルド元のリポジトリ・workflow・ref を読んだ
4. **tarball の差分**: platform binding を除き、前の版がある 44 組で `npm diff` を取り、`child_process`・`eval`・`new Function`・ネットワーク API・
   token の名前・長い base64 などが追加行に出るかを調べ、`child_process` などが出たものは文脈を読んだ。lock に無かった 3 つは中身をそのまま読んだ
5. **advisory**: 101 版すべてを npm の advisory API に問い合わせた。該当は 0 件
6. **GitHub Actions**: 2 つの action はタグ間のソースと `dist` の差分を読み、`actions.lock` の SHA が upstream のタグの commit と一致することを確かめた
7. **karasu での使い方**: CI が確かめない挙動は手元で動かした（docs-site のビルド、karasu-nest のデプロイの dry run、DOMPurify の出力の比較）

全体の結果は次のとおり。

- 公開からの経過は、npm の 101 版すべてが起票の時点で 7.0 日以上（最も新しいのは `astro` 7.5.3、12-21 21:27 UTC）。2 つの action も 7 日以上
- install 系の lifecycle script の追加は無い。`prepare` の中身が変わったものが 6 つあるが、`prepare` は registry からの install では走らない
- maintainers が変わったものは無い。publisher が変わったのは `brace-expansion`・`js-yaml`・`argparse`・`sax`・`@isaacs/nonrecursive-glob-match` の
  5 つで、どれも個人のアカウントから、そのパッケージのリポジトリの workflow による provenance 付きの publish に変わった。配布経路としては
  強くなっている（`@isaacs/nonrecursive-glob-match` は、前の版に `repository` の記載が無かった）
- provenance の無い 8 版のうち 5 版（`dompurify`・`got`・`ws`・`i18next`・`get-intrinsic`）は、前の版も provenance が無く、publisher も同じ。
  残りの 3 版は、次の新しいパッケージである
- lock に無かったパッケージ名は `async-function`・`async-generator-function`・`generator-function` の 3 つ（#4425）
- `repository` のリポジトリが変わったのは `magic-string` だけ（#4427・#4429）

## 一覧

| PR    | 依存                              | from → to         | 種別  | 対象                           | CI              | リスク | 推奨 |
| ----- | --------------------------------- | ----------------- | ----- | ------------------------------ | --------------- | ------ | ---- |
| #4396 | `actions/create-github-app-token` | 3.4.0 → 3.5.0     | minor | `low-pr-merger.yml`            | green           | low    | 採用 |
| #4397 | `@babel/parser`                   | 8.1.8 → 8.1.9     | patch | root（dev）                    | green           | low    | 採用 |
| #4398 | `vscode-extension-tester`         | 8.32.0 → 8.33.0   | minor | vscode-e2e（dev）              | green（再実行） | low    | 採用 |
| #4399 | `dompurify`                       | 3.5.1 → 3.5.2     | patch | app（runtime）                 | green           | low    | 採用 |
| #4424 | `azure/login`                     | 3.1.0 → 3.1.1     | patch | `vscode-release.yml` ほか 1 本 | green（再実行） | low    | 採用 |
| #4425 | `wrangler`（cloudflare group）    | 4.176.0 → 4.176.2 | patch | nest（dev。デプロイに使う）    | green           | low    | 採用 |
| #4426 | `oxfmt`                           | 0.83.0 → 0.84.0   | minor | root（dev）                    | green           | low    | 採用 |
| #4427 | `astro`                           | 7.5.2 → 7.5.3     | patch | docs-site（dev）               | green           | low    | 採用 |
| #4428 | `vite`                            | 8.4.4 → 8.4.5     | patch | app（dev）                     | green           | low    | 採用 |
| #4429 | `@astrojs/starlight`              | 0.43.3 → 0.43.4   | patch | docs-site（dev）               | green           | low    | 採用 |
| #4430 | `oxlint`                          | 1.98.0 → 1.99.0   | minor | root（dev）                    | green           | low    | 採用 |

## PR ごとのリスク分析

### #4424 `azure/login` 3.1.0 → 3.1.1

VS Code 拡張を Marketplace に publish する `vscode-release.yml` と、手動の診断用 `azure-identity-bootstrap.yml` が使う。どちらも PR では
走らないので、**PR の green はこの action を動かした結果ではない**（TPL-2643）。

実行時の変更は 1 つで、ログインの token を Azure CLI に渡す方法が、コマンドの引数から標準入力（`--federated-token=@-`）に変わった。token が
プロセスの引数に出なくなる、安全側の変更である。`lib/main/index.js` の差分はソースの差分と対応していて、残りは webpack の module 番号の
振り直しだけだった。karasu は GitHub-hosted の `ubuntu-latest` で動かすので、upstream が注意している「`az` を wrapper に替えた runner」には当たらない。

壊れていれば、影響は拡張の publish が止まること。**次に動くのは毎週水曜の pre-release で、12-30 00:00 UTC（日本時間 9 時）の予定である**
（実際の開始は 20〜30 分遅れることが多い）。
マージの直後に確かめる方法は「未解決の問い」1。

### #4396 `actions/create-github-app-token` 3.4.0 → 3.5.0

Low の PR をマージする App の token を作る action。`private-key` を渡さないときに GitHub Actions の OIDC で認証する経路が足された。karasu は
`private-key` を渡すので、これまでと同じ `createAppAuth` を通る。秘密鍵が空のときも、`merge` job は `permissions: {}` なので OIDC の token を
取れず、前と同じくエラーで止まる。

同梱の `p-retry` が 8.0.1 から 9.0.0 になった。この action は「5xx かネットワークのエラーだけやり直す」という条件を自分で渡していて、
その条件は変わらない。

これも PR の CI では動かない。壊れていれば Low の PR がマージされずに open のまま残るだけで、誤ってマージする方向には働かない。この
トリアージの ADR の PR が Low なので、それがマージされれば動作の確認になる。

### #4425 `wrangler` 4.176.0 → 4.176.2

karasu-nest のデプロイで `cf` が bundler として呼ぶ。`packages/nest/package.json` が変わるので、**マージすると karasu-nest の本番デプロイが走る**
（`nest-deploy.yml`）。PR の CI はデプロイの組み立てを試さない。そこで main と #4425 の lock のそれぞれで、gallery viewer のビルドと
`cf deploy --dry-run` を認証情報なしで動かした。どちらも成功し、bundle の大きさ（3506.45 KiB / gzip 1192.24 KiB）と binding は同じだった。

変更は、Worker の情報の取得と削除に使う API の endpoint の移行、互換日付の既定値の更新、Workflows の待ち時間の上限、`wrangler dev` の修正。lock では `workerd` と `miniflare` が、`cf` がすでに
使っている版に揃い、2 版ずつあったものが 1 版になる。

`get-intrinsic` が 1.3.0 から 1.3.1 に上がり、新しい名前が 3 つ入る。1.3.1 は、`Function('…')` で文字列を評価していた処理を、この 3 つの
小さなパッケージに置き換えた版である。3 つとも数行の関数で、install script は無い。`get-intrinsic` と同じ `ljharb` が 2025-01 から 2025-09 に
publish している。

`cf` 1.3.0（12-21 21:48 UTC 公開）は、#4425 の起票の約 3 分後に cooldown を抜けた。`wrangler` 4.177.0 は 12-29 14:37 UTC に、
`cf` 1.4.0 は 12-30 16:22 UTC に抜ける。作り直すと、分析していない版に上がる見込みなので、今の head のまま入れる。

### #4399 `dompurify` 3.5.1 → 3.5.2（runtime）

app の [NodeDetailPanel.tsx](../../packages/app/src/components/NodeDetailPanel.tsx) と
[EdgeDetailPanel.tsx](../../packages/app/src/components/EdgeDetailPanel.tsx) が、description の Markdown から作った HTML を消毒するのに使う。
karasu のセキュリティの境界なので、ほかより丁寧に見た。

- 修正は `SAFE_FOR_TEMPLATES`・`FORCE_BODY`・`IN_PLACE`・`<selectedcontent>` を許す設定などのもの。karasu はどれも使わず、既定の設定で
  `DOMPurify.sanitize(raw)` を呼ぶだけなので、既知の穴を塞ぐための更新ではない
- 挙動が変わると書かれた 3 つ（`ADD_TAGS`・`ADD_ATTR` に渡す関数、`TRUSTED_TYPES_POLICY`、`<selectedcontent>`）も使わない
- `docs/spec` と `docs/guide` の Markdown を HTML にしたもの 33 本と、攻撃によく使う文字列など 9 個を、jsdom の上で両方の版に通した。42 件すべてで
  出力が同じで、`onerror`・`javascript:`・`<script>`・`srcdoc` は取り除かれた

provenance は無いが、前の版と同じで、publisher（`cure53`）も同じ。`pnpm-workspace.yaml` の override（`^3.5.0`）はそのままでよい。
`monaco-editor` が使う版も一緒に 3.5.2 になる。

### #4398 `vscode-extension-tester` 8.32.0 → 8.33.0

`.claude/rules/dependabot.md` の VS Code の floor の規則に当てた。8.33.0 の `vscode-max` は 1.151.0 で、公開済みの `@types/vscode` のうち
それ以下で最も新しいのは、いまの floor と同じ 1.150.0 である。floor は上げず、bot PR のまま採用する。

本体の差分は対応する VS Code の版と依存の範囲、page object の修正と追加。ExTester の check は green。推移依存の `selenium-webdriver` 4.55.0・
`tar` 8.1.10・`glob` 15.0.9・`minimatch` 11.0.19・`js-yaml` 5.6.1 などは、それぞれの本来のリポジトリから provenance 付きで出ている。`got` 16.3.2 と
`ws` 8.23.4 は前の版と同じく provenance が無く、publisher も同じ。

### #4427 `astro` 7.5.2 → 7.5.3 と #4429 `@astrojs/starlight` 0.43.3 → 0.43.4

PR の CI は docs-site の `astro build` を走らせないので、main と 2 つの head のそれぞれでビルドし、81 ページの HTML を、asset のハッシュ、
`generator` の meta、`data-astro-cid` を除いて比べた。

- #4429: 違いは 0 ページ。変更は UI の翻訳（クメール語・ベンガル語の追加、インドネシア語の改善）
- #4427: 79 ページで、テーマを切り替えるインライン script だけが違う。関数が 1 つ呼び出し元に展開され、変数名がずれただけで、処理は同じ。
  本文の HTML の違いは 0 ページ

どちらの lock にも `shiki` 4.7.0 と `magic-string` 1.5.2 が入る。`magic-string` は `repository` が `Rich-Harris/magic-string` から
`made-in-common/magic-string` に変わった。旧 URL は新しいリポジトリに転送され、maintainers は前の版と同じ 4 人である。`made-in-common` は
既存のリポジトリを預かる共同管理の org で、ADR-4230 で `unifont` の移管を調べたときと同じ移管先。low と判断する。

docs-site に触れるので、マージすると GitHub Pages の deploy が走る。

### その他（#4397・#4426・#4428・#4430）

どれも provenance の出どころが前の版と同じで、CI は green。

- #4397 `@babel/parser` 8.1.9: Flow・TypeScript・placeholders の構文の修正
- #4426 `oxfmt` 0.84.0: format の check が green なので、整形し直すファイルは無い。追加行の `child_process` は `ldd --version` による musl の判定、
  `new Function` は同梱のライブラリのコード
- #4428 `vite` 8.4.5: CSS・watch・resolve の修正。`rolldown` 1.5.1 の追加行にある `execFileSync("pnpm", …)` は、WebContainer の上でだけ動く
  代替の経路。app の build と Playwright の check は green
- #4430 `oxlint` 1.99.0: リリースノートの BREAKING 3 件は Rust の crate の API のもので、CLI の利用者には当たらない。Lint は green

## 現時点の方針

**11 件すべてを、bot PR のまま採用する。** 差し替え PR は要らず、`@dependabot ignore` も設定しない。

マージの条件は ADR-4384 と同じにする。

- npm の PR は、merge-base と、その時点の `origin/main` とで、`pnpm-lock.yaml`・`pnpm-workspace.yaml`・ルートと `packages/*` の `package.json` が
  同一であること。required check が green で、head は `--match-head-commit` で固定する
- 作り直しで版が動いたら、同じ手順で分析し直す。low でない版か新しいパッケージ名が出たら、止めて kompiro に確認する

順序は次のとおり。

1. **#4424**（`azure/login`）。マージの直後に、「未解決の問い」1 の方法で確かめる
2. **#4396**（`create-github-app-token`）。npm の PR とは競合しない
3. **#4425**（`wrangler`）。今の head のまま入れる。マージの直後の karasu-nest の deploy が成功したことを見る
4. **#4428**（`vite`）。8.4.6 が 12-31 05:15 UTC に cooldown を抜けるので、その前に入れたい
5. **#4427**・**#4429**・**#4426**・**#4430**・**#4398**・**#4397**・**#4399**。1 本マージするたびに残り全部へ `@dependabot recreate` を頼み、最新の
   main に載ったものから入れる

app のデプロイ（`deploy.yml`）は、11 件のどれをマージしても走る。#4428 と #4399 は `packages/app` に触れるので、karasu-nest と karasu-mcp の
デプロイも走る。

すべて入れたら、この Design Doc を ADR に昇格させる。

## 却下した案

### `azure/login` を水曜の pre-release の後まで保留する

pre-release が 3.1.0 のまま走るので、12-30 の publish は確実に守れる。ただし、確かめる機会が 1 週間後の pre-release まで延びるだけで、
危険は減らない。手動の workflow で先に確かめられるなら、今入れるほうがよい。

### 時間を測るテスト（#4434）を直してからマージする

red の 2 件は、そのテストだけが落ちた。走らせ直して通れば、更新の判断には影響しない。原因を調べる前にしきい値だけ緩めるのも避けたい。

## 未解決の問い

1. **#4424 をマージした直後に `azure-identity-bootstrap.yml` を手動で走らせてよいか。** 推奨は「走らせる」。`vscode-release.yml` と同じ action と同じ
   入力で Azure にログインし、publish はしない。成功すれば、12-30 00:00 UTC の pre-release の前に動作を確かめられる。失敗したら #4424 を revert する。
   revert の PR も CI に 20 分ほどかかるので、12-29 21:00 UTC までに確認を終えられないなら、マージを pre-release の後に回す。
   ログには拡張の publish に使う identity の ID（GUID）が出るが、これは秘密情報ではなく、6 月にも同じ workflow を走らせている。走らせないなら、
   #4424 は pre-release の後にマージする
