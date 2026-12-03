# app の Chat パネルを撤去する

- **日付**: 2026-12-03
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3978](https://github.com/kompiro/karasu/issues/3978)
  - 凍結の決定: [#2901](https://github.com/kompiro/karasu/issues/2901) / [ADR-2901](../adr/2901-karasu-authoring-skill.md)
  - 不要になる Issue: [#3926](https://github.com/kompiro/karasu/issues/3926)（Chat のモデル ID 更新）
  - 覆す ADR: [ADR-362](../adr/362-chat-ui-panel.md) / [ADR-363](../adr/363-chat-ui-design-review.md) / [ADR-419](../adr/419-chat-ui-phase2-byok-ai-integration.md) / [ADR-420](../adr/420-chat-ui-phase3-structured-interview.md) / [ADR-639](../adr/639-chat-prompt-i18n.md) / [ADR-864](../adr/864-chat-anthropic-mock-fixture.md) / [ADR-1580](../adr/1580-org-graph-in-chat-prompt.md)
  - 一部だけ効力を失う ADR: [ADR-9017](../adr/9017-cloudflare-deployment-and-byok-ai.md)（BYOK の部分）/ [ADR-1411](../adr/1411-app-keyboard-shortcuts.md)（`mod+shift+2`）/ [ADR-34](../adr/34-i18n-rollout.md)（Chat の i18n）
  - 撤去の前例: [ADR-2578](../adr/2578-nest-retires-server-side-reverse.md)（nest の server-side reverse の撤去）
  - 関連 TPL: [TPL-948](../test-perspectives/TPL-948-event-handler-ui-restructure.md) / [TPL-1053](../test-perspectives/TPL-1053-continuous-input-dom-interference.md) / [TPL-2374](../test-perspectives/TPL-2374-long-call-bounded-by-silence-not-duration.md) / [TPL-2379](../test-perspectives/TPL-2379-expensive-failure-records-its-cause.md) / [TPL-976](../test-perspectives/TPL-976-e2e-fixture-controlled-state.md) / [TPL-1207](../test-perspectives/TPL-1207-text-as-single-source-of-truth.md)
  - コード: `packages/app/src/components/ChatPane.tsx`、`packages/app/src/hooks/useChatSession.ts`

## 背景・課題

2026-09-26 に、AI で `.krs` を書く主な経路を「利用者のエージェントのセッション + karasu CLI の skill」とし、app の Chat パネルは凍結した（今のまま残し、これ以上手を入れない。ADR-2901）。理由は能力の差で、エージェントのセッションはコードベースを読め、`karasu check` で自分の出力を確かめられるが、Chat はどちらもできない。

その後、2 つの skill が `karasu-skills` から配布されている:

- `reverse-architecture`: 知らないリポジトリを `.krs` に起こす（読む側）
- `karasu-author`: 自分のシステムを対話で `.krs` に残す（残す側。#638 が Chat に期待していた役割）

Chat が担っていた役割はどちらかの skill が持つようになり、Chat にしかできないことは残っていない。一方で、凍結しても次の保守は残る:

- モデル ID `claude-sonnet-4-6` を固定で送っており、そのモデルが退役すると Chat は全員で動かなくなる。事前に知らせる仕組みもない（#3926）
- `packages/app` の `@anthropic-ai/sdk` に Dependabot の更新が来続ける
- E2E に Anthropic API の mock fixture と AT-0050 の spec があり、CI の時間を使う
- 利用者のブラウザに Anthropic の API キーを保存させている。開発を止めた機能のために秘密を預かり続けることになる

## 現状（インベントリ）

`grep -rn -i chat` を `packages/`・`docs/`・`scripts/`・`examples/` に当てて集めた。

| 面 | 対象 |
| --- | --- |
| app のコンポーネント | `ChatPane.tsx`、`ApiKeySetup.tsx`、`EditTabBar.tsx` の `chat` タブ、`EditPane.tsx` / `EditArea.tsx` の受け渡し、`SettingsPane.tsx` の API キー欄 |
| app の hook・util | `useChatSession.ts` と `useChatSession/`（`prompt.ts` / `apiMessages.ts` / `errors.ts` / `types.ts`）、`utils/api-key-storage.ts`、`useBreadcrumbs.ts` の Chat 向けの説明文 |
| app のショートカット | `EditTabShortcuts.tsx` の `editView.showChat`（`mod+shift+2`） |
| 依存 | `packages/app/package.json` の `@anthropic-ai/sdk` |
| 同梱先 | `karasu serve` の app（`ServeModeApp.tsx` が `AppShell` を使うので Chat も入っている）。CLI パッケージ `karasu` の利用者に見える変更になる |
| i18n | `en.ts` / `ja.ts` / `types.ts` の `chat.*` と `settings.apiKey.*`（約 20 キー） |
| E2E | `fixtures/chat.ts`、`fixtures/anthropic.ts`、`at-0050-chat-ui-phase2-byok.spec.ts`、`anthropic-fixture.smoke.spec.ts`、Chat タブに切り替える shortcut の spec（`at-1462` など） |
| review / CI の script | `scripts/review/tier.ts` の High 判定の glob に `ChatPane`、`scripts/ci/playwright-flaky-summary.ts` の at-0050 の照合 |
| concepts | `docs/concepts.md` / `concepts.ja.md` の 5 か所（入力経路の列挙 2 か所、合成可能性の例、非目標「Chat はテキストを生成する」、節「Chat パネルは便利機能ではなく自然な帰結」） |
| spec | `docs/spec/tags-annotations.md` の「Team contact convention」（Chat タブでの質問例と「AI が link の label のキーワードを読む」という記述。キーワードを読むのは Chat の prompt だけ）、`docs/spec/i18n.md` のキー命名の例（`chat.send.button` など） |
| ツールの docs | `docs/tools/app.md` / `app.ja.md` の Chat と Settings の説明 |
| AT | `0050-chat-ui-phase2-byok-ai.md`、`0051-chat-ui-phase3-interview.md`、`0056-chat-ui-design-review.md`、`1580-chat-org-query-imported-file.md` |
| TPL | TPL-948 と TPL-1053 が `ChatPane.test.tsx` を柵に挙げる。TPL-2374 と TPL-2379 は「現在の適用先」が Chat だけ。TPL-976 の `root_cause_file` が `fixtures/anthropic.ts`。TPL-1223 / 1227 / 2166 / 1207 などの scope に `chat-panel` |
| ADR の `assumptions` | ADR-1580（`useChatSession/prompt.ts` と AT-1580）、ADR-3113（`prompt.ts :: resolveContainerChain`）、ADR-2671（`@anthropic-ai/sdk` の版） |
| examples | `examples/en/feature-samples/team-ownership.krs` と生成物 `examples.generated.ts` のコメント「the AI chat ("who owns Billing?")」 |

コードだけで約 2,800 行（Chat の component / hook / fixture / spec）。

## 制約・前提

- `.krs` の構文と描画には触れない。Chat は `.krs` を作る経路の 1 つで、モデルの意味を持っていない
- `ownerIndex` と organization の解決は core にあり、Chat のためだけのものではない。残す
- ADR の本文は書き換えない（`.claude/rules/adr.md`）。現在の参照は frontmatter が持つ
- `adr check-assumptions` は superseded の ADR も検査する。消すファイルを `assumptions` に持つ ADR は、ファイルを消す PR で frontmatter から外す
- docs から消したファイルを指す箇所は、AT と Design Doc では `scripts/lint/record-source-paths.ts`、TPL では `pnpm tpl:validate` が見つける。履歴として残す行は前例（TPL-2374 の `absent-path-next-line`）に倣って注記する
- out of scope: `translate` コマンド（AI を使わない決定的な変換で、Chat とは別物）、nest、VS Code 拡張（webview は viewer で、Chat を含まない）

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

**デメリット**

- Chat を使っていた利用者は使えなくなる。代わりは skill（エージェントのセッションが必要）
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

インベントリの app・i18n・E2E の行をすべて消し、`@anthropic-ai/sdk` を依存から外す。編集ペインのタブは Editor と Settings の 2 つになる。Settings には Language・Theme・Display が残る。

### D2. ショートカット

`editView.showChat`（`mod+shift+2`）を消す。`mod+shift+2` は Settings に割り当て直さない。ADR-1411 が Settings を「主要な作業タブではない」として割り当てなかった理由はそのままで、Chat を開くつもりで押した人が別の画面に移ると混乱する。`editView.showEditor`（`mod+shift+1`）は、Settings から Editor に戻る手段として残す。

### D3. 保存済みの API キーを消す

app の起動時に、`localStorage` と `sessionStorage` の両方から `karasu.ai.anthropic.apiKey` と `karasu.ai.settings.persist` を一度消す。

- 機能を消しても、`localStorage` に保存したキーは利用者が自分で消さない限り残る。使われない秘密を平文で残さない
- 消す処理は数行で、キーが無ければ何もしない。期限を決めて外すと、それより後に久しぶりに開いた人のキーが残るので、期限は設けず残す
- 単体テストで、2 つのキーが両方の storage から消え、ほかのキーは残ることを確かめる

### D4. concepts の書き換え

Chat を「`.krs` を作る経路」として挙げている箇所を、エージェントのセッションが karasu CLI を使う経路（`karasu-author` / `reverse-architecture`）に置き換える。

- 入力経路の列挙（2 か所）と合成可能性の例: 「Chat パネルで対話的に生成する」を「エージェントのセッションが karasu CLI で書き、`karasu check` で確かめる」にする
- 非目標の一文「Chat はテキストを生成するのであって、図を編集するのではない」: 「AI はテキストを生成するのであって、図を編集するのではない」にする（原則は変わらない）
- 節「Chat パネルは便利機能ではなく自然な帰結」: 双方向性から導かれる帰結は「DSL と CLI があれば、どのエージェントでも `.krs` を書ける」ことだ、と書き直す。節の後半の未検証の仮説（syntax を知らない開発者が対話だけで書ける）は、検証先を #638 から #2913（`karasu-author` を作者以外が使う AT）に移したと書く

見出しを変えるので、spec-audit の「新規セクション」に当たりうる。新しい TPL は起こさず、既存の TPL-1207（テキストが唯一の source of truth）を節の末尾から back-ref する。この節の原則が破られる形（`.krs` を経ない AI の経路）は TPL-1207 がそのまま見ている。

### D5. spec とツールの docs

- `tags-annotations.md` の「Team contact convention」: `owns` と `link` の書き方は残す。Chat タブでの質問例と「AI が label のキーワードを認識する」という記述を外し、「人もエージェントも、label で連絡先の種類を読み分けられる」という慣習の説明にする。このファイルは `reverse-architecture` に同梱されているので、同じコミットで `pnpm run lint:skill-reference-bundle-sync --write` を実行する
- `i18n.md` のキー命名の例: 存在するキー（`settings.*` や `preview.*`）に差し替える。例が消えたキーを指したままだと、読んだ人が探して見つからない
- `docs/tools/app.md` / `app.ja.md`: Chat の説明を消し、Settings の説明から API キーを外す
- `examples/en/feature-samples/team-ownership.krs` のコメント: Chat への言及を外し、`pnpm gen:examples` で生成物を作り直す

### D6. 移行先の案内

app の中には Chat の代わりを置かない。案内は docs で行う。

- `docs/tools/app.md` の Chat の説明があった位置に「AI で `.krs` を書くなら `karasu-skills` の skill を使う」と 1 行書き、ガイドへリンクする
- changeset（CLI パッケージ `karasu`）に、`karasu serve` の app から Chat を外したことと移行先を書く。リリースノートで利用者に届く

app に案内を出す案（空の状態や Settings にリンクを置く）は採らない。Chat を一度も見ていない新しい利用者には不要な文言で、既存の利用者には changeset とツールの docs で届く。

### D7. AT

4 本の AT（0050 / 0051 / 0056 / 1580）は削除する。

- AT は「いま確かめられること」の記録で、存在しない機能の AT は実行できない。残すと `at:check-coverage` と読者の両方に誤った手がかりを与える
- 履歴は git と、AT を指す ADR の本文（書き換えない）に残る
- ADR-1580 の `assumptions` にある `file: docs/acceptance/1580-...` は同じ PR で frontmatter から外す（D9）

撤去そのものの確認は、手動の AT を新しく作らず自動テストで行う:

- E2E: 編集ペインに Chat タブが無いこと、Settings に API キー欄が無いこと、`mod+shift+2` で何も起きないこと
- 単体: D3 の storage の掃除

### D8. TPL

TPL は観点として残し、Chat を指す行だけ直す。

- TPL-948 / TPL-1053: `ChatPane.test.tsx` を柵に挙げている行を、同じ観点を守る残りのテスト（Monaco エディタや Settings の入力のテスト）に差し替える。該当するテストが無ければ、履歴として `absent-path-next-line` を付けて残し、柵が無くなったことを書く
- TPL-2374 / TPL-2379: 「現在の適用先」を「無し（Chat は #3978 で撤去）」に書き換え、旧パスに `absent-path-next-line` を付ける。観点そのものは、外部 API を長時間呼ぶ新しい経路ができたときに使う
- TPL-976: `root_cause_file` は bug の由来の記録なので値は変えず、本文の「既存 fixture をテンプレートにする」という勧めを、残っている fixture に差し替える
- scope の `chat-panel`: 該当する TPL から外す

### D9. ADR

実装 PR では、消したファイルを指す `assumptions` を frontmatter から外す（ADR-1580 / ADR-3113 / ADR-2671）。ADR-3113 の決定（同じ id の top-level への drill）は Chat に依らないので、`resolveContainerChain` を使う残りの呼び出し元が core にあればそちらを指すように書き換え、無ければ行を外す。

実装が終わったら ADR-3978 に昇格し、次を記録する:

- `supersedes`: ADR-362 / 363 / 419 / 420 / 639 / 864 / 1580
- `related_to`: ADR-9017 / 1411 / 34。ADR-2578 が ADR-9017 を superseded にしなかった前例に倣う。デプロイ基盤・ショートカット基盤・i18n 基盤は生きており、効力を失うのは Chat の部分だけなので、どの部分かを ADR-3978 の本文に書く
- `related_to`: ADR-2901（凍結の決定。これを撤去に進めた）

### D10. 後片付け

- #3926 は実装 PR のマージで不要になる。実装 PR の本文に書き、マージ後に not planned で閉じる
- `scripts/review/tier.ts` の High の glob から `ChatPane` を外し、`tier.test.ts` の該当ケースを残りのファイルに差し替える
- `scripts/ci/playwright-flaky-summary.ts` の at-0050 の照合を外す

### 実装 PR の分け方

Issue は分けず、1 本の実装 PR にする。

- 大半は削除で、分けても読む量は減らない
- 分けると途中の状態で検査が落ちる。コードを消す PR は、それを指す TPL・ADR の `assumptions`・docs を同時に直さないと `tpl:validate`・`record-source-paths`・`adr check-assumptions` が落ちる。docs を先に出すと、まだある機能の説明を消すことになる

## TPL の確認

`pnpm tpl:changed` の対象になる TPL は D8 で扱う。concepts と ADR を走査して、この設計が破りうる原則を探した:

- TPL-1207（テキストが唯一の source of truth）: 撤去後も、AI の経路は `.krs` を経る。D4 で節から back-ref する
- TPL-1225（三面の交点は 1 つの成果物から組み立てる）: 「AI 機能（translate / chat）の context は同じ `.krs` から組み立てる」と書いている。translate は残るので観点は生きている。chat の語を外すだけ
- 撤去で新しく生まれる原則は D3（使われない秘密を残さない）だけで、ほかに秘密を保存する機能は app に無いため、横に広がらない。proactive TPL は起こさない

## 受け入れテスト

D7 のとおり、手動の AT は作らない。自動テストで確かめる項目:

- 編集ペインのタブが Editor と Settings の 2 つだけ（E2E）
- Settings に API キーの入力欄が無い（E2E）
- `mod+shift+2` を押しても編集ペインのタブが変わらない（E2E）
- 起動時に 2 つのキーが `localStorage` と `sessionStorage` から消え、ほかのキーは残る（単体）
- `@anthropic-ai/sdk` が lockfile から消え、`knip` が未使用の export を出さない（CI）

## kompiro に決めてほしいこと

1. **方針**: 案3（撤去）でよいか
2. **D3**: 保存済みの API キーを起動時に消すか。消す処理に期限を設けない方針でよいか
3. **D6**: 移行先の案内を docs と changeset だけにし、app の中には出さない方針でよいか
4. **D7**: Chat の AT 4 本を削除するか（残して「撤去済み」と書く案もある）
