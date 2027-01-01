# Claude のサンドボックスの中で、リポジトリを構成図にするスキルを配る

- **日付**: 2027-01-01
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4525](https://github.com/kompiro/karasu/issues/4525)。spike は [#4500](https://github.com/kompiro/karasu/issues/4500)、ノートの受け渡しは [#4483](https://github.com/kompiro/karasu/issues/4483)
  - 関連 ADR: [ADR-4331](../adr/4331-hosted-mcp-server.md)（ホスト型の MCP サーバー）、[ADR-2922](../adr/2922-monthly-release-train.md)（月次のリリース）、[ADR-2939](../adr/2939-release-record-tags-and-github-release.md)（GitHub Release の作り方）、[ADR-3240](../adr/3240-staged-npm-publishing.md)（npm の承認）、[ADR-3015](../adr/3015-cli-reference-command.md)（`karasu reference`）、[ADR-462](../adr/462-import-project-zip.md)（ZIP の取り込み）、[ADR-1320](../adr/1320-license-compliance-automation.md)（notices）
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
| 公開している版 | npm は月次のリリースで、kompiro が手元の pack と照合し、2FA で承認した後に公開される。リリースごとに GitHub Release を 1 つ作る |
| GitHub Release | リポジトリの設定で不変になっている。**公開した後にファイルを足せない**。月次の Release を最初に作るのは、拡張の `record` か npm の `record` の、先に終わったほう。拡張は npm の承認を待たない |

### 試作で確かめたこと

`import` で分かれた 2 本の `.krs` と 2 本のノートを 1 つの HTML に入れ、Claude の枠と同じ条件（不透明な origin の iframe）を
手元で作って開いた（2027-01-01）。📖 からノートが開き、外への通信もエラーも 0 件だった。ノートに書いた外部の画像は
取りに行かず、代替テキストになった。CSP を、ページのスクリプトのハッシュだけを許す形にしても動き、後から差し込んだスクリプトは
止まった。Claude の上ではまだ試していない。

## 制約・前提

- CLI はスキルに同梱し、npm につながらなくても動くようにする。コード実行が使えない環境は対象外
- 他の人向けの `translate` は、サンドボックスの中だけで使う
- ホスト型の MCP サーバーは kompiro 専用のまま変えない
- Claude の生成する文章で `.krs` を書き直させない。修正はファイルの一部を変える
- Web 版の Claude に subagent があるとは限らない。1 つのエージェントで最後まで進められる手順にする
- アップロードできるファイルは 1 つ 30 MB まで

## 検討した選択肢

### 論点1: どこから配るか

- **案1-A: 月次の GitHub Release に ZIP を付ける。** `releases/latest/download/…` が、いつも最新の ZIP を指す固定のリンクになる。
  ただし Release は不変なので、作る前に ZIP がそろっていなければならない。いまは拡張の公開の直後、npm の承認より先に作る
- **案1-B: npm のパッケージに入れる。** 公開の仕組みはそのまま使える。ただし Web 版の利用者は、ZIP を取り出すために手元の
  Node.js か、第三者の CDN が要る
- **案1-C: app のサイトに静的ファイルとして置く。** リンクは短い。ただし `main` への push で変わるので、どのリリースにも
  当たらない版が配られ、利用者は古さを判断できない
- **案1-D: スキル専用の Release を別に作る。** 月次のトレインの最後に kompiro の手元で作った ZIP を、`karasu-reverse-sandbox@<版>` として出す。
  月次の Release に触らない。`latest` は 1 つしか無いので、固定のリンクは Releases のページの検索になり、1 回多く押す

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

| 観点 | 1-A 月次の Release | 1-B npm | 1-C サイト | 1-D 専用の Release |
| --- | --- | --- | --- | --- |
| ブラウザだけで取れる | ○ | × | ○ | ○ |
| 固定のリンク | ○ | △ CDN | ○ | △ 検索のページ |
| CLI の版とそろう | ○ | ○ | × | ○ |
| 承認の前に届かない | 順番を変えれば ○ | ○ | × | ○ |
| 今のリリースへの変更 | 照合、Release を作る順番、トレインを閉じる条件 | パッケージの追加 | deploy | 承認のスクリプトの最後に 1 段 |

## Related TPLs

- [TPL-2291](../test-perspectives/TPL-2291-mocked-transport-does-not-verify-the-remote-contract.md): 手元の iframe で動いても、Claude が受け付けるとは限らない。Web での確認を別に行う
- [TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md): 手順書のコマンド名の検査を、このスキルにも当てる
- [TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md)、[TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md): テストは、できあがった ZIP を展開して行う
- [TPL-3137](../test-perspectives/TPL-3137-bundled-notices-cover-workspace-deps.md): CLI とビューアーに入る依存の notices を ZIP に入れる
- [TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md): 渡すファイルの範囲と、他人のリポジトリから来た本文の埋め込み方を決める
- [TPL-3022](../test-perspectives/TPL-3022-withheld-content-stays-reachable.md): HTML で開けないものがあれば、ZIP で読める
- [TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md): 同梱する文書のリンクは、ZIP の中か絶対 URL を指す

## 現時点の方針

**案1-D、案2-A、案3-A を採用する。** ブラウザだけで取れて、承認した版だけが届くのは、1-A と 1-D である。1-A は、一部だけを承認した
とき、画面で承認したとき、拡張の公開が遅れたときのそれぞれで、月次の仕組みに例外が増える。1-D の代償は、利用者が 1 回多く
押すことだけである。

手順書は 8 割が同じなので、片方だけを直す誤りを生成で防ぐ。HTML を作る機能は、使われ方を見てから CLI に足しても遅くない。

### D1. スキルの名前と置き場所

- 名前は `karasu-reverse-sandbox`。ホスト型の `karasu-reverse` と両方を入れた人が見分けられる
<!-- absent-path-next-line: a package this design creates (#4525) -->
- 非公開のパッケージ `packages/sandbox-skill` を作る。ここで ZIP を組み立てる
- `packages/skills` には入れない。入れると、CLI がすでにある Claude Code の利用者にも CLI の写しが届く
- 共通の断片は `packages/mcp/skill/` に置く。ホスト型の `SKILL.md` は今の `gen:skill` が、このスキルの `SKILL.md` は
  新しいパッケージの生成スクリプトが作る。断片を逆の側に置くと、ホスト型の deploy の条件が増える

ZIP の中身は次のとおり。`<skill>/` は、ZIP の中の最上位のフォルダ `karasu-reverse-sandbox/` を指す。

| パス | 内容 |
| --- | --- |
| `<skill>/SKILL.md` | 生成した手順書。CLI の版は ZIP を組み立てるときに書き込む。コミットする生成物には目印だけを置く（版を書くと、版を上げるリリースの PR で、ずれのテストが落ちる） |
| `<skill>/vendor/karasu/package.json` | CLI の版。CLI は `../package.json` を読むので、この位置を変えない |
| `<skill>/vendor/karasu/dist/index.js` | 1 ファイルにまとめた CLI |
| `<skill>/vendor/karasu/dist/reference/` | `karasu reference` が出す文書 |
| `<skill>/scripts/setup.mjs` | Node.js の版と、スキルが古くないか（D3）を確かめる |
| `<skill>/scripts/handover.mjs` | HTML と ZIP を作る（D4） |
| `<skill>/assets/view.html` | ビューアー |
| `<skill>/THIRD_PARTY_NOTICES.md` | 同梱した他者のコードのライセンス |

spike のスキルにあった接続先の記録は入れない。確かめるための道具で、利用者には要らない。

### D2. 配布

**ZIP は毎月のリリーストレインに載せる。** 出すかどうかを月ごとに決めず、`karasu` の版が上がったトレインでは必ず出す。必要なときだけ
出す案は、判断の手間が残り、D3 の知らせを見た利用者が新しい ZIP を見つけられない月もできるので採らない（kompiro の判断）。
ZIP の版は `karasu` の版なので、その版が上がらなかったトレインでは出さない。そのあいだの文書の直しは、次に版が上がったときに届く。

**ZIP も npm と同じく、kompiro が承認した版だけを公開する。** ADR-3240 は、npm の版を手元の pack と照合してから公開すると決めた。
ZIP も CI で作ったものは配らず、同じ信頼の起点である kompiro の手元で、リリースのコミットを取り出して作る。

- `pnpm release:sandbox-skill --commit <sha>` が、ZIP を作り、そのコミットに `karasu-reverse-sandbox@<karasu の版>` の Release を
  作って付ける。作る前に、中身の一覧を示して確認を求める
- 次のどれかなら止まる
  - `<sha>` が、`karasu` の版を上げたリリースのコミットではない。版が同じでもスキルの中身は変わるので、後の `main` から作らせない
  - `karasu@<版>` が npm に無いか、npm の中身が手元の pack と違う
- `pnpm release:approve` は、`release-confirm.yml` を起動した後の最後の段で、このコマンドを続けて動かす。毎月打つコマンドは増えない。
  この時点で、npm の承認と月次の Release に要る操作は終わっている。ZIP の失敗も返事待ちも、月次のリリースを止めない
- この段は、`karasu` の版が上がっていないトレインと prerelease では、1 行でそう伝えて飛ばす。止まるのは、コマンドを手で打ったときだけにする
- この段で失敗したら理由を、失敗しても確認で断っても、やり直すコマンド `pnpm release:sandbox-skill --commit <sha>` を表示する。承認そのものは成功として終える。
  npmjs.com の画面で承認したときは、同じコマンドを手で打つ。どちらも `docs/release.md` のトレインの手順に書く
- この Release は必ず `--latest=false` で作る。月次の Release が latest のまま変わらない
- prerelease の版では作らない
- 月次のトレインを閉じる条件には入れない。ZIP を出せなくても、次のリリースは止まらない。代わりに、
  トレインの Issue を閉じるとき、`karasu` の版が上がっていて、prerelease でなく、ZIP の Release がまだ無ければ、閉じるコメントに
  「`release:approve` がまだ作っていなければ打つ」と上のコマンドを載せる。Issue を閉じる経路は `release-confirm.yml` と `release.yml` の
  `close-train` の 2 つなので、同じ関数で作る。画面で承認したときも届く。Release の有無を読めなくても、コマンドを載せて閉じる
- このコメントは、ZIP の確認を待つあいだに Issue が閉じると、ZIP を出せた月にも載る。打っても、公開済みなら何もしない
- Release は不変なので、ファイルを付けて 1 回で作る。同じ版の公開済みの Release があれば、何もしない。途中で
  止まった draft なら、消して作り直す。中身を直すときは、次の版で出す
- 版を取り下げるときは、この Release を消す。利用者の手元の ZIP は消せない。手順を `docs/release.md` の取り下げの節に足す
- **固定のリンク**は `https://github.com/kompiro/karasu/releases?q=karasu-reverse-sandbox` にする。案内と、D3 の知らせの両方で使う。
  検索は本文も見るので、CHANGELOG にこの名前を書くと月次の Release も並ぶ。changeset では「sandbox skill」と書く
- ZIP は、中身を変える PR とリリースの PR の CI で作って確かめる。リリースのコミットで作れないと、後から `main` を直しても、その版の ZIP は
  出せない。そのときは次の版で出す
- スキルの内容を変える PR は、`karasu` の changeset を付ける。版を CLI と 1 つにし、D3 の比較だけで古さが分かるようにする。
  規則を `.claude/rules/changesets.md` に足し、断片、枠、`scripts/`、ビューアーの入口を変えて changeset の無い PR を CI で落とす
- **これらの検査は、Markdown だけの PR でも動かす。** 断片も `SKILL.md` も changeset も `.md` で、`ci.yml` は `.md` だけの PR を飛ばす。
  専用の workflow を作り、`paths` に断片、`packages/sandbox-skill/**`、ビューアーの入口、CLI の版を並べる

### D3. 古いことを伝える

スキルは自動では更新されない。準備のときに npm の最新の版を 1 回だけ調べ、同梱の版より新しければ、最後の報告に 1 行で、
「karasu の新しい版が出ている。新しいスキルがあるかは、固定のリンクで確かめられる」と書く。

- **5 秒で打ち切る。** ネットワークが無い設定で、毎回待たせないためである。npm の時間の指定だけでは、応答の無い相手に 60 秒
  たっても戻らなかったので、`setup.mjs` が npm のプロセスごと止める
- 止めない。古い版でも図は作れる
- 確かめられなければ、何も言わずに続ける
- npm に新しい版があっても、ZIP がまだ出ていないことがある。そのため、新しいスキルがあるとは言い切らない
- 送るのは npm へのパッケージ名だけで、リポジトリの内容は入らない。接続先として、案内に書く

### D4. 図とモデルの受け渡し

1 つのコマンドで 2 つのファイルを作り、両方を渡す。

| ファイル | 用途 |
| --- | --- |
| `architecture.html` | 会話の中で見る。モデルとノートが入っていて、何も読み込まない |
| `<リポジトリ名>-karasu.zip` | 手元に残す。app の ZIP の取り込みで開ける。別の会話に渡せば、続きから直せる |

- **入れるのは、`index.krs`、そこから `import` でたどれる `.krs` と `.krs.style`、そのどれかが `link` している `.md` だけにする。** 作業
  フォルダにある記録や、リポジトリのソースは入らない。`import` をたどる処理は core の `ImportResolver` を、`link` の集め方は
  core の `documentLinksOf` を使う。`karasu serve` の処理は、`import` に関係なくフォルダの `.krs` をすべて渡し、外を指す `link` を黙って
  落とすので、そのままは使えない
- 開始のファイルは `index.krs` に決める。app が ZIP の取り込みの後に開くのが `index.krs` だけだからである。ZIP の中では、すべてを
  `<リポジトリ名>/` の 1 つのフォルダに入れる。app は共通のフォルダを外してから取り込むので、ノートの相対パスが変わらない
- **シンボリックリンクと、`index.krs` のフォルダの外を指すファイルは、中にあるかを問わず入れない。** モデルが使っていれば、名前を
  出して失敗する。`link` の先のファイルが無いときも同じにする。黙って落とすと、図の一部やノートが消えたことに気づけない
- HTML は、モデルを JSON（パスから本文への対応）として持つ。ビューアーはそれを `fs` として受け取り、`documentStatus` に
  答える。今の 1 本用の入口（`readEmbeddedSource`）は変えない
- **モデルとノートは、他人のリポジトリから来た信頼できない文章として埋め込む。** `<`、`>`、`&` を `\u003c` などに置き換え、本文の
  `</script>` がページのスクリプトにならないようにする。置き場所への差し込みは関数で行い、本文の `$&` を展開させない
- **生の制御文字、U+FFFD、ゼロ幅の文字を HTML に残さない。** Claude のプレビューもアーティファクトも、これを含むページを
  拒む。ビューアーのビルドとモデルの埋め込みの両方で `\uXXXX` に置き換え、ビルドの検査で 0 件を確かめる
- CSP を付ける。`default-src 'none'` を土台に、スクリプトはビルドしたもののハッシュだけを許す。スタイルは図が属性で使うので
  `'unsafe-inline'`、画像は `data:` と `blob:`、フォントは `data:` を許す。ページは何も読み込めず、差し込まれたスクリプトも動かない。
  CSP はリンクを押したときの移動を止めない。ノートの外部リンクが Claude の枠で開くかは、D7 の 2 で見る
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

手元で作った ZIP を使い、次を Claude の Web 版で確かめて、結果を #4525 に書く。**1 と 2 が通るまで、ZIP の Release を作らない。**
残りは案内を出す前に済ませる。

| # | 確かめること | 通ったといえる状態 |
| --- | --- | --- |
| 1 | 大きいリポジトリ（karasu 自身） | 1 つの会話で、全ドメインの中身まで入った図が渡される。途中で切れたら、ZIP を渡して別の会話で続けられる |
| 2 | ノート付きの HTML（ノートは手で書いたものでよい） | 会話の中で開き、📖 からノートを読める。外部リンクが開くかも見る |
| 3 | 非公開リポジトリの ZIP の添付 | clone せずに図まで進む。だめなら、案内に公開リポジトリだけと書く |
| 4 | 待ち時間 | 最初の図までと、修正 1 回の時間を測る。合否は付けない |
| 5 | ホスト型との比較 | 同じリポジトリで、時間と修正の手間を並べる。合否は付けない |
| 6 | `karasu render` の SVG | 会話の中で開き、中に入れるかを見る。合否は付けない |

公開するときは `docs/guide/` に案内を 1 ページ置き、README からリンクする。案内には、入れ方、要る設定（コード実行）、
接続先（`github.com`、`registry.npmjs.org`）、言えることの範囲、更新のしかたを書く。

### 却下した細部

- **CI で作った ZIP を、手元のハッシュと比べて配る**: notices に OS ごとの依存が入り、手元（arm64）と CI（x64）で中身が変わる。ZIP の
  入れ物の細工も別に確かめる必要がある
- **月次の Release に後から ZIP を付ける**: 不変の設定が拒む。設定を外すと、公開した ZIP を差し替えられるようになる
- **同梱せず npm から入れる**: Enterprise の既定など、ネットワークが無い設定で動かない（#4500 で決定済み）
- **同梱の CLI が古いときに、npm の新しい CLI に切り替える**: 手順書と CLI の版がずれる
- **`.krs` を 1 本だけ渡す**: ノートも `import` 先も運べない

### スライス（実装ステップ）

| スライス | 前提 | 独立に出荷できる理由 |
| --- | --- | --- |
| **A** スキルの ZIP を作る。断片への分割、ビューアー、`handover.mjs`、CI でのビルドとテスト | — | 公開しないので、利用者には影響しない。ホスト型の `SKILL.md` は、分割の前後で同じ内容のままにする |
| **B** ZIP を Release として出す | A、D7 の 1 と 2 | 案内が無いあいだは、誰にも知らせない。次のリリースで、出す手順を確かめられる |
| **C** 案内を出す | B で作った ZIP の Release が 1 つあること、D7 の 3〜6 | 固定のリンクが開くことを確かめてから出す |
| **D** ノートを書く（#4483） | A、#4482 | ノートの無いモデルは A のまま動く。HTML と ZIP は、A の時点でノートを運べる |

D は C の前提にしない。#4482 は文書を扱える CLI の公開を待っていて、C を待たせると公開が 1 回以上のリリースぶん遅れる。
ノートが無くても、サーバーに送らずに図を作る目的は満たす。

### 実装の指針

1. **A**: `packages/mcp/skill/` を断片と枠に分け、2 つの生成スクリプトが同じ断片を読む。分割の前後でホスト型の生成物が同じことを
   確かめる。生成物はコミットし、ずれをテストで見つける。検査は D2 の専用の workflow で動かす。コマンド名の検査（`scripts/lint/skill-cli-refs.ts`）の対象に、
   新しい `SKILL.md` を足す。`.changeset/config.json` の `ignore` に新しいパッケージを足す
2. **A**: ビューアーの新しい入口とビルド設定を `packages/app` に置く。CLI は esbuild で依存ごとまとめ、D1 の配置にする
3. **A のテスト**: できあがった ZIP を展開し、ネットワークを切って `check`、`translate`、`apply`、`fmt`、`reference` と `handover.mjs` を
   動かす。HTML は不透明な origin の iframe で開き、掘り下げと 📖、外への通信が 0 件、問題の文字が 0 件を確かめる
4. **B**: `scripts/release/` に `release:sandbox-skill` を足す。リリースのコミットかの判定は `release-state.mts` のものを使う。公開済みの
   tarball との比較は `confirm.mts` の `verify()` の中にあるので、パッケージ 1 つ分を関数に取り出し、両方から呼ぶ。`approve.mts` には、
   最後に呼ぶ段を足す。
   承認で使った worktree とビルドは、この段が終わるまで残して使い回す。`confirm.mts` の `record` と `close-train` の
   閉じるコメントに、ZIP がまだ無いときのコマンドを足す。`docs/release.md` に、トレインの手順と取り下げを足す。changeset の規則と検査も足す
5. **D**: #4482 のテンプレートを断片として読み、手順に足す
6. AT: `docs/acceptance/` に新規ファイル。中心は次のとおり
   - `link` されていない `.md` が、HTML にも ZIP にも入らない。シンボリックリンクとフォルダの外のファイルを使うモデルは、名前を出して失敗する
   - 本文、ノート、ファイル名に `</script>`、`<!--`、`$&` があっても、そのまま表示され、スクリプトは動かない
   - 渡した ZIP を app で取り込むと、`import` 先とスタイルも含めて同じ図とノートが開く
   - npm に新しい版があると報告に 1 行出る。応答が無ければ 5 秒で打ち切り、何も出さずに図を作る
   - `karasu` の版を上げていないコミット、npm に無い版、中身が手元の pack と違う版からは、ZIP の Release を作れない。作った Release は latest にならない
   - `pnpm release:approve` は、`release-confirm.yml` を起動した後に ZIP の Release を作る。作れなければ理由とやり直すコマンドを、断ればコマンドを表示し、承認は成功で終わる
   - `karasu` の版が上がっていないトレインと prerelease では、失敗と表示せずに ZIP の段を飛ばす
   - ZIP の Release が無いままトレインが閉じると、閉じるコメントに作るコマンドが載る
   - ZIP の Release を作れなくても、トレインの Issue は閉じ、次のリリースを準備できる
7. ADR 昇格: C と D のマージ後に `docs/adr/4525-sandbox-reverse-skill.md` とし、本 Design Doc は同じ PR で削除する

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし。CLI のコマンドも文法も変わらない
- リリース: `pnpm release:approve` の最後に、ZIP の中身の確認が 1 回増える。`release.yml` の終わりを待った後（最長 30 分）に出るので、端末に戻る必要がある。毎月打つコマンドは増えない。npm、Marketplace、月次の Release の流れは変わらない
- 保守: 手順書を変えるときは、断片か枠のどちらかを直して生成し直す

## 未解決の問い / 決めないこと

- **CLI に HTML を作るコマンドを足すか**: スキルが使われてから決める
- **Claude 以外のエージェント**: 中身は Node.js と手順書だけだが、確かめるのは Claude の Web 版だけにする
- **`reverse-architecture` との統合**: 深さも前提も違うので、しない
- **ノートの外部リンク**: Claude の枠の中で新しいタブが開くかは、D7 の 2 のときに見る。開かなければ、URL を読める形で残す
