---
id: ADR-4331
title: Web 版 MCP サーバーを専用の Worker で動かし、アクセスを制限せず、受け取ったモデルを保存もログ出力もしない
status: accepted
date: 2026-12-27
topic: build
authors: [kompiro]
related_to: [ADR-1890, ADR-2578, ADR-3000, ADR-3020]
scope:
  packages: [mcp, app, core]
  concerns: [ci, deployment, security]
assumptions:
  - "grep: packages/mcp/wrangler.toml :: pattern = \"karasu-mcp\\.kompiro\\.dev\""
  - "grep: packages/mcp/wrangler.toml :: workers_dev = false"
  - "grep: .github/workflows/mcp-deploy.yml :: CLOUDFLARE_MCP_API_TOKEN"
  - "symbol: packages/mcp/src/server.ts :: createKarasuMcp"
  - "symbol: packages/core/src/patch/assemble-krs.ts :: assembleKrs"
  - "symbol: packages/app/src/hooks/navigation-history.ts :: NavigationHistory"
---

# ADR-4331: Web 版 MCP サーバーを専用の Worker で動かし、アクセスを制限せず、受け取ったモデルを保存もログ出力もしない

- **日付**: 2026-12-27
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4331](https://github.com/kompiro/karasu/issues/4331)、spike [#4285](https://github.com/kompiro/karasu/issues/4285)
  - 実装 PR: [#4375](https://github.com/kompiro/karasu/pull/4375)（図）、[#4388](https://github.com/kompiro/karasu/pull/4388)（サーバーと deploy。[kompiro の判断](https://github.com/kompiro/karasu/pull/4388#issuecomment-8120937035)）
  - [ADR-2578](2578-nest-retires-server-side-reverse.md)（nest を Pages と別の deploy にする）、[ADR-3000](3000-nest-deploys-on-main.md)（main への push で deploy する）、[ADR-3020](3020-nest-custom-domain-karasu-nest-kompiro-dev.md)（独自ドメインだけで公開する）、[ADR-1890](1890-ci-runner-ubicloud.md)（secret を持つ deploy job は GitHub-hosted runner で動かす）
  - 関連 TPL: [TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md)、[TPL-2291](../test-perspectives/TPL-2291-mocked-transport-does-not-verify-the-remote-contract.md)、[TPL-2993](../test-perspectives/TPL-2993-third-party-content-runs-outside-session-origin.md)
  - AT: [4331-hosted-mcp-server.md](../acceptance/4331-hosted-mcp-server.md)

## 背景

#4285 の spike で、Claude の Web 版から karasu の MCP サーバーを使えることを確かめた。利用者のエージェントが GitHub のリポジトリを読んで `.krs` を書き、サーバーの `check` で検証し、`show` で会話の中に図を出す。図は usecase まで掘り下げられる。

spike のサーバーは Pages の preview で動いていて、ブランチを消すと無くなる。kompiro が自分で使い続けるために、固定の置き場所が要った。対象の利用者は kompiro 本人で、ほかの人に開くかは決めていない。

spike で、図の作りについて 2 つのことが分かった。

- Claude は図を `srcdoc` の iframe に入れる。掘り下げの位置をブラウザの履歴に入れると、図が最初から出ないか、「戻る」で消える。
- 図を直しても、`ui://` の URI を変えてコネクタを登録し直すまで、claude.ai での動きは変わらなかった。古い図の使い回しが原因と見ている。

## 決定

**MCP サーバーを専用の Worker（`packages/mcp`、`https://karasu-mcp.kompiro.dev/mcp`）で動かす。アクセスは制限せず、受け取ったモデルとファイルは保存もログ出力もしない。**

### 置き場所と deploy

1. `main` への push で deploy する。`paths:` は `@karasu-tools/mcp` とその workspace 依存で、一致をテストで検査する（ADR-3000 と同じ）。URL は独自ドメインだけにし、`workers.dev` は閉じる。
2. deploy のトークンは専用の `CLOUDFLARE_MCP_API_TOKEN` にする。アカウントの権限は nest の Worker にも及ぶので隔離にはならない。得られるのは、片方だけを失効できることである。
3. トークンは nest と同じく repository secret に置く。どのブランチの workflow からも読める形だが、いま push できるのは信頼している人だけなので受け入れる。**ほかの人に書き込み権限を渡すときは、deploy のトークンをすべて一緒に、`main` からしか読めない形へ移す**。app の `CLOUDFLARE_API_TOKEN` は preview の workflow もブランチから使っているので、そのときに分け方を決める。
4. `packages/mcp` は `wrangler.toml` と `wrangler-action` のままにする。nest は `cf` の CLI に移った（#4351）が、そろえなくても動くので、移すのは後でよい。nest の入口と CPU の上限を見る検査は、それぞれの設定ファイルを読んで両方の Worker に当てる。
5. パッケージの依存は `@karasu-tools/mcp` → `packages/app` → `packages/core` の一方向にし、`workspace:*` で宣言する。逆向きも足すと循環し、宣言しないと図だけを変えたときに deploy が走らない。
6. `scripts/review/tier.ts` のセキュリティの境界には足さない。セッションもデータも持たず、`.krs` の解析は core に任せるだけなので、ふつうのコードと同じ段階で読む。

### 使われ方への備え

7. サインインも呼び出し回数の制限も付けない。CPU の上限（1 回 10 秒）だけを置き、困ったら Worker を止める。
8. 状態を持たない。ツールは呼び出しごとにモデル全体を受け取る。
9. ツールの中で想定外の例外が出たら、ツール名とエラーの種類だけをログに残し、呼び出し側には決まった文を返す。入力の誤りは理由を呼び出し側に返し、ログには書かない。`translate` が使う YAML の parser は、警告に入力の行を付けて標準エラーに書いていたので、core で止めた。
10. `translate` は公開リポジトリのファイルに限ると、手順書とツールの説明に書く。

### 図

11. 図は `packages/app` のビューアーを 1 つの HTML にまとめ、Worker の bundle に入れる。`ui://` の URI には図の内容のハッシュを入れる。知らないハッシュを求められたら今の図を返し、過去の会話でも図が出るようにする。
12. 掘り下げの履歴の置き場所を `NavigationHistory` として選べるようにする。既定はブラウザの履歴のままで、MCP の図だけがメモリに持つ。

### 断片の組み立て

13. 長いモデルは概要（`krs`）とドメインごとの断片（`parts`）に分けて受け取り、core の `assembleKrs` が組み立てる。サーバーと図の両方が同じ関数を使う。
14. `assembleKrs` は、文を失う入力を断る（ドメインの外のコメントは除く）。置き換えるのは同じ id のドメインだけで、断片にドメイン以外がある、概要に無いか 2 つ以上あるドメインを指す、同じドメインが 2 度来る、括弧が閉じていない、のどれかなら、理由を付けて拒否する。

## 理由

- **専用の Worker**: app と別々に戻せて、サーバーの依存の不具合が app の deploy を止めない。URL もブランチに依存しない。
- **制限も使われすぎへの備えも作らない**: karasu の公開版の利用は少なく、急に大量に使われるとは考えにくい。守るデータも無い。
- **CPU の上限 10 秒**: 約 10 万字のモデルで測った最大値（約 2 秒）の 5 倍。無料プランの 10 ms では足りないので、有料の Workers プランが前提になる。1 回に受け取るモデルは約 105 万字まで。
- **ログに内容を残さない**: MCP の SDK はツールの例外を受け止めて文面を呼び出し側へ返す。文面にはモデルの一部が入りうるので、ツールの側で包む必要がある。
- **URI のハッシュ**: 番号を手で上げる方式は、上げ忘れても何も落ちない。
- **bundle に入れる**: 静的ファイルとして別に置くと、Worker と図の版がずれうる。初回の deploy では gzip で約 1.1 MB、起動時間は 55 ms で、上限に収まった。
- **厳しい組み立て**: エージェントが書いた内容が黙って消えると、図を見ても気づけない。断って理由を返せば、エージェントが直せる。

## 設計から変えたこと

どちらも kompiro が受け入れた。

- **断片の組み立てを厳しくした（2026-12-26）**。設計は spike の処理をそのまま移すとしていた。spike の処理は、同じ id のサービスも置き換え、断片の中のドメイン以外の文を黙って捨てた。
- **`knip.json` にビルドした図の除外を足さなかった（2026-12-27）**。設計は、生成物の無い checkout で knip が未解決の import を報告すると見込んでいた。実際には `.html` と `.txt` の import は報告されず、除外が無くても通る。

## 却下した案

- **spike の preview のまま使う**: ブランチと一緒に消え、`main` の変更も取り込むまで届かない。
- **Pages の Function として app と一緒に出す**: 新しい workflow もトークンも要らないが、app と一緒にしか戻せず、サーバーの依存の不具合が app の deploy を止めうる。
- **nest に相乗りする**: nest はセッションと投稿を持つ。どちらも要らない入口を同じ origin に足すことになる。

## 確かめたことと、残っていること

初回の deploy の後、本番の URL に MCP クライアントでつなぎ、7 つのツールと図の取得が動くことを確かめた（2026-12-27）。Claude が受け付けるかは自動テストでは分からない（TPL-2291）ので、同じ日に kompiro がコネクタを登録して確かめた。karasu 自身のモデル（30 ドメイン、253 ユースケース、136 エンティティ）の図が会話の中に出て、「戻る」で 1 段ずつ戻れ、`.krs` を保存できた。

決めていないこと:

- **ほかの人に開くか**。開くときは、利用規約と、`translate` に渡されるファイルの扱いを先に決める。呼び出し回数の制限は、使われ方が増えてから考える。
- **サーバーがモデルを一時的に預かるか**。Claude が長いモデルを送りきれないと分かったときに検討する。
- **手順書の深さ**。facet、boundary、deploy、team は扱わない。使いながら足す。
