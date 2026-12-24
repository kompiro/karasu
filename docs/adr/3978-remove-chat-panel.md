---
id: ADR-3978
title: app の Chat パネルを撤去し、保存済みの API キーを起動時に消す
status: accepted
date: 2026-12-10
topic: chat-ai
supersedes:
  - ADR-362
  - ADR-363
  - ADR-419
  - ADR-420
  - ADR-639
  - ADR-864
  - ADR-1580
related_to:
  - ADR-2901
  - ADR-9017
  - ADR-1411
  - ADR-34
  - ADR-1990
  - ADR-3113
  - ADR-2671
  - ADR-3918
scope:
  packages: [app, e2e, i18n]
  concerns: [security, dependencies]
assumptions:
  - "symbol: packages/e2e/fixtures/keyboard.ts :: flushPriorChords"
  - "grep: packages/app/src/components/EditTabShortcuts.tsx :: editView\\.showEditor"
  - "file: packages/skills/skills/karasu-author/SKILL.md"
  - "file: packages/skills/skills/reverse-architecture/SKILL.md"
---

# ADR-3978: app の Chat パネルを撤去し、保存済みの API キーを起動時に消す

- **日付**: 2026-12-10
- **ステータス**: 決定済み
- **関連**:
  - Issue #3978（起点）、設計 PR #3981（本 ADR に集約し削除: `docs/design/remove-chat-panel.md`）、実装 PR #4007
  - kompiro の回答: Issue #3978 のコメント（2026-12-08）
  - 後続: #4004（起動時のキー削除を約半年後に外す）
  - 不要になった Issue: #3926（Chat のモデル ID 更新。実装 PR のマージ前に closed）
  - [ADR-2901](2901-karasu-authoring-skill.md)（AI authoring の主経路を skill にし、Chat を凍結した。本 ADR は凍結を撤去に進める）
  - 本 ADR が覆す ADR: [ADR-362](362-chat-ui-panel.md) / [ADR-363](363-chat-ui-design-review.md) / [ADR-419](419-chat-ui-phase2-byok-ai-integration.md) / [ADR-420](420-chat-ui-phase3-structured-interview.md) / [ADR-639](639-chat-prompt-i18n.md) / [ADR-864](864-chat-anthropic-mock-fixture.md) / [ADR-1580](1580-org-graph-in-chat-prompt.md)
  - 一部だけ効力を失う ADR: [ADR-9017](9017-cloudflare-deployment-and-byok-ai.md)（BYOK の部分）/ [ADR-1411](1411-app-keyboard-shortcuts.md)（`mod+shift+2`）/ [ADR-34](34-i18n-rollout.md)（Chat の i18n）。下の「効力を失う部分」
  - TPL: [TPL-1207](../test-perspectives/TPL-1207-text-as-single-source-of-truth.md)（書き直した concepts の節から back-ref）、[TPL-1419](../test-perspectives/TPL-1419-global-shortcut-text-input-inhibition.md)、[TPL-976](../test-perspectives/TPL-976-e2e-fixture-controlled-state.md)、[TPL-1171](../test-perspectives/TPL-1171-wait-for-stable-state.md)、[TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md)
  - AT: [AT-1462](../acceptance/1462-edit-tab-shortcuts.md)（撤去の確認を足した）

## 背景

2026-09-26 に、AI で `.krs` を書く主な経路を「利用者のエージェントのセッション + karasu CLI の skill」とし、app の Chat パネルは凍結した（ADR-2901）。エージェントのセッションはコードベースを読め、`karasu check` で自分の出力を確かめられるが、Chat はどちらもできない。

その後、`karasu-skills` から 2 つの skill が配られている。`reverse-architecture` は知らないリポジトリを `.krs` に起こし、`karasu-author` は自分のシステムを対話で `.krs` に残す（#638 が Chat に期待していた役割）。Chat にしかできないことは残っていなかった。

一方で、凍結しても次の保守は残っていた。

