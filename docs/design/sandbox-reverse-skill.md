# Claude のサンドボックスの中で、リポジトリを構成図にするスキルを配る

- **日付**: 2027-01-01
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4525](https://github.com/kompiro/karasu/issues/4525)。spike は [#4500](https://github.com/kompiro/karasu/issues/4500)、ノートの受け渡しは [#4483](https://github.com/kompiro/karasu/issues/4483)
  - 関連 ADR: [ADR-4331](../adr/4331-hosted-mcp-server.md)（ホスト型の MCP サーバー）、[ADR-2922](../adr/2922-monthly-release-train.md)（月次のリリース）、[ADR-2939](../adr/2939-release-record-tags-and-github-release.md)（GitHub Release の作り方）、[ADR-3015](../adr/3015-cli-reference-command.md)（`karasu reference`）、[ADR-462](../adr/462-import-project-zip.md)（ZIP の取り込み）、[ADR-1320](../adr/1320-license-compliance-automation.md)（notices）
  - 関連 TPL: 「Related TPLs」節
  - 関連 Design Doc: [architecture-notes-beside-diagram.md](architecture-notes-beside-diagram.md)（設計ノート）
  - コード: `packages/mcp/skill/karasu-reverse/SKILL.md`、`packages/app/vite.mcp.config.ts`、`packages/app/src/viewer/mount-viewer.tsx`、`packages/cli/src/serve-documents.ts`、`scripts/release/github-release.mts`

## 背景・課題

karasu でリポジトリを構成図にする入口として、ホスト型の MCP サーバーがある。ただし `.krs` と `translate` に渡す
ファイルは karasu のサーバーを通る。保存しないと決めてあっても、利用者はそれを確かめられない。

#4500 の spike で、Claude の Web 版のサンドボックスで CLI を動かせば、**karasu のサーバーに何も送らずに**図まで作れることを
確かめ、これを他の人向けの入口にすると決めた。この文書は、そのスキルの作り方、配り方、更新の伝え方、モデルとノートの
渡し方を決める。

言えることは「karasu のサーバーに何も送らない」までである。Claude の提供元にはソースも `.krs` も見える。

## 現状（インベントリ）

| 観点 | 現状 |
| --- | --- |
| spike のスキル | `SKILL.md`、1 ファイルにまとめた CLI（約 1 MB）、ビューアーの HTML（約 1.5 MB）、モデルを HTML に入れるスクリプト。Web では小さい公開リポジトリ 1 つで、問い 1〜3 が通った |
| 手順書 | 3 つある。ホスト型用の `karasu-reverse`（314 行）、CLI と subagent を前提にする `reverse-architecture`（1,053 行）、spike のもの（336 行）。spike のものの 250 行は、ホスト型用と同じ行 |
| ビューアー | `mountViewer` は 1 本の `.krs` か、ホストが渡す `fs` と開始ファイルを受け取る。`fs` が `documentStatus` に答えれば、📖 と文書のペインも動く |
| モデルとノート | app の ZIP の取り込みは `.krs`、`.krs.style`、`.md` を残す（#4488）。`karasu serve` は `.krs` から `link` された `.md` だけを渡す（#4519） |
| 公開している版 | npm は月次のリリースで、kompiro の承認の後に公開される。リリースごとに GitHub Release を 1 つ作る |
| GitHub Release | リポジトリの設定で不変になっている。**公開した後にファイルを足せない**。最初に作るのは、拡張の `record` か npm の `record` の、先に終わったほう |

### 試作で確かめたこと

`import` で分かれた 2 本の `.krs` と 2 本のノートを 1 つの HTML に入れ、Claude の枠と同じ条件（不透明な origin の iframe）を
手元で作って開いた（2027-01-01）。📖 からノートが開き、外への通信もエラーも 0 件だった。ノートに書いた外部の画像は
取りに行かず、代替テキストになった。Claude の上ではまだ試していない。

## 制約・前提

- CLI はスキルに同梱し、npm につながらなくても動くようにする。コード実行が使えない環境は対象外
- 他の人向けの `translate` は、サンドボックスの中だけで使う
- ホスト型の MCP サーバーは kompiro 専用のまま変えない
- Claude の生成する文章で `.krs` を書き直させない。修正はファイルの一部を変える
- Web 版の Claude に subagent があるとは限らない。1 つのエージェントで最後まで進められる手順にする
- アップロードできるファイルは 1 つ 30 MB まで

## 検討した選択肢

### 論点1: どこから配るか

- **案1-A: GitHub Release に ZIP を付ける。** `https://github.com/kompiro/karasu/releases/latest/download/karasu-reverse-sandbox.zip` が、
  いつも最新のリリースの ZIP を指す。CLI と同じコミットから作るので、版がそろう
- **案1-B: npm のパッケージに入れる。** 公開の仕組みはそのまま使える。ただし Web 版の利用者は、ZIP を取り出すために手元の
  Node.js か、第三者の CDN が要る
- **案1-C: app のサイトに静的ファイルとして置く。** リンクは短い。ただし `main` への push で変わるので、どのリリースにも
  当たらない版が配られ、利用者は古さを判断できない
- **案1-D: スキル専用の Release を別に作る。** 今の Release に触らずに済む。ただし `latest` は 1 つしか無いので、固定のリンクを
  作れない

### 論点2: 手順書をどう重複させないか

- **案2-A: 共通の節を断片のファイルに分け、2 つの `SKILL.md` を生成する。** 何を調べ、`.krs` をどう書くかは断片に置く。
  準備、検査、表示のしかたは、それぞれの枠に置く
- **案2-B: 1 つの `SKILL.md` に両方の手順を書き、実行時に分ける。** エージェントが、コネクターもあるときに誤って
  サーバーを使う経路が残る
- **案2-C: 写しを持ち、ずれをテストで見つける。** 直すたびに 2 か所を書く

`reverse-architecture` は、どの案でも別のままにする。subagent に分ける深いリバースの手順で、共通の節は少ない。

### 論点3: 1 つの HTML を誰が作るか

- **案3-A: スキルの中のスクリプト。** CLI の公開のコマンドは増えない
- **案3-B: `karasu` の新しいコマンド。** CLI の利用者も使える。ただし公開する機能が増え、npm のパッケージが約 1.5 MB 大きくなる

## 比較

論点1 の比較。

| 観点 | 1-A Release | 1-B npm | 1-C サイト | 1-D 専用 Release |
| --- | --- | --- | --- | --- |
| ブラウザだけで取れる | ○ | × | ○ | ○ |
| 固定のリンク | ○ | △ CDN | ○ | × |
| CLI の版とそろう | ○ | ○ | × | ○ |
| 今のリリースへの変更 | Release を作る 2 か所 | パッケージの追加 | deploy | workflow の追加 |

## Related TPLs

- [TPL-2291](../test-perspectives/TPL-2291-mocked-transport-does-not-verify-the-remote-contract.md): 手元の iframe で動いても、Claude が受け付けるとは限らない。Web での確認を別に行う
- [TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md): 手順書のコマンド名の検査を、このスキルにも当てる
- [TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md)、[TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md): テストは、できあがった ZIP を展開して行う
- [TPL-3137](../test-perspectives/TPL-3137-bundled-notices-cover-workspace-deps.md): CLI とビューアーに入る依存の notices を ZIP に入れる
- [TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md): HTML に入れるファイルの範囲を、シンボリックリンクを解決した後の位置で決める
- [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md): HTML で開けないものがあれば、ZIP で読める
- [TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md): 同梱する文書のリンクは、ZIP の中か絶対 URL を指す

## 現時点の方針

**案1-A、案2-A、案3-A を採用する。** ブラウザだけで取れて版がそろう配り方は 1-A だけである。手順書は 8 割が同じなので、
片方だけを直す誤りを生成で防ぐ。HTML を作る機能は、使われ方を見てから CLI に足しても遅くない。

### D1. スキルの名前と置き場所

- 名前は `karasu-reverse-sandbox`。ホスト型の `karasu-reverse` と両方を入れた人が見分けられる
- 非公開のパッケージ `packages/sandbox-skill` を作る。ここで ZIP を組み立てる
- `packages/skills` には入れない。入れると、CLI がすでにある Claude Code の利用者にも CLI の写しが届く
- 共通の断片は `packages/mcp/skill/` に置き、`packages/sandbox-skill` が読む。逆向きにすると、ホスト型の deploy の条件が増える

ZIP の中身は次のとおり。

| パス | 内容 |
| --- | --- |
| `SKILL.md` | 生成した手順書。CLI の版を書き込む |
| `vendor/karasu/` | 1 ファイルにまとめた CLI、`package.json`、`reference/` |
| `scripts/handover.mjs` | HTML と ZIP を作る（D4） |
| `assets/view.html` | ビューアー |
| `THIRD_PARTY_NOTICES.md` | 同梱した他者のコードのライセンス |

spike のスキルにあった接続先の記録は入れない。確かめるための道具で、利用者には要らない。

### D2. 配布

- ZIP は、リリースのコミットから、書き込み権限の無い job で作る。Release を作る `record` は、受け取ったファイルを付けるだけにする
- Release は不変なので、**作るときに ZIP を付ける**。`github-release.mts` は、新しく作るときに ZIP が無ければ失敗する。
  ZIP の無い Release が最新になると、次のリリースまで直せず、固定のリンクが 404 になるためである
- 拡張の `record` が先に作る場合と、npm の `record` が先に作る場合の両方で ZIP を渡す
- すでにある Release の本文を更新するときは、ZIP に触らない
- リリースではない Release（言語仕様など）を作るときは `--latest=false` を付ける。`docs/release.md` に書く
- スキルの内容を変える PR は、`karasu` の changeset を付ける。版を CLI と 1 つにし、D3 の比較だけで古さが分かるようにする

### D3. 古いことを伝える

スキルは自動では更新されない。準備のときに `npm view karasu version` を 1 回だけ実行し、同梱の版より新しければ、
最後の報告に 1 行で、新しい版があることと固定のリンクを書く。

- 止めない。古い版でも図は作れる
- 確かめられなければ（ネットワークが無い、失敗した）、何も言わずに続ける
- 同梱の版のほうが新しいときも、何も言わない。ZIP は npm の承認より先に出ることがある
- 送るのは npm へのパッケージ名だけで、リポジトリの内容は入らない。接続先として、案内に書く

### D4. 図とモデルの受け渡し

1 つのコマンドで 2 つのファイルを作り、両方を渡す。

| ファイル | 用途 |
| --- | --- |
| `architecture.html` | 会話の中で見る。モデルとノートが入っていて、何も読み込まない |
| `<リポジトリ名>-karasu.zip` | 手元に残す。app の ZIP の取り込みで開ける。別の会話に渡せば、続きから直せる |

- **入れるのは、開始の `.krs`、そこから `import` されるもの、そのどれかが `link` している `.md` だけにする。** 作業フォルダに
  ある記録や、リポジトリのソースは入らない。判定は `karasu serve` と同じ関数を使う
- シンボリックリンクはたどらない。作業フォルダの外を指すファイルも入れない
- HTML は、モデルを JSON（開始ファイルの名前と、パスから本文への対応）として持つ。ビューアーはそれを `fs` として受け取り、
  `documentStatus` に答える。今の 1 本用の入口（`readEmbeddedSource`）は変えない
- **生の制御文字、U+FFFD、ゼロ幅の文字を HTML に残さない。** Claude のプレビューもアーティファクトも、これを含むページを
  拒む。ビューアーのビルドとモデルの埋め込みの両方で `\uXXXX` に置き換え、ビルドの検査で 0 件を確かめる
- ページには `default-src 'none'` の CSP を付ける。外へ送らないことを、ページ自身で守る
- SVG は既定では渡さない。HTML と役割が重なり、Web で開けるかも確かめていない。頼まれれば `karasu render` で作れる
- アーティファクトにするのは、頼まれたときだけにする。会話の外に残るページになるためである

ZIP を app で開いても、ファイルはブラウザの中に保存され、サーバーには送られない。

#4483 はこの ZIP と HTML で満たす。ノートのテンプレートと書き方は #4482 のものを断片として読み、別に作らない。

### D5. リポジトリの受け取り方

- 公開リポジトリは `git clone --depth 1` で取る
- 非公開のリポジトリは、利用者が ZIP にして会話に付ける。トークンは求めず、渡されても使わない
- 手に入らなければ、そう伝えて止まる。覚えている内容から図を作らない

### D6. 秘密の値

- `translate` は元のファイルに直接実行し、出力をコマンドでモデルに入れる。エージェントが書き写さない
- 手元の試験では、OpenAPI の `summary` に書いた値だけが `.krs` に出た。`summary` は説明文なので、`translate` は変えない
- 渡す前に、モデルとノートにパスワード、トークン、鍵が無いかをエージェントが読んで確かめる。機械の検査ではないので、
  案内でも「必ず取り除く」とは書かない

### D7. 公開の条件

最初の ZIP を Release に付ける前に、次を Claude の Web 版で確かめ、結果を #4525 に書く。1 と 2 がだめなら公開しない。

| # | 確かめること | 通ったといえる状態 |
| --- | --- | --- |
| 1 | 大きいリポジトリ（karasu 自身） | 1 つの会話で、全ドメインの中身まで入った図が渡される。途中で切れたら、ZIP を渡して別の会話で続けられる |
| 2 | ノート付きの HTML | 会話の中で開き、📖 からノートを読める |
| 3 | 非公開リポジトリの ZIP の添付 | clone せずに図まで進む。だめなら、案内に公開リポジトリだけと書く |
| 4 | 待ち時間 | 最初の図までと、修正 1 回の時間を測る。合否は付けない |
| 5 | ホスト型との比較 | 同じリポジトリで、時間と修正の手間を並べる。合否は付けない |

公開するときは `docs/guide/` に案内を 1 ページ置き、README からリンクする。案内には、入れ方、要る設定（コード実行）、
接続先（`github.com`、`registry.npmjs.org`）、言えることの範囲、更新のしかたを書く。

### 却下した細部

- **Release に後から ZIP を付ける**: 不変の設定が拒む。設定を外すと、公開した ZIP を差し替えられるようになる
- **同梱せず npm から入れる**: Enterprise の既定など、ネットワークが無い設定で動かない（#4500 で決定済み）
- **同梱の CLI が古いときに、npm の新しい CLI に切り替える**: 手順書と CLI の版がずれる
- **`.krs` を 1 本だけ渡す**: ノートも `import` 先も運べない

### スライス（実装ステップ）

| スライス | 前提 | 独立に出荷できる理由 |
| --- | --- | --- |
| **A** スキルの ZIP を作る。断片への分割、ビューアー、`handover.mjs`、テスト | — | 公開しないので、利用者には影響しない。ホスト型の `SKILL.md` は、分割の前後で同じ内容のままにする |
| **B** ノート（#4483） | A、#4482 | ノートの無いモデルは A のまま動く |
| **C** Release に付け、案内を出す | A、B、D7 の 1〜2 | 固定のリンクと案内が同時に使えるようになる |

B を C の前に置くのは、D7 の 2 が公開の条件だからである。

### 実装の指針

1. **A**: `packages/mcp/skill/` を断片と枠に分け、`gen:skill` を両方の生成に使う。分割の前後でホスト型の生成物が同じことを
   確かめる。生成物はコミットし、ずれをテストで見つける。コマンド名の検査（`scripts/lint/skill-cli-refs.ts`）の対象に、
   新しい `SKILL.md` を足す
2. **A**: ビューアーの新しい入口とビルド設定を `packages/app` に置く。CLI は esbuild で依存ごとまとめる。CLI が
   `../package.json` を読むので、D1 の配置を保つ
3. **A のテスト**: できあがった ZIP を展開し、ネットワークを切って `check`、`translate`、`apply`、`fmt`、`reference` と `handover.mjs` を
   動かす。HTML は不透明な origin の iframe で開き、掘り下げと 📖、外への通信が 0 件、問題の文字が 0 件を確かめる
4. **B**: #4482 のテンプレートを断片として読み、手順に足す
5. **C**: `release.yml` と `release-confirm.yml`、`vscode-release.yml` に ZIP を作る job を足し、`github-release.mts` に渡す。`docs/release.md` を直す
6. AT: `docs/acceptance/` に新規ファイル。中心は次のとおり
   - `link` されていない `.md` と、フォルダの外を指すシンボリックリンクが、HTML にも ZIP にも入らない
   - 渡した ZIP を app で取り込むと、同じ図とノートが開く
   - npm に新しい版があると報告に 1 行出る。つながらなければ何も出ず、図は作れる
   - 新しい Release を作るとき、ZIP が無ければ失敗する。今ある Release の更新は、ZIP が無くても通る
7. ADR 昇格: C のマージ後に `docs/adr/4525-sandbox-reverse-skill.md` とし、本 Design Doc は同じ PR で削除する

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし。CLI のコマンドも文法も変わらない
- リリース: ZIP を作れないと、GitHub Release が作られない。npm と Marketplace の公開は止まらず、直してから `record` をやり直せる
- 保守: 手順書を変えるときは、断片か枠のどちらかを直して生成し直す

## 未解決の問い / 決めないこと

- **CLI に HTML を作るコマンドを足すか**: スキルが使われてから決める
- **Claude 以外のエージェント**: 中身は Node.js と手順書だけだが、確かめるのは Claude の Web 版だけにする
- **`reverse-architecture` との統合**: 深さも前提も違うので、しない
- **ノートの外部リンク**: Claude の枠の中で新しいタブが開くかは、D7 の 2 のときに見る。開かなければ、URL を読める形で残す
