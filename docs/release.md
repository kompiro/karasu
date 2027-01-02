# karasu — リリース・依存更新の運用

> 発火するタイミングでだけ読むファイル。**リリースを出すとき**（npm / VS Code 拡張）と
> **Dependabot PR を処理するとき**の手順を持つ。日常の開発フローは `docs/process.md`。
>
> `docs/process.md` と同じ規律で書く — 「今どうするか」だけを書き、経緯は ADR / Issue に置く
> （[ADR-2351](adr/2351-process-md-holds-instructions.md)）。

## Dependabot 運用ルール

### 通常の version update

- スケジュールは weekly / Monday、cooldown は全 semver レベル 7 日（`.github/dependabot.yml`）。
- 月曜のバッチ起票後にレビュー → マージする。バッチ単位で取り込み判断を ADR に残すことがある。
- VS Code の floor（`engines.vscode` と `@types/vscode`）は `vscode-extension-tester` の bump に合わせて動かす。`@types/vscode` 単独の version update は `ignore` で止めてある（[ADR-3070](adr/3070-vscode-floor-follows-extester.md)）。手順は `.claude/rules/dependabot.md`「VS Code の floor は `vscode-extension-tester` の bump で動かす」。

### GitHub Actions の依存（actions.lock）

workflow が使う action は、直接・推移的なものを含めて `.github/workflows/actions.lock` に commit SHA で固定する（[#3412](https://github.com/kompiro/karasu/issues/3412)）。workflow 側の `uses:` は `owner/repo@vX.Y.Z` の完全なタグで書き、SHA は lockfile が持つ。

- workflow を追加・削除・改名したとき、または `uses:` を手で変えたときは、リポジトリのルートで `gh actions-lock` を実行して lockfile を commit する。`uses:` を持たない workflow も lockfile に載る必要がある。拡張は CI と同じ版を入れる（`gh extension install github/gh-actions-lock --pin v0.4.0`）。既に入っている版を替えるときは、`gh extension remove gh-actions-lock` を先に実行する（入っている拡張に `install` を重ねると失敗する）。版は `gh extension list` で確かめる。
- Dependabot の `github-actions` PR は、lockfile の差分が同じ PR に含まれているかを確かめる。含まれていなければ、その PR のブランチで `gh actions-lock` を実行して commit する。
- lockfile は手で編集しない。ずれていると `verify-lockfile.yml`（`gh actions-lock --verify`）が落ち、runner も job 開始時に `Invalid lockfile` で止まる。`verify-lockfile.yml` は PR ごとと週次で走る。lockfile に載っていない workflow はタグをそのまま解決するので、PR で落ちたまま main に入れない。
- 更新先のタグは、リリースノートと公開からの日数（cooldown と同じ 7 日）を確認してから採る。

### Security update（GHSA 起因の即時 PR）

Dependabot security update は alert 検知時に即時起票され、`schedule` も `cooldown` も参照しない（`ignore` や `groups` など、security update にも効くオプションはある）。月曜以外に Dependabot PR が出ていたら、まず security update かどうかを確認する。

**pnpm workspace で同一 advisory に対して PR が複数起票された場合の処理:**

1. `pnpm-lock.yaml` を含む root スコープの PR を merge する。
2. `packages/<name>/package.json` のみを書き換える PR は close する。

`packages/*` 単独 PR は workspace ルートの lockfile を更新できず `pnpm install --frozen-lockfile` で必ず落ちる。`@dependabot recreate` でも `dependabot.yml` でも回避できない。同様の事象が再発した場合は ADR を増やさず、本ルールに従って処理する。

### エージェントによる下ごしらえ

いまは無い。Dependabot PR と security alert のトリアージは、手元で `/hane:dependabot` と `/hane:security-alert` を使って行う。

以前は 2 本の agentic workflow（gh-aw の `dependabot-triage` と `security-alert-sweep`）が下ごしらえをしていたが、どちらも Copilot で推論し、その利用料が雇用先の組織が用意した Copilot seat に付くため外した（[ADR-3421](adr/3421-remove-copilot-gh-aw-workflows.md)）。Copilot で推論する workflow は `scripts/ci/copilot-inference-policy.test.ts` が落とす。個人の課金で動かせるようになったら戻す（[#3421](https://github.com/kompiro/karasu/issues/3421)）。

## リリース運用

npm への公開は **changesets** で管理し、認証は **npm Trusted Publishing（GitHub OIDC）** で行う（token レス）。

### 対象パッケージ

npm 公開対象は `karasu`（CLI、`packages/cli`）と `@karasu-tools/core`（ライブラリ）と `karasu-skills`（agent 向け skill を収めた Claude Code plugin、`packages/skills`）。CLI は esbuild で `@karasu-tools/core` を内包した単一 ESM バンドルとしてビルドする（`packages/cli` の `build` スクリプト。公開 core への依存には切り替えない）。`@karasu-tools/app` / `@karasu-tools/lsp` / `@karasu-tools/e2e` / `@karasu-tools/vscode-e2e` は `.changeset/config.json` の `ignore` に入っており版管理・公開とも対象外。

`karasu-vscode`（VS Code 拡張）も changesets の**版管理対象**（`ignore` から除外）。ただし `private: true` のため `changeset pack` の計画に入らず npm へは stage されない。Marketplace への配布は自動で、stable は拡張の版が上がったリリースで `release.yml` から、pre-release は変更のあった週に公開する（後述「VS Code 拡張のリリース」）。changesets は version bump と `packages/vscode/CHANGELOG.md` 生成のみを担う。 `@changesets/cli` 3 は private パッケージを既定で版管理しない（`privatePackages` の既定が `{ version: false }`）ため、`.changeset/config.json` に `privatePackages: { "version": true, "tag": false }` を明示してこの扱いを保っている（[ADR-2877](adr/2877-dependabot-triage-2026-09-22.md)）。

> **`@karasu-tools/core` は v0.x（TS API、無保証）**。`.krs` / `.krs.style` 言語は v2.0 で v2.x の間の後方互換を約束するが、TS API は minor で破壊的変更を許す（[ADR-1314](adr/1314-krs-spec-v1-freeze.md)、[ADR-2677](adr/2677-language-v2-act.md)）。`exports` は公開先に `dist` を指し、`development` 条件で repo 内は TS ソースを解決するため `pnpm typecheck` は build 非依存。

> **`karasu`（CLI）の version floor は 0.6.0**。npm の `karasu` 名は旧 incarnation が `〜0.5.2` まで公開済みで、それ以下は `E400 Cannot publish over previously published version` になる。`@karasu-tools/core` は履歴がクリーンなため独立して 0.x（independent versioning）。

`karasu-skills` は `prepack` で、その時点の CLI の版（`packages/cli/package.json`）を各 SKILL.md の `metadata.karasu-version` と本文 Step 0 に刻み、`postpack` で元に戻す（刻むのは「この版以降の CLI 向け」という下限）。利用者はルートの `.claude-plugin/marketplace.json` を marketplace として追加し、npm の `karasu-skills` を plugin として入れる（`/plugin marketplace add kompiro/karasu` → `/plugin install karasu@karasu`）。設計は [ADR-2901](adr/2901-karasu-authoring-skill.md)（#2932）。

> **`karasu` は `karasu-skills` に依存する**（#2912）。`karasu skill install` が同梱の skill をコピーするため、CLI は `karasu-skills` を esbuild で内包せず実行時に解決する（ADR-1363 の「CLI は依存を内包する」の例外。中身は skill の文書だけ）。公開される `karasu` はその時点の `karasu-skills` の版を完全一致で指すので、`karasu-skills` が npm に無いと `npm i karasu` が解決できない。公開の計画は依存の順に並ぶので、`karasu` は `karasu-skills` が承認されて npm に載ってから stage される（下の「リリースの流れ」の手順 4）。

> **`karasu-skills` の初回 publish は手動**。npm の Trusted Publisher はパッケージが存在してからでないと登録できない（下の「前提」）。最初のリリース PR で版が確定したら、ローカルの `packages/skills` で `pnpm publish --access public`（OTP を求められる）を実行して一度だけ公開する。npmjs.com での Trusted Publisher（org `kompiro` / repo `karasu` / workflow `release.yml` / environment `npm`）の登録は、次に版を上げるリリース PR をマージする直前に行う（登録から 2 日以内に公開まで終えないと設定が失効する。下の「前提」）。以降は `release.yml` が OIDC で stage し、承認で公開される。`packages/skills/package.json` は `publishConfig.provenance` を持たない: provenance は Trusted Publishing で自動的に付き（`release.yml` の header）、ローカルからの初回 publish は provenance を作れないため。

> **`karasu-skills` をリリースしたら、インストール済みの plugin への届き方を確かめる**（#2932 の AT から移した項目）。新しい版を公開した後、前の版を入れた Claude Code で更新が自動で届くか、`/plugin` から手動で更新するかを確かめ、結果を `packages/skills/README.md` の「Install in Claude Code」に書く。書き終えたらこの注記を消す。

### 変更を加えるとき

公開・配布対象パッケージ（`karasu` / `@karasu-tools/core` / `karasu-vscode` / `karasu-skills`）に利用者から見える変更を入れる PR では、`pnpm changeset` を実行して `.changeset/<name>.md` を追加し、PR に含める。

- bump レベルは semver に従う（破壊的変更 = major、機能追加 = minor、修正 = patch）。各パッケージとも 0.x なので、当面は破壊的変更も minor で扱ってよい。
- **どのパッケージを名指すか**:
  - `packages/core` の利用者向け変更 → **`@karasu-tools/core` と `karasu` の両方**を名指す。core の bump は `karasu-vscode` へは自動 cascade するが、`karasu`（core を devDependency でバンドル）へはしないため。
  - `packages/cli` 固有の変更 → `karasu`
  - `packages/vscode` 固有の変更 → `karasu-vscode`
  - `packages/skills` の skill 本文の変更 → `karasu-skills`（CLI が `karasu-skills` を dependency に持つため、`karasu` も patch で自動 cascade する）
  - skill が前提にする CLI の挙動（コマンド・フラグ・出力・診断）の変更 → `karasu` **と** `karasu-skills`（skill 本文も同じ PR で直す。名指さないと CLI だけが公開され、利用者の手元の skill は古い手順のまま残る）
- 内部リファクタ・テスト・ドキュメントのみ・公開対象外パッケージのみの変更では changeset 不要。
- `CHANGELOG.md` の文面は利用者向けに書く（コミット subject の流用ではなく）。
- **experimental notation に触れる変更は promotion gate を通す**: `docs/roadmap.md` の [§promotion gate](roadmap.md#promotion-gatenotation-評価の規律) に載る watch item（experimental notation）を stable 層へ昇格させる／挙動を変える changeset では、[ADR-1820](adr/1820-notation-promotion-gate.md) の gate を通す。昇格なら **載せる言語版（後方互換な追加 = 言語 v1.x / 既存構文の変更・再設計 = 言語 v2.0）を決め、changeset と `CHANGELOG.md` に言語版遷移を明記**する（パッケージの bump レベルは semver 規約で独立に決める — [ADR-2124](adr/2124-version-vocabulary.md)。語彙の正典は [roadmap §version vocabulary](roadmap.md#version-vocabulary版語彙の定義--正典)）。判断根拠（実利用証拠 = karasu-nest の共有 corpus）を PR に書く。据え置きが既定なので、証拠が無ければ experimental のままにする。

`pnpm changeset status` で「未リリースの変更があるか」を確認できる。

### リリースの流れ

リリースは **GitHub Actions 起動**で行う。ローカルで `changeset version` は実行しない。Actions に PR 作成権限を与えなくて済むよう、bot による "Version Packages" PR は使わない。

リリースは **月次のリリーストレイン**で出す（[#2922](https://github.com/kompiro/karasu/issues/2922)）。毎月の最終日曜 00:00 UTC（09:00 JST）に Prepare が自動で走り、人がやるのは「Issue のリンクから PR を開く → CHANGELOG を読む → マージする」だけになる。臨時のリリースは Prepare を `workflow_dispatch` で起動すればいつでも出せる。

リリース手順は以下のとおり:

1. **"Release — Prepare"**（`release-prepare.yml`）が毎週日曜に起動し、月の最終日曜だけ発車する（手動の `workflow_dispatch` は曜日を問わず発車する）。`changeset version`（版 bump + `CHANGELOG.md` 生成 + lockfile 更新）を実行し、`chore/release-YYYY-MM-DD` ブランチを push して、トラッキング Issue（ラベル `release`）を立てる。Issue には PR を開くリンク、版が上がるパッケージの一覧、チェックリストが載る。pending changeset が無ければブランチも Issue も作らない（`@changesets/cli` 3 の `changeset version` は pending なしで exit 1 になるので、workflow は `.changeset/*.md` の有無を先に見て分岐する）。
   - ブランチ名が版ではなく日付なのは、版がパッケージごとに独立していて CLI の版が上がらないリリースもあるため。
   - **前のトレインの Issue か、`chore/release-*` の PR が開いたままなら発車しない**（それにコメントして失敗する）。同じ未マージの changeset で 2 本目のリリース PR を作らないため。前のトレインをマージするか close してから、Prepare を `workflow_dispatch` で起動し直す。
2. Issue のリンクから **PR を開く**（Actions は PR を作れないので人が開く。人が開くことで必須チェックも走る）。
3. **マージ前に版番号と `CHANGELOG.md` を必ず読む**（main ruleset の必須承認数は 0 = self-merge 可。目視確認はこの運用ルールで担保する）。このとき、**experimental notation の stable 昇格や破壊的変更が CHANGELOG に含まれるなら、promotion gate（[ADR-1820](adr/1820-notation-promotion-gate.md)）が通っているか・言語版に触れる変更が changeset / CHANGELOG に言語版遷移として明記されているか（[ADR-2124](adr/2124-version-vocabulary.md)、表記は `.krs language vX.Y`）を確認**する。問題なければ **squash マージ**する。
4. マージで `main` の `packages/**/CHANGELOG.md` が変わり、`release.yml`（`paths` filter）が発火する。stage は 2 つのジョブで行う（[#3240](https://github.com/kompiro/karasu/issues/3240)）。stage した版は、承認するまでインストールできない。何を stage したかは `stage` ジョブの summary に表で出る。
   - `pack` ジョブは依存を入れてビルドし、`node scripts/release/stage.mts pack` が `changeset pack` で公開の計画と tarball を作って、計画の**先頭のグループ**の tarball を artifact にする。OIDC のトークンを持たない。
   - `stage` ジョブは OIDC のトークンを持ち、依存を入れず cache も使わない。`node scripts/release/stage.mts publish` が artifact から tarball のファイルだけを受け取り、何を、どの順に、どの tag で stage するかをリリースコミットと npm から決め直して、`npm stage publish <tarball>` で stage する。tarball の `package.json` の名前・版・`publishConfig` がリリースコミットと合わなければ何も stage しない。乗っ取られた依存が変えられるのは tarball の中身だけになり、それは下の承認の照合で見つかる。npm は版のメタデータを tarball の中身から作るので、インストールに効く項目も tarball で決まる。
   - 計画は依存の順に並ぶ。`karasu` は `karasu-skills` を完全一致の版で指すので、`karasu-skills` が承認されて npm に載るまで `karasu` は stage されない（[TPL-3240](test-perspectives/TPL-3240-exact-pinned-dependency-installable-after-its-target.md)）。
   - `stage.mts` はリリースのコミット（`chore/release-*` をマージしたコミット）でしか stage しない。計画に、このコミットで版を上げていないパッケージがあれば何も stage せずに止まる（下の「reject したとき」）。
   - tag は版から決まる。prerelease でなければ `latest`、prerelease は `.changeset/pre.json` の tag で、`pre.json` が無ければ止まる。
   - `workflow_dispatch` での手動再実行も可。
5. 認証は **GitHub OIDC（Trusted Publishing）**。`release.yml` の `stage` ジョブの `id-token: write` を npm が短命クレデンシャルに交換する。npm の Trusted Publisher は GitHub の environment `npm` を条件にしていて、その environment を名乗るのは `stage` ジョブだけなので、ほかのジョブ（依存を入れる `pack` や `vscode`）のトークンでは stage できない。`NPM_TOKEN` は不要（保持しない）。provenance は trusted publishing で**自動付与**される（`--provenance` 不要）。stage の要件は npm >= 11.15.0 / Node >= 22.14.0 で、`release.yml` が pin する Node 24 が同梱する npm が満たすため、npm を別途アップグレードするステップは持たない（[ADR-2397](adr/2397-node-24-baseline.md)）。
6. **kompiro が手元で `pnpm release:approve` を実行して承認する。** スクリプトはリリースコミットを一時的な worktree に取り出してビルドし、`changeset pack` の計画の順に、stage された tarball のファイルを手元の pack と比べる。一致すれば確認を求め、グループごとに `npm stage approve` する（npm が 2FA を求める）。次のグループがあれば `release.yml` の run を再実行して stage させ、stage のジョブが終わるのを待って同じことを繰り返す。最後に `release-confirm.yml` を起動する。
   - 再実行で待つのは、新しい attempt の `Pack` と `Stage on npm` の 2 つのジョブだけで、run 全体の終わりは待たない。2 つとも成功すれば次のグループの照合へ進み、どちらかが成功以外（skipped・cancelled を含む）で終わるか、読めないか、1 時間たっても終わらなければ止まる。VS Code 拡張のジョブと `close-train` の結果は見ないので、拡張の公開が失敗しても npm の承認は止まらない。拡張の失敗は今までどおり `close-train` が Issue にコメントするので、直して **Re-run failed jobs** で再実行する（[#3944](https://github.com/kompiro/karasu/issues/3944)）。
   - stage のジョブで止まったときは、次のグループはまだ stage されていない。run の失敗したジョブを **Re-run failed jobs** で再実行し（終わっていなければ待ち）、stage されてから `pnpm release:approve` を実行し直す。承認済みのグループは計画から消えているので、まだ承認していないグループから続く。スクリプトは run を再実行しない。
   - 再実行する前には、run の今の attempt が拡張のジョブと `close-train` まで終わるのを待つ（GitHub は終わっていない run を再実行できない）。たいていは照合と承認のあいだに終わるが、拡張のジョブが別の拡張の run（週次の pre-release など）の後ろで待っていると、そのぶん次のグループが遅れる。1 時間たっても終わらないか、run を読めなければ止まる。そのときは run が終わってから **Re-run all jobs** で再実行し（拡張のジョブは、タグが公開済みと示す版を出し直さない）、次のグループが stage されてから `pnpm release:approve` を実行し直す。
   - 最後に `release-confirm.yml` を起動する前にも、run の今の attempt が終わるのを待つ（`release-confirm.yml` は拡張のジョブの成功を見て Issue を閉じる）。30 分で待つのをやめて起動し、run を読めなければすぐに起動する。そのときは毎日の run が後で Issue を閉じる。
   - 照合の相手を手元で作るのは、乗っ取られた CI の run が正規の run より先に偽の tarball を stage しても、比べる相手までは偽れないようにするため。
   - 承認の前に比べられるのはファイルだけである。npm は版のメタデータ（依存や `scripts` など、インストールに効く項目）を tarball とは別に受け取り、stage のキューはそれを見せない（`npm stage view` に manifest は無い）。`stage` ジョブは依存のコードを動かさずに tarball から stage するので、メタデータは tarball の中身で決まり、ファイルの照合がそのまま効く。それが崩れたときに気づくため、スクリプトは 1 つ承認するたびに、その版が npm に載るのを待ってすぐにインストールに効く項目を手元の pack と比べ、違えば `release-confirm.yml` を起動して Issue に報告させ、次の版を承認せずに止まる。止まったら「公開後の照合に落ちたとき」に従う。
   - この照合が防ぐのは、乗っ取られた CI の run と、main 以外のブランチからの run である。リリースコミットの依存そのものに毒が入っていれば、手元の `pnpm install` と `pnpm build` も同じ依存を実行するので、手元の pack や比べるスクリプトも書き換えられうる。`release-confirm.yml` の `verify` と同じ限界で、依存の更新は Dependabot のトリアージ（上）で防ぐ。
   - 計画に無い版（たとえばより高い版）が stage のキューにあれば表示する。承認せずに `npm stage reject <id>` で消す。
   - npm は stage された版を自動で審査し、終わるまでは承認を `E409`（`automated review hasn't finished`）で断る。スクリプトはこのときだけ 3 分おきに 10 回まで承認をやり直す。断られるのは 2FA の後なので、**やり直すたびに npm が 2FA を求める**。10 回やり直しても終わらなければ止まるので、時間を置いて `pnpm release:approve` を実行し直す（[#4395](https://github.com/kompiro/karasu/issues/4395)）。ほかの理由で断られたときは、やり直さずに止まる。
   - `karasu-skills` を承認したら、間を空けずに `karasu` まで進める。skill は刻まれた CLI の版より古い CLI では Step 0 で止まるので（[ADR-2901](adr/2901-karasu-authoring-skill.md)）、そのあいだに skill を更新した利用者が止まる。
   - npmjs.com の画面で承認してもよい。その前に `pnpm release:approve --dry-run` を実行すれば、承認せずに照合だけを行える。画面で承認したときは、次のグループの stage も `release.yml` の run の再実行も自分で行う。
7. **`release-confirm.yml`** が、リリースコミットで版を上げた npm パッケージのうち npm に載ってタグがまだ無い版を、承認の経路を問わず照合する。`verify` ジョブ（読み取りのみ）がリリースコミットをビルドして pack し、`npm pack <name>@<version>` で取り出した公開済みの tarball とファイルを比べる。npm はレジストリのメタデータから依存を解決するので、メタデータのうちインストールに効く項目（依存、`bin`、`scripts`、`os` / `cpu` など）も pack の `package.json` と比べる。`record` ジョブ（依存を入れない）が、一致した版にだけタグ（`karasu@X.Y.Z` / `@karasu-tools/core@X.Y.Z` / `karasu-skills@X.Y.Z`。対象は `scripts/release/github-release.mts` の `RELEASED_PACKAGES`）を打ってリリースコミットに push し、GitHub Release **`release-YYYY-MM-DD`**（リリースコミットの UTC 日付。同じ日の 2 回目以降は `-2`, `-3`）を作る。本文は各パッケージの `CHANGELOG.md` の該当版の節。
   - `pnpm release:approve` が最後に起動するほか、毎日 1 回の `schedule` でも走る（画面での承認を拾う）。開いているトレインが無いか、リリース PR がまだマージされていなければ何もしない。
   - 照合に落ちた版と、計画に無いのに公開された版（`latest` 以外の dist-tag のものも含む）があれば、Issue にコメントしてタグを打たない（下の「公開後の照合に落ちたとき」）。
   - 一部のパッケージだけが npm に載っていれば、まだ載っていない版と、続きの進め方（`pnpm release:approve`）をコメントする。`karasu` が npm にあるのに、それが指す `karasu-skills` の版が無ければ失敗してコメントする。
8. 同じ `release.yml` の run で VS Code 拡張も公開される（下の「VS Code 拡張のリリース」）。npm の承認を待たない。
9. **トラッキング Issue を閉じるのは**、リリースコミットで版を上げた npm パッケージのタグがすべてリリースコミットを指し、`release.yml` の VS Code のジョブが成功（公開を飛ばした成功を含む）したとき。`release-confirm.yml` が Release のリンクを付けて閉じる。npm の版を上げなかったトレインは `release.yml` の `close-train` が閉じる。
   - `close-train` は、承認待ちの版があれば一覧と `pnpm release:approve` の案内をコメントし、Issue を開いたままにする（承認待ちは失敗ではない）。
   - run が失敗すれば、失敗した run のリンクをコメントして Issue を開いたままにする（次のトレインはそれが閉じるまで発車しない）。直したら **Re-run failed jobs** で再実行する。

#### reject したとき

reject した版のタグは現れないので、トレインの Issue は閉じない。理由で次の手が分かれる。

- **stage された tarball が正しくなかった**（照合に落ちた）: reject して版を空け、正しい tarball を stage し直す。`stage` ジョブは成功で終わっているので、`release.yml` のその run を **Re-run all jobs** で再実行する。照合に落ちたということは CI か依存が乗っ取られている疑いがあるので、再実行の前に原因を調べ、再実行のあとも照合をやり直す。原因を取り除けないあいだは、下の「CI の経路が使えないとき」に従って手元から stage する。
- **リリースそのものを出さないと決めた**（stage した版に不具合があった）: 残りの stage 済みの版も reject する。リリースコミットで版を上げた npm パッケージ（`RELEASED_PACKAGES`。VS Code 拡張は含めない）のうち、版が npm に載っていないものごとに patch の changeset を足す PR をマージしてから、トレインの Issue に理由を書いて手で閉じる。判定は「その版が npm に載っていない」の 1 つで、reject した版も、後のグループでまだ stage されていない版（たとえば `karasu-skills` を承認して止めたときの `karasu`）も当たる。`pnpm release:approve --dry-run` を実行すれば、計画に残る版（後のグループは `Later:` の行）が分かる。次のリリースでそのパッケージの版が上がり、使わなかった版番号は飛ぶ。
  - 承認済みの版があれば npm に残る（unpublish はしない）。Issue を閉じる前に `release-confirm.yml` を手で起動し、タグと Release を作る。
  - `karasu-skills` を承認したあとで `karasu` を reject したか、stage する前に取りやめたら、skill は刻まれた版の CLI が出るまで止まる。changeset の PR をマージしてトレインの Issue を閉じたら、月次のトレインを待たずに `release-prepare.yml` を手動で実行して、次の `karasu` を出す。直しに時間がかかるなら、取りやめた変更を戻した状態で出してよいが、承認した skill が使う CLI の変更（新しいコマンドやフラグ）は戻さない。
  - changeset を足し忘れると、次のリリースで `stage.mts` が「版を上げていないパッケージ」で止まる。そのリリースでは何も stage されていないので、計画に載っているパッケージごとに patch の changeset を足す PR をマージし、そのトレインの Issue を手で閉じて、`release-prepare.yml` を手動で実行する。

#### 公開後の照合に落ちたとき

照合に落ちた版はすでにインストールできる。`pnpm release:approve` が承認の直後にインストールに効く項目の違いで止まったときも、ここに従う。`release-confirm.yml` は落ちた版にタグを打たず、落ちた版とファイルの一覧をトレインの Issue にコメントする。同じリリースで照合を通った版にはタグが打たれ、Release も作られる（あれば更新される）ので、次の手を決める前に、どの版にタグがあるかと Release の中身を確かめる。tarball は npm が展開に使う node-tar と、別に書いた厳格な読み取りの両方で読み、両方が同じファイルを読んだときだけ比べる。どちらかが読めない tarball も、照合に落ちたものとして扱う。差分を調べて次の手を決める。

- **環境で変わるファイルだった**（誤検出）: 照合の規則（`scripts/release/tarball.mts`）を直す PR をマージし、`release-confirm.yml` を起動し直す。`pnpm release:approve` は実行した checkout の規則で比べるので、実行し直すときは更新した `main` を checkout してから実行する。`pnpm release:approve` が承認の途中で止まっていたら、止まったグループにまだ承認していない版があるかで分ける。あれば、その版は stage 済みなので、そのまま `pnpm release:approve` を実行し直す。グループを全部承認していて計画に次のグループが残るなら、それはまだ stage されていないので、先にリリースコミットの `release.yml` の run を再実行して stage させてから実行し直す。分かっている差は 2 つあり、照合はこの 2 つだけを許す。1 つは `THIRD_PARTY_NOTICES.md` のプラットフォーム固有のパッケージの節の見出しで、両方の見出しが `pnpm-lock.yaml` に `os` か `cpu` を持つパッケージの名前なら（`@esbuild/linux-arm64` と `@esbuild/linux-x64` など）違ってよい。節は除かずに順に比べ、節の数と各節の本文は同じでなければならないので、片方にだけある節や本文の違いは誤検出ではなく本物の不一致である。もう 1 つはルートの `package.json` の依存の表（`dependencies` など）のキーの順で、`pnpm pack` は `workspace:` から解決した項目を実行のたびに違う順で末尾に書く（[#3945](https://github.com/kompiro/karasu/issues/3945)）。ほかのフィールドのキーの順は比べる（`exports` はキーの順で解決が決まる）。
- **tarball が正しくなかった**: 侵害として扱い、下の「侵害された版を npm から取り下げる」に従う。

#### 侵害された版を npm から取り下げる

終わったとき、次が成り立っている。

- 侵害された版と、それを完全一致で指す版を、どの dist-tag も指していない（戻せる安全な版があるとき）
- その版は npm から消えているか、deprecate の警告が付き、npm に削除を依頼してある
- 3 パッケージの Trusted Publisher の接続が無く、stage のキューに版が残っていない
- 置き換える版の changeset が `main` に入り、トレインの Issue に経緯が残っている

手順は上から順に行う。**利用者への被害を最初に止めるのは手順 3（dist-tag を戻す）** なので、1 と 2 で手間取ったら 3 を先に行ってよい。`npm dist-tag` には `--dry-run` が効かず、unpublish は取り消せないので、コマンドは打つ前に版番号を読み直す。

**始める前に**: npm 11.15.0 以上で `npm login` する。書き込みのたびに 2FA を求められる。セッションは 2 時間で切れるので、認証のエラーが出たら `npm whoami` で確かめ、切れていれば `npm login` し直す。package access の「disallow tokens」が拒むのは granular access token での公開で（[npm docs](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/)）、`npm login` のセッションはそれとは別のものである。ただし npm の文書は `dist-tag`・`unpublish`・`deprecate` への効き方までは書いていない。ログインしているのに拒否されても package access は緩めず、手順 6 の窓口に伝える。

1. **新しい版が出る道を塞ぐ。**
   - **自分が承認していない版が公開されていたら、npm のアカウントも乗っ取られたとみなし、これを最初に行う。** パスワードを変え、2FA の設定と、`npm owner ls <name>` が自分だけかを 3 パッケージで確かめる（知らない owner は `npm owner rm <user> <name>` で外し、外せなければ手順 6 の窓口にすぐ伝える）。`npm token list` のトークンを `npm token revoke <ID>` で消す（反映に 1 時間ほどかかることがある）。`npm login` のセッションはこの一覧に出ず、2 時間で切れる（[changelog](https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/)）。パスワードを変えればセッションが切れるとは文書に無いので、手順 6 の窓口に無効化を頼む。**返事も 2 時間の経過も待たずに次へ進み**、2 時間たったら、公開済みの版、dist-tag、owner、接続、stage のキューをもう一度見直す。
   - 3 パッケージとも、npmjs.com の Settings → Trusted publishing で接続を**すべて**消す（1 パッケージに 10 個まで持てる。見覚えの無い接続があれば控えてから消す）。CLI なら `npm trust list <name>` で ID を調べ、`npm trust revoke <name> --id=<ID>` で消す。
   - `npm stage list` に残る版をすべて `npm stage reject <id>` で消す。
   - VS Code 拡張の公開も止める: `gh workflow disable vscode-release.yml`。止めないと、毎週水曜に `main` の先頭が承認なしで pre-release に出る。無効にしても走っている run は止まらないので、`gh run list --workflow vscode-release.yml` と `gh run list --workflow release.yml`（ここから呼ばれる拡張のジョブは `release.yml` の run に入る）で終わっていない run を探し、`gh run cancel <ID>` で止める。
   - 手順が終わるまで `release.yml` の再実行と `pnpm release:approve` をしない。トレインの Issue に「次のグループを stage する」と促すコメントが付いても従わない。
2. **取り下げる版を決めて、証拠を残す。** 消した後では取れない。
   - 侵害された版に加えて、それを完全一致で指す公開済みの版も取り下げる。npm の上で karasu のパッケージを指すのは `karasu` → `karasu-skills` だけである（`@karasu-tools/core` は CLI に内包されるので、依存としては現れない）。`karasu-skills` が侵害されたら、それを指す `karasu` を次で探す。

     ```
     for v in $(npm view karasu versions --json | jq -r '.[]'); do echo "$v $(npm view karasu@$v dependencies.karasu-skills)"; done
     ```

   - 版ごとに空のディレクトリを作り、その中で `npm view <name>@<版> --json > metadata.json` と `npm pack <name>@<版> --ignore-scripts` を実行して、メタデータと tarball を保存する。tarball の URL（`dist.tarball`）は手順 4 で使う。中身を実行しない。
   - 同じリリースコミットから出たほかの版と VS Code 拡張も、同じ原因で汚れていないかを調べる。拡張は承認を経ずに公開される。拡張の取り下げはこの手順の外である。
3. **dist-tag を戻す。** これで `npm i <name>` は侵害された版を取らなくなる。`karasu` を先に、`karasu-skills` を後にする。
   - `npm dist-tag ls <name>` で、取り下げる版を指すタグをすべて控える。
   - `latest` は `npm dist-tag add <name>@<前の版> latest` で戻す。前の版は、照合を通った版（git のタグ `<name>@<版>` がある版）のうち、取り下げないものの一番新しい版にする。`latest` は外さずに、必ず付け替える。**安全な版が 1 つも無ければ**付け替えられないので、`npm deprecate <name> "<文面>"` で全部の版に警告を付け、手順 4 を飛ばして、手順 6 の報告と削除の依頼をすぐに行う。
   - ほかのタグも同じく戻し、戻す先が無ければ `npm dist-tag rm <name> <tag>` で外す。
   - もう一度 `npm dist-tag ls <name>` を実行して確かめる。
   - unpublish より先に行うのは、`npm unpublish` がその版を指すタグを消し、`latest` を**残りの版で semver が一番高いもの**（prerelease も含む）に付け替えるため。正しい版とは限らず、元のタグも後からは分からない。
4. **unpublish を試す。** `karasu` を先に、`karasu-skills` を後にする（逆にすると、`karasu` が無い版を指したまま残る）。

   ```
   npm unpublish <name>@<版>
   ```

   - **版を必ず書き、`--force` を付けない。** 版を書かずに `--force` を付けるとパッケージごと消え、24 時間は同じ名前で公開できない。最後の 1 版のときも npm が `--force` を求めて止まるので、そのときは unpublish せずに手順 5 へ進む。
   - npm が受け付ける条件は [npm Unpublish Policy](https://docs.npmjs.com/policies/unpublish/) にある。npm のほかのパッケージがそれに依存していない、直近 1 週間のダウンロードが 300 未満、owner が 1 人、の 3 つである。公開から 72 時間以内なら依存の条件だけでよいとあるが、文書はそれを「新しく作ったパッケージ」について書いているので、当てにしない。
   - **`karasu-skills` は拒否されると見込む。** `karasu` 0.9.0 以降がそれに依存しているからである。拒否されたら手順 5 へ進む。
   - 成功の表示だけで終わりにしない。`npm view <name>@<版> version` が `E404` になることと、`curl -sI <控えた tarball の URL>` が 404 になることの両方を確かめる。npm は版の一覧から消した後で tarball を消すので、途中で落ちると tarball だけが残る。やり直しても版が一覧に無いので、何もせずに成功と表示する。404 にならないときは、配信のキャッシュが残っていることもあるので時間を置いて見直し、それでも残っていたら手順 6 で伝える。
5. **unpublish できなかった版を deprecate する。**

   ```
   npm deprecate <name>@<版> "Compromised release. Do not install. Use <name>@<正しい版>."
   ```

   - 版は 1 つずつ書く。範囲を書くと prerelease も含めて当たり、版を書かないと全部の版に付く。
   - deprecate は警告を出すだけで、版はインストールできるまま残る。`karasu` の侵害されていない版を完全一致の都合だけで取り下げるときは、文面をその事情に合わせる。
   - `npm view <name>@<版> deprecated` に文面が出ることを確かめる。
6. **npm に知らせる。** 版か tarball が残っていれば、削除の依頼になる。消えていても報告する。
   - パッケージのページの「Report malware」から送る（[npm docs](https://docs.npmjs.com/reporting-malware-in-an-npm-package/)）。自分のパッケージでも使える。npm は確認できたらパッケージをレジストリから外し、置き換えの版と advisory を出し、公開したアカウントを止めるかも判断する。**そのため、自分がメンテナであること、対象の版だけを消してほしいこと、残してほしい正しい版を必ず書く。**
   - 書くこと: パッケージ名、影響のある版をすべて、何が起きるか、侵害の経路、手順 2 で控えた integrity、公開された時刻、リリースコミットと照合の結果のリンク、unpublish が拒否されたときの文面。
   - unpublish や deprecate のコマンドが失敗する、条件を満たすのに拒否される、tarball だけが残るときは、npm のサポート（<https://www.npmjs.com/support>）に同じ内容を送る。
   - 返事までの時間を npm は約束していない。**版が残るあいだは、完全一致や lockfile で指す利用者がその版を入れられる。** 返事を待たずに 7 へ進む。
7. **利用者に知らせ、記録を直す。**
   - GitHub の Security Advisory（<https://github.com/kompiro/karasu/security/advisories>）を、影響のある版と正しい版を書いて公開する。
   - 照合に落ちた版に git のタグは無い。照合を通ったのに道連れで取り下げた版（`karasu` など）には、タグと Release の節がある。**タグは消さず、動かさない**（ビルド元のコミットの記録である）。取り下げたことの追記は手順 8 で行う。
8. **置き換える版を用意して、Issue を閉じる。**
   - 取り下げた版番号は、unpublish しても二度と使えない。取り下げた版（unpublish でも deprecate でも）のパッケージと、計画に残っていてまだ stage されていない版のパッケージごとに、patch の changeset を足す PR をマージする。
   - トレインの Issue に、取り下げた版、各手順の結果、npm への連絡の状況を書いて、手で閉じる。
   - 閉じた後で、道連れで取り下げた版の載る GitHub Release に、取り下げたことと advisory へのリンクを書き足す。Issue が開いているあいだは `release-confirm.yml` が毎日 Release をタグから作り直すので、先に書くと消える。閉じた後も `vscode-release.yml` が作り直すことがあるので、上の changeset にも同じことを書く。
   - 原因を取り除いてから次を出す。取り除いたら、次のリリース PR をマージする前に `gh workflow enable vscode-release.yml` で拡張の公開を戻す。接続を消したので、次のリリース PR をマージする直前に Trusted Publisher を登録し直す（下の「前提」。2 日以内に公開まで終えないと失効する）。

> この手順は npm の公式の文書と npm CLI 11.16.0 のコードで確かめた。公開中のパッケージでは試していない。`latest` の付け替え先と、tarball を後から消す順序は、文書ではなく CLI のコード（`libnpmpublish` の `unpublish`）による。`npm dist-tag rm <name> latest` をレジストリが受け付けるかは、文書に無く確かめていないので、手順に使っていない。

#### CI の経路が使えないとき

`stage.mts` は stage の認証を npm に任せていて、OIDC でなくても動く。CI の stage が失敗したら、リリースコミットを手元に取り出し、`pnpm install --frozen-lockfile && pnpm build` のあと `npm login` して、次の 2 つを続けて実行する。stage したあとは承認から記録までいつもの流れに乗る。

```
node scripts/release/stage.mts pack --out-dir <dir>
node scripts/release/stage.mts publish --tarballs <dir>
```

- `<dir>` は毎回新しいディレクトリにする。前のグループの tarball が残っていると `publish` が止まるので、`pack` は空でないディレクトリを拒む。
- 手元ではビルドと stage が同じ場所で動くので、`stage` ジョブを分けた効果は無い。承認の直後のインストールに効く項目の照合（上の手順 6）が、メタデータの食い違いを受ける。
- 計画に次のグループがあると、`pnpm release:approve` は承認のあとで `release.yml` の run を再実行して stage させる。CI の経路が使えないあいだはこの再実行が失敗し、スクリプトはそこで止まる。止まったら、同じ手元のリリースコミットで上の 2 つをもう一度実行して次のグループを stage し、`pnpm release:approve` を実行し直す。承認済みのグループは npm に載って計画から外れているので、スクリプトは次のグループから照合する。グループが残るあいだ、これを繰り返す。
- 手元から stage した版には provenance が付かない（`stage.mts` は GitHub Actions の外では `--provenance=false` を付ける）。
- Trusted Publisher の接続が無いパッケージの版を、接続を作る前に出すときもこの手順を使える。
- 実装の PR を revert して `release.yml` を再実行する方法では戻せない。再実行は元の run と同じリリースコミットで走る。

> 前提: 公開対象パッケージごとに npmjs.com で **Trusted Publisher**（org `kompiro` / repo `karasu` / workflow `release.yml` / environment `npm`）を登録しておくこと。新規パッケージは登録前に一度存在している必要があるため、**初回だけローカルから手動 publish**（`pnpm publish`、provenance off + OTP）してから登録する。
>
> - **Allowed actions は stage だけを許可する**。「Allow `npm publish`」と「Allow `npm dist-tag`」は外す。前者が残ると CI から承認なしに公開でき、後者を許可すると乗っ取られた run が `latest` を動かせる。2026-09-03 以降に登録した設定は stage だけを許可する状態で始まる。
> - **environment `npm` を条件にする**。GitHub の repo の environment `npm` は deployment branch を `main` だけにする。`stage` ジョブだけがこの environment を名乗るので、依存を入れるジョブのトークンや、別のブランチで書き換えた `release.yml` の run のトークンを npm は受け入れない。
> - package access は「Require two-factor authentication and disallow tokens」にする。
> - **新しく登録するのは、そのパッケージの版を上げるリリース PR をマージする直前**。登録直後の設定は「not yet validated」で、登録から 2 日以内にその設定で公開が 1 回成功しないと失効する（[npm docs](https://docs.npmjs.com/trusted-publishers/)）。登録したら 2 日以内に承認まで終える。失効した設定では stage が `E404` になり、npmjs.com には「This trusted publisher configuration has expired」と出る。失効したら削除し、同じく次のリリース PR をマージする直前に登録し直す（2026-10-15 のトレインで `karasu-skills` が当たった。[#3238](https://github.com/kompiro/karasu/issues/3238)）。

### VS Code 拡張のリリース

`karasu-vscode` の**版 bump と `CHANGELOG.md` は上記 changesets フローで自動**化される（`changeset version` が `packages/vscode/package.json` の version を更新）。`private: true` なので `release.yml` は npm へ stage しない。Marketplace への stable の公開は、版が bump されたリリースの後に `release.yml` から自動で行う:

1. リリース PR のマージで走る `release.yml` が、npm の stage のあとに **"VS Code Extension Release"**（`vscode-release.yml`）を `workflow_call` で呼ぶ。手動で出すときは Actions タブから `workflow_dispatch` で起動する（`pre_release` input を付けると下の pre-release になる）。
2. `package.json` の version が **既に公開されていれば公開しない**。拡張の版が上がらなかった月のトレインでは公開しない（下のとおり、前の版の GitHub Release を同じ中身で作り直すだけになる）。判定は 2 段で行う（[#3944](https://github.com/kompiro/karasu/issues/3944)）。
   - まずタグ `karasu-vscode@X.Y.Z` を見る。タグがビルド元のコミット（下の 4）を指していれば、前の attempt が公開した版なので、Marketplace に問い合わせずに公開を飛ばす。タグは公開の成功の後にしか打たない（下の 5）ので、`release:approve` が次のグループのために run を再実行したときも、人が **Re-run all jobs** をしたときも、Marketplace の一覧の反映の遅れ（2026-11-29 のトレインでは公開から 8 分たっても出なかった）に左右されない。このときも `record` ジョブは走り、タグはそのまま、GitHub Release をタグから作り直す（何度走っても同じ Release になる。版が上がらなかったトレインでは前の版のリリースコミットの Release を作り直すので、Release の本文を手で直しても戻る）。
   - タグが無いか、別のコミットを指していれば、Marketplace に stable として既にあるかを `vsce show` で確かめ、あれば公開しない。タグが無いのに stable として既にあれば、前の attempt が公開のあとタグを打つ前に落ちたとみて、`record` ジョブがビルド元のコミットにタグを打ち、GitHub Release に拡張の節を加える。このときは `main` 以外の ref では失敗する（[#4020](https://github.com/kompiro/karasu/issues/4020)）。別のコミットを指す古いタグは動かさない。同じ版が pre-release にしか無ければ stable として出せないので失敗する。`vsce show` 自体が失敗したときも失敗する。
   - タグは手で打っても公開済みとして扱われる。Marketplace に無い版のタグを手で打たない。
3. 認証は **Microsoft Entra ID via GitHub OIDC**（`AZURE_CLIENT_ID` / `AZURE_TENANT_ID` 変数。未設定時は build + package のみで publish はスキップ）。
4. ビルドは main の先頭ではなく、**拡張の現在の版を設定したコミット（リリース PR のマージコミット）** から行う。リリース後に main へ入った次回分の変更を拡張に混ぜないため。
5. Marketplace への公開が成功したら、`record` ジョブがそのコミットに `karasu-vscode@X.Y.Z` を打ち、同じコミットの GitHub Release に拡張の節を加える（Release が無ければ作る）。公開に失敗した版にはタグを打たない（[#2939](https://github.com/kompiro/karasu/issues/2939)）。

#### 週次の pre-release

stable とは別に、`main` の先頭を Marketplace の pre-release チャネルへ毎週出す（[#2940](https://github.com/kompiro/karasu/issues/2940)）。メンテナの作業は無い。

1. **起動**: `vscode-release.yml` が毎週水曜 00:00 UTC（09:00 JST）に走る。臨時に出すときは `workflow_dispatch` を `pre_release` 付きで起動する。`main` 以外の ref では失敗する。
2. **変更が無い週は出さない**: ビルドした `.vsix` の `extension/` 配下を、Marketplace で一番高い版（チャネルを問わない）の `.vsix` と比べる。`package.json` の `version` 以外が全部同じなら公開を飛ばす（notice が出る。ジョブは成功）。`.vsix` を取得・展開・比較できなかったときは失敗する。
3. **版**: `<main の stable の major>.<minor>.<YYYYMMDDNN>`（例: `0.5.0` の 2026-11-04 は `0.5.2026110401`）。`NN` はその日の通し番号で、Marketplace の版一覧から決める。版は runner の作業ツリーにだけ書き、`main` にはコミットしない。changeset も消費しない。
   - stable の patch（`0.5.1`）は pre-release（`0.5.2026...`）より低いので、pre-release の利用者には翌週の pre-release で届く。stable の minor が上がると（`0.6.0`）、pre-release の利用者も stable に移り、次の pre-release は `0.6.<日付>` から始まる。
   - Marketplace は既存の pre-release より低い版の stable を受け付ける（Python・Jupyter・rust-analyzer で観測）。この方式はその挙動を前提にする。
4. **タグ**: 公開に成功したら、ビルド元のコミットに `karasu-vscode-pre/<版>` を打つ。名前に `@` を含めないので、stable のタグ収集と `release-YYYY-MM-DD` の GitHub Release には入らない。pre-release の GitHub Release は作らない。タグの push だけが失敗したときは「Re-run failed jobs」でやり直す。「Re-run all jobs」は公開したばかりの版と比べて「変更なし」で止まり、タグを打たない。
5. **利用者の切り替え**: Extensions ビューで拡張のページを開き「Switch to Pre-Release Version」を選ぶ。

> 比較はビルドが決定的であることに依存する。`THIRD_PARTY_NOTICES.md` はインストールされたプラットフォーム別バイナリ（`@esbuild/linux-x64` など）を載せるので、runner のアーキテクチャを変えた最初の週は「変更あり」として公開される。手元（arm64）でビルドした `.vsix` も、この 1 ファイルだけ Marketplace のものと違う。

> **`packages/vscode/README.md` の画像は絶対 URL で書く**（`https://raw.githubusercontent.com/kompiro/karasu/main/packages/vscode/images/...`）。`vsce` は相対画像パスを repository-**root** の raw URL に書き換えるが `repository.directory` を考慮しないため、monorepo では Marketplace 上で 404 になる。

> 拡張は npm と同じトレインで出す（[#2922](https://github.com/kompiro/karasu/issues/2922)）。版はパッケージごとに独立なので、拡張の版が上がらないリリースもある。

### CLI の後方互換

`karasu` CLI のうち、skill やスクリプトが呼ぶ面（コマンド名、フラグ、終了コード、`karasu check --format json` などの機械向けの出力）は後方互換を保つ（[#2961](https://github.com/kompiro/karasu/issues/2961)、設計は [ADR-2901](adr/2901-karasu-authoring-skill.md) の「利用者の手元でのずれ」）。Claude Code はサードパーティ marketplace の plugin を自動更新しないので、新しい CLI と古い skill の組み合わせは利用者の手元で普通に起きる。その互換の責任を CLI が持つ。

- **名前を変える・廃止する**: 古い名前を消さず、`packages/cli/src/deprecations.ts` の `DEPRECATIONS` に 1 行足す（種別、古い名前、代わり、廃止した版、削除する版）。古い名前は `--help` に出ない別名として動き続け、呼ばれると stderr に 1 行出す: `karasu: deprecated: 'old' -> 'new' (since 0.8.0, removal 1.0.0)`。
- **別名を削除してよいのは major のリリースだけ**（0.x の間は 1.0.0 まで削除しない）。削除は CHANGELOG で予告する。削除した項目には `removed: true` を付け、**表から消さずに墓標として残す**。墓標の名前は「未知のコマンド」ではなく、同じ形式の `karasu: removed: ...` 行を出して終了コード 1 で失敗する。
- **人向けの行は約束に含めない**: 診断の行（`Warning[KRS041]: ...`）は人が読むためのもので、形はマイナーリリースで変えてよい。変えるときは CHANGELOG で知らせる。スクリプトと skill は `karasu check --format json` を読み、`code` で判定する（[#3654](https://github.com/kompiro/karasu/issues/3654)）。JSON はフィールドを足しても互換の範囲内で、消す・意味を変えるときは `schemaVersion` を上げる。形は [docs/spec/diagnostics.md](spec/diagnostics.md#how-a-diagnostic-is-shown) に書いた。
- **問い合わせ**: `karasu capabilities --json` が CLI の版、登録済みのコマンドとフラグ、表の全項目を返す。形式は [docs/tools/cli.md](tools/cli.md#karasu-capabilities-what-this-cli-accepts) に書いた。

守られているかは CLI の vitest（`packages/cli/src/compat.test.ts`）が確かめる。

- `agent-surface.json` に記録したコマンドやフラグが、表に項目のないまま消えると失敗する。新しいコマンドやフラグを足したときも、`agent-surface.json` への追記を求めて失敗する（追記した名前が互換の約束に入る）。
- `karasu reference` の topic 名も `agent-surface.json` に記録する。`DEPRECATIONS` はコマンドとフラグだけを扱うので、topic の名前を変えるときは `packages/cli/src/reference-topics.ts` の `aliases` に古い名前を残す（[#3015](https://github.com/kompiro/karasu/issues/3015)）。
- 表の各項目について、別名の代わりが今も登録された名前であること、削除する版が 1.0.0 以上の major であること、CLI の版が削除する版に達した項目に `removed: true` が付いていることを確かめる。
- repo 内の skill は常に最新の名前を使う。`pnpm lint:skill-cli-refs` は、`.claude/skills/**` が表にある名前を使っていたら失敗する。古い名前は、利用者の手元に残る古い skill のためだけにある。

### 未対応のフォローアップ

- **changeset-bot**（GitHub App）— PR に changeset の有無をコメントしてくれる。リポジトリを public 化したので有効化を検討する。
