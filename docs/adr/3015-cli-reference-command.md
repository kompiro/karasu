---
id: ADR-3015
title: skill が読む資料は CLI に同梱し、karasu reference で出す
status: accepted
date: 2026-12-26
topic: cli
authors: [kompiro]
refines: [ADR-2901, ADR-3103]
related_to: [ADR-1681, ADR-3017]
scope:
  packages: [cli]
  concerns: [deployment]
assumptions:
  - "symbol: packages/cli/src/reference-topics.ts :: REFERENCE_TOPICS"
  - "symbol: packages/cli/src/reference.ts :: referenceText"
  - "symbol: packages/cli/scripts/stage-reference.ts :: stageReference"
  - "symbol: packages/cli/scripts/stage-reference.ts :: bundledContent"
  - "grep: packages/cli/package.json :: \"dist/reference/\""
  - "file: scripts/lint/cli-reference-links.ts"
  - "symbol: scripts/lint/skill-cli-refs.ts :: badReferences"
  - "file: docs/acceptance/3015-cli-reference.md"
---

# ADR-3015: skill が読む資料は CLI に同梱し、karasu reference で出す

- **日付**: 2026-12-26
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3015](https://github.com/kompiro/karasu/issues/3015)、設計 PR [#4327](https://github.com/kompiro/karasu/pull/4327)（[kompiro の決定](https://github.com/kompiro/karasu/pull/4327#issuecomment-8071049693)）、実装 PR [#4338](https://github.com/kompiro/karasu/pull/4338)
  - [ADR-2901](2901-karasu-authoring-skill.md)（skill の配布と drift guard。本 ADR は、4 節の同梱の reference と、5 節の `skill-reference-bundle-sync` を改める）
  - [ADR-3103](3103-bundled-reference-link-rewrite.md)（同梱の資料のリンクの書き換え。書き換える時点と確かめ方を改める。規則は「影響」に書く 2 点のほかは変えない）
  - [ADR-1681](1681-cli-pack-only-bundle.md)（CLI の `files` を成果物に固定）、[ADR-3017](3017-serve-app-shipping.md)（`dist/app/` を足した前例）
  - AT: [3015-cli-reference](../acceptance/3015-cli-reference.md)
  - TPL: [TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md)、[TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md)、[TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md)、[TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md)

## 背景

`karasu-author` と `reverse-architecture` の 2 つの skill は、`.krs` の文法などの資料 4 本の写しを、それぞれの `reference/` に持っていた。エージェントは karasu の外の repo で動き、`docs/` を読めないためである。この持ち方には 2 つの問題があった。

1. **資料の版が、入っている CLI の版と合わない。** Claude Code は plugin を自動では更新しない（ADR-2901）。新しい CLI と古い skill の組み合わせでは、エージェントは古い文法で書き、CLI が出す新しい診断 ID を資料から引けない。
2. **写しの維持に手間がかかる。** `docs/spec/` を直す PR は、同じ変更を写し 2 部にも入れる。2026-12-11 からの 2 週間で、写しを変えたコミットは 25 件あった。

## 決定

資料は build のときに `docs/` から作って CLI に同梱し、`karasu reference [topic]` で出す。skill は写しを持たず、このコマンドで読む。

1. **同梱の方法**: `packages/cli/scripts/stage-reference.ts` が、`docs/` の原本のリンクを ADR-3103 の規則で書き換え、`dist/reference/<topic>.md` を作る。置き場は毎回空にしてから作り、`files` に `dist/reference/` を足す。
2. **topic**: `syntax`、`notation-cookbook`、`tags-annotations`、`diagnostics`、`style`。名前は原本のファイル名と同じにする。表は `packages/cli/src/reference-topics.ts` の 1 か所に置き、コマンド、build、検査がそれを読む。
3. **出力**: topic を渡すと、その資料の Markdown だけを標準出力に出す。省くと topic の一覧を出す。知らない topic は、使える topic を並べて終了コード 1 で終わる。
4. **後方互換**: topic 名を ADR-2901 の CLI の後方互換の約束に入れる。`agent-surface.json` に記録し、名前を変えるときは、表に古い名前を別名として残す。
5. **skill**: `reference/` を削除する。Step 0 の後で 5 本すべてを repo の外のディレクトリに `<topic>.md` の名前で保存し、そこから読む。
6. **検査**: `skill-reference-bundle-sync` を削除し、次の 3 つに置き換える。

| 防ぐこと | 検査 |
| --- | --- |
| 原本が無くなる。書き換えたリンクの行き先が無い | `cli-reference-links`（`docs/` だけの PR でも `reference-docs-check.yml` で走る） |
| tarball に資料が無い。中身がこのコミットのものと違う | `test:pack`（pack した CLI の出力を、書き換えた原本と比べる） |
| skill が、無い topic や削除した `reference/` を指す | `skill-cli-refs` |

## 理由

- CLI と資料が同じコミットから作られるので、版がずれる経路が無い。エージェントが読む文法は、いつもその CLI が受け付ける文法になる。plugin の更新が遅れても古くならない。
- 写しが無くなるので、`docs/spec/` を直す PR は原本だけを変えればよく、写しの一致を見る検査も要らない。
- topic 名がファイル名と同じなので、資料の中の `[…](tags-annotations.md)` を見れば topic 名が分かる。同じ名前で保存すれば、資料どうしのリンクもそのまま開ける。
- ファイルに保存してから読ませるのは、資料が長く、エージェントの端末の出力が途中で切られることがあるためである。
- `style` は、これまでの写しには無かった。skill が `.krs.style` を作らないためである。CLI は `lint-style` と `tidy-style` を持ち、利用者は `.krs.style` も書くので、CLI には入れる。`syntax` が `style` へリンクしているので、skill もあわせて保存する。
- 設計時の計測では、資料は 5 本で 413 KB（gzip で 114 KB）あった。`karasu` はその分増えるが、`karasu-skills` から写し約 700 KB が減るので、合わせると小さくなる。

## 却下した案

- **依存の `karasu-skills` から読む**: `karasu` が指す `karasu-skills` の版は、changeset で名指したときだけ上がる。名指しを忘れると、新しい CLI が古い資料を指したまま出るので、版が合うことを保証できない。
- **`dist/index.js` に文字列として埋め込む**: `files` は変わらないが、すべてのコマンドが起動のたびに 413 KB 余分に読む。
- **skill に写しを残す**: 背景の 2 つの問題がどちらも残る。
- **写しを、古い CLI のための控えとして残す**: Step 0 は、skill を pack した時点より古い CLI では止まる。コマンドと、写しを外した skill を同じリリースで出せば、Step 0 を通った CLI は必ずこのコマンドを持つので、控えが使われる場面が無い。
- **topic を短い名前（`cookbook`、`tags`）にする**: 資料の中のリンクから topic 名が分からない。

## 影響

- 新しい skill は、`karasu reference` を持つ版の CLI を要求する。古い CLI では、これまでと同じく Step 0 が更新を案内して止まる。すでに入れてある skill はそのまま動く。
- `docs/spec/` などの原本だけの変更は、次に `karasu` を公開するときに入る。
- karasu の repo の中で未公開の skill を使うときは、版の照合を飛ばすので、その checkout から build した CLI を使う。
- ADR-3103 の決定 1（書き換える範囲）を 2 点改める。リンク先が次の行にあるリンクも書き換える。リンクだけを入れたコードスパン（`` `[a](b.md)` ``）は、例とみなして書き換えない。ほかのコードスパンの中のリンクは、本物のリンクとして書き換えて検査する。Markdown を解析せずにバッククォートの対を数えると、本物のリンクを見落としうるためである。

## 決めなかったこと

- 日本語版の資料、章や診断 ID で絞るオプション、JSON の出力は付けていない。どれも後から足せて、互換は壊れない。
- 資料の中の GitHub へのリンクは、ADR-3103 と同じく `main` を指す。版では固定しない。
