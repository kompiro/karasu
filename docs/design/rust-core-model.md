# ビューの抽出とスタイルの解決を Rust / wasm に移す（spike の段階 4）

- **日付**: 2026-12-25
- **ステータス**: 8 単位の移植は完了、差分の図の移植も完了（どちらも kompiro が 2026-12-25 に決定。この文書の中身は進行役の案）
- **関連**:
  - 引き金 Issue: [#4257](https://github.com/kompiro/karasu/issues/4257)
  - 前の段階の設計: [rust-core-rendering.md](./rust-core-rendering.md)、[rust-core-migration.md](./rust-core-migration.md)。役割、非公開の入力、止まって聞く条件は、この文書で変えない限りそちらに従う
  - 関連 TPL: [TPL-2598](../test-perspectives/TPL-2598-fence-corpus-must-reach-the-limit.md)、[TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md)
  - コード: `packages/core/src/view/`、`packages/core/src/resolver/style-resolver.ts`、`packages/core/src/compile/compile.ts`、`packages/core/src/renderer/drill-down-svg.ts`

## 背景・課題

段階 3 で描画は Rust に移った。抽出済みのビューと解決済みのスタイルは、いまも TypeScript（以下 TS）が作り、ページごとに
JSON で渡している。渡す項目を選ぶコード（`packages/core-wasm/src/page.js`）は、Rust が読む項目を JS 側でもう一度書いたもので、
両者のずれは検査でしか見つからない。

段階 3 では、次の 3 つに気づくのが遅れた。今回は最初から手当てする。

1. 境界の形を後回しにし、ページごとにモデル全体を渡していた
2. core の既存のテストを、差し替えた状態で走らせるのが最後になった
3. 入力の届かない規則を、移植の後のレビューで見つけた

## 現時点の方針

### 境界

**モデルを 1 度だけ渡し、抽出、スタイルの解決、描画を Rust の中で続けて行う。** 答えは SVG と、診断などのデータだけにする。

| 入口      | 渡すもの                                                     | 返すもの                                                                      |
| --------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `compile` | 取り込み済みの `KrsFile`、利用者のスタイルシート、表示の設定 | SVG、診断、スタイルの警告、カードのメタデータ。組織図では解決済みのスタイルも |
| `bundle`  | 同じ。`buildAllViewsSvg` など 1 枚にまとめる書き出し         | SVG、診断、スタイルの警告                                                     |
| 表        | `KrsFile` と表の設定                                         | CRUD の表と、チームの依存の一覧                                               |

- モデルは、入れ子ではなくノードと線の表にして渡す。TS は同じ線や同じ保管場所かどうかを、値ではなくオブジェクトで見分ける箇所が
  あるので、共有を失わない形にする
- 組み込みのスタイルシートは Rust が持つ。1 回の呼び出しごとに渡すと、モデルより大きい
- 並べ替えに使う `localeCompare` は、ホストの関数を呼ぶ。`is_safe_link_url` と同じ形である。Rust で作り直すと、言語ごとの順の表を
  抱えることになる

### 範囲

- 移す: `extractView`、`extractEntityView`、`extractModelDeployView`、`extractOrgView`、`extractCrudMatrix`、
  `extractTeamDependencies`、`resolveStyles` と `pageStyles`、`compile()` と書き出しの組み立て
- TS に残す: `@import` の解決、モデルの検査（`collectModelWarnings`）、表の Markdown と CSV、`extractCoverage`。どれも図を描かない
- 差分の図（`compile-diff.ts` と `diff/`、約 2,200 行）も移す。8 単位の後に kompiro が決めた

### 単位

TS 版の実行中に `compile` と `bundle` に届いた引数を記録し、モデルを取り出して、下の単位の入力にする。途中の値でも比べるのは、
SVG だけではどこで間違えたかが分からないからである。

| 順  | 単位           | 比べる値                                                           |
| --- | -------------- | ------------------------------------------------------------------ |
| 1   | `system-pages` | モデルの全ページの `ViewSlice` と、線の id の診断                  |
| 2   | `entity-pages` | 全ドメインのエンティティの図の `ViewSlice`                         |
| 2   | `deploy-pages` | deploy ブロックごとの `DeployViewSlice`                            |
| 2   | `org-pages`    | 組織とチームごとの `OrgViewSlice`                                  |
| 2   | `tables`       | CRUD の表（絞り込みごと）と、チームの依存の一覧                    |
| 2   | `styles`       | システム、デプロイ、組織の `ResolvedStyles` と、ページごとの線の分 |
| 3   | `compile`      | `compile` の返り値                                                 |
| 4   | `bundle`       | `bundle` の返り値                                                  |
| 5   | `diff`         | 2 つのモデルを比べた図と、カードと線の状態                         |

順 2 は互いに依存しないので、別々の worktree で並列に渡す。

ビューの中のモデルのノードと線は、中身ではなく番号で比べる。同じものを指しているかまで確かめられ、値も小さくなる。

`diff` は前後 2 つのモデルを 1 度に渡し、抽出、比較、スタイルの解決、描画を Rust の中で続ける。入口は
`diff(before, after, sheets, options)` の 1 つで、`options.diagramType`（`system`、`deploy`、`org`、`all`）が図を選ぶ。
ファイルの読み込みとモデルの検査は TS に残す。入力は core のテストの呼び出し、モデルとその文面を数か所編集したものの組、手で書いた組
（`diff-cases.ts`）から作り、`pnpm wasm-parity:diff` で比べる。

### 検査

- 数値の許容誤差は段階 3 と同じ。SVG 以外の値は完全に一致させる
- **規則が入力に届くことを、移植の前に確かめる。** 対象の TS の条件を機械的に 1 つずつ変え、入力が気づくかを数える。
  気づかない変更は、入力を足すか、結果が変わらない理由を確かめる
  （`pnpm wasm-parity:mutants --unit <unit>`）
- `compile` と `bundle` は、それぞれの単位の時点で、core の既存のテストを差し替えて走らせ、呼び出し全体の時間も測る

### `compile` を移すときの注意

- `compile()` は、線の `canonicalId` をモデルの線そのものに書き込む。返り値の `systems` を読む側に見えるので、アダプターが TS の線へ書き戻す
- `ownerIndex`、`orgFileIndexByPath`、`nodeFileIndex` は返り値に写すだけなので Rust に渡さず、アダプターが付ける

### 直さずに残した違い

- 全階層を 1 枚にする書き出しでは、各ページの高さを丸めた値で足す。図全体の高さが、40 段で 0.1 px ほど TS と違うことがある
- 2 本の線が同じ場所を通るときなど、同点の候補からの選び方が TS と違うことがある。TS も、座標を 1e-9 動かすと同じように答えを変える。
  `bundle` の比較が僅差と認めるのは文字の幅による同点だけなので、ほかの同点が入力に入ると不一致として報告される
- 型にない値（`theme: "zz"` など）を渡すと、Rust 版はエラーにする。app、CLI、nest は渡す前に値を絞っている
- サービス名の並べ替えで同順位になる名前が 3 つ以上あると、CRUD の表の行の順が TS と違うことがある
- 対になっていないサロゲートだけが違う id は、Rust では同じ id になる

### 直した違い: 足し算の順

`compile` の入力を 6 組に変えて約 57,000 件比べると 3 件ずれ、初めは丸めの最後の桁の差として残していた。原因は移植の誤りで、
行の幅と、図形の余白を足す順が TS と違った。足し算の順が違うと最後の桁が変わり（`581.37289408512` と `581.3728940851199`）、
同じ位置に並ぶはずのカードの前後が決まって、線の出る場所が入れ替わる。順を TS にそろえると 3 件とも無くなった。
文字の幅を一律に動かす検査では、この差は同点に見えない。入力の組は `KARASU_PARITY_SEED` で変えられる

## 影響範囲・マイグレーション

- 既存ユーザーへの影響: 無い（`main` に入れない）
- AT: 足さない。利用者の操作は変わらず、上の自動の検査を受け入れの基準とする

## 未解決の問い / 決めないこと

- 移植が終わった後、この spike の結果をどう `main` に残すか（ADR だけの見込み）
