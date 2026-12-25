---
id: ADR-3797
title: "@karasu-tools/core は pack の前に dist/ を空にする"
status: accepted
date: 2026-12-26
topic: build
related_to:
  - ADR-1681
  - ADR-3240
scope:
  packages: [core]
  concerns: [ci, deployment]
assumptions:
  - 'grep: packages/core/package.json :: "prepack": "pnpm run clean && pnpm run build"'
  - "file: scripts/ci/publishable-tarball-policy.test.ts"
  - "file: docs/test-perspectives/TPL-1681-publishable-tarball-completeness.md"
---

# ADR-3797: @karasu-tools/core は pack の前に dist/ を空にする

- **日付**: 2026-12-26
- **ステータス**: 決定済み
- **関連**:
  - Issue #3797（起点。3 つの案を並べた）、実装 PR #4307
  - [ADR-1681](1681-cli-pack-only-bundle.md)（CLI は `files` を成果物のファイル単位で書く。core には同じ方法が使えない）
  - [ADR-3240](3240-staged-npm-publishing.md)（リリースの pack は CI の `pack` ジョブで行う）
  - TPL: [TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md)（項目 5: 古い emit が配布物に入らない）

## 背景

`@karasu-tools/core` は `files` に `dist` をまるごと載せ、`prepack` は残っている `dist/` の上から build していた。そのため、ソースを消したか名前を変えたモジュールの古い出力が `dist/` に残っていると、そのまま tarball に入る。

いまのリリースは CI の新しい checkout から pack するので、この穴には当たらない。当たるのは、`dist/` が残った作業ツリーから pack するときと、将来リリースの流れが作業ツリーを使い回すようになったときである。穴を見張るガードを足すと、core は最初から赤くなるので、先に core の扱いを決める必要があった。

## 決定

**core の `prepack` は、`dist/` を空にしてから build する。公開するパッケージはどれも、build の出力に残った古いファイルを tarball に入れないことをテストで固定する。**

1. core に `clean` スクリプトを足し、`prepack` を `clean`、`build` の順にする。ふだんの `pnpm build` では空にしない。
2. `scripts/ci/publishable-tarball-policy.test.ts` は、公開するパッケージが載せる build の出力のディレクトリに古い出力に見立てたファイルを置き、pack に入れば落とす。pack がディレクトリを空にするものだけを、理由つきの表で除く。
3. core については、実際の `prepack` を compiler の代役と一緒に走らせ、空にしてから build していることを確かめる。

2026-12-25 に、kompiro が Issue の 3 つの案からこれを選んだ。

## 理由

- **配布物が、手元に何が残っているかに左右されなくなる。** 「新しい checkout から出す」という前提を守らなくても成り立つ。
- **変更が pack のときだけに収まる。** 開発中の build は今までどおり上書きで、`dist/` が途中で消えない。
- **ガードを全パッケージに同じ形で掛けられる。** 新しい公開パッケージも、足した日から対象になる。

### 受け入れた制約

- **スクリプトを走らせない pack（`--ignore-scripts`）には効かない。** `dist/` をまるごと載せるかぎり残る弱さで、CLI のファイル単位の `files`（ADR-1681）より弱い。リリースの pack はスクリプトを走らせる。
- **pack のあいだ、core の `dist/` が空の時間がある。** `changeset pack` は複数のパッケージを同時に pack するが、CLI と app の build は core をソースから読むので影響しない。検証では、core の `dist/` が無い状態で pack した `karasu` の tarball が同じになった。core の `dist/` を読む build を公開パッケージに足すと、この前提は崩れる。
- **pack の途中で build が失敗すると、前の `dist/` は残らない。** 出力の前に止まれば空のままになり、型エラーなら失敗した build の出力が残る。どちらも pack は失敗し、次の build で戻る。
- **git が追跡するディレクトリの下にある、無視されたディレクトリは見分けない。** build の出力は `files` に直接書く。

## 却下した案

- **core の `files` をファイル単位で書く（Issue の案 2）。** CLI は単一のバンドルなのでこの形にできた（ADR-1681）。core は多くのモジュールを出すので、一覧の保守が現実的でない。
- **新しい checkout からの公開を歯止めとし、TPL-1681 の項目 5 を判断の項目に書き換える（Issue の案 3）。** core は変えずに済むが、作業ツリーからの pack の穴は残り、リリースの流れが変わったときに気づけない。

## 影響

- 公開される中身は変わらないので、changeset は付けていない。
- 受け入れテストは作らない。上のテストで固定した。
- 実装 PR #4307 は 2026-12-25 にマージした。2026-12-27 に予定しているリリースが、新しい `prepack` で pack する最初の回になる見込みである。
