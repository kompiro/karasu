# karasu CLI の使い方

> [English](cli.md) · **日本語**（このファイル）

`karasu` CLI は karasu のコマンドライン側です。主な用途は 2 つあります。

- **ローカルでの編集** — 編集しながら `.krs` ファイルをブラウザでプレビューし、
  フォーマットと lint を保つ。
- **自動化でのレンダリング** — スクリプトや CI から `.krs` を SVG（または
  draw.io）に変換し、コミットした図をモデルと同期させ続ける。

インストールは不要です。公開パッケージ名は **`karasu`** なので、どのコマンドも
`npx` でその場で実行できます。

```bash
npx --yes karasu@latest <command> [args]
```

CI では予期せぬ変化を避けるためバージョンを固定（`karasu@0.1.0`）してください。
以下では簡潔さのため `npx --yes` 接頭辞を省きます。`karasu render …` は
`npx --yes karasu@latest render …` を意味します。

## どんなときに CLI を使うか

| やりたいこと | 使うコマンド |
| --- | --- |
| 編集に合わせて実ファイルの `.krs` をライブ更新したい | [`karasu serve`](#karasu-serve--ライブプレビュー) |
| ドキュメント・README・CI 用に SVG を生成したい | [`karasu render`](#karasu-render--krs--svg) |
| `.krs` / `.krs.style` をフォーマット・検証したい | [`fmt` / `tidy-style` / `lint-style`](#コマンドリファレンス) |
| 既存システムを `.krs` に取り込みたい | [`translate`](#コマンドリファレンス) |
| 2 つのリビジョン間の差分を確認したい | [`diff`](#コマンドリファレンス) |

エディタに追従するプレビューではなく、クリックして操作するグラフィカルな体験が
よければ[アプリの使い方](app.ja.md)を参照してください。

## `karasu serve` — ライブプレビュー

`serve` はディレクトリ内の `.krs` と `.krs.style` を監視し、保存のたびにブラウザで
再描画します。import は `karasu render` と同じく解決され、開いているファイルが
import するファイルを保存しても再描画します。どれかのモデルが `link` する `.md`
（[構文](../spec/syntax.ja.md#プロジェクト内の文書)）は図の横に開き、その変更も監視します。
スタイルシートが[ノードのアイコン](../spec/style.ja.md#自分の-svg-ファイルexperimental)として指す `.svg` は図に描き、
その変更も監視します。それ以外の `.md` と `.svg` は配信しません。シンボリックリンクも、指す先がどこでも配信しません。編集は普段使いのエディタで続けたまま、プレビューだけが追従します。
**ローカルでの編集**時に使います。

```bash
# .krs ファイルのあるディレクトリで
karasu serve

# ディレクトリとポートを指定する場合
karasu serve ./architecture --port 4000
```

```
karasu serve
  Directory : /path/to/architecture
  Preview   : http://localhost:3000

Watching for changes of .krs and .krs.style files, and the .md and .svg files they name...
```

| 引数 / オプション | 既定値 | 意味 |
| --- | --- | --- |
| `[dir]` | `.` | `.krs` を監視するディレクトリ |
| `-p, --port <number>` | `3000` | プレビューサーバーが待ち受けるポート |
| `--host <addr>` | `127.0.0.1` | プレビューサーバーが待ち受けるアドレス。`0.0.0.0` ですべての IPv4 インターフェースで待ち受ける |
| `--allowed-host <name>` | （なし） | `Host` が `<name>` の request にもファイル API を返す（繰り返し指定できる）。`.example.com` はサブドメインにも一致する |

表示された URL を開いて編集します。保存すると手動リロードなしで図が再描画され
ます。`serve` は**プレビュー専用**で、エディタは内蔵しません。プレビューペイン
（ビュー・ナビゲーション・診断・エクスポート）や URL とファイルの対応は
[アプリの使い方](app.ja.md)で詳しく説明しています。

### プレビューに届く範囲

既定では `serve` は `127.0.0.1` だけで待ち受けるので、別のマシンからは届きません。
`http://localhost:<port>` と `http://127.0.0.1:<port>` のどちらでも開けます。

別のマシンやコンテナの外から開くときは、すべてのインターフェースで待ち受けます。

```bash
# LAN で。別のマシンから http://<このマシンのアドレス>:3000 を開く
karasu serve --host 0.0.0.0

# docker run -p 3000:3000 で起動したコンテナの中で
karasu serve /work --host 0.0.0.0
```

このとき `serve` は起動時に警告を出します。そのアドレスに届く人は誰でも、配信ディレクトリの
`.krs` と `.krs.style`、それにモデルが `link` する `.md` と、
スタイルシートの `url()` が指す `.svg` を読めます。

ファイル API（`/api/*`）は、request の `Host` が `localhost`、`*.localhost` の名前、IP アドレスの
どれかのときだけ答えます。これで、ドメインをあなたのマシンに向け直した Web ページ（DNS rebinding）が
ファイルを読むことを防ぎます。これらのどれでもない名前でプレビューを開くとき（Codespaces の
forwarded port の `*.app.github.dev` や、自分の DNS 名を渡す reverse proxy など）は、その名前を足します。

```bash
karasu serve --allowed-host my-codespace-3000.app.github.dev
```

`--allowed-host` にはホスト名だけを渡します。port・scheme・path は付けません。
`.` で始まる値は 2 ラベル以上にします（`.com` ではなく `.example.com`）。
`--allowed-host` はアクセス制御ではありません。proxy や forwarded port に届く人は誰でも、そこを通して配信
ディレクトリを読めます。届く人はそちらで絞ってください（Codespaces の port を private のままにする、
proxy の前に認証を置く、など）。

## `karasu render` — `.krs` → SVG

`render` は **ブラウザなしで** `.krs` ファイルを SVG（または draw.io XML）に
変換します。CI での図のレンダリング、ドキュメントへの埋め込み、最新の SVG の
コミットなど、**自動化**のためのコマンドです。既定では stdout に書き出すため、
リダイレクトやパイプで結果を受け取ります。

```bash
# stdout にパイプしてファイルへリダイレクト
karasu render index.krs > docs/arch.svg

# ファイルへ直接書き込む
karasu render index.krs --output docs/arch.svg

# 単一ビューを描画する
karasu render index.krs --view deploy --output deploy.svg

# ライトテーマを使う（既定: dark）
karasu render index.krs --theme light --output arch-light.svg

# パイプで最適化する — 一時ファイル不要
karasu render index.krs | svgo - -o docs/arch.svg

# レイアウトの逃げ道として draw.io（mxGraph XML）へエクスポート
karasu render index.krs --format drawio --output arch.drawio
```

| オプション | 既定値 | 意味 |
| --- | --- | --- |
| `-o, --output <path>` | stdout | stdout の代わりにファイルへ出力する |
| `--view <type>` | 全ビュー束ね | `system` \| `deploy` \| `org` のいずれか |
| `--format <format>` | `svg` | `svg`、または `drawio`（ビュー / ドリルダウン階層ごとに 1 ページ） |
| `--theme <theme>` | `dark` | `dark` \| `light` — 図のカラーテーマ（svg のみ） |
| `--include-matrix` | off | `<output-stem>.matrix.svg` も書き出す（`--format svg` と `--output` が必要） |

`render` は `@import` をエントリファイルからの相対で解決するため、複数ファイルの
モデルでもトップレベルのファイルを指定するだけで済みます。ファイルが無い場合や
パースエラーの場合は終了コード `1` で終わります（警告のみなら `0`）。そのため
CI ステップの成否判定に使えます。すぐ使える GitHub Actions ワークフローについて
は[GitHub Actions 連携](../github-actions.md)を参照してください。

ファイルの代わりにディレクトリを渡すこともできます。`karasu render docs/model`
は `serve` が開くのと同じエントリ `docs/model/index.krs` をレンダリングし、診断の
位置も `docs/model/index.krs:<行>:<列>` と表示します。`index.krs` が無いディレクトリ
を渡すと、そのことを伝えて終了コード `1` で終わります。`check`・`matrix`・
`coverage`・`team-dependencies`・`subtree` も同じようにディレクトリを受け付けます。

## コマンドリファレンス

`serve` と `render` で日常の用途はほぼカバーできます。CLI にはこのほか、ファイル
を整える・既存システムを `.krs` に取り込む・変更を確認するためのコマンドも
あります。各コマンドの全オプションと例は `karasu <command> --help` で確認でき
ます。
2 つのオプションは、受け付けるどのコマンドでも同じ意味です: `-o, --output
<path>` は stdout の代わりにファイルへ書き出し、`--format <format>` はそのコマンドの
行に書いた形式から 1 つを選びます。

| コマンド | 機能 |
| --- | --- |
| `serve [dir]` | ディレクトリの `.krs` をライブプレビュー付きで配信 |
| `render <file>` | `.krs` を SVG または draw.io にレンダリング |
| `check <file>` | 何も書き出さずに `.krs` プロジェクトを検証し、error が 1 つでもあれば終了コード `1`。`render` と同じコンパイルを通すので、通ったファイルは描画できる。`fmt` より先に実行する（`fmt` はパースできないファイルを位置を示さずに拒否する）。診断の各行は severity の語の直後に ID（`Warning[KRS041]: ...`）を持ち、[診断カタログ](../spec/diagnostics.ja.md)で引ける。`--format json` はスクリプトやエージェント向けに、同じ診断を 1 つの JSON で出す |
| `matrix <file>` | ユースケース × リソースの CRUD マトリクスを出力（`md` / `csv` / `svg`）。`--service` で行を、`--infra`・`--external`・`--no-external` で列を絞り、`--writes-only`・`--omit-empty`・`--no-totals` で表を削る |
| `team-dependencies <file>` | `owns` × 論理エッジからチーム間の依存と、囲みを跨ぐ所有を導出して出力（`md` / `csv`）。id も名前も同じ team が複数あるとき、`md` では organization を付けて `A.T` のように書く。`csv` では末尾の 2 列 `from_team_path` と `to_team_path` に、team を挙げるどの行でも organization からのパスが入る |
| `coverage <file>` | ドメインごとの密度を出し、モデルが薄いドメインを見つける（`md` / `json`。`--threshold` で薄さの閾値 0..1 を変える） |
| `subtree <node-id> <file>` | 1 つのノードの部分木を単独の `.krs` として取り出す（`--with-ancestors` で祖先の連鎖をすべて残す） |
| `fmt [files...]` | `.krs` を in-place でフォーマット（CI 用 `--check`、パイプ用 `--stdin`） |
| `tidy-style [files...]` | `.krs.style` を整える: 重複ルールをまとめ、プロパティを軸ごとにグループ化（CI 用 `--check`、パイプ用 `--stdin`。`--no-merge` は並べ替えだけ） |
| `lint-style [files...]` | `.krs.style` のプロパティ値をスキーマに照らして lint（パイプ用 `--stdin`） |
| `translate <file>` | インフラ設定や API 仕様を `.krs` スキャフォールドに変換（`--from compose` \| `k8s` \| `openapi` \| `db` \| `wrangler`）。`--map` で `karasu.map.yaml` を指し（compose・k8s）、`--system` は出力したブロックを `system <name> {}` で包み（openapi・db）、`wrangler` が出す system の名前を上書きし、compose と k8s では警告を出して無視する（k8s は namespace ごとに `deploy` を 1 つ書く）。`--service`（openapi）・`--database`（db）で仕様から作る service / database に名前を付け、`--granularity` で粒度（openapi は resource / operation、db は aggregate / table）を選ぶ。`--emit-bindings` で usecase → resource の対応を足し、`--emit-crud-decoration` は各 operation に CRUD の動詞も付ける（どちらも openapi の `--granularity resource` と db の `aggregate` でだけ効き、ほかの変換元と粒度では警告を出して無視する） |
| `apply <file>` | stdin の `.krs` を適用。ファイルにある `system` には混ぜ、ほかのブロックは種類と id が同じものを置き換え、残りは追記する（[下記](#karasu-apply-ブロックごとの扱い)） |
| `append <file>` | stdin の `.krs` を新しいトップレベルブロックとして末尾に追記 |
| `insert <parent-id> <file>` | stdin の `.krs` を指定ノードの最後の子として挿入 |
| `remove <node-id> <file>` | 指定 id のノードを `.krs` から in-place で削除 |
| `diff <before> <after>` | 2 つの `.krs` リビジョン間の差分 SVG を描画（どちらの側も `-` で stdin 可。`--view` で 1 つのビューを選ぶ） |
| `capabilities` | この CLI が受け付けるコマンド・フラグと、廃止した名前を一覧（skill やスクリプトからは `--json`。[下記](#karasu-capabilities-この-cli-が受け付けるもの)） |
| `reference [topic]` | この CLI に合う karasu の資料を Markdown で出力。topic を省くと topic の一覧（[下記](#karasu-reference-この版の資料を出す)） |
| `skill install [name]` | karasu の agent skill（省略時はすべて）を `.claude/skills/` か `--dir <path>` にコピー。Claude Code の plugin を入れられないエージェント向け（[下記](#karasu-skill-agent-skill-を入れる)） |
| `skill path [name]` | インストール済み CLI が skill を置いている場所を表示 |

`translate` と Unix パイプの `apply` を組み合わせると、インフラ側の変更を既存の
モデルに取り込めます。

```bash
# compose ファイルを変換して既存の deploy.krs にマージする
karasu translate --from compose docker-compose.yml | karasu apply deploy.krs
```

## `karasu apply`: ブロックごとの扱い

stdin の内容はすべてファイルに入ります。入らないものがあれば、それを知らせて
終了コード 1 で終わります。

コメントは例外です。ファイルにすでに中身があるとき、stdin のコメントが入るのは、丸ごと足す
ブロック・edge・行のすぐ上か中にあるときと、ファイルの一部を置き換えるものの中にあるとき
です。ほかのコメントは警告なしで省かれることがあり、それだけでは終了コードは変わりません。
ファイルのコメントは、置き換えられる部分の隣にあれば残り、中にあれば一緒に消えます。

| stdin のブロック | ファイルにあるとき | 無いとき |
|---|---|---|
| `system` | 混ぜる。`label` と `description` は stdin の値にし、タグ・アノテーション・`facets`・`link` は両方を残す（両方にあるアノテーションのパラメータは stdin のもの）。子・`boundary`・edge は 1 つずつ、置き換えるか足す。子は、種類によらず id で、その `system` の直下からだけ探す。ファイルにだけあるものは残る | 追記 |
| `service`・`client`・`domain`・`database`・`queue`・`storage` と、`system` の中の `user` | 丸ごと置き換える。stdin のトップレベルにあればファイルのどこにあっても、`system` の子ならその `system` の中で置き換える。どちらでも、ファイルのものと種類が同じで、stdin のほうに子・edge・boundary が無ければ、ファイルの中身を残し、ノード自身について書いたことだけを混ぜる | 追記 |
| `deploy`・`organization`・`boundary`・`facet` | 丸ごと置き換える | 追記 |
| `import`・`@import`・`legend` | そのまま | 足す |

- `system` の edge は、`#id` が同じか、両端・矢印・ラベルが同じなら、同じ edge と
  みなします。両端だけを書いた edge は、その間に同じ矢印の edge がファイルに 1 本でもあれば何も
  しません。手で足したラベルは残ります。
- `system` の子や edge は、stdin に無くても残ります。子は `karasu remove` で、edge は手で消します。
  丸ごと置き換えるブロックからは、stdin に無いものが消えます。
- ファイルか stdin に閉じていない括弧・コメント・文字列があるとき、stdin に構文エラーなどのパースエラーがあるとき、
  または結果に、いまのファイルへの `karasu check` では出ない
  エラーが出るときは、何も書きません。
- ファイルに 2 つあって置く場所を決められないブロックは、知らせて飛ばします。stdin に 2 つ
  あるときは、後のほうを飛ばします。
  ファイルの側のブロックに構文エラーがあって、終わりの位置が決まらないときも同じです。
  ほかは反映し、終了コードは 1 です。ただし、stdin の中の重複にはパースエラーになるものがあり
  （1 つの `system` の子どうしの id が同じ、同じ id の `facet` が 2 つ、など）、そのときは何も書きません。

## `karasu capabilities`: この CLI が受け付けるもの

CLI を呼ぶ skill やスクリプトは、版を決め打ちせずに、受け付けるものを CLI に
問い合わせられます。`karasu capabilities --json` の出力:

```json
{
  "schemaVersion": 1,
  "name": "karasu",
  "version": "0.8.0",
  "languageVersion": "1.0",
  "commands": [
    {
      "name": "render",
      "arguments": ["<file>"],
      "options": [
        { "flags": "-o, --output <path>", "long": "--output", "short": "-o", "takesValue": true }
      ]
    }
  ],
  "deprecations": [
    {
      "kind": "flag",
      "name": "--out",
      "command": "render",
      "replacement": "--output",
      "since": "0.8.0",
      "removal": "1.0.0",
      "status": "deprecated"
    }
  ]
}
```

（値は例です。）`skill` のように下にコマンドを持つコマンドは、それを同じ形で
`subcommands` に並べます。`schemaVersion` が変わるのは、フィールドの意味が変わるか無くなる
ときだけです。フィールドは版を上げずに増えることがあります。`--json` を付けない
と、同じ内容をプレーンテキストで出力します。

### 名前の変更と削除

CLI が名前を変えた・廃止したコマンドやフラグは、次の major リリースまで古い名前
でも動きます（CLI は 1.0.0 まで `0.x` で、それまでは古い名前を削除しません）。
古い名前で呼ぶと代わりが実行され、stderr に 1 行出ます:

```text
karasu: deprecated: 'render --out' -> 'render --output' (since 0.8.0, removal 1.0.0)
```

古い名前を削除する major リリース以降は、同じ形式で `karasu: removed:` から
始まる行を出して終了コード `1` で失敗します。呼び出し側は何を使えばよいかを
引き続き知ることができます。この行の形式は固定で翻訳しないので、エージェントは
`^karasu: (deprecated|removed): '(.+)' -> '(.+)' \(since (\S+), removal (\S+)\)$`
で照合できます。

## `karasu reference`: この版の資料を出す

`karasu reference` は、使っている CLI と同じコミットから作った karasu の資料を
出力します。エージェントや人が読む文法は、いつもこの CLI が受け付ける文法に
なります。ネットワークは要りません。

| topic | 内容 |
| --- | --- |
| `syntax` | `.krs` の文法 |
| `notation-cookbook` | よくある場面での `.krs` の書き方 |
| `tags-annotations` | タグとアノテーション。boundary や facet との使い分け |
| `diagnostics` | 診断（`KRS041` など）の意味と直し方 |
| `style` | `.krs.style` の文法 |

```bash
# topic を一覧する
karasu reference

# エージェントに読ませる文法を保存する
karasu reference syntax > syntax.md

# 診断を ID で引く
karasu reference diagnostics | grep KRS041
```

出力は資料の Markdown そのもので、前後に何も足しません。ロケールによらず英語です。
資料は長いので、エージェントに渡すときはファイルに保存してください。資料どうしは
`<topic>.md` の名前でリンクしているので、その名前で同じディレクトリに保存すれば
開けます。ほかのリンクは GitHub の karasu リポジトリを指します。知らない topic を
渡すと、topic の一覧を出して終了コード `1` で終わります。

## `karasu skill`: agent skill を入れる

CLI は karasu の agent skill（[`karasu-skills`](https://www.npmjs.com/package/karasu-skills)
パッケージ）を同梱しているので、Claude Code に限らず、skill のディレクトリを読む
エージェントならどれでも使えます:

| Skill | 何をするか |
| --- | --- |
| `karasu-author` | 自分のシステムのモデルを、会話しながら 1 層ずつ作り・更新する。変更のたびに `karasu check` で検証する |
| `reverse-architecture` | 既存のリポジトリをリバースエンジニアリングしてモデルにする。[ガイド](../guide/reverse-engineering-with-ai.ja.md)を参照 |

```bash
# すべての skill を ./.claude/skills にコピー
npx karasu skill install

# 1 つの skill を、エージェントが skill を読むディレクトリにコピー
npx karasu skill install karasu-author --dir .agents/skills
```

skill は `<dir>/<name>/` に入ります。karasu の資料は、CLI の
[`karasu reference`](#karasu-reference-この版の資料を出す) から読みます。
インストール済みの skill は上書きしません。`--force` を付けると、この CLI が
持つ版で置き換えます。コピーせずにエージェントに場所を教えたいときは
`karasu skill path <name>` で場所を表示できます。

Claude Code では代わりに plugin を入れてください。`/plugin` メニューから更新できます:

```text
/plugin marketplace add kompiro/karasu
/plugin install karasu@karasu
```

## 関連項目

- [アプリの使い方](app.ja.md) — `karasu serve` とプレビューペインを共有する
  グラフィカルなプレビュー / プレイグラウンド。
- [GitHub Actions 連携](../github-actions.md) — `karasu render` で CI 上に図を
  生成する。
- [コアコンセプト](../concepts.ja.md) — 各ビューが描画する論理 / 物理 / 組織の
  3 次元。
- [構文リファレンス](../spec/syntax.ja.md) と
  [タグ・アノテーション](../spec/tags-annotations.ja.md) — CLI がパースする `.krs`
  言語。