- モデル ID `claude-sonnet-4-6` を固定で送っており、そのモデルが退役すると Chat は全員で動かなくなる。事前に知らせる仕組みもない（#3926）
- `packages/app` の `@anthropic-ai/sdk` に Dependabot の更新が来続ける。SDK は `AppShell` から静的に import されるので、Chat を表示しない `karasu serve` の app と VS Code の webview の bundle にも入っていた
- E2E に Anthropic API の mock fixture と AT-0050 の spec があり、CI の時間を使う
- 利用者のブラウザに Anthropic の API キーを保存させている。開発を止めた機能のために秘密を預かり続けることになる

Chat が見えるのは hosted app（karasu.kompiro.dev）とローカルの `pnpm dev` の編集ペインだけで、`karasu serve`（`hideEditor`）と VS Code の webview では見えない。

## 決定

app の Chat パネルと、Chat のためだけにあるものをすべて消し、利用者のブラウザに保存された Chat の API キーを起動時に消す。キーを消す処理は約半年残してから外す。

1. **app から消すもの（D1）**: `ChatPane`、`ApiKeySetup`、`useChatSession` とその helper、`utils/api-key-storage.ts`、`chat.css`、`chat.*` と `settings.ai*` などの i18n キー、`@anthropic-ai/sdk` の依存。Chat のためだけの受け渡し（`EditPane` の `currentFilePath`・`scopeLabel`・`viewPath`・`currentProjectId`・`resolvedSystems`・`organizations`・`ownerIndex`・`onNavigateViewPath`、`useBreadcrumbs` の出力 `scopeLabel` とそのための入力 `activeView`・`deployBlocks`・`selectedDeployBlockId`）と、app の org view bundle の `ownerIndex`（Chat だけが読んでいた）も外す。core の `ownerIndex` と organization の解決、`resolveContainerChain` は残す。編集ペインのタブは Editor と Settings の 2 つになり、Settings には Language・Theme・Display が残る
2. **ショートカットと E2E の待ち合わせ（D2）**: `editView.showChat`（`mod+shift+2`）を消し、別のタブに割り当て直さない。`editView.showEditor`（`mod+shift+1`）は Settings から Editor に戻る手段として残す。E2E で Chat タブを「前の chord は処理済み」の合図に使っていた spec（at-1411・1422・1423・1458）は、コマンドパレットを開いて閉じる `flushPriorChords`（`packages/e2e/fixtures/keyboard.ts`）に置き換える
3. **保存済みの API キーを消す（D3）**: app の起動時（mount の前）に、`localStorage` と `sessionStorage` の両方から `karasu.ai.anthropic.apiKey` と `karasu.ai.settings.persist` を消す。storage が例外を投げても起動を止めない。`karasu serve` の入口からは呼ばない（もともと Chat が無い）。この処理は撤去の公開から約半年残し、そのあとで外す（#4004）
4. **concepts（D4）**: Chat を `.krs` の入力経路として挙げていた箇所を、エージェントのセッションが自分の道具で `.krs` を書き、karasu CLI（`karasu check`）で確かめる経路に置き換える。節「Chat パネルは便利機能ではなく自然な帰結」は「どのエージェントでも `.krs` を書ける」に書き直し、未検証の仮説の検証先を #638 から #2913 に移し、TPL-1207 を back-ref する
5. **spec・ツールの docs・rules（D5）**: `tags-annotations.md` / `.ja.md` の Team contact convention から Chat での問い合わせを外し（同梱の skill の reference 2 本も同期）、`i18n.md` と TPL-2019 のキーの例を残るキーに差し替え、`docs/tools/app.md` / `.ja.md` から Chat と API キーを外し、`roadmap.md` と `.claude/rules/{app-ui,testing}.md` と `team-ownership.krs` から Chat への言及を外す
6. **移行先の案内（D6）**: app の中には Chat の代わりも banner も置かない。`docs/tools/app.md` / `.ja.md` の 1 段落で skill（`karasu-author` / `reverse-architecture`）を案内し、古い origin に残ったキーの消し方を書く
7. **AT（D7）**: Chat の AT 5 本（0050 / 0051 / 0053 / 0056 / 1580）を削除する。Chat を一部に含む AT-1462・AT-3113・AT-0060 は Chat の部分だけ直す。撤去の確認は新しい AT を作らず AT-1462 に足す（タブが 2 つだけ、`mod+shift+2` で何も起きない、パレットに `Show Chat` が無い、API キーの入力欄が無い）
8. **TPL（D8）**: TPL は観点として残し、Chat を指す行だけ直す。`known_consumers` から `chat-panel`・`anthropic-fixture`・`chat-drill-level` を外し、TPL-2374 / 2379 の現在の適用先は「無し」にする
9. **ADR（D9）**: 上の 7 本を本 ADR で supersede する。消したファイルを指していた ADR-1580・ADR-3113・ADR-2671 の `assumptions` は実装 PR で frontmatter から外した。ADR-34 の `depends_on: [ADR-639]` は `related_to` に移す（ADR-34 の決定の本体は Chat に依らない）
10. **後片付け（D10）**: `scripts/review/tier.ts` の security boundary の glob から `ChatPane` を外し（`NodeDetailPanel` / `EdgeDetailPanel` は残る）、`app-shortcut-docs-sync.ts` の `DOC_EXEMPT` から `mod+shift+2` を外し、`.oxlintrc.json` の Chat の override を外す。`tier.test.ts` の該当ケースは `NodeDetailPanel` に差し替える。`scripts/ci/playwright-flaky-summary.ts` と `packages/e2e/playwright.config.ts` は at-0050 に触れるコメントだけ直す（OPFS の失敗を照合する正規表現は全 test に当たるので残す）。`packages/nest/src/routes/gallery.ts` の CSP の理由から Anthropic SDK への言及を外し、ほかの Design Doc（`injective-node-path-keys.md`・`private-repo-permalink.md`）の Chat のファイルを指す code span も直す

