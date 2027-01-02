---
id: TPL-3240
title: "完全一致で依存するパッケージは、依存先がインストールできるようになってからインストールできるようにする"
status: active
date: 2026-11-01
applicable_to:
  - "同じリリースで複数のパッケージを出し、あるパッケージが別のパッケージを完全一致の版で依存に持つ構成（monorepo の `workspace:*` は tarball で完全一致になる）"
  - "公開が 1 回の操作で終わらず、パッケージごとに承認・公開が分かれる流れ（staged publishing の承認、手動の公開、途中で失敗して再実行する公開）"
known_consumers:
  - karasu-cli
  - karasu-skills
discovered_from:
  - issue: "#3240"
  - root_cause_adr: "ADR-2901"
  - root_cause_file: "packages/cli/package.json"
related_to:
  - TPL-1681
  - TPL-2446
topic: build
scope:
  packages:
    - cli
    - skills
---

# TPL-3240: 完全一致で依存するパッケージは、依存先がインストールできるようになってからインストールできるようにする

## 観点

パッケージ A が パッケージ B を完全一致の版（`"B": "1.2.3"`）で `dependencies` に持つなら、A のその版がインストールできるようになった時点で、B のその版もインストールできなければならない。どちらか片方だけが公開された状態では、`npm i A` は B の版を解決できずに失敗する。

公開を 1 回の操作でまとめて行うあいだは、この順序は公開のツールが暗黙に守ってくれる。公開がパッケージごとの操作に分かれると（staged publishing で 1 つずつ承認する、途中で失敗して一部だけ再実行する）、順序はその操作を行う人やスクリプトに移る。順序は手で並べた表ではなく、公開する tarball の `dependencies` から導く。monorepo の `workspace:*` はソースでは版を持たず、pack したときに完全一致の版になるので、ソースの `package.json` を見ても依存の版は分からない。

## 想定される失敗モード

- staged publishing で依存元（`karasu`）を先に承認し、依存先（`karasu-skills`）の承認を忘れる、または reject する。そのあいだ `npm i karasu` が `ETARGET` で失敗する（#3240 で設計時に予測）
- 公開の順序を手で並べた一覧に書き、あとで足したパッケージがその一覧の末尾に入って、依存先より後に並ぶ
- 一部のパッケージの公開に失敗した再実行で、依存先だけが公開されずに残り、依存元は前の試行で公開済みになっている
- 依存の版をソースの `package.json` から読み、`workspace:*` を「どの版でもよい」と解釈して順序の制約が無いと判断する

## チェックリスト

- [ ] 公開・承認の順序を、公開する各パッケージの `dependencies` から導いているか（依存先が先）。手で並べた一覧に頼っていないか
- [ ] 依存の版を、pack した tarball の `package.json`（`workspace:*` を置き換えた後）で判断しているか
- [ ] 依存元がインストールできるのに、その完全一致の依存先がインストールできない状態を検出し、知らせる仕組みがあるか
- [ ] 依存先の公開が失敗・reject されたとき、依存元の公開・承認を止めるか
- [ ] 公開するパッケージを足したとき、順序の導出と上の検出の対象に自動で入るか（パッケージの一覧を 1 か所から引いているか）

## 既知の対処パターン

#3240 で、依存元を依存先がインストールできるようになるまで承認待ちのキューにも入れない形にした（`scripts/release/stage.mts`）。`changeset pack` の公開計画（`publish-plan.json`。依存の順のグループに分かれ、`devDependencies` は数えない）の先頭のグループだけを stage し、承認されて npm に載ったら次の run で次のグループを stage する。承認する人が順序を守る必要が無いので、画面から承認しても崩れない。いまの `changeset publish` も同じ計画の順に公開するので、まとめて公開するあいだは順序が守られている。

## 関連テスト

- `scripts/release/stage.test.ts`: 公開計画のグループの読み取り（`readPlan`）と、先頭のグループだけを stage し、完全一致の依存先が npm に載るまで依存元を出さないこと（`firstGroup`）。この 1 つの仕組みを fixture で固定するテストで、この仕組みを通らない新しい公開・承認の経路は赤くならないので、チェックリストの印にはしない。なお `firstGroup` が依存の版を読むのはリリースのコミットのソースの `package.json` で、tarball の `package.json` ではない（2 つ目の項目は満たしていない）
- `scripts/release/release-state.test.ts`: 順序の違反の検出（`orderViolations`。`confirm.mts` が release-confirm の run で呼び、トレインの Issue に知らせる）。同じく 1 つの検出器を固定するテスト
- `scripts/release/released-packages.test.ts`: `packages/` の公開するパッケージがすべて `RELEASED_PACKAGES` に載ることを、ディレクトリを列挙して確かめる。順序の導出と検出は `RELEASED_PACKAGES` だけから引くので、最後の項目の前半（足したパッケージが自動で入る）はここで赤くなる。後半（一覧を 1 か所から引く）は、別のスクリプトに手書きの一覧を足しても赤くならないので、印は付けない

## 関連 TPL

- [TPL-1681](TPL-1681-publishable-tarball-completeness.md): tarball に何が入るかを扱う。本 TPL は、tarball が指す依存の版がインストールできる順序を扱う
- [TPL-2446](TPL-2446-gate-side-check-runs-over-the-whole-set.md): 検出の対象を列挙せず全体から導く、という点を本 TPL のチェックリスト最後の項目に適用している
