# `karasu reference` で、入っている CLI の版に合う資料を出す

- **日付**: 2026-12-25
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3015](https://github.com/kompiro/karasu/issues/3015)
  - 関連 ADR: [ADR-2901](../adr/2901-karasu-authoring-skill.md)（skill の配布と、CLI が後方互換を持つ約束）、[ADR-3103](../adr/3103-bundled-reference-link-rewrite.md)（同梱の資料のリンクの書き換え）、[ADR-1681](../adr/1681-cli-pack-only-bundle.md)（CLI の `files` を成果物に固定）、[ADR-3017](../adr/3017-serve-app-shipping.md)（`dist/app/` を足した前例）
  - 関連 TPL: 下の「Related TPLs」
  - コード: `packages/cli/src/skill.ts`、`packages/cli/scripts/stage-app.ts`、写しの一致を見る検査 `skill-reference-bundle-sync`

## 背景・課題

`karasu-author` と `reverse-architecture` の 2 つの skill は、`.krs` の文法などの資料 4 本を `reference/` に持つ。エージェントは karasu の外の repo で動き、`docs/` を読めないためである。

この持ち方には 2 つの問題がある。

1. **資料の版が、入っている CLI の版と合わない。** 資料は skill と一緒に出るが、Claude Code は plugin を自動では更新しない（ADR-2901）。新しい CLI と古い skill の組み合わせでは、エージェントは古い文法で書き、CLI が出す新しい診断 ID を資料から引けない。
2. **写しの維持に手間がかかる。** `docs/spec/` を直す PR は、同じ変更を写し 2 部にも入れる。2026-12-11 から 12-25 の 2 週間で、写しを変えたコミットは 25 件あった。

CLI が自分の版の資料を出せれば、エージェントが読む文法は、いつもその CLI が受け付ける文法になる。

## 現状（インベントリ）

| 観点 | 現状 |
| --- | --- |
| CLI の tarball | `dist/index.js`、`dist/app/`、`THIRD_PARTY_NOTICES.md`。圧縮後 921 KB、展開後 3.7 MB（0.11.0） |
| CLI と skill の関係 | `karasu` は `karasu-skills` を実行時の依存に持ち、公開時に完全一致の版へ書き換わる。`karasu skill install` はそこから複写する |
| 資料の大きさ | `syntax` 161 KB、`diagnostics` 137 KB、`style` 58 KB、`tags-annotations` 40 KB、`notation-cookbook` 17 KB。5 本で 413 KB、gzip で 114 KB |
| `karasu-skills` の大きさ | 公開中の 0.3.0 は展開後 789 KB。うち約 700 KB が資料の写し 2 部 |
| skill の Step 0 | `karasu --version` が、skill を pack した時点の CLI の版より古ければ、更新を案内して止まる |
| リンク | 写しを作るとき、相対リンクを隣の写しか GitHub の URL に書き換える（ADR-3103） |

## 制約・前提

- CLI のコマンド名とフラグは、一度出したら 1.0 まで消せない（`docs/release.md`「CLI の後方互換」）。初回は小さく出す。
- `files` は成果物だけを指し、`dist` 全体は指さない。`dist/` に残った古いファイルで tarball が変わってはいけない（ADR-1681、TPL-1681）。
- `docs/**` だけを変える PR では `ci.yml` が走らない。資料に関する検査は `reference-docs-check.yml` に置く。
- 資料の内容と章立ては変えない。

## 検討した選択肢

### 論点 1: 資料を CLI のパッケージに入れる方法

#### 案 1-A: 依存の `karasu-skills` から読む

`karasu skill install` と同じ方法で場所を解決し、中の `reference/` を読む。

- 利点: CLI の `files` も build も変わらない。
- 欠点: **版が合うことを保証できない。** `karasu` が指す `karasu-skills` の版は、changeset で名指したときだけ上がる。名指しを忘れると、新しい `karasu` が古い資料を指したまま出る。写しを変えた直近の 25 コミットのうち 2 件（#4126、#4130）は `karasu-skills` を名指していなかった。どちらも、同じリリースに別の `karasu-skills` の変更があれば一緒に出るので、いまは表に出にくいだけである。

#### 案 1-B: `dist/index.js` に文字列として埋め込む

esbuild の text loader で Markdown を取り込む。

- 利点: `files` が変わらない。資料は build したコミットのものになる。
- 欠点: vitest と `tsc` は `.md` の import をそのままでは扱えず、それぞれに設定が要る。リンクの書き換えに esbuild の plugin が要り、いまの 1 行の build コマンドがスクリプトになる。すべてのコマンドが、起動のたびに 413 KB 余分に読む。Markdown を文字列に持つ TS を生成すれば設定と plugin は要らないが、起動の負担は残る。

#### 案 1-C: `dist/reference/` にファイルとして置く（推奨）

build のときに `docs/` の原本からリンクを書き換えて `dist/reference/<topic>.md` を作り、`files` に `dist/reference/` を足す。

- 利点: 資料は build したコミットのものになり、changeset の名指しに左右されない。`dist/app/` と同じ形（空にしてから入れ直すスクリプト）で、tarball は決定論的なままである。使わないコマンドの起動には影響しない。
- 欠点: `files` が 1 行増え、ADR-1681 の範囲を ADR-3017 に続いて広げる。圧縮後の tarball が約 114 KB（12%）増える。

### 論点 2: skill が持つ写し

#### 案 2-A: 写しを残す

- 利点: skill の本文を変えずに済む。
- 欠点: 背景の 2 つの問題がどちらも残る。`karasu reference` は、人か skill の外のエージェントしか使わない。

#### 案 2-B: 写しを外し、skill が `karasu reference` を呼ぶ（推奨）

- 利点: 文法は、いつも入っている CLI のものになる。plugin の更新が遅れても資料は古くならない。`karasu-skills` は展開後 789 KB から約 100 KB になり、`docs/spec/` を直す PR から写し 2 部が消える。
- 欠点: skill が資料を読む前に、コマンドを実行する手順が 1 つ増える。

#### 案 2-C: 写しを、古い CLI のための控えとして残す

Issue が挙げた案。**控えが使われる場面が無い。** Step 0 は、skill を pack した時点より古い CLI では止まる。`karasu reference` と、写しを外した skill を同じリリースで出せば、Step 0 を通った CLI は必ずこのコマンドを持つ。維持の手間だけが残るので採らない。

### 論点 3: topic と出力の形

| 観点 | 案 3-A: Issue の短い名前 | 案 3-B: ファイル名と同じ（推奨） |
| --- | --- | --- |
| topic | `syntax` `cookbook` `tags` `diagnostics` | `syntax` `notation-cookbook` `tags-annotations` `diagnostics` `style` |
| 資料の中のリンク | `[…](tags-annotations.md)` を見ても topic 名が分からない | `.md` を取れば、そのまま topic 名になる |
| `.krs.style` | 出ない | 出る |

skill は `.krs.style` を作らないので、写しには `style.md` を入れていなかった。CLI は `lint-style` と `tidy-style` を持ち、利用者は `.krs.style` も書くので、CLI には `style` を入れる。

出力は、どちらの案でも Markdown をそのまま標準出力に出す。章や診断 ID で絞るオプションは付けない。診断の表は 1 行に 1 つなので、`karasu reference diagnostics | grep KRS041` で引ける。

## Related TPLs

- [TPL-1681](../test-perspectives/TPL-1681-publishable-tarball-completeness.md): tarball に資料が入り、余計なものが入らない
- [TPL-1024](../test-perspectives/TPL-1024-dev-vs-packaged-mode-parity.md): 資料の場所が、repo の中でも install した先でも解決する
- [TPL-3103](../test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md): 配布する資料のリンクが、同梱物か絶対 URL を指す
- [TPL-2084](../test-perspectives/TPL-2084-skill-cli-command-refs-drift.md): skill が呼ぶコマンドと topic が、CLI に実在する
- [TPL-1716](../test-perspectives/TPL-1716-user-facing-surface-docs-sync.md): 新しいコマンドが `docs/tools/cli.md` に載る
- [TPL-2804](../test-perspectives/TPL-2804-guard-scan-set-fails-loud-on-the-unknown.md): 原本が消えたり名前が変わったりしたら、検査が落ちる

新しい TPL は起こさない。今回の設計が破りうる点は、上の 6 本で覆える。

## 現時点の方針

**案 1-C、案 2-B、案 3-B を採る。** 資料を `docs/` から直接 build すれば、CLI と資料は同じコミットのものになり、版がずれる経路が無くなる。写しが無くなるので、写しの一致を見張る検査も要らなくなる。

### コマンドの形

| 呼び方 | 標準出力 | 終了コード |
| --- | --- | --- |
| `karasu reference` | topic の一覧。1 行に 1 つ、名前と 1 行の説明 | 0 |
| `karasu reference <topic>` | その資料の Markdown。前後に何も足さない | 0 |
| `karasu reference <知らない名前>` | なし。標準エラーに、使える topic を並べる | 1 |

- 資料は英語版だけを出す。locale では変えない。
- `| head` のように読み手が先に閉じたときは、エラーを出さずに終わる。長い出力なので起きやすい。
- topic 名は CLI の後方互換の約束に入れる。`agent-surface.json` に topic 名の一覧を足し、`compat.test.ts` が、記録した名前がすべて今も引けることを確かめる。名前を変えるときは、topic の表に古い名前を別名として残す（`DEPRECATIONS` はコマンドとフラグだけを扱うので使わない）。

### skill の変更

- 2 つの skill の `reference/` を削除する。
- Step 0 の後で、使う資料を一時ディレクトリに保存し、そこから読む。`karasu reference syntax > <一時ディレクトリ>/syntax.md` の形にする。資料は長く、エージェントの端末の出力は途中で切られることがあるので、標準出力を直接読ませない。
- 5 本すべてを、`<topic>.md` の名前で同じディレクトリに保存する。資料どうしの相対リンクがそのまま開ける。いまの写しに無い `style` も、`syntax` がリンクしているので保存する。読むのは、いまと同じ 4 本でよい。
- `reverse-architecture` が subagent に渡す 2 つのパスは、保存した先のパスにする。
- karasu の repo の中で未公開の skill を使うときは、Step 0 が版の照合を飛ばすので、入っている CLI が skill より古いことがある。このときは、その checkout から build した CLI（`packages/cli` の `build` が作る `dist/index.js`）を使う、と Step 0 に書く。資料の取り方は、外の repo と同じ `karasu reference` で済む。
- Step 0 が確かめるコマンドの一覧に `reference` を足す。

### `skill-reference-bundle-sync` に代わる検査

写しを repo に置かないので、写しと原本のずれは起きない。残る危険だけを見る。

| 危険 | 検査 | 走る場所 |
| --- | --- | --- |
| 原本の名前が変わり、build が壊れる。リンクの行き先が無い | 原本を書き換えた結果を作り、全リンクの行き先が実在することを確かめる | `reference-docs-check.yml`（docs だけの PR でも走る）、`scripts/` の下の vitest（topic の表や書き換えを変える PR は `ci.yml` がこれで見る）、lefthook |
| tarball に資料が入っていない。中身が違う | pack した tarball から `karasu reference <topic>` を実行し、書き換えた原本と比べる | `test:pack`（既存の CI の段） |
| skill が、無い topic や消した `reference/` を指す | `skill-cli-refs` が、`karasu reference` の後の topic 名も照合し、`reference/<name>.md` への参照を落とす | 既存の `skill-cli-refs` の実行場所 |

### 実装の指針

1〜8 を 1 つの PR（`Closes #3015`）で行う。CLI のコマンドだけを先に出すことはできるが、写しを外す変更を同じリリースに入れれば、案 2-C の控えが要らない理由がそのまま成り立つ。

1. topic の表（名前、原本のパス、1 行の説明）を `packages/cli/src/` に 1 つ置き、コマンド、build、検査がそれを読む。`skill-cli-refs` が workspace の build なしで読めるよう、`deprecations.ts` と同じく import を持たないモジュールにする。
2. `packages/cli/scripts/` に、`dist/reference/` を空にしてから作る script を足し、`build` から呼ぶ。`bundledContent` のリンクの書き換えはここへ移す。検査の入口は `scripts/lint/` に置き、書き換えをここから import する（`lefthook-ci-parity.test.ts` は、`scripts/` の下の script を呼ぶ hook だけを vitest と対応づける）。同梱する資料に `style` が増えるので、`style.md` へのリンクは GitHub ではなく隣のファイルを指す。
3. `karasu reference` を登録し、`agent-surface.json` と `--help` の例を足す。資料が見つからないときは、理由を言うメッセージで止める。
4. `files` に `dist/reference/` を足し、`packages/cli/src/packaging.test.ts` と TPL-1681 の記述を合わせる。`scripts/ci/publishable-tarball-policy.test.ts` は、出荷するディレクトリに余計なファイルを置いて tarball に入らないかを見るので、pack のたびに作り直すディレクトリとして `dist/app/` と同じ除外（`REFILLED_ON_PACK`）に足す。
5. skill を変え、`reference/` と `skill-reference-bundle-sync` を削除し、上の検査に置き換える。消したものを指す次の箇所も同じ PR で直す。
   - 検査の登録: lefthook（`skill-cli-refs` の glob に topic の表も足す）、`scripts/ci/lefthook-ci-parity.test.ts` の表、`reference-docs-check.yml` と対の skip、`package.json`
   - テスト: `packages/cli/src/skill.test.ts`（`reference/syntax.md` が入ることを見ている）
   - 規則と手順: `.claude/rules/spec-audit.md`、`.claude/rules/changesets.md`、`.claude/skills/branch-review/SKILL.md`、`docs/release.md`
   - 文書: `docs/guide/reverse-engineering-with-ai.md` と `.ja.md`、TPL-3103
   - ADR-2901 と ADR-3103 の `assumptions`: 消したスクリプトを指すものを、移した先へ付け替える（残すと `adr:check-assumptions` が落ちる。本文は変えない）
6. `docs/tools/cli.md` と `cli.ja.md`、`packages/cli/README.md`、`packages/skills/README.md` に書く。
7. changeset は `karasu`（minor）と `karasu-skills`（minor）。`.claude/rules/changesets.md` の `packages/skills` の行から reference を外し、`docs/spec/` だけの変更は次の `karasu` のリリースに自動で入ることを足す。
8. AT: `docs/acceptance/` に新規ファイル。
   - 自動: 一覧、各 topic の内容、知らない topic、途中で閉じる読み手、tarball からの実行、リンクの解決
   - 手動: karasu の外の repo で 2 つの skill を動かし、保存した資料をエージェントと subagent が読めること
   - AT-2912、AT-2932、AT-3103 のうち `reference/` を前提にした項目を、新しい形に合わせる
9. ADR 昇格: 実装 PR のマージ後に、別の PR で行う。新しい ADR が ADR-2901 の 4 節（同梱の reference）と 5 節（検査の表）、ADR-3103 を改め、本 Design Doc を同じ PR で削除する。

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: 入れてある skill はそのまま動く。新しい skill は、写しの代わりに新しい CLI を要求するが、版の下限を見る仕組みは今と同じである。
- 大きさ: `karasu` は展開後に約 413 KB 増え、依存の `karasu-skills` は約 700 KB 減る。合わせると小さくなる。

## 未解決の問い / 決めないこと

- **日本語版の資料**: 出さない。使う人が出てきたら `--lang` などで足せる。
- **章や診断 ID で絞るオプション、JSON の出力**: 付けない。後から足しても互換は壊れない。
- **GitHub へのリンクを版で固定するか**: ADR-3103 と同じく `main` を指したままにする。