changeset は `karasu`・`karasu-vscode`・`karasu-skills` に patch で付けた。hosted app（`@karasu-tools/app`）は changeset の対象外なので、Chat を失う利用者に届く経路はツールの docs だけになる。

範囲の外に置いたもの:

- `.krs` の構文と描画には触れない。Chat は `.krs` を作る経路の 1 つで、モデルの意味を持っていない
- `translate` コマンドは残す。AI を使わない決定的な変換で、Chat とは別物である。nest の機能も対象外
- 新しい proactive TPL は起こさない。撤去で新しく生まれる原則は D3（使われない秘密を残さない）だけで、ほかに秘密を保存する機能は app に無く、横に広がらない。AI の経路が `.krs` を経ることは既存の TPL-1207 が見ている

## 理由

- Chat にしかできないことは skill に移っており、残す限りモデルの退役・SDK の更新・mock の保守・秘密の保存が続く。凍結の時点で「これ以上手を入れない」と決めていたので、残す理由は既存の利用者への配慮だけで、その利用者にはより能力の高い skill を案内できる
- 撤去で concepts とツールの docs が ADR-2901 の決定と一致し、`karasu serve` と VS Code の webview の bundle から SDK が消える
- 機能を消しても、`localStorage` に保存したキーは利用者が自分で消さない限り残る。使われない秘密を平文で残さないために起動時に消す。キーが無ければ何もしない処理なので、起動のたびに走らせてよい
- 消す処理を約半年で外すのは kompiro の判断（Issue #3978）。一度しか意味を持たない処理を app に残し続けない
- `mod+shift+2` を Settings に割り当て直さないのは、ADR-1411 が Settings を「主要な作業タブではない」として割り当てなかった理由がそのままで、Chat を開くつもりで押した人が別の画面に移ると混乱するため
- 存在しない機能の AT は実行できず、残すと `at:check-coverage` と読者の両方に誤った手がかりを与える。履歴は git と、AT を指す ADR の本文に残る
- 実装 PR を 1 本にしたのは、コードを消す PR がそれを指す AT・TPL・Design Doc・ADR の frontmatter を同時に直さないと、`lint:record-source-paths`・`tpl:validate`・`adr:check-assumptions`・`adr:validate`・`at:check-coverage` が途中の状態で落ちるため

## 却下した案

### 凍結のまま残し、#3926 だけ直す

モデル ID を上げ、定数を 1 か所にまとめる。変更は最小だが、上の保守はすべて残り、モデルの退役はこれからも来るので #3926 は繰り返す。concepts は Chat を入力経路として語り続け、ADR-2901 とずれたままになる。

