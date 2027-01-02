---
id: TPL-3137
title: "バンドルした配布物の notices は、バンドルに入る workspace パッケージの依存まで数える"
status: active
date: 2026-10-13
applicable_to:
  - "他の workspace パッケージをソースごとバンドルして配布する成果物（esbuild / Vite のバンドル）"
  - "パッケージマネージャの依存一覧から THIRD_PARTY_NOTICES などのライセンス表記を生成する仕組み"
known_consumers:
  - karasu-cli
  - karasu-vscode
  - app
discovered_from:
  - issue: "#3137"
  - root_cause_adr: "ADR-1320"
  - root_cause_file: "scripts/ci/generate-third-party-notices.ts"
related_to:
  - TPL-1681
topic: build
scope:
  packages:
    - cli
    - vscode
    - app
---

# TPL-3137: バンドルした配布物の notices は、バンドルに入る workspace パッケージの依存まで数える

## 観点

配布物の notices（`THIRD_PARTY_NOTICES.md`）は、**配布するパッケージの依存一覧** ではなく **バンドルに入るコード** に対して評価する。workspace パッケージをソースごとバンドルすると、その workspace パッケージの依存もバンドルに入る。依存一覧を作るツールは workspace の境界で止まることがあり（`pnpm licenses list` は `workspace:` の先を辿らない）、そのとき notices は黙って欠ける。

同じ理由で、依存一覧を **名前** で引くと別のパッケージに当たることがある。monorepo の root と配布パッケージが同じ名前を持つと、root だけの依存が notices に混ざる。

## 想定される失敗モード

- workspace パッケージ（core 等）が後から prod 依存を持ち、それをバンドルする全ての配布物の notices から、その依存の LICENSE 全文が抜ける（#3137: CLI・CLI に同梱した app・VS Code 拡張の 3 つで `smol-toml` などが抜けていた）
- バンドルのために workspace パッケージを devDependencies に置き（esbuild の `--alias`）、`--prod` の一覧から丸ごと外れる
- 設計時に「バンドルする workspace パッケージは npm 依存ゼロ」と確認して終わり、依存が増えたときに再確認する仕組みが無い（ADR-1320）
- `--filter <name>` が同名の private root にも当たり、配布していない依存が notices に載る（#3137: CLI の notices に root の `@resvg/resvg-wasm`）

## チェックリスト

- [ ] 配布物がバンドルする workspace パッケージを列挙し、その prod 依存が notices に載っているか（dependencies だけでなく、alias でバンドルする devDependencies も見る）
- [ ] notices の生成器は、バンドルする workspace パッケージを手で列挙せず、依存グラフかバンドルの中身から求めているか
- [ ] 依存一覧を引くとき、パッケージを名前でなくディレクトリで指しているか（同名の root やパッケージに当たらないか）
- [ ] 実際の tarball / `.vsix` の notices を、バンドルに入る既知の第三者パッケージ名で検査するテストがあるか [guard: `packages/vscode/pack/vsix-notices.test.ts`, `packages/cli/pack/serve-from-tarball.test.ts`]

## 既知の対処パターン

- 生成器が `workspace:` の依存を辿り、到達したパッケージのディレクトリを `--filter <dir>` で並べて 1 回で一覧する（#3137 で実装。pnpm は相対パスの `--filter` しか照合しないので、パッケージのディレクトリから相対で渡す。対象パッケージ自身は devDependencies も辿り、辿った先は devDependencies を辿らない。peerDependencies と optionalDependencies はバンドラが解決するので、どちらでも辿る。pnpm は一致しない `--filter` を黙って捨てて exit 0 で終わるので、`pnpm ls` で選ばれたプロジェクトを照合し、漏れたら落とす）
- esbuild の metafile から出力に寄与した `node_modules` 配下のパッケージを数え、notices と照合する。Vite のバンドルには使えない（#3137 で検討し、生成には採らなかった）
- 照合するパッケージは手で並べず、出荷するバンドルから読む（#4014）。esbuild のバンドルは minify していなければ各モジュールの前に、行頭から `// <path>` のコメントを書く（`.json` などスクリプト以外のモジュールにも書き、パスは空白を含んでもエスケープしない）ので、バンドルを `@babel/parser` で構文解析して本物の行コメントだけを拾い（テンプレートリテラルやブロックコメントの中の `// ` の行は読まず、解析できなければテストを失敗させる）、コメントの残り全部をパスとして読み、ビルドしたディレクトリから引いて実在するファイルに当たるものだけをモジュールとして数え、そのパスが指す `node_modules/<name>/package.json` から名前と版を取る。`node_modules` の中を指すのに実在しないコメントがあればテストを失敗させる。Vite のバンドルは同じ設定でメモリ上にもう一度ビルドし、出荷したファイルとバイト単位で一致することを確かめてから、chunk の `modules` と、スタイルシートの `@import` / `@reference` / `@plugin` / `@config` が指すパッケージ（読み込んだスタイルシートがさらに指す先も）を読む。スタイルシートは正規表現で拾わず、Vite が持つ PostCSS で構文解析して本物の at-rule だけを読む（コメントや文字列の中の `@import` は数えない。`url()` は引用符の有無や中のコメント、CSS のエスケープも読み、`//` で始まる URL は外部として飛ばす）。指す先は自前で引かず、同じビルドの解決済み設定から Vite の resolver を作って引く。`@import` / `@reference` は `@tailwindcss/vite` と Vite の CSS プラグインが使う設定（`extensions: [".css"]`、`mainFields: ["style"]`、`conditions: ["style", "development|production"]`、`tryIndex: false`、`preferRelative: true`）で、`@plugin` / `@config` は `@tailwindcss/vite` と同じくビルドの `resolve` 設定で引く。これで alias（`@/`）、`./` の無い隣のファイル、拡張子の省略、`exports` の条件とワイルドカード、`/` で始まる root からのパスが、ビルドと同じ先に当たる。引いた先が `node_modules` の中ならそのパッケージを数え、何にも当たらなければテストを失敗させる。notices も見出しの形だけで読まず、生成器が書く並びで読む: 項目は「`## <name>@<version>`、空行、`License: `」で、ライセンス本文はコードフェンスの中にある。フェンスの中の見出しは数えず、フェンスの中でフェンスの記号だけの行は、空行の後に終わり・次の項目・上流の notices の行が続くときだけフェンスを閉じる（ライセンス本文がフェンスの記号だけの行と空行の後に項目の並びを丸ごと書いていると、項目として読んでしまう。生成器が本文をエスケープしないので、ここは区別できない）。Vitest の中では `NODE_ENV=test` が Vite のビルドに入るので外す。chunk が複数になると rolldown が付ける chunk 名が作業ディレクトリで変わるので、ビルドはパッケージのディレクトリに移ってから走らせる。照合したバンドルの集合が、配布物に入るスクリプト（`.js` / `.cjs` / `.mjs`）の全部と一致することも確かめる。worker は chunk がモジュールを列挙しないので、出たら読まずに落とす

