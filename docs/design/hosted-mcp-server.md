# Web 版 MCP サーバーを専用の Worker で動かす

- **日付**: 2026-12-25
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4331](https://github.com/kompiro/karasu/issues/4331)
  - spike: [#4285](https://github.com/kompiro/karasu/issues/4285)
  - 関連 ADR: [ADR-3000](../adr/3000-nest-deploys-on-main.md)（nest を main への push で deploy する）、[ADR-2578](../adr/2578-nest-retires-server-side-reverse.md)（nest を Pages と別の deploy にする）、[ADR-1890](../adr/1890-ci-runner-ubicloud.md)（secret を持つ deploy job は GitHub-hosted runner で動かす）
  - 関連 TPL: [TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md)（skill が散文で参照する名前を登録と同期させる）、[TPL-2291](../test-perspectives/TPL-2291-mocked-transport-does-not-verify-the-remote-contract.md)（通信相手をモックしたテストは相手が受理するかを示さない）、[TPL-2993](../test-perspectives/TPL-2993-third-party-content-runs-outside-session-origin.md)（第三者の内容を描く script をセッションの origin で走らせない）
  - コード: `packages/app/src/hooks/useHistoryNavigation.ts`、`packages/app/src/viewer/mount-viewer.tsx`、`.github/workflows/nest-deploy.yml`

## 背景・課題

#4285 の spike で、Claude の Web 版から karasu の MCP サーバーを使えることを確かめた。利用者のエージェントが GitHub のリポジトリを読んで `.krs` を書き、サーバーの `check` で検証し、`show` で会話の中に図を出す。図は usecase まで掘り下げられる。

spike のサーバーは Pages の preview で動いていて、Issue を閉じてブランチを消すと無くなる。kompiro が自分で使い続けるために、固定の置き場所を作る。

対象の利用者は kompiro 本人である。ほかの人に開くかは決まっておらず、この設計の範囲に入れない。

## 現状（インベントリ）

spike のブランチで動いているものと、測った値:

| 観点             | 現状                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| ツール           | `guide`（手順書を返す）、`check`、`show`、`fmt`、`coverage`、`subtree`、`translate`                                    |
| 状態             | 持たない。呼び出しごとにモデル全体を受け取る。長いモデルは、概要（`krs`）とドメインごとの断片（`parts`）に分けて渡せる |
| 図               | `packages/app` のビューアーを 1 つの HTML にまとめたもの。約 1.7 MB、gzip で約 490 KB                                  |
| サーバーのコード | 図を除いて約 1.5 MB、gzip で約 400 KB                                                                                  |
| CPU 時間         | 約 10 万字のモデルで `check` と `show` が 1〜2 秒、`coverage` が 0.2〜0.3 秒（手元の Node で測定）                     |

spike で分かった、作り直すときに守ること:

- **掘り下げの位置をブラウザの履歴に入れない。** Claude は図を iframe に入れる。履歴に入れると、「戻る」で iframe が空のページに戻って図が消えるか、`about:srcdoc` の制限で最初から図が出ない。
- **図を変えたら `ui://` の URI も変える。** claude.ai では、URI を変えてコネクタを登録し直すまで、直したはずの動きが変わらなかった。古い図の使い回しが原因と見ている。

## 制約・前提

- `.krs` と、`translate` に渡されたファイルを、保存もログ出力もしない。
- 利用者を制限しない（kompiro、2026-12-25）。サインインも秘密の値も無い。
- 使われすぎと攻撃への備えは作り込まない。karasu の公開版の利用は少なく、急に大量に使われるとは考えにくい（kompiro、2026-12-25）。守るデータも無い。暴走は CPU の上限で止め、困ったら Worker を止める。
- 利用規約、使い方ページ、告知は作らない。
- 有料の Workers プランを使う。無料プランの CPU 時間は 1 回 10 ms で、足りない。nest がすでに有料プランを前提にしている。
- app の動作は変えない。履歴の置き場所を選べるようにするが、既定はブラウザの履歴のままにする。

## 検討した選択肢

### 案1: 専用の Worker

新しいパッケージ `@karasu-tools/mcp` を `packages/` に足し、専用の workflow で deploy する。

**メリット**

- 壊れても、戻しても、app と nest に影響しない
- URL がブランチに依存しない

**デメリット**

- deploy の workflow と Cloudflare のトークンが 1 つずつ増える

### 案2: 今の preview のまま使う

**メリット**

- 作業が無い

**デメリット**

- spike のブランチと一緒に消える。`main` の変更も、取り込むまで届かない

### 案3: Pages の Function として app と一緒に出す

**メリット**

- 新しい workflow もトークンも要らない

**デメリット**

- app の deploy と一緒にしか戻せない。サーバーの依存（MCP の SDK）の不具合が、app の deploy を止めうる

### 案4: nest に相乗りする

**メリット**

- 既存の Worker と workflow を使える

**デメリット**

- nest はセッションと投稿を持つ。どちらも要らない入口を、同じ origin に足すことになる

## 現時点の方針

**案1 を採用する。** kompiro が選んだ（2026-12-25）。使い続けるには固定の置き場所が要る。app と別々に戻せて、app の deploy を止めないことも、分ける理由になる。nest と違ってセッションもデータも持たないので、ADR-2578 がデータを守るために分けた理由は当てはまらない。

| 項目             | 決めること                                                                                                                                    | 理由                                                                                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL              | `https://karasu-mcp.kompiro.dev/mcp`。`wrangler.toml` の `routes` に独自ドメインとして書き、`workers_dev` は切る                              | kompiro が選んだ（2026-12-25）。nest の `karasu-nest.kompiro.dev` と揃い、アカウント名に依存しない。DNS と証明書は deploy が用意する                                                                                                                                                                        |
| deploy           | `main` への push。`paths:` は `@karasu-tools/mcp` と workspace 依存                                                                           | ADR-3000 と同じ。依存との一致もテストで検査する                                                                                                                                                                                                                                                             |
| トークン         | 専用の `CLOUDFLARE_MCP_API_TOKEN`                                                                                                             | nest のトークンは nest の deploy 以外で使わないとテストが定めている。必要な権限は、アカウントの Workers Scripts: Edit と、`kompiro.dev` ゾーンの Workers Routes: Edit（独自ドメインに要る。ADR-3020）。アカウントの権限は nest にも効くので、隔離の効果は無い。得られるのは、片方だけを失効できることである |
| ログ             | Workers Logs は有効。各ツールの処理を包み、例外が出たらツール名とエラーの種類だけを書いて、呼び出し側には決まった文を返す                     | 失敗の有無は後から見たい。MCP の SDK はツールの例外を受け止めて文面を呼び出し側へ返すので、Worker の入口で捕まえても何も残らない。例外の文面にはモデルの一部が入りうる                                                                                                                                      |
| CPU の上限       | 10 秒                                                                                                                                         | 測った最大値（約 2 秒）の 5 倍。暴走はここで止まる                                                                                                                                                                                                                                                          |
| 入力の上限       | spike のまま（本文は SDK の既定の 4 MiB、モデルは約 105 万字）                                                                                | ふつうのモデルには十分に大きい                                                                                                                                                                                                                                                                              |
| 図の置き場所     | HTML を Worker の bundle に入れる                                                                                                             | 静的ファイルとして別に置くと、Worker と図の版がずれうる。合わせて gzip 約 900 KB で、大きさの上限に収まる。起動時間の上限（1 秒）に収まるかは、2 本目の PR で確かめる                                                                                                                                       |
| パッケージの依存 | `@karasu-tools/mcp` → `packages/app` → `packages/core` の一方向（`packages/i18n` には mcp と app の両方が依存する）。`workspace:*` で宣言する | 逆向きも足すと循環する。宣言しないと、図だけを変えたときに deploy が走らない。サーバーと図の両方が使う断片の組み立ては core に置く                                                                                                                                                                          |
| 図の URI         | 図の内容のハッシュを入れる（`ui://karasu/diagram-<hash>.html`）                                                                               | 手で番号を上げる方式は、上げ忘れても何も落ちない                                                                                                                                                                                                                                                            |

古いハッシュの URI を求められたら、今の図を返す。過去の会話を開いても図が出るようにするためである。

`translate` は残す。spike では公開リポジトリのファイルに限って使い、手順書とツールの説明にもそう書いてある。本人が使う範囲では、この文面のままにする。

### 実装の指針

PR を 2 本に分ける。1 本目は 2 本目に依存せず、1 本目だけでも app の動作は変わらない。

1. **図（`packages/core`・`packages/app`）**
   - 断片の組み立てを core に置く。spike の処理をそのまま移す
   - 履歴の置き場所を `NavigationHistory` として切り出し、`useHistoryNavigation` は context から受け取る。既定はブラウザの履歴
   - iframe の中で使うメモリ上の履歴と、マウスの戻る・進むボタンと対応するキー操作の受け口を足す
   - ビューアーを 1 つの HTML にまとめるビルド（`vite.mcp.config.ts`）を足す。CI のビルドの手順と、Playwright のサーバーの起動前にも入れ、`knip.json` に入口を足す
   - テスト: 組み立て、メモリ上の履歴、既存の `useHistoryNavigation` のテストが変更なしで通ること、`srcdoc` の iframe に入れた図を掘り下げて「戻る」を押す Playwright のテスト
2. **サーバー（`@karasu-tools/mcp`）**
   - spike のツールと手順書を移し、Worker の入口と `wrangler.toml` を足す。サーバー本体は HTML とハッシュを引数で受け取り、ビルドの生成物を import するのは Worker の入口だけにする。HTML もハッシュもテキストのファイルとして import し、型は `.d.ts` で宣言して、knip には未解決の import として除外を書く。生成物の無い checkout でも、型検査・テスト・knip が通るようにする
   - `mcp-deploy.yml` を足す。順番は core のビルド、図のビルド（ハッシュもここで書き出す）、`wrangler deploy` で、dry run でも同じ順に通す
   - 既存の検査に載せる: `nest-deploy-trigger.test.ts` と `nest-deploy-token.test.ts` を両方の workflow に当てる。`gh actions-lock` で lock を更新し、`typecheck`・`test:coverage` の script、root の `check:cycles`、`vitest.config.ts`、`knip.json` に `@karasu-tools/mcp` を足す
   - `scripts/review/tier.ts` のセキュリティの境界には足さない。セッションもデータも持たず、`.krs` の解析は core に任せるだけなので、ふつうのコードと同じ Medium で読む
   - テスト: 本物の MCP クライアントからの呼び出し、手順書が触れるツール名と登録の一致（TPL-2084）、例外を投げるツールがログを 1 行残し、そこにも応答にもモデルの内容が入らないこと、知らないハッシュの URI に今の図を返すこと
3. **kompiro の操作**: Cloudflare でトークンを作って repository secret に入れ、deploy の後に新しい URL を Claude に登録する。Claude が受け付けるかは、自動テストでは分からない（TPL-2291）
4. **受け入れテスト**: `docs/acceptance/` に 1 件足す。項目は、図の掘り下げと「戻る」（上の Playwright のテストで確かめる）と、ツールの呼び出しから図の取得まで（MCP クライアントのテストで確かめる）
5. **ADR 昇格**: `docs/adr/4331-hosted-mcp-server.md` にし、本 Design Doc を同じ PR で消す。#4285 には結論を書いて閉じ、spike のブランチを消す

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし
- ドキュメント更新: `docs/README.md` のパッケージ一覧と、`@karasu-tools/mcp` の README（deploy とトークンの手順）
- kompiro: Claude のコネクタを新しい URL で登録し直す

## 未解決の問い / 決めないこと

- **ほかの人に開くか。** 開くときは、利用規約と、`translate` に渡されるファイルの扱いを先に決める。呼び出し回数の制限は、実際に使われ方が増えてから考える
- **サーバーにモデルを一時的に預かるか。** Claude が長いモデルを送りきれないと分かったときに検討する
- **手順書の深さ。** facet、boundary、deploy、team は扱わない。使いながら足す