### 既定で隠し、設定で出せるようにする

新しい利用者は Chat を見ないが、コード・依存・E2E・API キーの保存はすべて残る。隠した機能は誰も触らないまま壊れ、壊れても気づく経路がない。

### 保存済みのキーを見つけたときに一度だけ banner を出す

キーを保存していた人は Chat を使っていた人なので、届けたい相手にちょうど届く。採らなかったのは、Chat を使っていた利用者が少ないと見込むことと、一度しか使わない文言と component を app に残し続けることの 2 つで、kompiro が docs だけと決めた（Issue #3978）。

### Chat の AT を残して「撤去済み」と書く

実行できない AT が `docs/acceptance/` に残り、spec との対応の検査に例外が要る。kompiro が削除と決めた（Issue #3978）。

## 効力を失う部分

次の 3 本は accepted のまま残る。デプロイ基盤・ショートカット基盤・i18n 基盤は生きており、効力を失うのは Chat の部分だけなので supersede しない（ADR-1990 が ADR-9017 を superseded にしなかった前例に倣う）。

- ADR-9017: Cloudflare Pages のデプロイ基盤は有効。BYOK で Anthropic API を呼ぶ部分は効力を失う
- ADR-1411: コマンドレジストリを基盤にするショートカットの決定は有効。`mod+shift+2`（Chat タブ）の割り当ては消えた
- ADR-34: UI と診断の i18n は有効。Chat の system prompt と Chat の UI 文字列の i18n は対象が無くなった

## Design Doc とのずれ

実装は Design Doc に沿ったが、次の点が設計時と違う。

- **キー削除の期限（D3）**: Design Doc は「期限を決めて外すと、それより後に久しぶりに開いた人のキーが残る」として期限を設けなかった。kompiro は撤去の公開から約半年で外すと決めた（Issue #3978）。コードのコメントが #4004 を指す。#4004 で外すときは、`docs/tools/app.md` / `.ja.md` の「app を開くとキーを消す」段落も一緒に外す
- **キー削除が届く範囲（D3）**: `localStorage` と `sessionStorage` は origin ごとに分かれるので、削除が届くのは利用者が開いた origin だけである。`karasu.pages.dev` も app を配っているので、そこで保存したキーは、その origin を開かない限り残る（設計 PR #3981 の CodeRabbit の指摘）。また、削除は storage の例外を握りつぶすので、失敗しても画面には何も出ない。`docs/tools/app.md` / `.ja.md` は、この 2 点と、キーを手で消す方法を書く。サイトデータ全体の消去はブラウザに保存したプロジェクトも消すので勧めず、2 つのキーだけを消す手順にした（実装 PR #4007 のローカルレビューの Major の指摘）
- **changeset（D6）**: Design Doc は `karasu` と `karasu-vscode` に patch を付けるとしていた。同梱の `tags-annotations` の reference が変わるので、`karasu-skills` にも patch を付けた
- **agent の経路の書き方（D4）**: Design Doc は「エージェントのセッションが karasu CLI で書き」としていたが、`karasu-author` は自分の道具でファイルを編集し、CLI では確かめるだけなので、concepts と TPL-1207 はそう書いた
- **待ち合わせの helper（D2）**: Design Doc は仮の名前（`pressBarrier` など）を挙げていた。実装は `flushPriorChords` で、パレットが見えてから隠れるまで待つ（TPL-1171）。AT-1462 の「テキスト入力にフォーカスがあっても発火する」E2E は、Settings の select ではなくプロジェクト名の rename 欄を使う（dispatcher は select をテキスト入力に数えないので、select では `skip` の方針でも通ってしまう）
- **app の `ownerIndex`（D1）**: Design Doc は `ownerIndex` を「core とパンくずが使うので残す」としていた。core の `ownerIndex` は残し、app の org view bundle の `ownerIndex` だけを外した（読み手が Chat だけだった）。spec の Team contact convention は、org view は各チームの `owns` を描き、`ownerIndex` は主たる owner を 1 つ持つ、と書き分けた
- **#3926（D10）**: Design Doc はマージ後に not planned で閉じるとしていたが、実装 PR のマージ前にすでに closed だった
