# app の Chat パネルを撤去する

- **日付**: 2026-12-03
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3978](https://github.com/kompiro/karasu/issues/3978)
  - 凍結の決定: [#2901](https://github.com/kompiro/karasu/issues/2901) / [ADR-2901](../adr/2901-karasu-authoring-skill.md)
  - 不要になる Issue: [#3926](https://github.com/kompiro/karasu/issues/3926)（Chat のモデル ID 更新）
  - 覆す ADR: [ADR-362](../adr/362-chat-ui-panel.md) / [ADR-363](../adr/363-chat-ui-design-review.md) / [ADR-419](../adr/419-chat-ui-phase2-byok-ai-integration.md) / [ADR-420](../adr/420-chat-ui-phase3-structured-interview.md) / [ADR-639](../adr/639-chat-prompt-i18n.md) / [ADR-864](../adr/864-chat-anthropic-mock-fixture.md) / [ADR-1580](../adr/1580-org-graph-in-chat-prompt.md)
  - 一部だけ効力を失う ADR: [ADR-9017](../adr/9017-cloudflare-deployment-and-byok-ai.md)（BYOK の部分）/ [ADR-1411](../adr/1411-app-keyboard-shortcuts.md)（`mod+shift+2`）/ [ADR-34](../adr/34-i18n-rollout.md)（Chat の i18n）
  - ADR-9017 を supersede しない前例: [ADR-1990](../adr/1990-karasu-nest-pivot-server-reverse.md)「ADR-9017 との関係」と、そこが引く [ADR-1809](../adr/1809-app-custom-domain-karasu-kompiro-dev.md)
  - 関連 TPL: [TPL-948](../test-perspectives/TPL-948-event-handler-ui-restructure.md) / [TPL-1053](../test-perspectives/TPL-1053-continuous-input-dom-interference.md) / [TPL-1419](../test-perspectives/TPL-1419-global-shortcut-text-input-inhibition.md) / [TPL-2374](../test-perspectives/TPL-2374-long-call-bounded-by-silence-not-duration.md) / [TPL-2379](../test-perspectives/TPL-2379-expensive-failure-records-its-cause.md) / [TPL-976](../test-perspectives/TPL-976-e2e-fixture-controlled-state.md) / [TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md) / [TPL-1207](../test-perspectives/TPL-1207-text-as-single-source-of-truth.md)
  - コード: app の `ChatPane.tsx` と `useChatSession.ts`（実装 PR で消すので、パスは書かない）

## 背景・課題

2026-09-26 に、AI で `.krs` を書く主な経路を「利用者のエージェントのセッション + karasu CLI の skill」とし、app の Chat パネルは凍結した（今のまま残し、これ以上手を入れない。ADR-2901）。理由は能力の差で、エージェントのセッションはコードベースを読め、`karasu check` で自分の出力を確かめられるが、Chat はどちらもできない。

その後、2 つの skill が `karasu-skills` から配布されている:

- `reverse-architecture`: 知らないリポジトリを `.krs` に起こす（読む側）
- `karasu-author`: 自分のシステムを対話で `.krs` に残す（残す側。#638 が Chat に期待していた役割）

Chat が担っていた役割はどちらかの skill が持つようになり、Chat にしかできないことは残っていない。一方で、凍結しても次の保守は残る:

- モデル ID `claude-sonnet-4-6` を固定で送っており、そのモデルが退役すると Chat は全員で動かなくなる。事前に知らせる仕組みもない（#3926）
- `packages/app` の `@anthropic-ai/sdk` に Dependabot の更新が来続ける。SDK は `AppShell` から静的に import されるので、Chat を表示しない `karasu serve` の app と VS Code の webview の bundle にも入っている
- E2E に Anthropic API の mock fixture と AT-0050 の spec があり、CI の時間を使う
- 利用者のブラウザに Anthropic の API キーを保存させている。開発を止めた機能のために秘密を預かり続けることになる

## 現状（インベントリ）

`grep -rn -i -E "chat|anthropic|apiKey"` を `packages/`・`docs/`・`scripts/`・`examples/`・`.claude/rules/`・`.github/` に当てて集めた（`.github/` には無い）。

### Chat が見える場所

- **hosted app**（karasu.kompiro.dev）と、ローカルの `pnpm dev`: 編集ペインに Chat タブがある。Chat を失う利用者はここだけ
- **`karasu serve`**: `ServeModeApp.tsx` が `AppShell` に `hideEditor` を渡すので、編集ペインごと出ない。Chat は見えない
- **VS Code の webview**: viewer で、Chat は見えない
- ただし `karasu serve` と webview は `AppShell` を通じて SDK を bundle している。撤去で両方の bundle が小さくなり、CLI の `dist/app/THIRD_PARTY_NOTICES.md` が変わる

### 消すもの・直すもの

| 面 | 対象 |
| --- | --- |
| app のコンポーネント | `ChatPane.tsx`、`ApiKeySetup.tsx`、`EditTabBar.tsx` の `chat` タブ、`SettingsPane.tsx` の AI の節（API キー・保存先・注意書き・保存と消去） |
| Chat のためだけの受け渡し | `AppShell` が `EditPane` に渡す `scopeLabel`・`viewPath`・`currentProjectId`・`resolvedSystems`・`organizations`・`ownerIndex`（`EditPane.tsx` で Chat にだけ渡る）、`useBreadcrumbs.ts` の `scopeLabel` |
| app の hook・util | `useChatSession.ts` と `useChatSession/`（`prompt.ts` / `apiMessages.ts` / `errors.ts` / `types.ts`）、`utils/api-key-storage.ts` |
| app のスタイル | `styles/components/chat.css` と `index.css` の `@import`（import だけ消すと knip が `chat.css` を出す）。`navigation.css`・`layout.css`・`theme-contrast.test.ts` の Chat に触れるコメント |
| app のショートカット | `EditTabShortcuts.tsx` の `editView.showChat`（`mod+shift+2`） |
| app の単体テスト | `ChatPane.test.tsx`、`useChatSession.test.ts`、`useChatSession.cancel.test.tsx`、`useChatSession/prompt.test.ts`、`EditTabBar.test.tsx` と `EditTabShortcuts.test.tsx` と `EditPaneToolbar.test.tsx` の Chat のケース |
| 依存 | `packages/app/package.json` の `@anthropic-ai/sdk`。`marked` と `dompurify` は `NodeDetailPanel` / `EdgeDetailPanel` が使うので残る |
| i18n | `en.ts` / `ja.ts` / `types.ts` の `chat.*`、`settings.apiKey.*`、`settings.ai.title`、`settings.security.*`、`settings.persist.*`、`settings.save.*`、`settings.clear.label`（約 30 キー） |
| E2E の Chat の spec | `fixtures/chat.ts`、`fixtures/anthropic.ts`、`at-0050-chat-ui-phase2-byok.spec.ts`、`anthropic-fixture.smoke.spec.ts`、`at-1462-edit-tab-shortcuts.spec.ts` の Chat のケース、`fixtures/README.md` の anthropic の節 |
| E2E の待ち合わせ | `at-1411`・`at-1422`・`at-1423`・`at-1458` の spec は、エディタ内で無視される chord の後に `Shift+2` を押し、Chat タブが選ばれるのを待って「前の chord は処理済み」とみなす。`fixtures/README.md` が標準の書き方として説明している（D2） |
| review / CI / lint の script | `scripts/review/tier.ts` の High の glob の `ChatPane` と `tier.test.ts`、`scripts/review/test-changes.test.ts` の `fixtures/chat.ts`、`scripts/lint/app-shortcut-docs-sync.ts` の `DOC_EXEMPT` の `mod+shift+2`、`scripts/ci/playwright-flaky-summary.ts` と `packages/e2e/playwright.config.ts` の at-0050 に触れるコメント（照合の正規表現は全 test に当たるので残す） |
| 他パッケージのコメント | `packages/nest/src/routes/gallery.ts` の CSP の理由（Anthropic SDK に触れる） |
| concepts | `docs/concepts.md` / `concepts.ja.md` の 5 か所（入力経路の列挙 2 か所、合成可能性の例、非目標「Chat はテキストを生成する」、節「Chat パネルは便利機能ではなく自然な帰結」） |
| spec | `docs/spec/tags-annotations.md` / `.ja.md` の「Team contact convention」（節の導入「AI chat での問い合わせ」、Chat タブでの質問例、「AI が link の label のキーワードを読む」。キーワードを読むコードは無く、Chat の prompt が LLM に `links` を渡しているだけ）、`docs/spec/i18n.md` のキー命名の例（`chat.send.button` など） |
| ツールの docs | `docs/tools/app.md` / `app.ja.md` の Chat と Settings の説明、`docs/roadmap.md` の「Chat は凍結」 |
| rules | `.claude/rules/testing.md` と `.claude/rules/app-ui.md` が Chat を例に使っている |
| AT（Chat の AT） | `0050-chat-ui-phase2-byok-ai.md`、`0051-chat-ui-phase3-interview.md`、`0053-natural-language-query.md`（前提が Chat）、`0056-chat-ui-design-review.md`、`1580-chat-org-query-imported-file.md` |
| AT（Chat を一部に含む AT） | `1462-edit-tab-shortcuts.md`（Chat への切り替えのケース）、`3113-top-level-same-id-drill.md`（AT-G が chat の drill レベル、対象ファイルに `useChatSession/prompt.ts`）、`0060-marked-18-upgrade.md`（`ChatPane.test.tsx` を柵に挙げる） |
| 他の Design Doc | `injective-node-path-keys.md`（`useChatSession/prompt.ts`）、`private-repo-permalink.md`（`api-key-storage.ts`） |
| TPL の本文 | TPL-948 と TPL-1053 が `ChatPane.test.tsx` を柵に挙げる。TPL-2374 と TPL-2379 は「現在の適用先」が Chat だけ。TPL-976 の本文が `fixtures/anthropic.ts` をテンプレートとして勧める。TPL-3113 の本文が chat の読み手を説明する。TPL-2019 が `chat.*` のキーを命名の例に使う。TPL-1419 が `EditTabShortcuts.test.tsx` の `allow` のテストを挙げる |
| TPL の frontmatter | `known_consumers` の `chat-panel`（TPL-1207 / 1223 / 1227 / 2166 / 2374 / 2379）、`anthropic-fixture`（TPL-976）、`chat-drill-level`（TPL-3113）。TPL-976 の `discovered_from` の `root_cause_file: packages/e2e/fixtures/anthropic.ts` |
| ADR の `assumptions` | ADR-1580（`useChatSession/prompt.ts` の 2 行と AT-1580）、ADR-3113（`prompt.ts :: resolveContainerChain`）、ADR-2671（`@anthropic-ai/sdk` の版） |
| ADR の関係 | ADR-34（accepted）が ADR-639 に `depends_on` している |
| examples | `examples/en/feature-samples/team-ownership.krs` と生成物 `examples.generated.ts` のコメント「the AI chat ("who owns Billing?")」 |

Chat の component・hook・style・fixture・spec で約 3,800 行。

## 制約・前提

- `.krs` の構文と描画には触れない。Chat は `.krs` を作る経路の 1 つで、モデルの意味を持っていない
- `ownerIndex`、organization の解決、`resolveContainerChain` は core とパンくずが使っている。残す
- ADR の本文は書き換えない（`.claude/rules/adr.md`）。現在の参照は frontmatter が持つ
- 消したファイルを指す箇所は、次の検査が見つけて落とす。実装 PR はすべてを同時に直す
  - AT と Design Doc の code span: `pnpm lint:record-source-paths`
  - TPL の本文と `root_cause_file`: `pnpm tpl:validate`（`root_cause_file` は TPL が `deprecated` でないかぎり実在を求める）
  - ADR の `assumptions`: `pnpm adr:check-assumptions`（superseded の ADR も検査する）
  - ADR の関係: `pnpm adr:validate`（accepted の ADR が superseded の ADR に `depends_on` すると落ちる）
  - E2E の spec と AT の対応: `pnpm at:check-coverage`（AT に名指しされない `at-*.spec.ts` を落とす）
- 履歴として残す行は前例（TPL-2374 の `absent-path-next-line`）に倣って注記する
- out of scope: `translate` コマンド（AI を使わない決定的な変換で、Chat とは別物）、nest の機能

## 検討した選択肢

### 案1: 凍結のまま残し、#3926 だけ直す

モデル ID を現行に上げ、定数を 1 か所にまとめる。

**メリット**

- 変更が最小。Chat を使っている利用者がいても困らない

**デメリット**

- 上の保守はすべて残る。モデルの退役はこれからも来るので、#3926 は一度直しても繰り返す
- concepts は Chat を入力経路として語り続け、ADR-2901 の決定（主経路は skill）とずれたままになる

### 案2: 既定で隠し、設定で出せるようにする

Chat タブを既定で非表示にし、Settings で有効にした人だけに出す。

**メリット**

- 新しい利用者は Chat を見ない。既存の利用者は使い続けられる

**デメリット**

- コード・依存・E2E・API キーの保存はすべて残り、保守は案1と同じ
- 隠した機能は誰も触らないまま壊れる。壊れても気づく経路がない

### 案3: 撤去する

Chat と、Chat のためだけにあるものをすべて消す。

**メリット**

- 保守の元（モデル ID・SDK・mock・API キーの保存）が消える
- concepts とツールの docs が ADR-2901 の決定と一致する
- `karasu serve` と VS Code の webview の bundle から SDK が消える

**デメリット**

- hosted app で Chat を使っていた利用者は使えなくなる。代わりは skill（エージェントのセッションが必要）
- 一度の PR で触る面が広い（app・i18n・E2E・docs・TPL・ADR の frontmatter）

## 比較

| 観点 | 案1 | 案2 | 案3 |
| --- | --- | --- | --- |
| 保守の量 | 変わらない | 変わらない | 無くなる |
| 利用者の秘密の保存 | 続く | 続く | 終わる（D3 で既存分も消す） |
| ADR-2901 との一致 | ずれたまま | ずれたまま | 一致 |
| 既存の利用者 | 影響なし | 設定が要る | skill へ移る |
| 変更の大きさ | 小 | 中 | 大（ほとんど削除） |

## 現時点の方針

**案3 を採用する。** Chat にしかできないことが残っておらず、残す限り保守と秘密の保存が続く。凍結の時点で「これ以上手を入れない」と決めているので、残す理由は既存の利用者への配慮だけになる。その利用者には、より能力の高い skill を案内できる（D6）。

### D1. app から消すもの

インベントリの app・i18n・E2E の Chat の spec の行をすべて消し、`@anthropic-ai/sdk` を依存から外す。Chat のためだけの props は `EditPane` と `AppShell` から外す（残すと knip ではなく読み手が「何に使うのか」で迷う）。編集ペインのタブは Editor と Settings の 2 つになる。Settings には Language・Theme・Display が残る。

### D2. ショートカットと E2E の待ち合わせ

`editView.showChat`（`mod+shift+2`）を消す。`mod+shift+2` は Settings に割り当て直さない。ADR-1411 が Settings を「主要な作業タブではない」として割り当てなかった理由はそのままで、Chat を開くつもりで押した人が別の画面に移ると混乱する。`editView.showEditor`（`mod+shift+1`）は、Settings から Editor に戻る手段として残す。

E2E の待ち合わせは、コマンドパレット（`mod+shift+p`、エディタ内でも発火する `allow`）に置き換える。無視される chord の後に `Shift+P` を押し、パレットが見えるのを待ち、`Escape` で閉じる。キーイベントは順に処理されるので、パレットが開いた時点で前の chord は処理済みになる。`mod+shift+1` は Editor が選ばれている間は何も変えないので、待ち合わせに使えない。

- `at-1411`・`at-1422`・`at-1423`・`at-1458` の spec を書き換える
- 待ち合わせを 1 つの helper（`fixtures/` の `pressBarrier` など）にまとめ、`fixtures/README.md` の説明を書き換える
- `EditTabShortcuts.test.tsx` の「テキスト入力にフォーカスがあっても発火する」テストは、Settings を選んだ状態で `mod+shift+1` を押す形にする。テスト名は変えず、TPL-1419 の引用はそのまま有効にする

### D3. 保存済みの API キーを消す

app の起動時に、`localStorage` と `sessionStorage` の両方から `karasu.ai.anthropic.apiKey` と `karasu.ai.settings.persist` を一度消す。

- 機能を消しても、`localStorage` に保存したキーは利用者が自分で消さない限り残る。使われない秘密を平文で残さない
- 消す処理は数行で、キーが無ければ何もしない。期限を決めて外すと、それより後に久しぶりに開いた人のキーが残るので、期限は設けず残す
- storage へのアクセスはプライベートブラウズや storage を禁じた設定で例外を投げうる。起動のたびに走る処理なので `try` / `catch` で包み、失敗しても起動を止めない
- 単体テストで、2 つのキーが両方の storage から消え、ほかのキーは残ること、storage が例外を投げても起動が続くことを確かめる

### D4. concepts の書き換え

Chat を「`.krs` を作る経路」として挙げている箇所を、エージェントのセッションが karasu CLI を使う経路（`karasu-author` / `reverse-architecture`）に置き換える。

- 入力経路の列挙（2 か所）と合成可能性の例: 「Chat パネルで対話的に生成する」を「エージェントのセッションが karasu CLI で書き、`karasu check` で確かめる」にする
- 非目標の一文「Chat はテキストを生成するのであって、図を編集するのではない」: 「AI はテキストを生成するのであって、図を編集するのではない」にする（原則は変わらない）
- 節「Chat パネルは便利機能ではなく自然な帰結」: 双方向性から導かれる帰結は「DSL と CLI があれば、どのエージェントでも `.krs` を書ける」ことだ、と書き直す。節の後半の未検証の仮説（syntax を知らない開発者が対話だけで書ける）は、検証先を #638 から #2913（`karasu-author` を作者以外が使う AT）に移したと書く

見出しを変えるので、spec-audit の「新規セクション」に当たりうる。新しい TPL は起こさず、既存の TPL-1207（テキストが唯一の source of truth）を節の末尾から back-ref する。この節の原則が破られる形（`.krs` を経ない AI の経路）は TPL-1207 がそのまま見ている。

### D5. spec・ツールの docs・rules

- `tags-annotations.md` / `.ja.md` の「Team contact convention」: `owns` と `link` の書き方は残す。節の導入・Chat タブでの質問例・「AI が label のキーワードを認識する」という記述を外し、「人もエージェントも、label で連絡先の種類を読み分けられる」という慣習の説明にする。この spec は `reverse-architecture` と `karasu-author` の両方に同梱されているので、同じコミットで `pnpm run lint:skill-reference-bundle-sync --write` を実行する
- `i18n.md` のキー命名の例: 残るキー（`settings.displayMode.label` など）に差し替える。例が消えたキーを指したままだと、読んだ人が探して見つからない。TPL-2019 の例も同じく差し替える
- `docs/tools/app.md` / `app.ja.md`: Chat の説明を消し、Settings の説明から API キーを外す
- `docs/roadmap.md`: 「Chat は凍結」を「Chat は撤去（#3978）」にする
- `.claude/rules/testing.md` と `.claude/rules/app-ui.md`: Chat を使った例を、残る component の例に差し替える
- `examples/en/feature-samples/team-ownership.krs` のコメント: Chat への言及を外し、`pnpm gen:examples` で生成物を作り直す

### D6. 移行先の案内と changeset

app の中には Chat の代わりを置かない。案内は docs で行う。

- `docs/tools/app.md` の Chat の説明があった位置に「AI で `.krs` を書くなら `karasu-skills` の skill を使う」と 1 行書き、ガイドへリンクする
- Chat を失うのは hosted app の利用者で、app（`@karasu-tools/app`）は changeset の対象外なので、リリースノートは届かない。届く経路はツールの docs だけになる

app に案内を出す案（D3 の掃除で保存済みのキーを見つけたときに一度だけ banner を出す）も考えられる。キーを保存していた人は Chat を使っていた人なので、届けたい相手にちょうど届く。採らない理由は、Chat を使っていた利用者が少ないと見込むこと、一度しか使わない文言と component を app に残し続けることの 2 つで、kompiro の判断に委ねる（下の問い 3）。

changeset は `karasu`（CLI）と `karasu-vscode` に patch で付ける。利用者に見える機能は変わらないが、bundle から SDK が消えてパッケージが小さくなり、CLI の `THIRD_PARTY_NOTICES.md` から Anthropic SDK の項が消える（同梱物の変化を changeset に書いた前例は #3138）。

### D7. AT

Chat の AT 5 本（0050 / 0051 / 0053 / 0056 / 1580）は削除する。

- AT は「いま確かめられること」の記録で、存在しない機能の AT は実行できない。残すと `at:check-coverage` と読者の両方に誤った手がかりを与える
- 履歴は git と、AT を指す ADR の本文（書き換えない）に残る
- ADR-1580 の `assumptions` にある `file: docs/acceptance/1580-...` は同じ PR で frontmatter から外す（D9）

Chat を一部に含む AT は、Chat の部分だけ直す。受け入れ条件を変える差分なので、kompiro が読む:

- AT-1462: Chat に切り替えるケースを消し、「`mod+shift+2` を押しても編集ペインのタブが変わらない」「コマンドパレットに `Show Chat` が無い」ケースを足す。どちらも `at-1462` の spec で自動化する
- AT-3113: AT-G（chat の drill レベル）を消し、対象ファイルから `useChatSession/prompt.ts` を外す。drill の解決そのものは AT-A〜F が core とパンくずで見ている
- AT-0060: `ChatPane.test.tsx` を柵に挙げる箇所を消す。marked の描画とサニタイズは `NodeDetailPanel` のテストが見ているので、その引用を残す

撤去そのものの確認は、新しい AT を作らず、AT-1462 とその spec に足す（spec と AT の対応が崩れないので `at:check-coverage` が通る）:

- 編集ペインのタブが Editor と Settings の 2 つだけ
- Settings に API キーの入力欄が無い
- `mod+shift+2` で何も起きない（D2 の待ち合わせを使う）

D3 の storage の掃除は単体テストで見る。

### D8. TPL

TPL は観点として残し、Chat を指す行だけ直す。

- TPL-948 / TPL-1053: `ChatPane.test.tsx` を柵に挙げている行を、同じ観点を守る残りのテスト（Monaco エディタや Settings の入力のテスト）に差し替える。該当するテストが無ければ、履歴として `absent-path-next-line` を付けて残し、柵が無くなったことを書く
- TPL-2374 / TPL-2379: 「現在の適用先」を「無し（Chat は #3978 で撤去）」に書き換え、旧パスに `absent-path-next-line` を付ける。観点そのものは、外部 API を長時間呼ぶ新しい経路ができたときに使う
- TPL-976: `discovered_from` の `root_cause_file: packages/e2e/fixtures/anthropic.ts` は、消えたファイルを指すと `tpl:validate` が落とすので外す（残り 2 件の `root_cause_file` で由来は辿れる。由来の Issue 番号は本文に残す）。本文の「既存 fixture をテンプレートにする」という勧めは残っている fixture に差し替え、旧パスに `absent-path-next-line` を付ける
- TPL-3113: 本文の chat の読み手の説明を外す。読み手は core とパンくずになる
- `known_consumers`: `chat-panel`（6 本）、`anthropic-fixture`（TPL-976）、`chat-drill-level`（TPL-3113）を外す

### D9. ADR

実装 PR では、消したファイルを指す `assumptions` を frontmatter から外す:

- ADR-1580: `useChatSession/prompt.ts` の 2 行と AT-1580 の行
- ADR-3113: `prompt.ts :: resolveContainerChain` の行。`resolveContainerChain` の残りの呼び出し元（core の `view-extract.ts` と `entity-relations.ts`、app の `useBreadcrumbs.ts`）は ADR-3113 の別の行がすでに見ている
- ADR-2671: `@anthropic-ai/sdk` の版の行（Dependabot のトリアージの記録で、決定は SDK の版そのものではない）

実装が終わったら ADR-3978 に昇格し、次を記録する:

- `supersedes`: ADR-362 / 363 / 419 / 420 / 639 / 864 / 1580
- ADR-34 の frontmatter の `depends_on: [ADR-639]` を `related_to` に移す。ADR-34 は accepted のまま残り、superseded の ADR に `depends_on` すると `adr:validate` が落ちる。ADR-34 の決定の本体（UI と診断の i18n）は Chat に依らない
- `related_to`: ADR-9017 / 1411 / 34。ADR-1990 が ADR-9017 を superseded にしなかった前例（ADR-1809 を引く）に倣う。デプロイ基盤・ショートカット基盤・i18n 基盤は生きており、効力を失うのは Chat の部分だけなので、どの部分かを ADR-3978 の本文に書く
- `related_to`: ADR-2901（凍結の決定。これを撤去に進めた）

### D10. 後片付け

- #3926 は実装 PR のマージで不要になる。実装 PR の本文に書き、マージ後に not planned で閉じる
- `scripts/review/tier.ts` の High の glob から `ChatPane` を外し、`tier.test.ts` の該当ケースを残りのファイル（`NodeDetailPanel.tsx`）に差し替える
- `scripts/ci/playwright-flaky-summary.ts` と `packages/e2e/playwright.config.ts` は、at-0050 に触れるコメントだけ直す。OPFS の失敗を照合する正規表現は全 test に当たるので残す
- `scripts/lint/app-shortcut-docs-sync.ts` の `DOC_EXEMPT` から `mod+shift+2` を外す
- 他の Design Doc（`injective-node-path-keys.md`・`private-repo-permalink.md`）の Chat のファイルを指す code span を、ファイル名だけにするか、消えたことを書く

### 実装 PR の分け方

Issue は分けず、1 本の実装 PR にする。

- 大半は削除で、分けても読む量は減らない
- 分けると途中の状態で検査が落ちる。コードを消す PR は、それを指す AT・TPL・Design Doc・ADR の frontmatter を同時に直さないと、「制約・前提」に挙げた検査が落ちる。docs を先に出すと、まだある機能の説明を消すことになる

実装 PR は `docs/concepts*.md`・`docs/spec/**`・`.claude/rules/**`・`scripts/review/**` に触れるので High になる。

## TPL の確認

`pnpm tpl:changed` の対象になる TPL は D8 で扱う。concepts と ADR を走査して、この設計が破りうる原則を探した:

- TPL-1207（テキストが唯一の source of truth）: 撤去後も、AI の経路は `.krs` を経る。D4 で節から back-ref する
- TPL-1225（三面の交点は 1 つの成果物から組み立てる）: 「AI 機能（translate / chat）の context は同じ `.krs` から組み立てる」と書いている。translate は残るので観点は生きている。chat の語を外すだけ
- TPL-1419（ショートカットとテキスト入力のフォーカス）: `allow` のテストを D2 で `mod+shift+1` に移すので、引用は有効なまま
- 撤去で新しく生まれる原則は D3（使われない秘密を残さない）だけで、ほかに秘密を保存する機能は app に無いため、横に広がらない。proactive TPL は起こさない

## 受け入れテスト

D7 のとおり、新しい AT は作らず AT-1462 に足す。手動で確かめる項目は無い。自動テストで確かめる項目:

- 編集ペインのタブが Editor と Settings の 2 つだけ（E2E、AT-1462）
- Settings に API キーの入力欄が無い（E2E、AT-1462）
- `mod+shift+2` を押しても編集ペインのタブが変わらず、パレットに `Show Chat` が無い（E2E、AT-1462）
- 起動時に 2 つのキーが `localStorage` と `sessionStorage` から消え、ほかのキーは残り、storage が例外を投げても起動が続く（単体）
- `@anthropic-ai/sdk` が lockfile から消え、`knip` が未使用のファイルや export を出さない（CI）
- 「制約・前提」に挙げた検査がすべて通る（CI）

## kompiro に決めてほしいこと

1. **方針**: 案3（撤去）でよいか
2. **D3**: 保存済みの API キーを起動時に消すか。消す処理に期限を設けない方針でよいか
3. **D6**: 移行先の案内を docs だけにするか、保存済みのキーを見つけたときに一度だけ banner を出すか
4. **D7**: Chat の AT 5 本を削除するか（残して「撤去済み」と書く案もある）
