# core の parser を Rust / wasm に移し、描画へ進むかを決める

- **日付**: 2026-12-24
- **ステータス**: 検討中（確認 1 と 2 は 2026-12-24 に合意。段階 3 へ進む）
- **関連**:
  - 引き金 Issue: [#4257](https://github.com/kompiro/karasu/issues/4257)
  - 関連 ADR: [ADR-1314](../adr/1314-krs-spec-v1-freeze.md)（言語の版と TS API の約束）、[ADR-1805](../adr/1805-resvg-wasm-png-rasterization.md)（Workers での wasm の先例）、[ADR-3818](../adr/3818-trial-pr-keeps-issue-open.md)（試験の記録の残し方）
  - 関連 TPL: [TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md)、[TPL-1415](../test-perspectives/TPL-1415-shared-vocabulary-dual-representation.md)、[TPL-1480](../test-perspectives/TPL-1480-consistency-check-triggers-on-both-sides.md)、[TPL-2598](../test-perspectives/TPL-2598-fence-corpus-must-reach-the-limit.md)、[TPL-2707](../test-perspectives/TPL-2707-lexer-must-not-drop-what-the-parser-must-refuse.md)
  - コード: `packages/core/src/lexer/`、`packages/core/src/parser/`、`scripts/render-equivalence/`

## 背景・課題

アーキテクチャの移行を、どこまでコーディングエージェントに任せられるかを経験したい。題材として、`packages/core` の
parser を TypeScript（以下 TS）から Rust に移して wasm で動かす。性能の改善は副次的な目的とする。

決めたいことは 3 つある。

1. 人が 1 行ずつ読まなくても、移植が正しいと判断できる方法
2. エージェントが自分で進めてよい範囲と、止まって kompiro に聞く条件
3. parser が終わった時点で、続けるかやめるかを決める基準

言語は Rust に決まっている（kompiro、2026-12-24）。parser の完了でいったん止まり、結果を見て続きを決めることも決まっている。

**これは spike で、`main` には入れない**（kompiro、2026-12-24）。この文書を含むすべての変更を `spike/wasm-rust` に集める。

kompiro が見る節目は 3 つで、この文書では次のように呼ぶ。

- **確認 1**: この文書に合意する
- **確認 2**: parser の移植が終わり、続けるかを決める
- **確認 3**: 描画の移植が終わり、spike の結論を出す

## 現状（インベントリ）

| 観点 | 現状 |
| --- | --- |
| 移植の対象 | `lexer/` と `parser/` のテスト以外で約 7,400 行。`resolver/edge-target.ts` と `resolver/edge-endpoint.ts`（465 行）、`spec/`、`style/`、`builtins/`、`formatter/quote-id.ts`、`formatter/quote-string.ts` の一部にも依存する |
| 移しても TS に残るもの | `parser/reference-validation.ts`、`node-path.ts`、`cyclic-dependencies.ts`、`physical-ref-validation.ts`（計 1,728 行）と、`resolver/edge-target.ts`、`resolver/edge-endpoint.ts`（計 566 行）。合わせて 2,294 行。`fs/import-resolver.ts` が、import を合わせた後のモデルで索引と参照の検査をやり直し、`view/`、`renderer/`、`compile/` も使う |
| 入口 | `Parser.parse` と `StyleParser.parse`。どちらも同期で、`ParseResult`（値と診断）を返す |
| lexer の利用者 | parser のほかに、`formatter/`（`formatter.ts`、`tag-literal.ts`、`quote-id.ts`）、`style/edge-endpoint-literal.ts`、`translate/identifier.ts`。`KRS_KEYWORD_NAMES` は公開 API でもある |
| 動く環境 | Node（CLI、VS Code 拡張、LSP サーバー）、ブラウザ（app、`karasu serve` が配る app）、制限付きのブラウザ（VS Code の webview、nest の gallery の viewer）、Cloudflare Workers（`functions/`、`packages/nest`） |
| 既存のテスト | core の 271 ファイルのほとんどが内部のモジュールを直接 import する。そのままでは Rust を検査しない |
| 使える検査 | `scripts/render-equivalence/` が全 examples と受け入れテストの fence の SVG、診断、整形結果を 2 つの checkout で比べる |
| 開発環境 | devcontainer に Rust は入っていない |

所要時間。A は 715 ノードの実モデル（186 KB、`reports/` にあり repo には無い）、B は `generateLargeModel()` の既定の出力
（265 KB、`packages/core/src/renderer/fixtures/large-model.ts`）。測った時々で 1〜2 割ほど動く。

| 処理 | A | B |
| --- | --- | --- |
| `Parser.parse`（中央値） | 8.0 ms | 17.8 ms |
| `ParseResult` を JSON から復元（中央値、決まったフィールドの `Map` / `Set` だけを作り直す） | 1.2 ms | 3.7 ms |
| 同じ復元を `JSON.parse` の reviver で全体に行う（中央値） | 6.7 ms | 20.8 ms |
| `compile`（system ビュー、最良値） | 36 ms | 69 ms |
| `buildAllViewsSvg`（最良値） | 886 ms | 測っていない |

**parser だけを移しても、利用者が感じるほど速くはならない。** 時間の大半は描画にある。parser を先にするのは、入力と
出力が単純で、進め方を試しやすいからである。

AST をそのまま JSON にすると、次の 4 つが失われる。

- `Map` と `Set`。索引（`nodePathIndex` など 9 つのフィールド）が空のオブジェクトになる
- `-0` と `Infinity`。`.krs.style` の `-0px` と桁の多い数値が作る値で、`0` と `null` になる
- 値が `undefined` のプロパティ（`properties.description`、`label` など）
- 共有参照。複数の edge が同じ `target` 配列を指し、`nodePathRanking` の path が `nodePathIndex` と同じ配列を指す

## 制約・前提

- `.krs` / `.krs.style` の言語は変えない。Rust 版は TS 版の動作を、バグも含めて再現する
- `compile()` は同期 API のまま保つことを目指す。wasm の初期化に非同期の手順が要るなら、公開 API の変更になるので kompiro に聞く
- Workers では、実行時に受け取ったバイト列から wasm をコンパイルできない。`functions/_lib/share-raster.ts` と同じく、`.wasm` を
  モジュールとして import する。ブラウザの main thread は、大きいモジュールの同期コンパイルを制限することがある
- VS Code の webview の CSP（`packages/vscode/src/webview-html.ts`）には `'wasm-unsafe-eval'` が無く、このままでは wasm の
  コンパイルが拒否された。`spike/wasm-rust` に限って足す（kompiro、2026-12-24）。`eval` は拒否のままになる。gallery の viewer は
  `connect-src 'none'` なので、別ファイルの wasm を取得できない
- lexer は Unicode の文字の分類（`\p{L}`、`\p{M}`、`\p{N}`、`\p{scx=…}`）を、`parser/link-url.ts` は `new URL()` を使う。Rust の標準
  ライブラリにはどちらも無い
- 変更は `spike/wasm-rust` に置き、`main` と配布物を変えない。配布したくなったら、別の Issue と設計から始める
- 対象外: `translate`、LSP サーバー、app の UI、CLI のコマンド

## 検討した選択肢

### 進め方

| 案 | 内容 | 判断 |
| --- | --- | --- |
| **A. 検査を先に作り、単位ごとに移す** | TS 版を正解とする一致検査を先に作り、lexer から順に、不一致が 0 件になるまで直す | **採用** |
| B. 一度に書き換える | parser から描画までをまとめて移し、最後に比べる | 不一致の原因がどの層にあるか分からず、途中でやめたときに残るものが少ない |
| C. TS から Rust へ機械変換する | 変換器を作り、出力を直す | union 型と `Map` を多用するコードに使える変換器を作ることが、移植とは別の大きな仕事になる |

### parser の境界

| 案 | 内容 | 判断 |
| --- | --- | --- |
| **A. `ParseResult` を JSON で返す** | 値、索引、診断をまとめて 1 回で渡す | **採用**。`Map` / `Set` は組の配列にし、決まったフィールドだけを復元する。復元は TS 版の parse の 2 割ほどで、比べやすい |
| B. token 列を返す | lexer だけを wasm にする | 境界を越えるデータが増え、構文の処理は TS に残る |
| C. AST を wasm の中に置き、必要な値だけ取り出す | 変換の費用を避ける | 下流の全モジュールが AST を直接読むので、TS 側の書き換えが描画まで広がる |

描画まで進むなら、AST を渡す境界は最終形ではない。段階 3 で、抽出済みのビューと解決済みのスタイルを渡す境界を設計し直す。

## 現時点の方針

**一致検査を先に作り、それに通ることをエージェントの完了条件にする。** 人が見るのは移植したコードの各行ではなく、
検査が信用できるかと、確認 2 の数字である。

### 「一致」の定義

同じ引数を渡したとき、正規化した `ParseResult` が等しいこと。引数はソースだけでなく、`Parser.parse` の `filePath`、
`StyleParser.parse` の `sheetId` と `filePath` を含む。

- 比べるもの: AST のすべての値（`-0` と `Infinity` は印を付けた形で渡し、復元した値を比べる）、`Map` / `Set` の中身と**挿入順**、配列の順、診断の code、重大度、params、順序、位置
- 位置（`offset`、`column`）は、TS 版と同じく UTF-16 の単位で比べる。Rust の文字列は UTF-8 なので、絵文字と日本語を含む入力で必ず確かめる
- 入れ子は 1,000 段まで一致を求める。TS 版の限界は構文と環境で変わる（Node 24.18 で、`domain` は 1,300 段を処理して 1,600 段で
  `RangeError`、`team` は 2,500 段を処理する）。期待値は `--stack-size` を広げたプロセスで作り、TS 版のスタック切れを正解に
  しない。1,000 段を超える入力は比べず、Rust 版が値かエラーを返し、次の parse が正しく動くことだけを確かめる
- Unicode の版は、期待値を作る Node の版にそろえる（Node 24.18 は Unicode 17.0）。JS のエンジンごとに版が違い、TS 版の
  結果も環境で変わりうるので、比べる相手をこの Node に固定する
- **許す例外**（kompiro、2026-12-24）: 対にならないサロゲートを含むソースは比べず、Rust 版が panic しないことだけを確かめる。
  仕様（`docs/spec/syntax.md` の「Other non-ASCII」）は、タグの中などでこれを書かれたまま保つと定めるが、Rust の文字列では
  表せない。UTF-8 のファイルからは生じず、JS の文字列を直接渡したときだけ起きる。配布しない spike なので、
  結論に制限として書くだけにする
- lexer の単位では、token 列（trivia を含む）と、TS 側が直接使う関数（`isBareWord`、`isIdentStart` など）と予約語の表を比べる
- 次の 2 つは、JSON で表せないので正規化で落とす。落とした影響は、parser を差し替えて既存のテストを走らせて確かめる
  - `undefined` のプロパティは、無いプロパティと同じとみなす
  - 共有参照は比べない。配列の共有に頼る処理が見つかったら、アダプターで復元する
- 入力の名前をキーに持つ記録（スタイルの `properties`、`declarationLocs`、`valueNodes`、`annotationParams` など）はキーの順も比べる。
  出力と診断の順がこれで決まるため。項目が決まっているオブジェクトのキーの順は比べない（kompiro、2026-12-24）

TS に残るモジュール（上の表）は、同じ処理を TS と Rust で二重に持つ。索引と参照の検査は、一致検査が同じソースについて両方の
結果を比べることで縛る（TPL-1415）。

Rust の標準ライブラリに無いものは、次のように補う。

- 文字の分類は、期待値を作る Node から範囲の表を生成して crate に入れる。表を作り直すスクリプトも置く
- URL の検査は、アダプターが TS の `isSafeLinkUrl` を wasm に渡し、Rust から呼ぶ。URL の crate を足さずに済み、判定も同じになる

**許す差は、上の例外のほかは 0 件から始める。** 差を 1 件でも許すには kompiro の了解が要り、この節に理由を書き足す。

### 検査の入力

| 種類 | 作り方 |
| --- | --- |
| 実際のモデル | `scripts/render-equivalence/inputs.ts` の `buildManifest`（examples と AT の fence）と、大きな合成モデル |
| 既存テストの入力 | 既存のテストを走らせ、`Parser.parse` / `StyleParser.parse` / 各 lexer に渡った引数をすべて記録する。全コードポイントを 1 つずつ渡すテスト（`lexer-discard.test.ts` など。約 280 万件）は記録せず、全コードポイントの検査として別に走らせる。構文エラーの入力も手に入る |
| 壊した入力 | 上の 2 つに、固定した乱数の種で、削除、入れ替え、途中での切断、絵文字、日本語、CRLF、`-0px`、桁の多い数値の挿入と、深い入れ子を加える。切る位置はコードポイントの境目にそろえる。lexer が不正な文字を黙って捨てないこと（TPL-2707）は、この入力が確かめる |

重複を除き、入力の種類ごとに、ハッシュで 1 割を**非公開**に分ける。実装役には、非公開の入力について不一致の件数だけを知らせる。

非公開の入力に不一致があれば、確認役が原因を言葉で説明し、同じ原因の最小の入力を新しく作って報告する。進行役がそれを公開の側に足す。元の入力は
見せない。見せるしかないときは、その入力を公開の側に移し、移した件数を確認 2 で報告する。

実装役が読めるのは、公開の入力と、その期待値だけである。分け方の種（ハッシュに混ぜる値）、非公開の入力、その期待値は、
実装役の worktree の外に置き、依頼文にも書かない。これも事故を防ぐためのもので、探せば読めることは防がない。

検査そのものも、移植の前に確かめる。TS 版どうしの比較が全件一致すること。さらに、診断の順序、UTF-16 の位置、`Map` の
挿入順、AST の値のそれぞれにわざと誤りを入れ、どれも検出すること（TPL-2598）。

### 役割と、変えてはいけないもの

| 役 | すること | 制限 |
| --- | --- | --- |
| 進行役（1 セッション） | 一致検査、差し替えのスクリプト、workflow を作る。単位を選ぶ、検査を走らせる、コミットする、進捗を #4257 に書く | 移植のコードとアダプターを書かない |
| 実装役（subagent） | 1 単位を移植し、公開の入力の不一致を 0 件にする。アダプターも書く | 検査、期待値、TS 版を変えない |
| 確認役（実装の文脈を持たない subagent） | 非公開の入力の不一致、特定の入力だけを通す分岐、`unsafe`、panic しうる箇所を探す。アダプターの復元の処理も見る | 読み取りだけ |

実装役の書き込みは Claude Code のフックで `packages/core-wasm/` に絞る（`.claude/agents/wasm-porter.md`。会話の開始後に足した定義は
読み込まれないので、そのときは同じ規則を依頼文で渡し、終わった後に全ツール呼び出しを `scripts/wasm-parity/replay-guard.ts` で同じ検査に通す）。期待値は、実装役の worktree の外で、基準コミットの
TS 版から毎回作る。どちらも事故を防ぐためのもので、悪意に対する境界ではない。

並列にはしない。後の単位は、前の単位の型と出力に依存する。

### 止まって kompiro に聞く条件

- 同じ原因の不一致（公開の入力か、確認役が説明した原因）が 3 回直しても残る
- 許す差を増やしたい、または境界、入口の API、比べる規則を変えたい
- 対象の環境のどれかで wasm を読み込めない、または読み込むために CSP の変更か API の非同期化が要る
- 新しい外部 crate を、`wasm-bindgen`、`serde`、`serde_json` のほかに足したい

TS 版のバグを見つけたときは止まらない。Rust 版は TS 版に合わせ、修正は [decisions.md](../process/decisions.md) に従って別に扱う。

### 確認 2 の基準

| 項目 | 続ける条件 |
| --- | --- |
| 一致 | 公開、非公開とも不一致 0 件。許す差は確認 1 で了解した例外だけ |
| 読み込み | 移植した本物の wasm が、「動く環境」のすべて（tarball と `.vsix` を含む）で読み込め、同じモデルを parse できる |
| 差し替えの証明 | Rust 側にわざと誤りを入れると、下の 2 行の検査がどちらも落ちる |
| 既存のテスト | parser を差し替えて、core の全テストが通る |
| 下流の出力 | parser を差し替えても、SVG、診断、整形結果に差が無い。examples は import を合わせる経路を通り、索引と参照の診断を TS が作り直すので、Rust の索引の誤りは現れない。その部分は一致検査、core のテスト、AT の fence が受け持つ |
| 速度 | `ParseResult` の復元を含む parse の中央値（25 回）が、同じ機械の Node で、上の B のモデルで TS 版の 1.5 倍以内 |
| 大きさ | 追加される wasm と glue が gzip 後 300 KB 以内 |
| 追従 | 1 週間分以上の `main` の変更を、人の手を借りずに取り込める |

速度の倍率と大きさの上限は、Rust 版の実測に基づかない値で、確認 1 で基準として合意した（kompiro、2026-12-24）。

報告には、上の表に加えて、kompiro に聞いた回数、やり直した回数、使った token、検査が見逃して後で見つかった誤りを書く。

選ぶのは次の 2 つである。どちらでも `main` には入れない。

- **描画へ進む。** 段階 3 の設計から始める
- **ここで終える。** 結論を #4257 に書く

結論には、もし本番に使うなら何が要るかも書く。わかっている費用は、TS に残る索引と検査（2,294 行）と lexer の保守が二重になることである。

### ブランチの使い方

- 作業は `spike/wasm-rust` から切ったブランチで行い、`spike/wasm-rust` を base にした PR でマージする
- 確認 1〜3 に当たる PR は kompiro が判断する。間の PR は、一致検査と workflow が通れば進行役がマージする
- base が `main` でない PR には CodeRabbit と `main` 向けの CI が走らない。代わりに段階 1 の workflow と確認役が見る

### 実装の指針

**段階 1: 検査と骨組み（移植はしない）**

1. `rust-toolchain.toml` で版を固定した Rust を rustup で入れるスクリプトを足す。devcontainer は `main` の checkout
   から作られるので、イメージ（`.devcontainer/Dockerfile`）は変えない
2. 固定値を返すだけの wasm を、確認 2 の上限（gzip 後 300 KB）に届く大きさまで、圧縮の効きにくい中身で膨らませて、上の「動く環境」のすべてで読み込む。app と `functions/` は、
   `spike/wasm-rust` への push がデプロイする preview で確かめる。preview の workflow は Rust をビルドしないので、`.wasm` もコミットする。`packages/nest` の Worker と
   viewer は `wrangler dev` で確かめる。CLI、`karasu serve` の app（`.wasm` の
   MIME type が今は無い）、拡張、webview、LSP サーバーは、開発時の配置だけでなく、tarball と `.vsix` でも
   確かめる（TPL-1024）
3. `scripts/wasm-parity/` に一致検査を作り、検査そのものを確かめる
4. `spike/wasm-rust` への push と、それを base にする PR で走る workflow を足す。`main` 向けの CI はどちらでも走らないので、一致検査、`cargo test`、clippy に加えて、
   core のテスト、typecheck、lint、knip を走らせる。結果は Rust、TS のどちらの変更でも変わるので、パスで絞らない（TPL-1480）

**段階 2: parser を移す**

5. 次の順に移す。各単位は、公開、非公開とも不一致 0 件で完了とする
   1. `lexer/lexer.ts`
   2. `.krs` の構文と、`parser/finalize-file.ts` 以下の索引と参照の検査。`Parser.parse` は両方を終えた値しか返さないので、
      1 つの単位にする。途中の進み具合は、不一致をフィールドごとに数えて見る
   3. `lexer/style-lexer.ts` と `parser/style-parser.ts`
6. JSON から `ParseResult` を復元するアダプターを `packages/core-wasm/` に作り、`Parser.parse` と `StyleParser.parse` の中身だけを
   アダプターの呼び出しに置き換えた checkout を作るスクリプトを足す。同じファイルのほかの export（`computeSpecificity` など）は残す。core のテストと `render-equivalence`（`--head-dir`）は、どちらも
   その checkout で走らせる。vitest の設定や環境変数での切り替えは `render-equivalence` の子プロセスに届かない。段階 1 の workflow にも足す。
   lexer を直接使う箇所は TS 版のまま残し、二重に持つ語彙は一致検査で縛る（TPL-1415）
7. 週に 1 回と確認 2 の直前に `main` を merge し、期待値を作り直す。新しい不一致を、追従の作業一覧として扱う
8. 確認 2 の報告を #4257 に書き、この文書に結果を足す。`main` に決定を残さないので、ADR には昇格させない

**段階 3: 描画（確認 2 で進むと決めたときだけ）**

9. 先に TS 版の `buildAllViewsSvg` の内訳を測る。TS のままで大きく縮むなら、そのことを報告してから進むかを決める
10. [描画の Design Doc](./rust-core-rendering.md) に従って移す。JS の丸めには合わせず、数値は許容誤差つきで比べる（kompiro、2026-12-24）
11. 確認 3 の結論を #4257 に書いて閉じ、`spike/wasm-rust` を消す（`docs/process/spike.md`）。残したい証拠は先に Issue へ写す

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: 確認 2 まで無い
- ドキュメント更新: 確認 2 まで無い
- AT: 段階 1 と 2 は利用者の操作を変えないので足さない。上の自動の検査を受け入れの基準とする
- 着手の時期: 確認 1 の後すぐに始める。`main` に入れないので、リリースや `main` で進む PR を待たない。`spike/wasm-rust` を切った
  コミット（991bc0f0f）を最初の基準にし、core を変える PR（[#4251](https://github.com/kompiro/karasu/pull/4251) など）は手順 7 で追う

## 未解決の問い / 決めないこと

- wasm の読み込み方（JS に埋め込むか、別ファイルにするか、環境ごとに入口を分けるか）。段階 1 の骨組みで測って決める
- 描画の移植の順序と境界。[段階 3 の Design Doc](./rust-core-rendering.md) で決める
