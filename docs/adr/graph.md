# ADR Dependency Graph — Overview

Clusters group by `topic` frontmatter field. Edges crossing cluster borders are cross-topic dependencies.
```mermaid
flowchart TD
  subgraph adr-tooling["adr-tooling"]
    ADR_788["ADR-788<br/>ADR knowledge graph — machine-readable frontmat..."]
    ADR_808["ADR-808<br/>ADR 本文とフロントマター関係フィールドの整合性を validator の warning ..."]
    ADR_830["ADR-830<br/>ADR タイトルは OSS 化までは日本語で書く"]
    ADR_1077["ADR-1077<br/>ADR ツール用語彙の adr.config.json への外部化"]
    ADR_1357["ADR-1357<br/>TPL ツールを `@kompiro/tpl-tools` として外出しし、karasu から..."]
    ADR_1829["ADR-1829<br/>ADR から karasu 構造へリンクする permalink 規約（taka 短縮 + 必..."]
    ADR_1830["ADR-1830<br/>ADR→karasu permalink の検証は adr-tools の krs kind ..."]
    ADR_2092["ADR-2092<br/>TPL の reference-data 設定を `tpl.config.json` に分離し..."]
    ADR_2125["ADR-2125<br/>id-migration-map と専用 lint を退役する — 移行完了後の map は「..."]
    ADR_2188["ADR-2188<br/>TPL の採番を issue-number（TPL-<n>）へ移行する"]
    ADR_2331["ADR-2331<br/>ADR PR の auto-merge 例外は、変更の場所ではなく差分の性質で判定する"]
    ADR_2628["ADR-2628<br/>ADR の assumptions に caret レンジの完全な版を書かない（機械チェックで..."]
    ADR_2687["ADR-2687<br/>ADR 本文は不変 — リンクの張り替えも本文編集として禁じる"]
    ADR_3314["ADR-3314<br/>topic: ラベルと topics の一致を、topics を変える PR の Valida..."]
    ADR_3405["ADR-3405<br/>ADR の昇格で、新しい ADR へのリンクを足すだけの差分も張り替えと同じく Low に数える"]
    ADR_3416["ADR-3416<br/>ADR の生成物は PR に含めず、毎日の routine が出す再生成の PR でだけ更新する"]
    ADR_3471["ADR-3471<br/>docs/ の外からは Design Doc ではなく ADR か Issue を指す"]
    ADR_3595["ADR-3595<br/>docs/adr/README.md の手書き一覧をやめ、topic の語彙と生成物への入口にする"]
    ADR_3620["ADR-3620<br/>昇格 PR の張り替えに、隣の Design Doc への参照・ラベル・番号での言い換えを含める"]
  end
  subgraph app-ui["app-ui"]
    ADR_104["ADR-104<br/>system セレクタUIを採用しない"]
    ADR_164["ADR-164<br/>ツールバーボタンの表示ルール"]
    ADR_307["ADR-307<br/>ツールバーボタンの actionable 修飾クラス"]
    ADR_357["ADR-357<br/>ProjectSelector の Rename 操作 — インライン入力欄パターン"]
    ADR_455["ADR-455<br/>EditPaneToolbar — LeftPane アクションボタンの専用ツールバーへの集約"]
    ADR_465["ADR-465<br/>`EditArea` コンポーネント新設と sidebar-toggle のサイドバーエリアへの移動"]
    ADR_607["ADR-607<br/>DetailPanel は常に1つだけ表示する"]
    ADR_650["ADR-650<br/>グラフィカル diff ビューア"]
    ADR_706["ADR-706<br/>`KarasuPreviewColumn` を `PreviewColumn` にリネーム"]
    ADR_739["ADR-739<br/>Diff ペースト入力の UI 配置とストレージ方式"]
    ADR_766["ADR-766<br/>空ビューを避けるための自動タブ切替（system > deploy > org）"]
    ADR_811["ADR-811<br/>プレビューのエントリは「開いている .krs ファイル」"]
    ADR_813["ADR-813<br/>ユーザー向け文字列はデフォルトで i18n を通す"]
    ADR_1076["ADR-1076<br/>GUI 駆動の `.krs.style` 編集 — Preview コンテキストメニューから ..."]
    ADR_1108["ADR-1108<br/>アクティビティバー + サイドバー構造の導入"]
    ADR_1122["ADR-1122<br/>エディタ・プレビュー間のドラッグハンドル"]
    ADR_1142["ADR-1142<br/>GUI 駆動の `.krs.style` 編集 — 単一プロパティ rule は in-pla..."]
    ADR_1144["ADR-1144<br/>GUI コンテキストメニューの append 先解決 — `.krs.style` 直接編集時..."]
    ADR_1148["ADR-1148<br/>FileTree の外部書き込み反映 — ObservableFileSystemProvid..."]
    ADR_1150["ADR-1150<br/>Editor バッファの外部書き込み追従 — 差分検出ベースの auto-refresh"]
    ADR_1179["ADR-1179<br/>Monaco undo stack 統合 — `@monaco-editor/react` 経..."]
    ADR_1344["ADR-1344<br/>`examples/feature-samples/` を built-in ProjectM..."]
    ADR_1368["ADR-1368<br/>shadcn/ui と Tailwind v4 を packages/app に採用する"]
    ADR_1400["ADR-1400<br/>EdgeContextMenu の direction メニューは shadcn Dropdo..."]
    ADR_1408["ADR-1408<br/>App サイドバーに AST Outline ビューを追加する"]
    ADR_1410["ADR-1410<br/>Outline ビューはアクティブビューの AST に追従する"]
    ADR_1411["ADR-1411<br/>App キーボードショートカットはコマンドレジストリを基盤にする"]
    ADR_1415["ADR-1415<br/>Outline ビューはタグ駆動アイコン variant を core 共有関数で解決する"]
    ADR_1421["ADR-1421<br/>App コマンドパレットはコマンドレジストリを列挙する"]
    ADR_1463["ADR-1463<br/>translate を core に移設し App でクライアントサイド変換として提供する"]
    ADR_1468["ADR-1468<br/>overlay/portal surface の z-index を文書化されたトークンスケー..."]
    ADR_1469["ADR-1469<br/>コマンドパレットのコマンド名は当面 i18n せず、解説追加時にまとめて対応する"]
    ADR_1470["ADR-1470<br/>app.css をモジュール分割し、トークン層でライトテーマを提供する"]
    ADR_1646["ADR-1646<br/>gallery の example は id 指定・固定 origin fetch で app..."]
    ADR_1955["ADR-1955<br/>全 service をその場一括展開する — Collapse all / Expand al..."]
    ADR_2120["ADR-2120<br/>bulk collapse は描画済みフレームの集合で駆動し、Group-by 軸の増加に無改..."]
    ADR_2193["ADR-2193<br/>テーマの文字色トークンは載りうる全 surface で AA を満たす値に揃える"]
    ADR_2316["ADR-2316<br/>experimental notation は Reference に載せ、experimen..."]
    ADR_2317["ADR-2317<br/>プレビューの操作を 2 面に分ける — 図を変える操作はドリルパスの行、持ち出す操作はツールバー"]
    ADR_2461["ADR-2461<br/>色の上の文字は per-theme のインクで、半透明クロームの上の文字は合成後の色で判定する"]
    ADR_2535["ADR-2535<br/>日本語判定は主要サブタグの完全一致で行い、Windows の言語名だけを明示的に許す"]
    ADR_3179["ADR-3179<br/>app の診断は図に重ねず、図の下の 1 つの一覧に出す"]
    ADR_3181["ADR-3181<br/>focus canvas は、線の区間を詰め、0.75 倍までの縮小で接続先の名前まで読める大..."]
    ADR_3598["ADR-3598<br/>初回体験のツアーを localStorage の記録と入口の URL で再開し、deep li..."]
    ADR_3599["ADR-3599<br/>初回体験のツアーは、ステップが頼んだ操作をしたことを示すだけで、進むのは訪問者に任せる"]
    ADR_3600["ADR-3600<br/>初回体験の Understand と Evolve を同じ機構のガイドにし、シーンは開いている..."]
    ADR_3601["ADR-3601<br/>Design a service split のガイドに給与システムの題材を同梱し、Step ..."]
    ADR_3689["ADR-3689<br/>フィードバックは GitHub Discussions の Feedback カテゴリで受け、..."]
    ADR_3883["ADR-3883<br/>プレビューの図をペインの縦にも収め、「全体を表示」で戻せるようにする"]
    ADR_3932["ADR-3932<br/>図の上に開く面は開いた元の面の 1 つ上に出し、Esc は 1 つずつ閉じる。線の説明とリンク..."]
    ADR_4060["ADR-4060<br/>プレビューの図の上のドラッグは文字を選択せず、Relations のラベルは描かれる幅に合わせ..."]
    ADR_4075["ADR-4075<br/>別のタブで変わったファイルは、ディスクと比べて気づき、未保存の編集が無ければ読み直し、あれば差..."]
    ADR_4289["ADR-4289<br/>自動タブ切替はファイルを開くたびに 1 回、そのファイルのコンパイル結果で行う"]
    ADR_4478["ADR-4478<br/>別のタブの書き込みは BroadcastChannel の知らせで追い、届かなかった分はタブに..."]
    ADR_4495["ADR-4495<br/>文字の場所が無いカードと線の操作だけを、アイコンだけで表示する"]
    ADR_4523["ADR-4523<br/>図と focus canvas は Tab で 1 回だけ止まり、中は矢印キーで動く"]
    ADR_9009["ADR-9009<br/>ツールバーボタンはアイコン+テキストラベル必須"]
    ADR_9010["ADR-9010<br/>MemoryMode と ProjectMode の統一 — Reducer + `Karas..."]
    ADR_9011["ADR-9011<br/>Editor 診断表示 — Monaco マーカー + Preview エラーオーバーレイ"]
    ADR_9016["ADR-9016<br/>Reference パネルの図種別コンテキスト対応"]
    ADR_9018["ADR-9018<br/>ProjectMode 初期コンテンツ — `examples/ec-platform` から..."]
  end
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
  subgraph chat-ai["chat-ai"]
    ADR_34["ADR-34<br/>i18n ロールアウト — 英語 / 日本語の UI・診断・Chat"]
    ADR_362["ADR-362<br/>Chat UI Panel — 全体アーキテクチャと Phase 1 レイアウト"]
    ADR_363["ADR-363<br/>Chat UI AI 設計レビュー — プロンプト駆動 + トリガー二系統"]
    ADR_419["ADR-419<br/>Chat UI Phase 2 — BYOK + AI 統合の実装方針"]
    ADR_420["ADR-420<br/>Chat UI Phase 3 — 構造化インタビュープロンプトの実装方針"]
    ADR_529["ADR-529<br/>Playwright と AI による視覚レビューの併用"]
    ADR_639["ADR-639<br/>Chat システムプロンプトの i18n — ロケール検出とプロンプト選択"]
    ADR_1580["ADR-1580<br/>組織グラフと解決済み ownerIndex を AI チャットプロンプトにシリアライズする"]
    ADR_1895["ADR-1895<br/>アーキテクチャリバースハーネス — multi-subagent fan-out + CLI ..."]
    ADR_2077["ADR-2077<br/>reverse harness の分解粒度 — bounded-context 既定と構造 g..."]
    ADR_2901["ADR-2901<br/>AI authoring は利用者のエージェントセッションと karasu CLI skill..."]
    ADR_3103["ADR-3103<br/>skill に同梱する reference は、相対リンクだけを書き換えたコピーにする"]
    ADR_3978["ADR-3978<br/>app の Chat パネルを撤去し、保存済みの API キーを起動時に消す"]
    ADR_9017["ADR-9017<br/>Cloudflare Pages デプロイ基盤と BYOK AI 連携"]
  end
  subgraph cli["cli"]
    ADR_121["ADR-121<br/>CLI `karasu render` コマンド"]
    ADR_355["ADR-355<br/>CLI `karasu translate` コマンドと複数 realizes 対応"]
    ADR_464["ADR-464<br/>`karasu apply` サブコマンド — stdin + `applyKrsPatch`..."]
    ADR_469["ADR-469<br/>CLI 変更系サブコマンド — `karasu remove` / `append` / `i..."]
    ADR_643["ADR-643<br/>`translate --from openapi` のデフォルトをリソース単位の useca..."]
    ADR_644["ADR-644<br/>`translate --from db` のデフォルトを集約ルート単位のテーブル集約に変更する"]
    ADR_1020["ADR-1020<br/>`karasu diff` CLI と diff SVG の self-contained ス..."]
    ADR_1025["ADR-1025<br/>`karasu diff` の bundled all-views 出力"]
    ADR_1062["ADR-1062<br/>CRUD マトリクスビュー（usecase × resource）を派生プロジェクションとして..."]
    ADR_1104["ADR-1104<br/>translate adapter で usecase → resource バインディング ..."]
    ADR_1935["ADR-1935<br/>--from wrangler translate adapter と「adapter を採る基準」"]
    ADR_3015["ADR-3015<br/>skill が読む資料は CLI に同梱し、karasu reference で出す"]
    ADR_3258["ADR-3258<br/>karasu serve は配信ディレクトリをまるごとブラウザのメモリに写して import ..."]
    ADR_3418["ADR-3418<br/>`karasu serve` を loopback で listen し、ローカルでない `H..."]
    ADR_3426["ADR-3426<br/>`/render?src=` の SSRF 対策を、解決後のアドレスとリダイレクトの各ホップで行う"]
    ADR_3654["ADR-3654<br/>診断に重大度によらない KRS の ID を振り、人には行の接頭辞で、機械には check -..."]
    ADR_3790["ADR-3790<br/>translate が入力から作る id は 1 つの関数で canonicalize し、利..."]
    ADR_4406["ADR-4406<br/>`karasu apply` は、同じ `system` に入力を混ぜ、入力をすべて反映するか、断る"]
    ADR_9013["ADR-9013<br/>CLI `karasu serve` モード — ローカル `.krs` のリアルタイムプレビュー"]
  end
  subgraph core-concepts["core-concepts"]
    ADR_14["ADR-14<br/>Organization 図（organization / team / member）の追加"]
    ADR_309["ADR-309<br/>Org Tree View — 組織階層の左→右ツリー俯瞰図"]
    ADR_823["ADR-823<br/>クライアント / MCP を system 図でどう表現するか — `client` kind..."]
    ADR_832["ADR-832<br/>実行時認可（usecase レベルの authz）は karasu の語彙に取り込まない"]
    ADR_834["ADR-834<br/>セキュリティ／脅威モデリングは karasu の語彙に取り込まず companion docu..."]
    ADR_837["ADR-837<br/>client の capability 軸 — device / browser permis..."]
    ADR_1281["ADR-1281<br/>user.role キーワードは存続させ、spec で「authz primitive ではな..."]
    ADR_1386["ADR-1386<br/>karasu はスタイル流派を規定せず、流派が smell と呼ぶ構造は `info` 診断で..."]
    ADR_1564["ADR-1564<br/>service / domain の `team` プロパティを削除する"]
    ADR_1566["ADR-1566<br/>`duplicate-owner-assignment` を info（fact-vs-sty..."]
    ADR_1568["ADR-1568<br/>ライフサイクルアノテーションに移行 intent パラメータを持たせる"]
    ADR_1583["ADR-1583<br/>team アノテーション対応と `@migration_target` による primary..."]
    ADR_1632["ADR-1632<br/>deploy unit は共有 infra ノードを realize できる（store ki..."]
    ADR_1639["ADR-1639<br/>user は system-scoped とする（identity ではなく relation..."]
    ADR_1718["ADR-1718<br/>vector store / search index は `database` の `[in..."]
    ADR_1720["ADR-1720<br/>client は realizes / owns の対象になれる（valid-target に..."]
    ADR_1870["ADR-1870<br/>ドメインエンティティと関連のモデリング（v1）— 非目標「DB スキーマ」の線引き直し"]
    ADR_1995["ADR-1995<br/>生成物の不確かさは @draft アノテーションで表す — ノード単位・水準は任意・罰を与えない"]
    ADR_2065["ADR-2065<br/>語彙 register の確定 — tag / annotation をツール語彙に閉じ、fa..."]
    ADR_2161["ADR-2161<br/>boundary 所属を model 層で 1:N にし、多重包含を描く — ADR-1974..."]
    ADR_2408["ADR-2408<br/>team は infra ブロックを owns できる（カードのチップは論理 kind のみ）"]
    ADR_2522["ADR-2522<br/>語彙センサスが見つけた drift の閉鎖 — kebab-case 字句規則・読解確度の r..."]
    ADR_2585["ADR-2585<br/>ストアスコープの ER ビュー — FK は記録し、entity 関連は投影し、確認済みかどう..."]
    ADR_2597["ADR-2597<br/>チーム間の依存を `owns` × 論理エッジから導出する"]
    ADR_2677["ADR-2677<br/>言語 v2.0 を実施する: tag / annotation 語彙を閉じ、facet と b..."]
    ADR_3794["ADR-3794<br/>usecase から client の local storage を参照する"]
    ADR_9002["ADR-9002<br/>ツール名「karasu」の採用"]
    ADR_9003["ADR-9003<br/>論理構造と物理構造の分離"]
  end
  subgraph edges["edges"]
    ADR_285["ADR-285<br/>クロスシステムサービス参照 — ドット記法（`SystemId.ServiceId`）"]
    ADR_445["ADR-445<br/>Domain 間エッジと `[implicit]` 自動タグによる暗黙サービスエッジ"]
    ADR_460["ADR-460<br/>サービスドリルダウンビューでの Ghost Domain エッジ表示"]
    ADR_463["ADR-463<br/>集約された暗黙エッジの詳細パネル — SVG 属性埋め込み方式"]
    ADR_510["ADR-510<br/>Implicit エッジにおける sync/async の視覚的区別"]
    ADR_968["ADR-968<br/>Skip-layer エッジの直交チャネルルーティング"]
    ADR_1064["ADR-1064<br/>エッジの border-style に dotted を追加してユーザーが第3の線スタイル軸を..."]
    ADR_1096["ADR-1096<br/>`.krs.style` の `edge#<id>` セレクタ — base ID + opt..."]
    ADR_1135["ADR-1135<br/>edge `direction: left` / `direction: right` の l..."]
    ADR_1184["ADR-1184<br/>edge `label-position` / `label-offset` プロパティ — ..."]
    ADR_1185["ADR-1185<br/>同一ペア間の並列エッジ束ね"]
    ADR_1492["ADR-1492<br/>stroke-style をエッジ線スタイルの正準プロパティとして採用する"]
    ADR_1554["ADR-1554<br/>エッジコンテキストメニューへの authored ラベル表示と data-edge-label..."]
    ADR_1911["ADR-1911<br/>エンティティビューの cross-domain 関連は限定子付き参照 + ghost で表示する"]
    ADR_2209["ADR-2209<br/>エッジのプロパティブロックを additive に足し、位置引数 label は正式な sho..."]
    ADR_2223["ADR-2223<br/>service ブロックに書いたエッジは、その service をノードとして描くビューに描画する"]
    ADR_2477["ADR-2477<br/>並列エッジの perpendicular nudge は「重なっているか」で判定する"]
    ADR_2501["ADR-2501<br/>起点スコープに反するエッジ宣言はどのビューにも描画しない"]
    ADR_3480["ADR-3480<br/>edge の canonical id（base form）は `.krs.style` で読..."]
    ADR_3655["ADR-3655<br/>エッジの宛先はモデルを作るときに 1 回だけ決め、宛先があるエッジは描くか報告する"]
    ADR_3702["ADR-3702<br/>解決済み edge スタイルの kind 無しキーと kind 付きキーを重ならないようにする"]
    ADR_4050["ADR-4050<br/>ブロックは自分の子どうしのエッジを自分のビューに描き、描けないエッジのヒントは直し方をそのまま..."]
    ADR_4102["ADR-4102<br/>比較モードは辺を両端・種類・書かれたラベルで 1 本ずつ対応付け、ラベルか種類が変わった辺は消..."]
    ADR_4385["ADR-4385<br/>循環に入る edge も、ほかの edge と同じ配線に載せる"]
    ADR_4493["ADR-4493<br/>線のスタイルは、セレクターが見分ける線ごとに持つ"]
    ADR_4497["ADR-4497<br/>deploy の図も、書いた edge を 1 本ずつ描く"]
    ADR_9019["ADR-9019<br/>`.krs.style` の edge `direction` プロパティ — 矢印の流れる向..."]
  end
  subgraph navigation["navigation"]
    ADR_110["ADR-110<br/>Permanent Link — `nodePathIndex` と URL hash の 2..."]
    ADR_177["ADR-177<br/>ノードクリック UX — ドリルダウンと Cmd/Ctrl+Click エディタジャンプ"]
    ADR_226["ADR-226<br/>Drill-down 収集ロジック統一 — `HierarchyNode` 型 + 高階関数"]
    ADR_278["ADR-278<br/>ブラウザ履歴ナビゲーション — URL hash による drill-down 同期"]
    ADR_321["ADR-321<br/>プロジェクト URL ナビゲーション — `/projects/<uuid>` パスネーム方式"]
    ADR_422["ADR-422<br/>クロスナビゲーション時のアトミックなハイライト適用"]
    ADR_425["ADR-425<br/>ブラウザ履歴でのハイライト復元 — hash コロン拡張"]
    ADR_429["ADR-429<br/>マルチファイルプロジェクトでのクロスファイルナビゲーション"]
    ADR_1094["ADR-1094<br/>ActiveView を追加するときは URL hash 対応もセットで行う"]
    ADR_1827["ADR-1827<br/>Deep permalink — 構造要素 / view への深いパーマリンク"]
    ADR_1828["ADR-1828<br/>repo-backed + ref-pinned permalink（nest Phase 2..."]
    ADR_1961["ADR-1961<br/>permalink を bare `/<owner>/<repo>` で配信し、`/r/` p..."]
    ADR_2249["ADR-2249<br/>permalink 面と karasu-nest の境界 — 解決は本体、生成は nest、合..."]
    ADR_2259["ADR-2259<br/>repo-backed permalink の payload 上限 — degrade せず..."]
    ADR_2818["ADR-2818<br/>クロスナビゲーションのハイライトは、手渡す側が名指した 1 つの属性でノード id を突き合わせる"]
    ADR_2935["ADR-2935<br/>1 つのノードを指す受け渡しは id とパスを運び、カードとの突き合わせは app の 1 か..."]
    ADR_3059["ADR-3059<br/>focus canvas では、子を持つカードごとにボタンを付け、そこから下の階層へ降りる"]
    ADR_3113["ADR-3113<br/>system の段のない path は、トップレベルのノードとして先に解決する"]
    ADR_3285["ADR-3285<br/>deep link の復元は、索引の中身ではなく、開いたファイルのコンパイルが済んだことを待つ"]
    ADR_4138["ADR-4138<br/>ドリルダウンのアンカーは全言語の文字と数字を残し、2 つの id が共有するアンカーは最初のレ..."]
    ADR_4241["ADR-4241<br/>team のアンカーは organization と team の id で書き、team の..."]
    ADR_4357["ADR-4357<br/>トップレベルのノードの path は擬似 system の段を省き、同じ id の syste..."]
  end
  subgraph parser["parser"]
    ADR_7["ADR-7<br/>YAML スタイル構文移行の見送り"]
    ADR_19["ADR-19<br/>ID 必須化と `label` のプロパティ化"]
    ADR_211["ADR-211<br/>`compile()` API 統一 — Discriminated Union による戻り値型"]
    ADR_281["ADR-281<br/>ワイルドカードインポートと2パス解決の採用"]
    ADR_292["ADR-292<br/>Directory Import — `import &quot;dir/&quot;` 構文"]
    ADR_412["ADR-412<br/>トップレベル service の Named Import — スタブ補完 + エッジ参照によ..."]
    ADR_438["ADR-438<br/>`.krs` フォーマッター — トークン列ベースでコメント保持"]
    ADR_442["ADR-442<br/>構造的 `.krs` パッチ — ノード ID ベースの `append` / `replac..."]
    ADR_496["ADR-496<br/>ブロック内エッジの暗黙 source 簡略記法"]
    ADR_927["ADR-927<br/>system にネストした service / domain の Named Import は..."]
    ADR_1046["ADR-1046<br/>usecase 内 resource に CRUD operations プロパティを追加する"]
    ADR_1082["ADR-1082<br/>usecase resource operations に verb 装飾構文（1:N CRU..."]
    ADR_1168["ADR-1168<br/>`.krs.style` AST に位置情報と sheetId を持たせ、parser の e..."]
    ADR_1177["ADR-1177<br/>Tidy Style コマンド — `.krs.style` に trivia 保持と軸グルー..."]
    ADR_1178["ADR-1178<br/>`.krs.style` 値レベル診断 — 構造化 ValueNode AST と prope..."]
    ADR_1567["ADR-1567<br/>規則と診断を分離し、診断カタログで完全性を担保する"]
    ADR_1974["ADR-1974<br/>system view の意味的クラスタを宣言する `boundary` 構文と `bound..."]
    ADR_2036["ADR-2036<br/>boundary をスコープ内に宣言する — 「層ごとの関心事」としての boundary 再定義"]
    ADR_2076["ADR-2076<br/>formatter の top-level 網羅は手で列挙せず `KrsFile` から導出し..."]
    ADR_2087["ADR-2087<br/>出力する文字列「値」を lexer のデコード規則と 1:1 で escape し、表現不能な..."]
    ADR_2088["ADR-2088<br/>ノード参照は全サイトで同じ path 記法を受理し、接尾辞規則で解決する"]
    ADR_2165["ADR-2165<br/>論理ノードの containment 規則は `canContain` を唯一の定義とし、違反..."]
    ADR_2167["ADR-2167<br/>reference list はカンマ列挙を受け、membership は 1 行 1 件に留..."]
    ADR_2173["ADR-2173<br/>facet の文法と model 層 — 診断は resolver 側、カタログには載せる、m..."]
    ADR_2208["ADR-2208<br/>organization / team / member の positional label..."]
    ADR_2547["ADR-2547<br/>node 参照の dotted path 読み取りを共有ヘルパーへ集約し、suffix 規則を..."]
    ADR_2550["ADR-2550<br/>nodePathIndex の多重判定を collect-then-decide にして宣言順..."]
    ADR_2552["ADR-2552<br/>同じ `realizes` ターゲットの繰り返しは 1 つの関係を宣言する（冪等）"]
    ADR_2571["ADR-2571<br/>アノテーションのパラメータを emit 1 箇所に畳み、値の種類ごとに正準形を 1 つ決める"]
    ADR_2707["ADR-2707<br/>引用符なしのアノテーションパラメータ値を壊さずに拒否する"]
    ADR_3752["ADR-3752<br/>任意で続く要素を読む reader は、後の行で始まる次の edge を読まない"]
    ADR_3766["ADR-3766<br/>edge と link の label は、target や URL が終わる行にだけ書ける"]
    ADR_3767["ADR-3767<br/>必須の値を読む reader も、後の行で始まる次の edge を読まない"]
    ADR_9008["ADR-9008<br/>AST 再構成 — Discriminated Union とプロパティブロック"]
  end
  subgraph project["project"]
    ADR_461["ADR-461<br/>Export Project as ZIP — `fflate` による OPFS エクスポート"]
    ADR_462["ADR-462<br/>Import Project from ZIP — `fflate` 再利用 + トップレベル除去"]
    ADR_740["ADR-740<br/>OPFS 履歴スナップショットを diff 比較ソースにする"]
    ADR_1302["ADR-1302<br/>Private vulnerability reporting を有効化する"]
    ADR_1783["ADR-1783<br/>karasu-nest — URL で .krs を共有・プレビューするホスト型機能"]
    ADR_1801["ADR-1801<br/>karasu-nest — 共有リンクの OGP 画像（system 図 unfurl）"]
    ADR_1809["ADR-1809<br/>プレイグラウンドを karasu.kompiro.dev カスタムドメインで公開する"]
    ADR_1990["ADR-1990<br/>karasu-nest ピボット — GitHub App による server-side r..."]
    ADR_1994["ADR-1994<br/>karasu-nest の free-tier quota — installation あた..."]
    ADR_1996["ADR-1996<br/>karasu-nest のデータ信頼 — 技術側は実装で閉じ、契約と法務文書は未了として残す"]
    ADR_2218["ADR-2218<br/>roadmap は現在と次の一手のみを保持する（完了内容の pruning 運用）"]
    ADR_2262["ADR-2262<br/>karasu-nest の受付と完了通知 — installer 起動 + PR 還元、rea..."]
    ADR_2578["ADR-2578<br/>karasu-nest は server-side reverse をやめ、投稿を預かるギャラ..."]
    ADR_2592["ADR-2592<br/>ギャラリーの構築 — 投稿は repo に紐づかず、投稿者が自分で管理する"]
    ADR_2655["ADR-2655<br/>nest のセッション期限を idle 窓と絶対上限に分ける"]
    ADR_2859["ADR-2859<br/>spike ブランチは答える Issue 番号で名付け、その Issue が open なあいだ残す"]
    ADR_2969["ADR-2969<br/>運用者だけの段階をコードで守る — サインインを数値 user id の許可リストに限る"]
    ADR_2993["ADR-2993<br/>ギャラリーの投稿ページを origin を持たない sandbox の viewer として配..."]
    ADR_2995["ADR-2995<br/>ギャラリーの公開投稿の OGP 画像を要求時に描き、保存せず edge のキャッシュに置く"]
    ADR_9006["ADR-9006<br/>プロジェクトとファイルシステム抽象化 — `FileSystemProvider` + OPFS"]
  end
  subgraph renderer["renderer"]
    ADR_21["ADR-21<br/>2 レイヤレンダリングとドリルダウンナビゲーション"]
    ADR_22["ADR-22<br/>SVG エクスポートの 2 フェーズ実装（現在ビュー + Full View 単一ファイル）"]
    ADR_29["ADR-29<br/>Deployment 図の設計判断"]
    ADR_30["ADR-30<br/>アイコンモード — SVG アイコンによるノード表示切り替え"]
    ADR_105["ADR-105<br/>PNG エクスポートは実装しない"]
    ADR_131["ADR-131<br/>KarasuPreviewColumn からの SVG エクスポート責務分離"]
    ADR_328["ADR-328<br/>クロスシステム参照の Ghost System レンダリング"]
    ADR_351["ADR-351<br/>resource shape 自動推論とインフラノード Icon Mode 対応"]
    ADR_392["ADR-392<br/>Deploy 図レイアウト — 階層 DAG レイアウト（Longest Path Layer..."]
    ADR_395["ADR-395<br/>同レイヤー内コンテナ順序の Barycenter ヒューリスティックによる最適化"]
    ADR_458["ADR-458<br/>Architecture レイアウトへの Barycenter + Sub-row wrap ..."]
    ADR_649["ADR-649<br/>draw.io（mxGraph XML）エクスポート — レイアウトの逃げ道"]
    ADR_681["ADR-681<br/>トップレベル service / domain を `(Unassigned)` 擬似システム..."]
    ADR_702["ADR-702<br/>トップレベル infra ブロック（database / queue / storage）を ..."]
    ADR_833["ADR-833<br/>図の凡例（legend）構文をモデル側に追加する"]
    ADR_967["ADR-967<br/>アクター配置 — outgoing edge の最も浅い target に隣接する row へ..."]
    ADR_974["ADR-974<br/>Infra/external ノードを最深 consumer の直下行に引き上げる"]
    ADR_1000["ADR-1000<br/>Icon display mode 用の auto-layout gap 定数を別系統に分ける"]
    ADR_1061["ADR-1061<br/>usecase→resource edge を read/write で視覚的に区別する"]
    ADR_1479["ADR-1479<br/>SVG 図のライト / ダークテーマ対応（パレット引数 + 解決済み色の埋め込み）"]
    ADR_1513["ADR-1513<br/>ドリルダウン深度スコープによる凡例の完全一致切り替え"]
    ADR_1658["ADR-1658<br/>deploy view に service→infra 依存エッジを描く（導出は共有ヘルパーで..."]
    ADR_1724["ADR-1724<br/>system-view の dep ティアを infra 行と external 行に分割する"]
    ADR_1728["ADR-1728<br/>system-view の external サービスをサイド列に配置してエッジ交差を減らす"]
    ADR_1737["ADR-1737<br/>多すぎる兄弟ノードをバランス grid で畳む"]
    ADR_1738["ADR-1738<br/>deploy view は job-only container を専用の job 帯にまとめ..."]
    ADR_1805["ADR-1805<br/>karasu-nest の PNG ラスタライズに resvg-wasm を採用する"]
    ADR_1815["ADR-1815<br/>system view のコンテナをその場で展開する（in-place expansion /..."]
    ADR_1821["ADR-1821<br/>layer toggles — external/infra カテゴリの対話的 collaps..."]
    ADR_1858["ADR-1858<br/>system view を team（owns）軸でグループ化し、折り畳み可能な境界フレームで..."]
    ADR_1859["ADR-1859<br/>grouped system view のエッジを直交ルーティング・集約トランク・交差マークで..."]
    ADR_1872["ADR-1872<br/>category collapse は境界エッジを drop せず stub に re-tar..."]
    ADR_1884["ADR-1884<br/>multi-system root view でも Group by: team を効かせる（..."]
    ADR_1886["ADR-1886<br/>差分モードの Group by で除去ノードを元の team フレームに残し、集約エッジの d..."]
    ADR_1983["ADR-1983<br/>boundary grouping の drill-down 拡張 — 描画レベルとの交差によ..."]
    ADR_2048["ADR-2048<br/>エッジラベルの自動衝突回避 — レンダー後段の label placement post-pass"]
    ADR_2174["ADR-2174<br/>facet overlay — renderer に焼き、多重所属は同心リング、色は既知 fa..."]
    ADR_2200["ADR-2200<br/>未割当 `resource` の描画先は usecase ドリルダウンビューであり、domai..."]
    ADR_2330["ADR-2330<br/>グループ軸とルーティング能力を分離し、両モードを 1 本の候補列で経路づける"]
    ADR_2360["ADR-2360<br/>label placement の障害物にエッジ polyline を加える — 自分の線だけ..."]
    ADR_2366["ADR-2366<br/>node chrome は 1 本のコーナーレーンに畳み、色は色相表から導き、ポートは描画輪郭に置く"]
    ADR_2376["ADR-2376<br/>icon display mode は主導線から外し、移行先が出荷されるまで告知しない rem..."]
    ADR_2394["ADR-2394<br/>external のサイド振り分けは「跨いでいるか」で 2 つの regime に分ける"]
    ADR_2473["ADR-2473<br/>テキストの縦位置は `dominant-baseline` ではなく em 単位の `dy` ..."]
    ADR_2521["ADR-2521<br/>multi-system ルートビューは single-system パイプラインの計算に合わせる"]
    ADR_2593["ADR-2593<br/>キャンバスの空き空間を目的関数にして行幅予算を選ぶ"]
    ADR_2598["ADR-2598<br/>層間チャネルに容量を持たせ、配線の需要を配置へ返す"]
    ADR_2611["ADR-2611<br/>層をまたぐエッジは内部の列へ入り、列の無い行にだけ列を 1 本予約する"]
    ADR_2631["ADR-2631<br/>トランクの合流と分岐を本数で読ませ、交差マークを装飾で潰さない"]
    ADR_2632["ADR-2632<br/>エッジの hover affordance を identity から切り離し、描かれた全エッ..."]
    ADR_2714["ADR-2714<br/>deploy コンテナの id を injective に畳み、ノードとの突き合わせは別の i..."]
    ADR_2756["ADR-2756<br/>root view の各 system フレームは自分の子から導出したエッジ集合を持つ"]
    ADR_2761["ADR-2761<br/>行幅予算の候補ラダーの長さを計測して 8 段にする"]
    ADR_2802["ADR-2802<br/>組み込みアイコンは core が import 時に登録し、解決しない url() は値 va..."]
    ADR_2803["ADR-2803<br/>shape mode のカードデザインアイコンは、ピクトグラムだけを角に置き、テキストは共通ス..."]
    ADR_2823["ADR-2823<br/>ghost entity / ghost domain を外部ドメインごとの枠に入れて焦点の枠..."]
    ADR_2906["ADR-2906<br/>icon display mode は非推奨のまま据え置き、削除する major はまだ決めない"]
    ADR_2917["ADR-2917<br/>複数 system のルートビューは同名ノードを両方描き、要素の id は bare id の..."]
    ADR_2934["ADR-2934<br/>同名ノードの per-node Map は path をキーにし、bare id の見え方は勝..."]
    ADR_2956["ADR-2956<br/>交差ホップを同じ stroke の連続区間ごとに 1 本の `<path>` にまとめる"]
    ADR_2958["ADR-2958<br/>ガターを通るエッジを、共有する端ごとに 1 レーンへ束ねる"]
    ADR_3022["ADR-3022<br/>edge ラベルを段階的に開示する — canvas は置けるラベルだけを描き、全文は foc..."]
    ADR_3026["ADR-3026<br/>同じ行の 2 枚を結ぶエッジを、行の上下の行間チャネルで回す"]
    ADR_3027["ADR-3027<br/>見た目が同じ両方向の edge の組を、card を動かさずに両端に矢印のある 1 本の線で描く"]
    ADR_3034["ADR-3034<br/>エッジラベルの探索範囲は約 90px のまま広げない"]
    ADR_3035["ADR-3035<br/>カードの description は文字数でなく、カードの行に収まる分だけを描く"]
    ADR_3036["ADR-3036<br/>置けなかったラベルの分だけ、行間のチャネルと行内の隙間を開く（候補から選ぶ）"]
    ADR_3088["ADR-3088<br/>行間チャネルのレーンを、run がつながる縦線の向きで並べる"]
    ADR_3090["ADR-3090<br/>交差マーク（ホップ・junction chip・trunk band）をエッジの減光に追随させる"]
    ADR_3132["ADR-3132<br/>ドリルダウンの最上段の上と最下段の下のチャネルを、枠の内側で測る"]
    ADR_3133["ADR-3133<br/>側面列の端点へのエッジは、どの候補も成立しないとき、端点の間の空き列で通す"]
    ADR_3134["ADR-3134<br/>同じ行間チャネルに降りる corridor / mixed route を、チャネルの中で 1..."]
    ADR_3154["ADR-3154<br/>ドリルダウンのガターは枠の内側のカードで測り、足りない幅を枠の側面に予約する"]
    ADR_3155["ADR-3155<br/>ずらしたエッジラベルは既定位置と同じ側に留め、枠の線に掛けない"]
    ADR_3253["ADR-3253<br/>全レイヤー表示のエッジの hover は、アプリが iframe に規則を渡して実現する"]
    ADR_3309["ADR-3309<br/>同じ行の経路が stub の席の取り合いで拒否されたとき、最後の候補で席をカードの幅いっぱいま..."]
    ADR_4096["ADR-4096<br/>system が 2 つ以上ある図でも、どの system の service もその場で展開する"]
    ADR_4098["ADR-4098<br/>自分自身への edge は、ほかの線の経路が決まった後に、カードの角を回る輪で描く"]
    ADR_4135["ADR-4135<br/>ghost edge のラベルは自分の線のそばに置き、空きが無ければ枠の線、ほかの ghost..."]
    ADR_4237["ADR-4237<br/>team は organization から始まるパスで引き、チーム間の依存の表示名だけは重な..."]
    ADR_4286["ADR-4286<br/>書き出した SVG は、svgo の既定の設定を通してもリンクと表示が壊れない形にする"]
    ADR_4347["ADR-4347<br/>表示中のサービスを呼び、そこから呼ばれてもいる別システムのサービスは、左右に 1 枚ずつ描く"]
    ADR_4376["ADR-4376<br/>database・queue・storage は、キーワードを変えずに、user と同じメダリ..."]
    ADR_9005["ADR-9005<br/>SVGアイコンファイルの外部インポート方式"]
    ADR_9007["ADR-9007<br/>インタラクティブ SVG レンダリングと NodeDetailPanel"]
    ADR_9015["ADR-9015<br/>全ビュー統合バンドル SVG（buildAllViewsSvg）"]
  end
  subgraph resolver["resolver"]
    ADR_237["ADR-237<br/>Domain Drift Detection — 検出スコープと検出キー"]
    ADR_287["ADR-287<br/>循環依存の検出と `KrsEdge.cyclic` フラグによる視覚化"]
    ADR_316["ADR-316<br/>`database` / `queue` / `storage` を system 直下のファ..."]
    ADR_477["ADR-477<br/>移行期における重複ドメイン ID の共存を `@deprecated` + `@migrati..."]
    ADR_1381["ADR-1381<br/>マルチファイル import の意味論 — whole-file import / syste..."]
    ADR_1570["ADR-1570<br/>共有 infra fan-in を info 診断として通知する"]
    ADR_1819["ADR-1819<br/>infra leaf のドメイン所有を entity から導出し cross-domain ス..."]
    ADR_2075["ADR-2075<br/>宣言スコープで描画できない edge endpoint を診断する — peer はノードイン..."]
    ADR_2078["ADR-2078<br/>物理参照の存在検査は診断、物理層の回復度は coverage — 主張の種類で置き場を分ける"]
    ADR_2184["ADR-2184<br/>同じモデリング状態を表す配置には同じ診断を出す — `system` 直下の domain に..."]
    ADR_2410["ADR-2410<br/>import 結合の存在検査は未解決 import が残る file では判定しない（inva..."]
    ADR_2442["ADR-2442<br/>owns の存在検査は kind を問わない（system は kind 拒否として報告し、i..."]
    ADR_2596["ADR-2596<br/>nodePathIndex はマージ後のモデルで再構築し、多重判定は宣言単位で行う"]
    ADR_2791["ADR-2791<br/>`KrsEdge.cyclic` をモデル構築時に導出し、`analyze()` を読むだけの..."]
    ADR_3720["ADR-3720<br/>既にあるブロックに届くどの import も S3 で値を決め、中身の無い service の..."]
    ADR_3726["ADR-3726<br/>import 先で解決しうる参照の警告 4 種は import が残る file で判定せず、..."]
    ADR_3762["ADR-3762<br/>診断が指すほかの宣言は、役割の付いた場所の配列 related で持つ"]
    ADR_3809["ADR-3809<br/>再オープンした system のタグ・アノテーション・facets・link は、どれかを選ば..."]
    ADR_3847["ADR-3847<br/>import のマージは自分が作ったブロックにだけ書き込み、ほかのブロックはコピーしてから書き換える"]
    ADR_4047["ADR-4047<br/>素の id の import は、ファイルのほかの import をすべて merge したあ..."]
    ADR_4048["ADR-4048<br/>import で届いたノードが既にある id と出会ったときの扱いを、import の形によら..."]
    ADR_4234["ADR-4234<br/>再オープンした database / queue / storage の値は、system と..."]
    ADR_4389["ADR-4389<br/>循環に入る edge を強連結成分で決め、警告はかたまりごとに 1 件にする"]
    ADR_4404["ADR-4404<br/>循環は同じ親の子どうしの edge をまとめて探し、赤く描くのは system の直接の子の間..."]
    ADR_4417["ADR-4417<br/>循環の警告は domain の呼び出しと system の外の node も数え、赤く描くのは..."]
  end
  subgraph styling["styling"]
    ADR_8["ADR-8<br/>ビルトインスタイルの一元化と構造化リファレンス"]
    ADR_108["ADR-108<br/>スタイル解決パイプラインの一元化"]
    ADR_517["ADR-517<br/>親サービスのアノテーションを子ノードに継承する"]
    ADR_969["ADR-969<br/>`.krs.style` 側の `column` で layer 内 x 配置を上書きする e..."]
    ADR_999["ADR-999<br/>凡例 ref のフォールバック swatch（in-use なら描画する）"]
    ADR_1508["ADR-1508<br/>組み込みアノテーションバッジラベルは reference-data から生成し locale ..."]
    ADR_1755["ADR-1755<br/>`.krs.style` に始点 / 終点エッジセレクタ `edge[from=<id>]` ..."]
    ADR_2172["ADR-2172<br/>builtin 語彙の拡張 — `[cache]` / `[analytics]` / `@p..."]
    ADR_2234["ADR-2234<br/>boundary フレーム色の style セレクタ — `boundary` / `boun..."]
    ADR_2269["ADR-2269<br/>team フレームの色は team カードと同じセレクタで指定する — `team` / `#..."]
    ADR_2482["ADR-2482<br/>バッジ色はテーマ別の対で持ち、テーマ非依存の値を掴めなくする"]
    ADR_3141["ADR-3141<br/>スタイル値の範囲はスキーマ 1 か所に置き、スキーマを満たさない著者の宣言は cascade ..."]
    ADR_3775["ADR-3775<br/>複数の variant タグを持つノードは、最初のタグの組み込みルールだけで描く"]
    ADR_9004["ADR-9004<br/>CSSインスパイアのスタイリングシステム"]
  end
  subgraph testing["testing"]
    ADR_33["ADR-33<br/>E2EテストよりQA手動確認を優先する"]
    ADR_40["ADR-40<br/>コンポーネントテストに @testing-library/react を採用する"]
    ADR_165["ADR-165<br/>モノレポ内 vitest の配置 — ルート install ではなく workspace d..."]
    ADR_862["ADR-862<br/>Playwright 向け OPFS fixture ヘルパー"]
    ADR_864["ADR-864<br/>Chat UI E2E は Playwright route で Anthropic API ..."]
    ADR_916["ADR-916<br/>受け入れテストの自動化マーカー規約と検出スクリプト"]
    ADR_926["ADR-926<br/>VS Code WebView の DOM 系テストはマニュアル運用とする"]
    ADR_1008["ADR-1008<br/>flaky な E2E テストは test.fixme でマークし追跡 Issue を立てる"]
    ADR_1014["ADR-1014<br/>VS Code WebView の DOM 系テストは ExTester ハーネスで自動化する"]
    ADR_1192["ADR-1192<br/>テスト観点ライブラリ（Test Perspective Library, TPL）の運用開始"]
    ADR_2045["ADR-2045<br/>QA 手動チェックリスト生成のマーカー対応と 3-way triage"]
    ADR_2348["ADR-2348<br/>AT レコードは Design Doc ではなく Issue を指す — 削除が規約で確定して..."]
    ADR_2648["ADR-2648<br/>記録が名指すソースパスを機械で照合し、不在が正しい場合は宣言させる"]
    ADR_2810["ADR-2810<br/>TPL 本文のソースパス照合を `@kompiro/tpl-tools` へ移し、Requir..."]
    ADR_3038["ADR-3038<br/>TPL の enforcement 状態をチェックリスト項目の印から導出する"]
    ADR_3039["ADR-3039<br/>app の E2E は jsdom が模せない境界を跨ぐ流れを持ち、コマンドの追加は機械で止める"]
    ADR_3169["ADR-3169<br/>受け入れテストの手動項目は、マージ前に確かめられるものに限る"]
    ADR_3237["ADR-3237<br/>OPFS fixture の origin は app の起動ではなく static file..."]
    ADR_3289["ADR-3289<br/>TPL の索引は PR に含めず、ADR の生成物と同じ毎日の再生成 PR で生成する"]
    ADR_3429["ADR-3429<br/>合成エッジのスタイル解決テストは、本物の受け渡しと同じ `extraEdges` で渡し、`...."]
    ADR_3486["ADR-3486<br/>PR の変更ファイルから関係する TPL を引き、PR を作った直後に出す"]
    ADR_3706["ADR-3706<br/>変更ファイルから TPL を引く鍵に、ガードの印と後から足した接頭辞を含める"]
    ADR_3918["ADR-3918<br/>当てるコードが無くなった TPL-2374 と TPL-2379 を deprecated にする"]
    ADR_4160["ADR-4160<br/>TPL のチェックリストのうちレビューでしか判定できない項目を REVIEW.md の規則にし..."]
    ADR_9012["ADR-9012<br/>`packages/app` のテスト戦略 — `@testing-library/react..."]
  end
  subgraph vscode["vscode"]
    ADR_176["ADR-176<br/>VSCode Phase 3 — 独立 HTML Webview アーキテクチャ"]
    ADR_218["ADR-218<br/>VSCode Phase 3.5 — Webview ドリルダウンナビゲーション"]
    ADR_299["ADR-299<br/>VSCode プレビュー Icon Mode トグル — Extension Host 管理 ..."]
    ADR_863["ADR-863<br/>VS Code 拡張ホスト向け smoke test harness"]
    ADR_1316["ADR-1316<br/>VS Code 拡張を Entra ID + GitHub OIDC（managed iden..."]
    ADR_1417["ADR-1417<br/>LSP / CLI の i18n — 互換ブリッジ廃止と @karasu-tools/i18n..."]
    ADR_2456["ADR-2456<br/>LSP の position drift は position encoding ではなく v..."]
    ADR_2782["ADR-2782<br/>VS Code の floor を 1.137 に上げ、ExTester の vscode-m..."]
    ADR_2996["ADR-2996<br/>VS Code 拡張の preview は app の viewer を webview で動..."]
    ADR_3070["ADR-3070<br/>VS Code の floor は最新の @types/vscode ではなく ExTeste..."]
    ADR_9014["ADR-9014<br/>VSCode 拡張 — LSP-first アーキテクチャと段階的フェーズ計画"]
  end
  ADR_14 --> ADR_9003
  ADR_14 --> ADR_9009
  ADR_19 --> ADR_9008
  ADR_22 --> ADR_21
  ADR_22 --> ADR_9007
  ADR_22 --> ADR_9009
  ADR_108 --> ADR_9004
  ADR_108 --> ADR_8
  ADR_121 --> ADR_9015
  ADR_131 --> ADR_22
  ADR_176 --> ADR_9014
  ADR_177 --> ADR_9007
  ADR_177 --> ADR_2996
  ADR_218 --> ADR_176
  ADR_218 --> ADR_9007
  ADR_237 --> ADR_9003
  ADR_278 --> ADR_110
  ADR_285 --> ADR_281
  ADR_292 --> ADR_281
  ADR_299 --> ADR_30
  ADR_299 --> ADR_9014
  ADR_309 --> ADR_14
  ADR_321 --> ADR_278
  ADR_321 --> ADR_110
  ADR_351 --> ADR_316
  ADR_351 --> ADR_30
  ADR_355 --> ADR_121
  ADR_357 --> ADR_9006
  ADR_362 --> ADR_9017
  ADR_363 --> ADR_362
  ADR_363 --> ADR_420
  ADR_392 --> ADR_29
  ADR_395 --> ADR_392
  ADR_412 --> ADR_292
  ADR_412 --> ADR_281
  ADR_419 --> ADR_362
  ADR_419 --> ADR_9017
  ADR_420 --> ADR_419
  ADR_420 --> ADR_362
  ADR_422 --> ADR_9007
  ADR_425 --> ADR_422
  ADR_425 --> ADR_278
  ADR_429 --> ADR_412
  ADR_429 --> ADR_211
  ADR_455 --> ADR_9009
  ADR_458 --> ADR_392
  ADR_458 --> ADR_395
  ADR_460 --> ADR_445
  ADR_461 --> ADR_9006
  ADR_461 --> ADR_357
  ADR_462 --> ADR_357
  ADR_462 --> ADR_9018
  ADR_462 --> ADR_461
  ADR_463 --> ADR_445
  ADR_464 --> ADR_355
  ADR_469 --> ADR_464
  ADR_496 --> ADR_477
  ADR_510 --> ADR_445
  ADR_517 --> ADR_477
  ADR_643 --> ADR_355
  ADR_644 --> ADR_355
  ADR_650 --> ADR_21
  ADR_681 --> ADR_412
  ADR_702 --> ADR_681
  ADR_702 --> ADR_316
  ADR_739 --> ADR_650
  ADR_740 --> ADR_650
  ADR_813 --> ADR_34
  ADR_1061 --> ADR_1046
  ADR_1077 --> ADR_788
  ADR_1096 --> ADR_1142
  ADR_1135 --> ADR_9019
  ADR_1150 --> ADR_1148
  ADR_1177 --> ADR_1168
  ADR_1178 --> ADR_1168
  ADR_1178 --> ADR_1177
  ADR_1296 --> ADR_8
  ADR_1417 --> ADR_34
  ADR_1564 --> ADR_14
  ADR_1580 --> ADR_1583
  ADR_1583 --> ADR_1566
  ADR_1628 --> ADR_1575
  ADR_1819 --> ADR_1870
  ADR_1819 --> ADR_316
  ADR_1820 --> ADR_1314
  ADR_1828 --> ADR_1827
  ADR_1911 --> ADR_460
  ADR_1974 --> ADR_1858
  ADR_1974 --> ADR_1820
  ADR_1994 --> ADR_2578
  ADR_1996 --> ADR_2578
  ADR_2036 --> ADR_1974
  ADR_2036 --> ADR_1983
  ADR_2065 --> ADR_1314
  ADR_2065 --> ADR_1820
  ADR_2075 --> ADR_1567
  ADR_2075 --> ADR_1386
  ADR_2075 --> ADR_1314
  ADR_2088 --> ADR_927
  ADR_2088 --> ADR_2547
  ADR_2120 --> ADR_1858
  ADR_2120 --> ADR_1821
  ADR_2124 --> ADR_1314
  ADR_2165 --> ADR_1296
  ADR_2165 --> ADR_1314
  ADR_2173 --> ADR_2065
  ADR_2174 --> ADR_2065
  ADR_2174 --> ADR_2173
  ADR_2184 --> ADR_2165
  ADR_2184 --> ADR_1314
  ADR_2208 --> ADR_19
  ADR_2209 --> ADR_19
  ADR_2209 --> ADR_1314
  ADR_2209 --> ADR_438
  ADR_2234 --> ADR_9004
  ADR_2234 --> ADR_1974
  ADR_2234 --> ADR_2036
  ADR_2269 --> ADR_9004
  ADR_2269 --> ADR_1858
  ADR_2269 --> ADR_2234
  ADR_2436 --> ADR_2419
  ADR_2442 --> ADR_2410
  ADR_2461 --> ADR_2193
  ADR_2535 --> ADR_1417
  ADR_2585 --> ADR_1870
  ADR_2585 --> ADR_644
  ADR_2592 --> ADR_2578
  ADR_2611 --> ADR_2598
  ADR_2655 --> ADR_2578
  ADR_2677 --> ADR_1314
  ADR_2677 --> ADR_1820
  ADR_2677 --> ADR_2065
  ADR_2677 --> ADR_2124
  ADR_2782 --> ADR_2562
  ADR_2818 --> ADR_2714
  ADR_2901 --> ADR_1315
  ADR_2901 --> ADR_1758
  ADR_2917 --> ADR_1884
  ADR_2917 --> ADR_2714
  ADR_2922 --> ADR_2939
  ADR_2934 --> ADR_2917
  ADR_2934 --> ADR_2550
  ADR_2935 --> ADR_2917
  ADR_2935 --> ADR_2818
  ADR_2958 --> ADR_2631
  ADR_2969 --> ADR_2592
  ADR_2993 --> ADR_2592
  ADR_2993 --> ADR_2578
  ADR_2995 --> ADR_2592
  ADR_2995 --> ADR_3020
  ADR_2995 --> ADR_1805
  ADR_2996 --> ADR_2993
  ADR_3000 --> ADR_2578
  ADR_3000 --> ADR_2969
  ADR_3020 --> ADR_2578
  ADR_3020 --> ADR_2969
  ADR_3326 --> ADR_3052
  ADR_3342 --> ADR_3326
  ADR_3418 --> ADR_3426
  ADR_3504 --> ADR_3286
  ADR_3620 --> ADR_3286
  ADR_3673 --> ADR_3286
  ADR_3790 --> ADR_355
  ADR_3896 --> ADR_3286
  ADR_3896 --> ADR_3542
  ADR_3923 --> ADR_3969
  ADR_4028 --> ADR_3673
  ADR_4094 --> ADR_3896
  ADR_4160 --> ADR_1192
  ADR_4160 --> ADR_3038
  ADR_4237 --> ADR_2934
  ADR_9007 --> ADR_9008
  ADR_9007 --> ADR_21
  ADR_9011 --> ADR_9007
  ADR_9012 --> ADR_40
  ADR_9013 --> ADR_9006
  ADR_9015 --> ADR_22
  ADR_9019 --> ADR_1142
  ADR_9019 --> ADR_1096
  ADR_529 -.supersedes.-> ADR_33
  ADR_1014 -.supersedes.-> ADR_926
  ADR_1142 -.supersedes.-> ADR_1076
  ADR_1990 -.supersedes.-> ADR_1783
  ADR_2088 -.supersedes.-> ADR_2075
  ADR_2578 -.supersedes.-> ADR_1990
  ADR_2578 -.supersedes.-> ADR_1994
  ADR_2716 -.supersedes.-> ADR_2640
  ADR_2791 -.supersedes.-> ADR_287
  ADR_2807 -.supersedes.-> ADR_2805
  ADR_2906 -.supersedes.-> ADR_2376
  ADR_2996 -.supersedes.-> ADR_176
  ADR_2996 -.supersedes.-> ADR_218
  ADR_2996 -.supersedes.-> ADR_299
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
  ADR_3706 -.supersedes.-> ADR_3486
  ADR_3969 -.supersedes.-> ADR_3920
  ADR_3978 -.supersedes.-> ADR_362
  ADR_3978 -.supersedes.-> ADR_363
  ADR_3978 -.supersedes.-> ADR_419
  ADR_3978 -.supersedes.-> ADR_420
  ADR_3978 -.supersedes.-> ADR_639
  ADR_3978 -.supersedes.-> ADR_864
  ADR_3978 -.supersedes.-> ADR_1580

  classDef accepted fill:#d4edda,stroke:#28a745,color:#155724
  classDef proposed fill:#fff3cd,stroke:#ffc107,color:#856404
  classDef deprecated fill:#f8d7da,stroke:#dc3545,color:#721c24
  classDef superseded fill:#e2e3e5,stroke:#6c757d,color:#383d41
  classDef not_adopted fill:#e2e3e5,stroke:#6c757d,color:#383d41,stroke-dasharray:3 3
  classDef ghost fill:#f5f5f5,stroke:#adb5bd,color:#6c757d,stroke-dasharray:2 2
  class ADR_7 not_adopted
  class ADR_8 accepted
  class ADR_14 accepted
  class ADR_19 accepted
  class ADR_21 accepted
  class ADR_22 accepted
  class ADR_29 accepted
  class ADR_30 accepted
  class ADR_33 superseded
  class ADR_34 accepted
  class ADR_40 accepted
  class ADR_45 not_adopted
  class ADR_65 accepted
  class ADR_104 not_adopted
  class ADR_105 not_adopted
  class ADR_108 accepted
  class ADR_110 accepted
  class ADR_121 accepted
  class ADR_123 accepted
  class ADR_128 accepted
  class ADR_131 accepted
  class ADR_158 accepted
  class ADR_164 accepted
  class ADR_165 accepted
  class ADR_176 superseded
  class ADR_177 accepted
  class ADR_199 accepted
  class ADR_209 accepted
  class ADR_211 accepted
  class ADR_218 superseded
  class ADR_226 accepted
  class ADR_237 accepted
  class ADR_278 accepted
  class ADR_281 accepted
  class ADR_284 not_adopted
  class ADR_285 accepted
  class ADR_287 superseded
  class ADR_292 accepted
  class ADR_299 superseded
  class ADR_307 accepted
  class ADR_308 accepted
  class ADR_309 accepted
  class ADR_316 accepted
  class ADR_321 accepted
  class ADR_328 accepted
  class ADR_349 accepted
  class ADR_351 accepted
  class ADR_355 accepted
  class ADR_357 accepted
  class ADR_362 superseded
  class ADR_363 superseded
  class ADR_377 accepted
  class ADR_392 accepted
  class ADR_395 accepted
  class ADR_412 accepted
  class ADR_419 superseded
  class ADR_420 superseded
  class ADR_422 accepted
  class ADR_425 accepted
  class ADR_429 accepted
  class ADR_438 accepted
  class ADR_442 accepted
  class ADR_445 accepted
  class ADR_455 accepted
  class ADR_458 accepted
  class ADR_460 accepted
  class ADR_461 accepted
  class ADR_462 accepted
  class ADR_463 accepted
  class ADR_464 accepted
  class ADR_465 accepted
  class ADR_469 accepted
  class ADR_477 accepted
  class ADR_496 accepted
  class ADR_510 accepted
  class ADR_517 accepted
  class ADR_529 accepted
  class ADR_579 accepted
  class ADR_607 accepted
  class ADR_633 accepted
  class ADR_639 superseded
  class ADR_643 accepted
  class ADR_644 accepted
  class ADR_649 accepted
  class ADR_650 accepted
  class ADR_671 accepted
  class ADR_681 accepted
  class ADR_702 accepted
  class ADR_706 accepted
  class ADR_739 accepted
  class ADR_740 accepted
  class ADR_766 accepted
  class ADR_769 accepted
  class ADR_784 accepted
  class ADR_788 accepted
  class ADR_808 accepted
  class ADR_811 accepted
  class ADR_813 accepted
  class ADR_823 accepted
  class ADR_830 accepted
  class ADR_832 accepted
  class ADR_833 accepted
  class ADR_834 accepted
  class ADR_837 accepted
  class ADR_843 accepted
  class ADR_862 accepted
  class ADR_863 accepted
  class ADR_864 superseded
  class ADR_903 accepted
  class ADR_909 accepted
  class ADR_916 accepted
  class ADR_926 superseded
  class ADR_927 accepted
  class ADR_953 accepted
  class ADR_967 accepted
  class ADR_968 accepted
  class ADR_969 accepted
  class ADR_974 accepted
  class ADR_999 accepted
  class ADR_1000 accepted
  class ADR_1008 accepted
  class ADR_1014 accepted
  class ADR_1020 accepted
  class ADR_1025 accepted
  class ADR_1038 accepted
  class ADR_1046 accepted
  class ADR_1061 accepted
  class ADR_1062 accepted
  class ADR_1064 accepted
  class ADR_1076 superseded
  class ADR_1077 accepted
  class ADR_1082 accepted
  class ADR_1084 accepted
  class ADR_1085 accepted
  class ADR_1094 accepted
  class ADR_1096 accepted
  class ADR_1104 accepted
  class ADR_1108 accepted
  class ADR_1112 accepted
  class ADR_1122 accepted
  class ADR_1135 accepted
  class ADR_1142 accepted
  class ADR_1144 accepted
  class ADR_1148 accepted
  class ADR_1150 accepted
  class ADR_1168 accepted
  class ADR_1177 accepted
  class ADR_1178 accepted
  class ADR_1179 accepted
  class ADR_1184 accepted
  class ADR_1185 accepted
  class ADR_1192 accepted
  class ADR_1281 accepted
  class ADR_1296 accepted
  class ADR_1302 accepted
  class ADR_1314 accepted
  class ADR_1315 accepted
  class ADR_1316 accepted
  class ADR_1320 accepted
  class ADR_1338 superseded
  class ADR_1344 accepted
  class ADR_1350 accepted
  class ADR_1357 accepted
  class ADR_1363 accepted
  class ADR_1368 accepted
  class ADR_1370 accepted
  class ADR_1381 accepted
  class ADR_1386 accepted
  class ADR_1400 accepted
  class ADR_1408 accepted
  class ADR_1410 accepted
  class ADR_1411 accepted
  class ADR_1415 accepted
  class ADR_1417 accepted
  class ADR_1421 accepted
  class ADR_1443 accepted
  class ADR_1463 accepted
  class ADR_1468 accepted
  class ADR_1469 accepted
  class ADR_1470 accepted
  class ADR_1474 accepted
  class ADR_1479 accepted
  class ADR_1492 accepted
  class ADR_1508 accepted
  class ADR_1513 accepted
  class ADR_1554 accepted
  class ADR_1564 accepted
  class ADR_1566 accepted
  class ADR_1567 accepted
  class ADR_1568 accepted
  class ADR_1570 accepted
  class ADR_1574 accepted
  class ADR_1575 accepted
  class ADR_1580 superseded
  class ADR_1583 accepted
  class ADR_1593 accepted
  class ADR_1611 accepted
  class ADR_1628 accepted
  class ADR_1632 accepted
  class ADR_1639 accepted
  class ADR_1642 accepted
  class ADR_1646 accepted
  class ADR_1652 accepted
  class ADR_1658 accepted
  class ADR_1675 accepted
  class ADR_1681 accepted
  class ADR_1694 accepted
  class ADR_1718 accepted
  class ADR_1720 accepted
  class ADR_1722 accepted
  class ADR_1724 accepted
  class ADR_1728 accepted
  class ADR_1729 accepted
  class ADR_1737 accepted
  class ADR_1738 accepted
  class ADR_1742 accepted
  class ADR_1755 accepted
  class ADR_1758 accepted
  class ADR_1783 superseded
  class ADR_1801 accepted
  class ADR_1805 accepted
  class ADR_1809 accepted
  class ADR_1815 accepted
  class ADR_1819 accepted
  class ADR_1820 accepted
  class ADR_1821 accepted
  class ADR_1827 accepted
  class ADR_1828 accepted
  class ADR_1829 accepted
  class ADR_1830 accepted
  class ADR_1848 accepted
  class ADR_1855 accepted
  class ADR_1858 accepted
  class ADR_1859 accepted
  class ADR_1862 accepted
  class ADR_1866 accepted
  class ADR_1870 accepted
  class ADR_1872 accepted
  class ADR_1884 accepted
  class ADR_1886 accepted
  class ADR_1890 accepted
  class ADR_1895 accepted
  class ADR_1911 accepted
  class ADR_1935 accepted
  class ADR_1955 accepted
  class ADR_1961 accepted
  class ADR_1974 accepted
  class ADR_1983 accepted
  class ADR_1990 superseded
  class ADR_1994 superseded
  class ADR_1995 accepted
  class ADR_1996 accepted
  class ADR_2036 accepted
  class ADR_2045 accepted
  class ADR_2048 accepted
  class ADR_2065 accepted
  class ADR_2075 superseded
  class ADR_2076 accepted
  class ADR_2077 accepted
  class ADR_2078 accepted
  class ADR_2087 accepted
  class ADR_2088 accepted
  class ADR_2092 accepted
  class ADR_2106 accepted
  class ADR_2111 accepted
  class ADR_2115 accepted
  class ADR_2120 accepted
  class ADR_2124 accepted
  class ADR_2125 accepted
  class ADR_2129 accepted
  class ADR_2139 accepted
  class ADR_2142 accepted
  class ADR_2152 accepted
  class ADR_2161 accepted
  class ADR_2165 accepted
  class ADR_2167 accepted
  class ADR_2172 accepted
  class ADR_2173 accepted
  class ADR_2174 accepted
  class ADR_2184 accepted
  class ADR_2188 accepted
  class ADR_2193 accepted
  class ADR_2200 accepted
  class ADR_2208 accepted
  class ADR_2209 accepted
  class ADR_2218 accepted
  class ADR_2223 accepted
  class ADR_2234 accepted
  class ADR_2249 accepted
  class ADR_2259 accepted
  class ADR_2260 accepted
  class ADR_2262 accepted
  class ADR_2269 accepted
  class ADR_2316 accepted
  class ADR_2317 accepted
  class ADR_2318 accepted
  class ADR_2330 accepted
  class ADR_2331 accepted
  class ADR_2333 accepted
  class ADR_2337 accepted
  class ADR_2341 accepted
  class ADR_2348 accepted
  class ADR_2351 accepted
  class ADR_2356 accepted
  class ADR_2360 accepted
  class ADR_2366 accepted
  class ADR_2376 superseded
  class ADR_2390 accepted
  class ADR_2394 accepted
  class ADR_2397 accepted
  class ADR_2401 accepted
  class ADR_2404 accepted
  class ADR_2408 accepted
  class ADR_2410 accepted
  class ADR_2419 accepted
  class ADR_2436 accepted
  class ADR_2440 accepted
  class ADR_2442 accepted
  class ADR_2447 accepted
  class ADR_2456 accepted
  class ADR_2461 accepted
  class ADR_2472 accepted
  class ADR_2473 accepted
  class ADR_2474 accepted
  class ADR_2477 accepted
  class ADR_2482 accepted
  class ADR_2493 accepted
  class ADR_2501 accepted
  class ADR_2521 accepted
  class ADR_2522 accepted
  class ADR_2535 accepted
  class ADR_2547 accepted
  class ADR_2550 accepted
  class ADR_2552 accepted
  class ADR_2562 accepted
  class ADR_2564 accepted
  class ADR_2571 accepted
  class ADR_2578 accepted
  class ADR_2585 accepted
  class ADR_2592 accepted
  class ADR_2593 accepted
  class ADR_2596 accepted
  class ADR_2597 accepted
  class ADR_2598 accepted
  class ADR_2611 accepted
  class ADR_2623 accepted
  class ADR_2628 accepted
  class ADR_2631 accepted
  class ADR_2632 accepted
  class ADR_2640 superseded
  class ADR_2643 accepted
  class ADR_2648 accepted
  class ADR_2655 accepted
  class ADR_2658 superseded
  class ADR_2671 accepted
  class ADR_2677 accepted
  class ADR_2687 accepted
  class ADR_2693 accepted
  class ADR_2707 accepted
  class ADR_2714 accepted
  class ADR_2716 superseded
  class ADR_2753 accepted
  class ADR_2756 accepted
  class ADR_2761 accepted
  class ADR_2773 accepted
  class ADR_2782 accepted
  class ADR_2786 superseded
  class ADR_2791 accepted
  class ADR_2802 accepted
  class ADR_2803 accepted
  class ADR_2804 accepted
  class ADR_2805 superseded
  class ADR_2807 superseded
  class ADR_2810 accepted
  class ADR_2813 accepted
  class ADR_2818 accepted
  class ADR_2823 accepted
  class ADR_2836 accepted
  class ADR_2839 superseded
  class ADR_2859 accepted
  class ADR_2877 accepted
  class ADR_2898 superseded
  class ADR_2901 accepted
  class ADR_2906 accepted
  class ADR_2917 accepted
  class ADR_2922 accepted
  class ADR_2934 accepted
  class ADR_2935 accepted
  class ADR_2939 accepted
  class ADR_2940 accepted
  class ADR_2949 superseded
  class ADR_2956 accepted
  class ADR_2958 accepted
  class ADR_2969 accepted
  class ADR_2983 accepted
  class ADR_2985 accepted
  class ADR_2993 accepted
  class ADR_2995 accepted
  class ADR_2996 accepted
  class ADR_3000 accepted
  class ADR_3002 accepted
  class ADR_3011 superseded
  class ADR_3015 accepted
  class ADR_3017 accepted
  class ADR_3020 accepted
  class ADR_3022 accepted
  class ADR_3026 accepted
  class ADR_3027 accepted
  class ADR_3034 not_adopted
  class ADR_3035 accepted
  class ADR_3036 accepted
  class ADR_3038 accepted
  class ADR_3039 accepted
  class ADR_3052 accepted
  class ADR_3059 accepted
  class ADR_3069 accepted
  class ADR_3070 accepted
  class ADR_3077 accepted
  class ADR_3088 accepted
  class ADR_3090 accepted
  class ADR_3103 accepted
  class ADR_3113 accepted
  class ADR_3117 superseded
  class ADR_3132 accepted
  class ADR_3133 accepted
  class ADR_3134 accepted
  class ADR_3138 accepted
  class ADR_3141 accepted
  class ADR_3154 accepted
  class ADR_3155 accepted
  class ADR_3162 accepted
  class ADR_3169 accepted
  class ADR_3179 accepted
  class ADR_3181 accepted
  class ADR_3196 accepted
  class ADR_3203 accepted
  class ADR_3237 accepted
  class ADR_3240 accepted
  class ADR_3242 accepted
  class ADR_3246 accepted
  class ADR_3253 accepted
  class ADR_3257 accepted
  class ADR_3258 accepted
  class ADR_3271 accepted
  class ADR_3285 accepted
  class ADR_3286 accepted
  class ADR_3289 accepted
  class ADR_3304 accepted
  class ADR_3309 accepted
  class ADR_3314 accepted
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
  class ADR_3405 accepted
  class ADR_3412 accepted
  class ADR_3416 accepted
  class ADR_3418 accepted
  class ADR_3421 accepted
  class ADR_3426 accepted
  class ADR_3429 accepted
  class ADR_3471 accepted
  class ADR_3480 accepted
  class ADR_3486 superseded
  class ADR_3504 accepted
  class ADR_3514 accepted
  class ADR_3528 accepted
  class ADR_3542 accepted
  class ADR_3571 accepted
  class ADR_3575 accepted
  class ADR_3586 accepted
  class ADR_3595 accepted
  class ADR_3598 accepted
  class ADR_3599 accepted
  class ADR_3600 accepted
  class ADR_3601 accepted
  class ADR_3620 accepted
  class ADR_3654 accepted
  class ADR_3655 accepted
  class ADR_3673 accepted
  class ADR_3689 accepted
  class ADR_3702 accepted
  class ADR_3706 accepted
  class ADR_3720 accepted
  class ADR_3726 accepted
  class ADR_3751 accepted
  class ADR_3752 accepted
  class ADR_3762 accepted
  class ADR_3766 accepted
  class ADR_3767 accepted
  class ADR_3775 accepted
  class ADR_3786 accepted
  class ADR_3790 accepted
  class ADR_3794 accepted
  class ADR_3797 accepted
  class ADR_3799 accepted
  class ADR_3809 accepted
  class ADR_3818 accepted
  class ADR_3819 accepted
  class ADR_3827 accepted
  class ADR_3847 accepted
  class ADR_3870 accepted
  class ADR_3883 accepted
  class ADR_3896 accepted
  class ADR_3915 accepted
  class ADR_3918 accepted
  class ADR_3920 superseded
  class ADR_3923 accepted
  class ADR_3927 accepted
  class ADR_3932 accepted
  class ADR_3944 accepted
  class ADR_3965 accepted
  class ADR_3969 accepted
  class ADR_3977 accepted
  class ADR_3978 accepted
  class ADR_4005 accepted
  class ADR_4020 accepted
  class ADR_4028 accepted
  class ADR_4047 accepted
  class ADR_4048 accepted
  class ADR_4050 accepted
  class ADR_4060 accepted
  class ADR_4075 accepted
  class ADR_4094 accepted
  class ADR_4096 accepted
  class ADR_4098 accepted
  class ADR_4102 accepted
  class ADR_4129 accepted
  class ADR_4135 accepted
  class ADR_4138 accepted
  class ADR_4160 accepted
  class ADR_4164 accepted
  class ADR_4194 accepted
  class ADR_4230 accepted
  class ADR_4234 accepted
  class ADR_4237 accepted
  class ADR_4241 accepted
  class ADR_4257 accepted
  class ADR_4258 accepted
  class ADR_4286 accepted
  class ADR_4289 accepted
  class ADR_4331 accepted
  class ADR_4347 accepted
  class ADR_4357 accepted
  class ADR_4376 accepted
  class ADR_4384 accepted
  class ADR_4385 accepted
  class ADR_4389 accepted
  class ADR_4404 accepted
  class ADR_4406 accepted
  class ADR_4417 accepted
  class ADR_4435 accepted
  class ADR_4474 accepted
  class ADR_4478 accepted
  class ADR_4493 accepted
  class ADR_4495 accepted
  class ADR_4497 accepted
  class ADR_4523 accepted
  class ADR_9001 accepted
  class ADR_9002 accepted
  class ADR_9003 accepted
  class ADR_9004 accepted
  class ADR_9005 accepted
  class ADR_9006 accepted
  class ADR_9007 accepted
  class ADR_9008 accepted
  class ADR_9009 accepted
  class ADR_9010 accepted
  class ADR_9011 accepted
  class ADR_9012 accepted
  class ADR_9013 accepted
  class ADR_9014 accepted
  class ADR_9015 accepted
  class ADR_9016 accepted
  class ADR_9017 accepted
  class ADR_9018 accepted
  class ADR_9019 accepted
  class ADR_9020 accepted
```

## Per-topic detail

- [`adr-tooling`](graph/adr-tooling.md)
- [`app-ui`](graph/app-ui.md)
- [`build`](graph/build.md)
- [`chat-ai`](graph/chat-ai.md)
- [`cli`](graph/cli.md)
- [`core-concepts`](graph/core-concepts.md)
- [`edges`](graph/edges.md)
- [`navigation`](graph/navigation.md)
- [`parser`](graph/parser.md)
- [`project`](graph/project.md)
- [`renderer`](graph/renderer.md)
- [`resolver`](graph/resolver.md)
- [`styling`](graph/styling.md)
- [`testing`](graph/testing.md)
- [`vscode`](graph/vscode.md)