## 関連テスト

- `scripts/ci/generate-third-party-notices.test.ts`（`bundledWorkspaceDirs`）: 対象パッケージは devDependencies も辿る、辿った先は devDependencies を辿らない、peerDependencies と optionalDependencies も辿る、循環で止まる、link が無ければ落ちる、を fixture で検査する。`directoryFilters` と `unselectedDirs` で、`--filter` のパスの形と、pnpm が選ばなかったディレクトリの検出を確かめる。実 repo でも CLI から core / i18n に届き、workspace root に届かないことを確かめる
- `packages/cli/pack/serve-from-tarball.test.ts`（`pnpm --filter ./packages/cli run test:pack`）: 実際の tarball の notices に `smol-toml` が載ることを検査する。`dist/index.js` と同梱した app（`dist/app/`）の各バンドルについて、中に入った第三者パッケージをバンドルから読み、それぞれの notices に同じ版で載ることを確かめる。root の依存のうち、バンドルする workspace パッケージのどれも宣言しないもの（今は `@resvg/resvg-wasm`）が載らないことも見る。tarball に入るスクリプトが、照合した `dist/index.js` と app の chunk だけであることも確かめる。読み方は `scripts/ci/bundled-packages.ts` にあり、`scripts/ci/bundled-packages.test.ts` が fixture で確かめる。数えないもの: スタイルシートの `url()` が指すパッケージのファイル（フォントや画像）、`?url` で取り込んだスクリプト以外のファイル、依存が自分の dist に取り込んだ別パッケージのコード、`@plugin` / `@config` が指すローカルの JavaScript が読み込むパッケージ（そのファイルは読まない）、外部化してバンドルに入らない依存、バンドラが差し込むコード（rolldown の runtime、Vite の modulepreload polyfill、esbuild の helper。モジュールの id が `node_modules` の外にあるので、どのパッケージにも当たらない）、バンドラが定数として呼び出し側に畳み込んだパッケージの値（そのモジュールは出力に何も書かないので chunk の `modules` に残らない）。Tailwind が Vite の resolver で引けないときに使う自前の resolver でしか引けない指定は、数えずにテストを失敗させる。照合は「バンドルに入ったものが notices にある」向きだけで、notices の余分は root だけの依存しか見ない。worker（`new Worker(new URL(…))` と `?worker` の import）は数えずに落とすので、足すときはこの検査を広げる
- `packages/vscode/pack/vsix-notices.test.ts`（`pnpm --filter karasu-vscode run test:pack`、CI では `Build (vscode)` の後）: `vsce package --no-dependencies` で `.vsix` を作って展開し、`out/extension.js`・`out/server.js`・`out/webview/viewer.js` に入った第三者パッケージが、`.vsix` の notices に同じ版で載ることを検査する。`.vsix` に入るスクリプトがこの 3 つ（webview は build の chunk から求める）だけであることと、root だけの依存が載らないことも CLI と同じ形で見る。数えないもの: スタイルシートの `url()` が指すパッケージのファイル（フォントや画像）、`?url` で取り込んだスクリプト以外のファイル、依存が自分の dist に取り込んだ別パッケージのコード、`@plugin` / `@config` が指すローカルの JavaScript が読み込むパッケージ（そのファイルは読まない）、外部化してバンドルに入らない依存、バンドラが差し込むコード（rolldown の runtime、Vite の modulepreload polyfill、esbuild の helper。モジュールの id が `node_modules` の外にあるので、どのパッケージにも当たらない）、バンドラが定数として呼び出し側に畳み込んだパッケージの値（そのモジュールは出力に何も書かないので chunk の `modules` に残らない）。Tailwind が Vite の resolver で引けないときに使う自前の resolver でしか引けない指定は、数えずにテストを失敗させる。照合は「バンドルに入ったものが notices にある」向きだけで、notices の余分は root だけの依存しか見ない。worker（`new Worker(new URL(…))` と `?worker` の import）は数えずに落とすので、足すときはこの検査を広げる

## 関連 TPL

- [TPL-1681](TPL-1681-publishable-tarball-completeness.md): tarball に **どのファイルが入るか**（notices ファイルが入ること自体を含む）を扱う。本 TPL は notices ファイルの **中身** がバンドルに入るコードを覆っているかを扱う
