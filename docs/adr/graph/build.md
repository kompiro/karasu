# ADR Topic: build

Solid nodes belong to `build`; gray dashed nodes are ghosts showing cross-topic references to help navigation.

Other topics: [overview](../graph.md).
```mermaid
flowchart TD
  subgraph build["build"]
    ADR_45["ADR-45<br/>Bun への移行は採用しない"]
    ADR_65["ADR-65<br/>main ブランチの健全性維持戦略"]
    ADR_123["ADR-123<br/>GitHub Markdown レンダリングサービス — `serve.ts` の `/ren..."]
    ADR_128["ADR-128<br/>Dependabot による依存更新の自動化"]
    ADR_158["ADR-158<br/>依存パッケージのメジャー更新 — 2026 年 3 月"]
    ADR_199["ADR-199<br/>依存パッケージ更新 — 2026-03-31"]
    ADR_209["ADR-209<br/>Markdown レンダリングに marked、ファイル監視に chokidar を採用"]
    ADR_284["ADR-284<br/>start-dev スキルで Claude セッション名を機能名にリネームしない"]
    ADR_308["ADR-308<br/>npm パッケージスコープを @karasu-tools/* に変更"]
    ADR_349["ADR-349<br/>依存パッケージ更新 — 2026-04-07"]
    ADR_377["ADR-377<br/>リリーストグルを伴う Trunk-Based Development"]
    ADR_579["ADR-579<br/>Preview workflow はラベル駆動をやめ path filter で制御する"]
    ADR_633["ADR-633<br/>Dependabot バッチトリアージ（2026-04-14）"]
    ADR_671["ADR-671<br/>HTML サニタイズに DOMPurify を採用"]
    ADR_769["ADR-769<br/>依存パッケージ更新 — 2026-04-20"]
    ADR_784["ADR-784<br/>依存パッケージ更新 — 2026-04-21"]
    ADR_843["ADR-843<br/>Feature toggle ポリシー — compile-time、短命、卒業時に削除"]
    ADR_903["ADR-903<br/>Secret 必須の CI ジョブは bot 作者の PR で skip する"]
    ADR_909["ADR-909<br/>依存更新バッチ — 2026-04-28"]
    ADR_953["ADR-953<br/>Required Check は paired stub workflow で docs-on..."]
    ADR_1038["ADR-1038<br/>Dependabot security update — `@anthropic-ai/sdk..."]
    ADR_1084["ADR-1084<br/>portable な開発スキルは `kompiro/hane` plugin に切り出し、ka..."]
    ADR_1085["ADR-1085<br/>ユーザー作成 worktree は `.claude/worktrees/<branch>` ..."]
    ADR_1112["ADR-1112<br/>依存パッケージ更新 — 2026-05-05"]
    ADR_1296["ADR-1296<br/>in-app Reference データを `reference-data.ts` に集約し、..."]
    ADR_1314["ADR-1314<br/>.krs / .krs.style を v1.0 として凍結する（ハイブリッド版管理）"]
    ADR_1315["ADR-1315<br/>OSS リリース自動化に changesets を採用し、当面は `karasu`（CLI）の..."]
    ADR_1320["ADR-1320<br/>OSS リリースのライセンス順守を allowlist CI と自動生成 THIRD_PART..."]
    ADR_1338["ADR-1338<br/>`fast-uri` を `pnpm.overrides` で `^3.1.2` に固定（GH..."]
    ADR_1350["ADR-1350<br/>Dependabot Batch Triage (2026-05-12) — `pnpm/ac..."]
    ADR_1363["ADR-1363<br/>@karasu-tools/core を v0.x の公開パッケージにする（developme..."]
    ADR_1370["ADR-1370<br/>リリースを workflow_dispatch 起動の Prepare → release P..."]
    ADR_1443["ADR-1443<br/>Dependabot Batch Triage (2026-05-19) — `pnpm/ac..."]
    ADR_1474["ADR-1474<br/>Dependabot security update — transitive 依存を pnp..."]
    ADR_1574["ADR-1574<br/>docs/guide の hero スニペットを正典として、レンダリング済み SVG を生成・..."]
    ADR_1575["ADR-1575<br/>docs/ を single source of truth として Astro Starli..."]
    ADR_1593["ADR-1593<br/>Dependabot security update — transitive 依存を pnp..."]
    ADR_1611["ADR-1611<br/>Dependabot Batch Triage (2026-06-15) — `actions..."]
    ADR_1628["ADR-1628<br/>docs-site の Examples gallery は examples/ をビルド時レ..."]
    ADR_1642["ADR-1642<br/>example を examples/<lang>/<name>/ に揃え、docs gall..."]
    ADR_1652["ADR-1652<br/>Dependabot security update — transitive 依存を pnp..."]
    ADR_1675["ADR-1675<br/>js-yaml transitive 脆弱性（alert #24）を read-yaml-fi..."]
    ADR_1681["ADR-1681<br/>karasu CLI の publish 成果物を単一バンドル `dist/index.js`..."]
    ADR_1694["ADR-1694<br/>Dependabot security alert（undici #37/#38, dompu..."]
    ADR_1722["ADR-1722<br/>Dependabot Batch Triage (2026-06-23) — `pnpm/ac..."]
    ADR_1729["ADR-1729<br/>app E2E（Playwright）はラベル駆動をやめ path filter で起動する"]
    ADR_1742["ADR-1742<br/>VS Code E2E（extension host / WebView）もラベル駆動をやめ ..."]
    ADR_1758["ADR-1758<br/>VS Code 拡張を changesets の版管理対象に含める"]
    ADR_1820["ADR-1820<br/>notation promotion gate — experimental notation..."]
    ADR_1848["ADR-1848<br/>Dependabot Triage (2026-06-30) — `actions/check..."]
    ADR_1855["ADR-1855<br/>Dependabot Triage (2026-07-08) — `actions/cache..."]
    ADR_1862["ADR-1862<br/>TypeScript 7.0（native compiler）を採用する"]
    ADR_1866["ADR-1866<br/>app E2E（Playwright）を Required status check にし、p..."]
    ADR_1890["ADR-1890<br/>CI ランナーは Ubicloud を採用し、secret を握る publish / dep..."]
    ADR_2106["ADR-2106<br/>Dependabot トリアージ 2026-07-21 — setup-node 採用・ast..."]
    ADR_2111["ADR-2111<br/>Dependabot security update — brace-expansion / ..."]
    ADR_2115["ADR-2115<br/>Dependabot security update 第 2 便 — fast-uri / s..."]
    ADR_2124["ADR-2124<br/>version vocabulary — 言語版とパッケージ semver は独立の軸とし、言..."]
    ADR_2129["ADR-2129<br/>Dependabot security alert"]
    ADR_2139["ADR-2139<br/>Dependabot security 第 2 便 — postcss の後続 advisor..."]
    ADR_2142["ADR-2142<br/>Dependabot security 第 3 便 — brace-expansion OOM..."]
    ADR_2152["ADR-2152<br/>Dependabot トリアージ 2026-07-27 — 6 件全採用、radix の pu..."]
    ADR_2260["ADR-2260<br/>docs サイトは本番と同じ base path のまま別 Pages プロジェクトへ PR ..."]
    ADR_2318["ADR-2318<br/>Dependabot トリアージ 2026-08-03 — react 分割 PR の相互ブロ..."]
    ADR_2333["ADR-2333<br/>Dependabot トリアージ 2026-08-04 — LSP protocol の単独 ..."]
    ADR_2337["ADR-2337<br/>LSP は client と server を同時に上げ、protocol 版の一致を不変条件..."]
    ADR_2341["ADR-2341<br/>Security alert 2026-08-04 — brace-expansion / f..."]
    ADR_2351["ADR-2351<br/>docs/process.md は「今どうするか」だけを持つ — 経緯は ADR / Issu..."]
    ADR_2356["ADR-2356<br/>開発規約は「いつ読まれるか」で置き場を決める — 常時 / 発火時 / 編集時の 3 層"]
    ADR_2390["ADR-2390<br/>Security alert 2026-08-07 — js-yaml は既存 overrid..."]
    ADR_2397["ADR-2397<br/>ツールチェーンの Node.js を 24（Active LTS）に上げ、公開パッケージの下限..."]
    ADR_2401["ADR-2401<br/>pnpm 11 へ移行し、pnpm 設定の正本を pnpm-workspace.yaml に一..."]
    ADR_2404["ADR-2404<br/>Security alert 2026-08-08 — dompurify は overrid..."]
    ADR_2419["ADR-2419<br/>PoC の生成物は gitignore された `reports/` に出力し、spike ブ..."]
    ADR_2436["ADR-2436<br/>spike の PoC レポートは private な Claude Artifact として..."]
    ADR_2440["ADR-2440<br/>production 依存の license allowlist に BlueOak-1.0...."]
    ADR_2447["ADR-2447<br/>Dependabot トリアージ 2026-08-10 — PR 枠を 8 に広げ、peer ..."]
    ADR_2472["ADR-2472<br/>Dependabot トリアージ 2026-08-13 — 判定軸を CI の色から「upst..."]
    ADR_2474["ADR-2474<br/>Dependabot 反映手段の呼称を「差し替え PR」に統一し、過去 ADR も遡って揃える"]
    ADR_2493["ADR-2493<br/>knip に compiled extension をたどらせ、configuration h..."]
    ADR_2562["ADR-2562<br/>Dependabot トリアージ 2026-08-17（@types/vscode と eng..."]
    ADR_2564["ADR-2564<br/>Dependabot security alert 2026-08-18（auto-dismi..."]
    ADR_2623["ADR-2623<br/>Dependabot トリアージ 2026-08-25 — ADR の assumptions..."]
    ADR_2640["ADR-2640<br/>PR の一次レビューに CodeRabbit を入れる（advisory 固定）"]
    ADR_2643["ADR-2643<br/>stacked PR は最下層 1 本だけをレビュー対象にし、draft では分単位の CI ..."]
    ADR_2658["ADR-2658<br/>依存更新トリアージの下ごしらえを gh-aw の scheduled workflow に任せる"]
    ADR_2671["ADR-2671<br/>Dependabot トリアージ 2026-08-31 — exact peer は枠ではなく..."]
    ADR_2693["ADR-2693<br/>Dependabot security alert 2026-09-03（`fast-uri`..."]
    ADR_2716["ADR-2716<br/>CodeRabbit のレビューを request changes workflow に移す"]
    ADR_2753["ADR-2753<br/>Dependabot トリアージ 2026-09-07 — 生成物への部分編集は却下し、再生成に畳む"]
    ADR_2773["ADR-2773<br/>Dependabot トリアージ 2026-09-08 — repo 側の宣言が bot の届..."]
    ADR_2786["ADR-2786<br/>安全網が結論を出せない回は run ごと失敗させ、detection のモデルを pin する"]
    ADR_2804["ADR-2804<br/>raw NUL byte を含む tracked file を除外リスト方式の全走査で検出し、..."]
    ADR_2805["ADR-2805<br/>テスト suite の timeout はテストステップに置き、job 予算は setup を..."]
    ADR_2807["ADR-2807<br/>suite の job 予算は、共有の setup 観測最大を step 境界の上に載せて確保する"]
    ADR_2813["ADR-2813<br/>Dependabot security alert 2026-09-12（`js-yaml` ..."]
    ADR_2836["ADR-2836<br/>Dependabot トリアージ 2026-09-14：vitest 5 の major は ..."]
    ADR_2839["ADR-2839<br/>dependabot-triage workflow の週次 cron を止め、dispatc..."]
    ADR_2877["ADR-2877<br/>Dependabot トリアージ 2026-09-22：changesets 3 は CI が..."]
    ADR_2898["ADR-2898<br/>/code-review は draft PR に当て、CodeRabbit の初回レビューは..."]
    ADR_2922["ADR-2922<br/>毎月の最終日曜に Release — Prepare を自動で走らせ、VS Code 拡張も同..."]
    ADR_2939["ADR-2939<br/>リリースごとにパッケージのタグを push し、release-YYYY-MM-DD の Gi..."]
    ADR_2940["ADR-2940<br/>VS Code 拡張の main を毎週 Marketplace の pre-release ..."]
    ADR_2949["ADR-2949<br/>auto-merge する ADR-only PR は CodeRabbit の自動レビュー対..."]
    ADR_2983["ADR-2983<br/>Dependabot トリアージ 2026-09-29：jsdom 30.1.0 は upst..."]
    ADR_2985["ADR-2985<br/>Dependabot security alert 2026-09-29（`undici` の..."]
    ADR_3000["ADR-3000<br/>karasu-nest を main への push で自動 deploy し、対象 path..."]
    ADR_3002["ADR-3002<br/>Dependabot security alert 2026-09-30（5 つの overr..."]
    ADR_3011["ADR-3011<br/>正否が差分だけで決まる小さな PR は、人間の承認を得て skip-coderabbit ラベ..."]
    ADR_3017["ADR-3017<br/>`karasu serve` のプレビュー app を serve 専用 build として ..."]
    ADR_3020["ADR-3020<br/>karasu-nest を karasu-nest.kompiro.dev カスタムドメインだ..."]
    ADR_3052["ADR-3052<br/>/engineering:code-review は draft PR を作る前に base ..."]
    ADR_3069["ADR-3069<br/>Dependabot トリアージ 2026-10-05：mocha 12 を含む 8 件を採用..."]
    ADR_3077["ADR-3077<br/>Dependabot security alert 2026-10-06（transitive..."]
    ADR_3117["ADR-3117<br/>CodeRabbit から外す PR は PR 本文の ignore コマンドで外し、ラベルは..."]
    ADR_3138["ADR-3138<br/>`karasu serve` の app build は専用 entry から始め、Monac..."]
    ADR_3162["ADR-3162<br/>karasu serve の Share は、公開版 app を指すリンクで出す"]
    ADR_3196["ADR-3196<br/>Dependabot トリアージ 2026-10-14：npm 6 件を採用し、Radix は..."]
    ADR_3203["ADR-3203<br/>Dependabot security alert 2026-10-14（sharp の ov..."]
    ADR_3240["ADR-3240<br/>npm の公開を staged publishing にし、OIDC のトークンを持つジョブで..."]
    ADR_3242["ADR-3242<br/>Dependabot トリアージ 2026-10-15：npm 5 件をそのまま採用し、vit..."]
    ADR_3246["ADR-3246<br/>`@vscode/vsce` 4.0.0 で利用元がいなくなった override（`fast..."]
    ADR_3257["ADR-3257<br/>app の E2E suite の step 境界を 25 分、job 予算を 45 分に上げる"]
    ADR_3271["ADR-3271<br/>PR と Issue はマージで同時に閉じ、マージ後にしか確かめられない項目は別の Issue..."]
    ADR_3286["ADR-3286<br/>PR のレビューの深さとマージの経路を、変更から決めたリスク段階で変える"]
    ADR_3304["ADR-3304<br/>Dependabot トリアージ 2026-10-19：npm 11 件をそのまま採用し、gh..."]
    ADR_3326["ADR-3326<br/>draft を外す前に CodeRabbit CLI を base ブランチとの差分へ 1 回..."]
    ADR_3333["ADR-3333<br/>Claude が gh pr ready を実行した直後に、PostToolUse フックで ..."]
    ADR_3335["ADR-3335<br/>main へのコミットは lefthook の pre-commit / pre-merge-..."]
    ADR_3337["ADR-3337<br/>docs/process.md を常時読む核と、作業を始めたときに読むトピックに分ける"]
    ADR_3340["ADR-3340<br/>converge のラウンドでは指摘を種類として直し、push の前にそのラウンドの修正分だけ..."]
    ADR_3342["ADR-3342<br/>ブランチでローカルの CLI レビューが済むまで、Claude のセッションの gh で gh..."]
    ADR_3344["ADR-3344<br/>ソースファイルに行数予算を設け、超えているファイルは現在の行数で pin する"]
    ADR_3345["ADR-3345<br/>組み込み examples は `examples/` から生成し、`examples.ts`..."]
    ADR_3350["ADR-3350<br/>リリーストレインの PR の段階を、差分が changeset version の出力だけなら..."]
    ADR_3359["ADR-3359<br/>描画が変わる PR に、merge-base と比べた before/after の画像を添付する"]
    ADR_3381["ADR-3381<br/>Dependabot トリアージ 2026-10-26：npm 12 件をそのまま採用し、ch..."]
    ADR_3399["ADR-3399<br/>Dependabot security alert 2026-10-30（qs と seria..."]
    ADR_3412["ADR-3412<br/>GitHub Actions の依存を actions.lock で固定し、検証を requi..."]
    ADR_3421["ADR-3421<br/>Copilot で推論する gh-aw の workflow を外し、個人の課金で動かせるまで..."]
    ADR_3504["ADR-3504<br/>Low の ADR の PR は draft を経ずに作り、ゲートはその create を 1..."]
    ADR_3514["ADR-3514<br/>gh pr ready のゲートは --repo をそのまま渡して同じ PR を読み、base..."]
    ADR_3528["ADR-3528<br/>paired stub が同名の check を success で報告しても、実 run の..."]
    ADR_3542["ADR-3542<br/>High の PR で人間が読む範囲を、合意済みの Design Doc で絞り、仕様の文面が..."]
    ADR_3571["ADR-3571<br/>PRD は docs/prd に置かず prd ラベルの Issue にし、展開した Epic..."]
    ADR_3575["ADR-3575<br/>Dependabot トリアージ 2026-11-02：npm 8 件をすべて採用し、LSP ..."]
    ADR_3586["ADR-3586<br/>Dependabot security alert 2026-11-03（@azure/msa..."]
    ADR_3673["ADR-3673<br/>Low の PR は、main に固定した workflow が GitHub App の名義..."]
    ADR_3751["ADR-3751<br/>Dependabot トリアージ 2026-11-09：npm 14 件を採用し、@types..."]
    ADR_3786["ADR-3786<br/>Low のファイルが karasu のドメインの外へのリンクを足したら Medium にする"]
    ADR_3797["ADR-3797<br/>@karasu-tools/core は pack の前に dist/ を空にする"]
    ADR_3799["ADR-3799<br/>app の Pages Functions を security 境界に数え、function..."]
    ADR_3818["ADR-3818<br/>試験導入の PR は Issue を閉じず、Design Doc は試験より前に置く"]
    ADR_3819["ADR-3819<br/>Design Doc のパスを書いた Refs の行でも、合意済みの Design Doc が..."]
    ADR_3827["ADR-3827<br/>Pages Functions のバンドルに残るモジュールを最後までたどり、境界の外のものはデ..."]
    ADR_3870["ADR-3870<br/>Dependabot トリアージ 2026-11-16：16 件を採用し jsdom 31 は..."]
    ADR_3896["ADR-3896<br/>レビューの指摘への対応は原則に従って Claude が決め、kompiro は一覧を見て違うも..."]
    ADR_3915["ADR-3915<br/>Dependabot トリアージ 2026-11-23：16 件を採用し Babel 8 と ..."]
    ADR_3920["ADR-3920<br/>実装・レビュー・検証のセッションが名前で宛先を決めて直接やりとりする"]
    ADR_3923["ADR-3923<br/>実装セッションは、検証セッションがいなければ開くボタンを出し、受け渡しの行を prompt で渡す"]
    ADR_3927["ADR-3927<br/>いちばん外側の関数に行数の上限を設け、超えている関数は関数ごとに pin する"]
    ADR_3944["ADR-3944<br/>release:approve は stage のジョブの結果だけで続け、タグが公開済みと示す..."]
    ADR_3965["ADR-3965<br/>Dependabot トリアージ 2026-11-30：15 件をすべて採用し dompuri..."]
    ADR_3969["ADR-3969<br/>セッション同士の受け渡しは Issue か PR の番号で宛先を決め、受け手は head を確..."]
    ADR_3977["ADR-3977<br/>Dependabot security alert 2026-12-03（minimatch ..."]
    ADR_4005["ADR-4005<br/>Dependabot トリアージ 2026-12-07：14 件すべてを bot PR のまま..."]
    ADR_4020["ADR-4020<br/>公開済みなのにタグが無い拡張の版は、再実行の record がタグを打つ"]
    ADR_4028["ADR-4028<br/>Low PR merger の App に Issues の書き込み権限を足し、マージした P..."]
    ADR_4094["ADR-4094<br/>PR の途中で見つけた別の問題は、ふつうの使い方で困るものだけを Issue にし、ほかは P..."]
    ADR_4129["ADR-4129<br/>Dependabot トリアージ 2026-12-14：16 件すべてを採用し、oxlint ..."]
    ADR_4164["ADR-4164<br/>Dependabot security alert 2026-12-20（semver は @..."]
    ADR_4194["ADR-4194<br/>packages/ を変える High の PR では、手順 8 で組み込みの /code-r..."]
    ADR_4230["ADR-4230<br/>Dependabot トリアージ 2026-12-21：21 件をすべて採用し、4 件を 3 ..."]
    ADR_4257["ADR-4257<br/>core は TypeScript のままにし、Rust / wasm への移植は spike..."]
    ADR_4258["ADR-4258<br/>Dependabot security alert 2026-12-24（domutils の..."]
    ADR_4331["ADR-4331<br/>Web 版 MCP サーバーを専用の Worker で動かし、アクセスを制限せず、受け取ったモ..."]
    ADR_4384["ADR-4384<br/>Dependabot トリアージ 2026-12-25：7 件をすべて採用し、TypeScri..."]
    ADR_4435["ADR-4435<br/>Dependabot トリアージ 2026-12-29：11 件をすべて bot PR のまま..."]
    ADR_4474["ADR-4474<br/>関数の行数の pin を下げるか消すだけの変更は、PR を High にしない"]
    ADR_9001["ADR-9001<br/>モノレポ構成の採用"]
    ADR_9020["ADR-9020<br/>npm publish を Trusted Publishing（GitHub OIDC）に移..."]
  end
  ADR_8["ADR-8<br/>[styling] ビルトインスタイルの一元化と構造化リファレンス"]
  ADR_1974["ADR-1974<br/>[parser] system view の意味的クラスタを宣言する `boundary` 構文と `bound..."]
  ADR_2065["ADR-2065<br/>[core-concepts] 語彙 register の確定 — tag / annotation をツール語彙に閉じ、fa..."]
  ADR_2075["ADR-2075<br/>[resolver] 宣言スコープで描画できない edge endpoint を診断する — peer はノードイン..."]
  ADR_2165["ADR-2165<br/>[parser] 論理ノードの containment 規則は `canContain` を唯一の定義とし、違反..."]
  ADR_2184["ADR-2184<br/>[resolver] 同じモデリング状態を表す配置には同じ診断を出す — `system` 直下の domain に..."]
  ADR_2209["ADR-2209<br/>[edges] エッジのプロパティブロックを additive に足し、位置引数 label は正式な sho..."]
  ADR_2578["ADR-2578<br/>[project] karasu-nest は server-side reverse をやめ、投稿を預かるギャラ..."]
  ADR_2677["ADR-2677<br/>[core-concepts] 言語 v2.0 を実施する: tag / annotation 語彙を閉じ、facet と b..."]
  ADR_2782["ADR-2782<br/>[vscode] VS Code の floor を 1.137 に上げ、ExTester の vscode-m..."]
  ADR_2901["ADR-2901<br/>[chat-ai] AI authoring は利用者のエージェントセッションと karasu CLI skill..."]
  ADR_2969["ADR-2969<br/>[project] 運用者だけの段階をコードで守る — サインインを数値 user id の許可リストに限る"]
  ADR_2995["ADR-2995<br/>[project] ギャラリーの公開投稿の OGP 画像を要求時に描き、保存せず edge のキャッシュに置く"]
  ADR_3620["ADR-3620<br/>[adr-tooling] 昇格 PR の張り替えに、隣の Design Doc への参照・ラベル・番号での言い換えを含める"]
  ADR_1296 --> ADR_8
  ADR_1628 --> ADR_1575
  ADR_1820 --> ADR_1314
  ADR_2124 --> ADR_1314
  ADR_2436 --> ADR_2419
  ADR_2922 --> ADR_2939
  ADR_3000 --> ADR_2578
  ADR_3000 --> ADR_2969
  ADR_3020 --> ADR_2578
  ADR_3020 --> ADR_2969
  ADR_3326 --> ADR_3052
  ADR_3342 --> ADR_3326
  ADR_3504 --> ADR_3286
  ADR_3673 --> ADR_3286
  ADR_3896 --> ADR_3286
  ADR_3896 --> ADR_3542
  ADR_3923 --> ADR_3969
  ADR_4028 --> ADR_3673
  ADR_4094 --> ADR_3896
  ADR_1974 --> ADR_1820
  ADR_2065 --> ADR_1314
  ADR_2065 --> ADR_1820
  ADR_2075 --> ADR_1314
  ADR_2165 --> ADR_1296
  ADR_2165 --> ADR_1314
  ADR_2184 --> ADR_2165
  ADR_2184 --> ADR_1314
  ADR_2209 --> ADR_1314
  ADR_2677 --> ADR_1314
  ADR_2677 --> ADR_1820
  ADR_2677 --> ADR_2065
  ADR_2677 --> ADR_2124
  ADR_2782 --> ADR_2562
  ADR_2901 --> ADR_1315
  ADR_2901 --> ADR_1758
  ADR_2995 --> ADR_3020
  ADR_3620 --> ADR_3286
  ADR_2716 -.supersedes.-> ADR_2640
  ADR_2807 -.supersedes.-> ADR_2805
  ADR_3052 -.supersedes.-> ADR_2898
  ADR_3117 -.supersedes.-> ADR_3011
  ADR_3117 -.supersedes.-> ADR_2949
  ADR_3246 -.supersedes.-> ADR_1338
  ADR_3257 -.supersedes.-> ADR_2807
  ADR_3286 -.supersedes.-> ADR_2716
  ADR_3286 -.supersedes.-> ADR_3117
  ADR_3421 -.supersedes.-> ADR_2658
  ADR_3421 -.supersedes.-> ADR_2786
  ADR_3421 -.supersedes.-> ADR_2839
  ADR_3969 -.supersedes.-> ADR_3920

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_45 not_adopted
  class ADR_65 accepted
  class ADR_123 accepted
  class ADR_128 accepted
  class ADR_158 accepted
  class ADR_199 accepted
  class ADR_209 accepted
  class ADR_284 not_adopted
  class ADR_308 accepted
  class ADR_349 accepted
  class ADR_377 accepted
  class ADR_579 accepted
  class ADR_633 accepted
  class ADR_671 accepted
  class ADR_769 accepted
  class ADR_784 accepted
  class ADR_843 accepted
  class ADR_903 accepted
  class ADR_909 accepted
  class ADR_953 accepted
  class ADR_1038 accepted
  class ADR_1084 accepted
  class ADR_1085 accepted
  class ADR_1112 accepted
  class ADR_1296 accepted
  class ADR_1314 accepted
  class ADR_1315 accepted
  class ADR_1320 accepted
  class ADR_1338 superseded
  class ADR_1350 accepted
  class ADR_1363 accepted
  class ADR_1370 accepted
  class ADR_1443 accepted
  class ADR_1474 accepted
  class ADR_1574 accepted
  class ADR_1575 accepted
  class ADR_1593 accepted
  class ADR_1611 accepted
  class ADR_1628 accepted
  class ADR_1642 accepted
  class ADR_1652 accepted
  class ADR_1675 accepted
  class ADR_1681 accepted
  class ADR_1694 accepted
  class ADR_1722 accepted
  class ADR_1729 accepted
  class ADR_1742 accepted
  class ADR_1758 accepted
  class ADR_1820 accepted
  class ADR_1848 accepted
  class ADR_1855 accepted
  class ADR_1862 accepted
  class ADR_1866 accepted
  class ADR_1890 accepted
  class ADR_2106 accepted
  class ADR_2111 accepted
  class ADR_2115 accepted
  class ADR_2124 accepted
  class ADR_2129 accepted
  class ADR_2139 accepted
  class ADR_2142 accepted
  class ADR_2152 accepted
  class ADR_2260 accepted
  class ADR_2318 accepted
  class ADR_2333 accepted
  class ADR_2337 accepted
  class ADR_2341 accepted
  class ADR_2351 accepted
  class ADR_2356 accepted
  class ADR_2390 accepted
  class ADR_2397 accepted
  class ADR_2401 accepted
  class ADR_2404 accepted
  class ADR_2419 accepted
  class ADR_2436 accepted
  class ADR_2440 accepted
  class ADR_2447 accepted
  class ADR_2472 accepted
  class ADR_2474 accepted
  class ADR_2493 accepted
  class ADR_2562 accepted
  class ADR_2564 accepted
  class ADR_2623 accepted
  class ADR_2640 superseded
  class ADR_2643 accepted
  class ADR_2658 superseded
  class ADR_2671 accepted
  class ADR_2693 accepted
  class ADR_2716 superseded
  class ADR_2753 accepted
  class ADR_2773 accepted
  class ADR_2786 superseded
  class ADR_2804 accepted
  class ADR_2805 superseded
  class ADR_2807 superseded
  class ADR_2813 accepted
  class ADR_2836 accepted
  class ADR_2839 superseded
  class ADR_2877 accepted
  class ADR_2898 superseded
  class ADR_2922 accepted
  class ADR_2939 accepted
  class ADR_2940 accepted
  class ADR_2949 superseded
  class ADR_2983 accepted
  class ADR_2985 accepted
  class ADR_3000 accepted
  class ADR_3002 accepted
  class ADR_3011 superseded
  class ADR_3017 accepted
  class ADR_3020 accepted
  class ADR_3052 accepted
  class ADR_3069 accepted
  class ADR_3077 accepted
  class ADR_3117 superseded
  class ADR_3138 accepted
  class ADR_3162 accepted
  class ADR_3196 accepted
  class ADR_3203 accepted
  class ADR_3240 accepted
  class ADR_3242 accepted
  class ADR_3246 accepted
  class ADR_3257 accepted
  class ADR_3271 accepted
  class ADR_3286 accepted
  class ADR_3304 accepted
  class ADR_3326 accepted
  class ADR_3333 accepted
  class ADR_3335 accepted
  class ADR_3337 accepted
  class ADR_3340 accepted
  class ADR_3342 accepted
  class ADR_3344 accepted
  class ADR_3345 accepted
  class ADR_3350 not_adopted
  class ADR_3359 accepted
  class ADR_3381 accepted
  class ADR_3399 accepted
  class ADR_3412 accepted
  class ADR_3421 accepted
  class ADR_3504 accepted
  class ADR_3514 accepted
  class ADR_3528 accepted
  class ADR_3542 accepted
  class ADR_3571 accepted
  class ADR_3575 accepted
  class ADR_3586 accepted
  class ADR_3673 accepted
  class ADR_3751 accepted
  class ADR_3786 accepted
  class ADR_3797 accepted
  class ADR_3799 accepted
  class ADR_3818 accepted
  class ADR_3819 accepted
  class ADR_3827 accepted
  class ADR_3870 accepted
  class ADR_3896 accepted
  class ADR_3915 accepted
  class ADR_3920 superseded
  class ADR_3923 accepted
  class ADR_3927 accepted
  class ADR_3944 accepted
  class ADR_3965 accepted
  class ADR_3969 accepted
  class ADR_3977 accepted
  class ADR_4005 accepted
  class ADR_4020 accepted
  class ADR_4028 accepted
  class ADR_4094 accepted
  class ADR_4129 accepted
  class ADR_4164 accepted
  class ADR_4194 accepted
  class ADR_4230 accepted
  class ADR_4257 accepted
  class ADR_4258 accepted
  class ADR_4331 accepted
  class ADR_4384 accepted
  class ADR_4435 accepted
  class ADR_4474 accepted
  class ADR_9001 accepted
  class ADR_9020 accepted
  class ADR_8 ghost
  class ADR_1974 ghost
  class ADR_2065 ghost
  class ADR_2075 ghost
  class ADR_2165 ghost
  class ADR_2184 ghost
  class ADR_2209 ghost
  class ADR_2578 ghost
  class ADR_2677 ghost
  class ADR_2782 ghost
  class ADR_2901 ghost
  class ADR_2969 ghost
  class ADR_2995 ghost
  class ADR_3620 ghost
```
