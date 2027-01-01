# `/branch-review` の試行：過去の 10 本に当て、手順 8 の 1 回目を置き換えるか決める

- **日付**: 2027-01-01
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3684](https://github.com/kompiro/karasu/issues/3684)
  - 比べる相手の試行: [#4194](https://github.com/kompiro/karasu/issues/4194)（`/code-review`。結果は [#4528](https://github.com/kompiro/karasu/pull/4528)）
  - 関連 ADR: [ADR-3052](../adr/3052-review-branch-diff-before-draft-pr.md)（手順 8 を `/engineering:code-review` にした決定）、[ADR-3818](../adr/3818-trial-pr-keeps-issue-open.md)（Design Doc を試験より前に置く）
  - 関連 TPL: [TPL-2658](../test-perspectives/TPL-2658-agent-write-scope-is-declared-not-prompted.md)
  - コード: `.claude/skills/branch-review/SKILL.md`

## 背景・課題

`/branch-review` は、変更した名前の利用者、日英の対、規則、TPL を差分の外までたどる、karasu 専用のレビュースキルである。
#3769 で `main` に入ったが、手順 8 からは呼ばれていない。記録に指摘が残っている PR は 3 本（#3839、#4165、#4508）だけで、
役に立つかを判断できない。

問いは 1 つ、**手順 8 の 1 回目の `/engineering:code-review` を `/branch-review` に置き換えるか**である。3 つ目のレビュアーとして
足すことは考えない。

- #4194 の試行では、`/engineering:code-review` だけが見つけた本物が 18 件あった。多くは文書やコメントの古い記述で、
  `/branch-review` が探すものと重なる
- Medium の PR には `/code-review` を当てない。手順 8 のレビュアーは 1 つなので、その質がそのまま効く

kompiro は 2027-01-01 に、過去の PR で試すことを選んだ。

## 制約・前提

- #4194 の結果をそのまま使い、`/engineering:code-review` と `/code-review` は当て直さない
- 10 本はどれも、`packages/` を変える High の PR である。Medium、Design、Low と、文書だけの High の PR での結果は分からない
- fork で動くスキルは、呼んだセッションのツールの出力を受け取らないが、ユーザーのメッセージは背景として受け取る
  （#4194 で 2026-12-21 に確かめた。Claude Code 2.1.347）。「実装の文脈を持たない」は、ツールの出力についてだけ成り立つ

## 先に 1 本で測った結果

費用を知るため、#4325 の `7bc29c99f` に当てた。PR 本文は読まず、後のコミットで読んだのは
`origin/main` の規則だけだったことを、実行の記録で確かめた。本 Design Doc の合意より前に当てた回なので、採否の数には入れない。

| 測ったもの | `/branch-review`（#4325） | `/code-review`（#4194 の 10 本の平均） |
| --- | --- | --- |
| 時間 | 4 分 49 秒 | 約 3 分半 |
| 入力トークン（キャッシュ込み） | 144 万 | 約 220 万 |
| 出力トークン | 1.55 万 | 約 2.2 万 |

指摘は 4 件だった。

- 3 件は、`/engineering:code-review` か `/code-review` が出していた問題と同じ
- 1 件（Trivial、コメントの記述）は、`/branch-review` だけが出した
- `/engineering:code-review` の 5 件のうち 3 件（Minor 2、Trivial 1）は、`/branch-review` が出さなかった

**副作用が 1 つあった。** レビュアーは過去のコミットを作業用のフォルダに取り出し、リポジトリの `node_modules` へのリンクを張って
`pnpm` を実行した。`pnpm` はリンク先の `node_modules` を消して入れ直そうとし、TTY が無いために止まった。壊れたものは無い。
スキルの「読むだけで行う」は prompt の指示なので、これを防げない（TPL-2658）。

## 検討した選択肢

**案 1: 過去の PR の、指摘を直す前のコミットに当てる。** 3 つのレビュアーを同じコードで比べられ、新しい PR を待たずに終わる。
ほかのレビュアーの指摘が PR 本文にあるので、読ませない手当てが要る。

**案 2: これからの PR で、ほかの 2 つと並べて当てる。** 却下。#4194 の試行の PR すべてに `/branch-review` も当てる、という
2026-12-23 の kompiro の決定がこの形だった。しかし #4194 の試行は、`/branch-review` の当て方が決まる前に 10 本に達し、採否も
決まった（#4528）。いまから並べるなら、外すかもしれないレビュアーのために、10 本たまるまで High の PR の手順を足すことになる。
`docs/process/review.md` に残るこの決定の記述は、#4528 が試行の節ごと書き直して外す。本 Design Doc は #4528 のマージを前提とする。

**案 3: 試さずにスキルを消す。** 却下。置き換えの見込みを、過去の PR で安く確かめられる。

## 現時点の方針

**案 1 を採る。**

### 当て方

対象は #4194 の最初の 10 本である。コミットは、その PR の記録で 1 回目の指摘（`engineering (same HEAD)` と `code-review`）を直した
最初のコミットの、ひとつ前とする。

指摘を比べられるのは、3 つのレビュアーが同じコードを読んだときだけである。`engineering (same HEAD)` と `code-review` は、指摘を直す前の
同じ HEAD に当てる手順だったので、どちらも下のコミットを読んだものとして扱う。記録は読んだコミットの SHA を持たないので、これは
手順と記録の文からの推定である。#4307 の `/code-review` だけは Minor を 1 件直した後に動いたが、記録によると 1 回目と同じ差分に
当てているので、同じに扱う。試行の途中で、違うコミットを読んでいたと分かった PR は、数から外して報告に書き、基準の本数は変えない。

| PR | コミット | PR | コミット |
| --- | --- | --- | --- |
| #4265 | `d126cc675` | #4301 | `af8237e0d` |
| #4267 | `94b6bc1ae` | #4307 | `59705089e` |
| #4276 | `4a889234d` | #4325 | `7bc29c99f`（上の回とは別に、当て直す） |
| #4287 | `24390e61d` | #4336 | `c67090328` |
| #4290 | `1efde61bd` | #4338 | `9e30fb0a1` |

1. コミットごとに専用の worktree を作り、依存を入れる。テストはその中だけで走らせる。ほかの場所の `node_modules` への
   リンクやコピーは作らせない
2. `/branch-review <PR>@<sha>` を 1 回だけ呼ぶ。引数で、worktree のパスと、次を読まないことを伝える:
   PR の本文・コメント・レビューのスレッド、`<sha>` より後のコミット（`origin/main` を含む）。意図は Issue とコミットメッセージから、
   `CLAUDE.md` と `.claude/rules/` は `<sha>` の版で読ませる。スキルは規則を `origin/main` でも読むように書いているが、対象の
   PR には規則も変えたもの（#4267、#4301、#4336、#4338）があり、修正後の内容が漏れうるので、引数の指示を優先させる
   呼ぶのは、対象の PR の指摘がユーザーのメッセージに 1 つも入っていない、新しいセッションからにする。fork はユーザーのメッセージを
   受け取るので（「制約・前提」）、ここに指摘があると、読まずに写せてしまう。会話を圧縮した要約、別のセッションからのメッセージ、
   Skill の引数も同じに扱う。本 Design Doc を書いたセッションは、#4325 の指摘が要約に入っているので使わない。指摘との突き合わせは、
   10 本が終わってから別に行う
3. 次の 3 つを確かめる。どれかに外れた回は捨てて当て直す
   - 呼ぶ直前に、そのセッションのユーザーのメッセージに対象の PR の指摘が無い。試行の独立はこれを前提とする
   - Skill の結果が `forked execution` である。呼んだセッションの中で動くと、ほかのレビュアーの指摘が見えている
   - 実行の記録に、読まないものを読んだ跡が無い
4. スキルの文面は、10 本が終わるまで変えない

### 数えるもの

| 数えるもの | 数え方 |
| --- | --- |
| 本物 | そのコミットのコードで 1 件ずつ確かめ、事実が正しく、何かの主張か規則に反しているもの。事実が誤りか、何にも反していないものは「当たらない」 |
| `/engineering:code-review` だけの本物 | `engineering (same HEAD)` の本物のうち、`/branch-review` が同じ問題を出していないもの。`/code-review` が出していても数える（Medium には `/code-review` が無いため） |
| `/branch-review` だけの本物 | `/branch-review` の本物のうち、`engineering (same HEAD)` と `code-review` のどちらも出していないもの |
| 参考 | 重大度、`/branch-review` だけの本物を後の回や CodeRabbit が見つけていたか、時間とトークン |

同じ問題とは、同じ場所の同じ原因を指すものである。判定は試行を行うセッションがする。kompiro が確かめられるように、
片方だけの指摘は 1 件ずつ報告に載せる。

### 採否の基準

| 10 本の結果 | 決めること |
| --- | --- |
| `/engineering:code-review` だけの本物がある PR が 2 本以下、かつ `/branch-review` だけの本物がある PR が 3 本以上 | 置き換える |
| それ以外 | やめて、スキルも消す |

途中で基準に届かないと分かっても、10 本すべてに当てる。kompiro は結果を見て、基準と違う判断をしてよい。

### 置き換える範囲

置き換えるのは**手順 8 の 1 回目だけ**とする。2 回目以降（直した箇所の確認）は、今の `/engineering:code-review` のままにする。
この試行が比べるのは 1 回目だけで、2 回目以降で `/branch-review` が役に立つかは測らないからである。

PR の段階では分けず、どの段階の PR でも 1 回目を置き換える。段階ごとに違うレビュアーを使い分けるほどの根拠が無いためで、
10 本で測っていない段階があることは、報告でも限界として書く。

### 実装の指針

1. 本 Design Doc のマージ後、10 本に当てる
2. 結果を本 Design Doc に足す PR を作る（`Refs #3684`。ADR-3818）。kompiro はその PR で採否を決める
3. 決定を ADR にする。同じ PR で本 Design Doc を消し、#3684 を閉じる（`Closes #3684`）
   - **置き換えるとき**: `docs/process.md` の手順 8、`docs/process/review.md`、`docs/process/stacked-pr.md`、`local-review` と
     `coderabbit-converge` のスキル、`scripts/review/local-review-record.ts` の既定の `Reviewers:`、
     `scripts/coderabbit/ready-gate.sh` の案内、`.claude/rules/adr.md`、PR テンプレートを直す。`branch-review` のスキルには、別の場所の
     `node_modules` をリンクして `pnpm` を走らせないことを書く。記録のレビュアーの名前は `branch-review` とする
   - **やめるとき**: `.claude/skills/branch-review/` と、そこを指す記述を消す

AT は置かない。製品の挙動は変わらず、確かめるのは報告の表である。

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし（開発の手順だけ）
- 費用: 10 本で、#4325 と同じなら約 50 分、入力は約 1400 万トークン

## 試行の結果（2027-01-01）

**基準に照らすと「やめて、スキルも消す」になる。** `/engineering:code-review` だけの本物がある PR は 5 本で、2 本以下の条件を満たさない。
`/branch-review` だけの本物がある PR は 10 本で、3 本以上の条件は満たす。置き換えには両方が要る。

### 数

| PR | `/engineering:code-review` の本物 | うち `/branch-review` も出した | `/engineering:code-review` だけ | `/branch-review` の指摘 | うち本物 | `/branch-review` だけ |
| --- | --- | --- | --- | --- | --- | --- |
| #4265 | 1 | 0 | 1 | 4 | 4 | 4 |
| #4267 | 5 | 5 | 0 | 10 | 8 | 3 |
| #4276 | 2 | 2 | 0 | 3 | 3 | 1 |
| #4287 | 1 | 1 | 0 | 3 | 3 | 2 |
| #4290 | 4 | 1 | 3 | 3 | 3 | 1 |
| #4301 | 3 | 2 | 1 | 5 | 5 | 2 |
| #4307 | 1 | 1 | 0 | 2 | 2 | 1 |
| #4325 | 5 | 3 | 2 | 4 | 4 | 1 |
| #4336 | 4 | 4 | 0 | 8 | 8 | 2 |
| #4338 | 3 | 2 | 1 | 6 | 6 | 4 |
| 合計 | 29 | 21 | 8（5 本） | 48 | 46 | 21（10 本） |

「`/branch-review` だけ」は、`/engineering:code-review` の 1 回目と `/code-review` のどちらも出していないものである。`/branch-review` が
「出した」と数えるのは、指摘の表に書いたものだけで、「確認した範囲」や「確かめられなかった懸念」で触れただけのものは数えない。

### `/engineering:code-review` だけの本物（8 件）

| PR | 重大度 | 場所 | 内容 |
| --- | --- | --- | --- |
| #4265 | Trivial | `docs/acceptance/4048-same-id-arrival.md:74` | 比べないものとして、この PR が直した #3720 を挙げたまま |
| #4290 | Minor | `packages/app/src/hooks/useAppViews.ts:339` | org だけのファイルの履歴へ進むと、空の System タブに残る。`/code-review` も出した。`/branch-review` は「確かめられなかった懸念」に書いたが、指摘にはしなかった |
| #4290 | Minor | `docs/acceptance/repo-backed-permalink-deep-anchor.md:25` | アンカーの書式の引用に、この PR が足した `.` が無い |
| #4290 | Trivial | `packages/core/src/renderer/anchor-owner.ts:14` | org に当てはまらなくなったコメント |
| #4301 | Minor | `docs/acceptance/karasu-nest-inline-share.md:62` | 「各階層へ」と書くが、e2e は最後の階層まで下りていない |
| #4325 | Minor | `packages/core/src/fs/import-resolver.test.ts:3496` | 診断の位置を確かめるテストが、新しい `related` の位置を見ていない |
| #4325 | Trivial | `packages/cli/src/diff.ts:130` | エラーの行だけ `related` を書き出さない。今は `related` を持つエラーが無いので起きない。`/branch-review` は「確認した範囲」で気づいたが、影響が無いとして指摘にしなかった |
| #4338 | Minor | `docs/acceptance/1681-cli-pack-only-bundle.md:13` | `files` の一覧と、引用したテスト名が古い |

### `/branch-review` だけの本物（21 件）

「後で」は、その PR の記録で、2 回目以降の `/engineering:code-review`、CodeRabbit CLI、PR での CodeRabbit のどれかが同じ問題を出しているかである。

| PR | 重大度 | 場所 | 内容 | 後で |
| --- | --- | --- | --- | --- |
| #4265 | Minor | `packages/core/src/fs/block-ownership.ts:163` | 組み立て済みの service を path import で通ると、別の宣言の `label` が出る。診断は出ない。この PR で生じ、リリースされて今も残る（[#4547](https://github.com/kompiro/karasu/issues/4547)） | 無し |
| #4265 | Minor | `.changeset/service-without-content-gives-way.md:10` | 未リリースの changeset が、この PR の挙動と逆を書いたまま | 無し |
| #4265 | Trivial | `packages/core/src/fs/node-arrival.ts:95` | コメントが、足したリストの和集合に触れていない | 無し |
| #4265 | Trivial | `docs/acceptance/3720-named-import-label.md:11` | 対象ファイルに `stub-texts.ts` が無い | 無し |
| #4267 | Minor | `docs/acceptance/0067-warnings-refresh-after-edit.md:46` ほか | 一覧が閉じたままなので、手順どおりにしても文言が見えない | CLI、2 回目以降、CodeRabbit |
| #4267 | Minor | `packages/app/src/hooks/useOrgView.ts:152` | 壊れたファイルを開くと、Org タブに前のファイルの警告が残る（以前から） | 2 回目以降 |
| #4267 | Trivial | `docs/acceptance/2184-unassigned-domain-in-system.md:45` ほか | 手動項目に本番の URL がある（規則に反する） | CLI、2 回目以降、CodeRabbit（ほかのファイルを含む） |
| #4276 | Minor | `packages/core/src/builtins/reference-data.ts:565` | `shape` の説明が、`url()` を自作の SVG 用とだけ書く（以前から） | 無し |
| #4287 | Major | `packages/app/src/render/bare-route-function.test.ts:276` | 2 つの綴りが同じキャッシュを読むようになり、既存のテストが回帰を捕まえなくなった | 2 回目以降 |
| #4287 | Minor | `packages/app/src/render/bare-route.ts:111` | コメントの例は `@<ref>` が無いと成り立たない | 無し |
| #4290 | Minor | `.changeset/non-ascii-anchors.md:12` | 未リリースの changeset が、team について事実でなくなった | 無し |
| #4301 | Minor | `docs/acceptance/2993-gallery-client-side-rendering.md:65` | slug は「小文字 12 字」とあるが、使えない文字が 4 つある | CodeRabbit |
| #4301 | Minor | `docs/acceptance/2610-gutter-side-by-capacity.md:63` ほか | 手動項目に本番の URL がある（以前から） | 無し |
| #4307 | Minor | `docs/test-perspectives/TPL-1681-publishable-tarball-completeness.md:68` | もう無い目視の確認へ案内する（以前から） | 無し |
| #4325 | Trivial | `packages/cli/src/compile-system-view.ts:67` | コメントが `karasu diff` に当てはまらない | 無し |
| #4336 | Major | `docs/test-perspectives/TPL-1720-validation-target-set-enumerates-all-kinds.md:13` | `packages/core/src/resolver/warnings.ts` を `*-warnings.ts` に分けた結果、分けた先の 1 つを変えたときに引ける TPL が 16 件から 0〜1 件に減った | 無し |
| #4336 | Minor | `docs/spec/i18n.md:18` | 「すべての文字列は `en.ts` と `ja.ts` に置く」が、足した段落と矛盾する | CodeRabbit |
| #4338 | Minor | `scripts/lint/skill-cli-refs.ts:167` | topic の古い名前を skill が使っても、lint が通る。今は古い名前が無いので起きない | 無し |
| #4338 | Minor | `.github/workflows/reference-docs-check.yml:9` | 検査を並べたコメントに、足した検査が無い | 無し |
| #4338 | Trivial | `docs/test-perspectives/TPL-3103-shipped-doc-links-resolve-where-installed.md:7` | 当てはまるものの例に、消した写しが残る | 無し |
| #4338 | Trivial | `.claude/skills/branch-review/SKILL.md:5` | 説明に、本文から消えた観点が残る | 無し |

本物に数えなかった 2 件は、どちらも #4267 にある。1 つは Swap と改名で一覧が開き直すという指摘で、そのコミットの ADR-3179 が、開く
ファイルのパスが変わることを「別のモデルを開いた」と定めていた（`/code-review` の同じ指摘も、#4194 で本物に数えていない）。もう 1 つは
英語の AT に日本語の語が混ざるという指摘で、反する規則が無い。

TPL の古い記述 2 件（#4307 と #4338）は、この結果と一緒に直した。#4547 のほかに、次の 8 件が今の `main` に残る。#4265 の Trivial 2 件、
#4276、#4301 の URL、#4325、#4336 の Major、#4338 の lint と workflow のコメントである。ほかに、#4290 の changeset の誤った記述は、
そのままリリースされて `packages/*/CHANGELOG.md` に残る（#4265 の changeset は、リリースのときに直った）。直さない理由は、この結果を足した
PR の記録に書いた。スキルの説明に残る観点は、採否を決める PR で扱う。

### 費用

| | `/branch-review`（10 本の平均） | `/code-review`（#4194 の 10 本の平均） |
| --- | --- | --- |
| 時間 | 約 6 分（3 分 43 秒〜9 分 18 秒） | 約 3 分半 |
| 入力トークン（キャッシュ込み） | 約 370 万 | 約 220 万 |
| 出力トークン | 約 3.2 万 | 約 2.2 万 |

`/engineering:code-review` の費用は記録に無い。

### 当て方の確認

10 本とも「当て方」の 3 つの確かめを通り、捨てて当て直した回は無い。引数では、読む worktree と読まないもののほかに、差分の起点の
コミットと閉じる Issue の番号も渡し、PR を開かずに済むようにした。PR の後で足された規則を根拠にした指摘の重大度を 1 段下げる、という
スキルの決まりは、`<sha>` の版の規則だけを読ませたので使わせていない。スキルは 10 本とも同じ版（blob `ed4853da2`）である。Issue のコメントは、
どれも対象のコミットより前に書かれたものだった。

### 結果の限界

- **本物かと、同じ問題かの判定は、試行を行った 1 つのセッションがした。** `/engineering:code-review` の 29 件は #4194 の結果どおり
  すべて本物とした。コミットのコードか文書で 1 件ずつ確かめたのは、片方だけの指摘である。`/branch-review` の指摘のうち、ほかのレビュアーも
  出していた 25 件は、PR で直されていることをもって本物とした
- **判定に迷ったものが 3 つある。どう数えても結論は変わらない。** すべての組み合わせで、`/engineering:code-review` だけの本物は 8〜9 件
  （5〜6 本）、`/branch-review` だけの本物は 20〜23 件（9〜10 本）になる
  - #4276 の `gen-docs.ts` の冒頭の記述：`/branch-review` は、`reference-data.ts` の冒頭についての指摘の中で触れた。両方が出したと数えたが、
    別の問題と見れば、両方の「だけ」が 1 件ずつ増える
  - #4276 の `shape` の説明：誤りではなく不足なので、本物と見ないこともできる
  - #4301 の `.claude/rules/acceptance.md:93`：検査が読まないパスがあることを、`/branch-review` は規則の文の誤りとして、`/code-review` は正規表現の
    不足として出した。両方が出したと数えたが、場所で分ければ `/branch-review` だけになる
- **各レビュアーを 1 回ずつしか当てていない。** 同じ差分でも回ごとに指摘は変わる。#4325 には費用を測った回でも当てていて、そのときは
  `/engineering:code-review` の 5 件のうち 3 件を、今回は 2 件を出さなかった。片方だけの指摘のうち、どれだけが
  レビュアーの違いで、どれだけが回ごとのぶれかは分からない
- **重大度は、レビュアーがそれぞれ自分で付けた。** 両方が出した指摘では、`/branch-review` のほうが 1 段重いものが 5 件あり、軽いものは無かった。
  重大度の内訳を比べると、`/branch-review` が実際より重く見える
- `/engineering:code-review` は、実装したセッションが PR ごとに書いた依頼文で動いた。`/branch-review` の引数はどの PR でも同じ形で、実装の知識を
  含まない
- 対象は `packages/` を変える High の PR だけである

### 読み取れること

- **置き換えを止めているのは、失うほうの条件だけである。** 得るほうの条件は 3 本以上に対して 10 本で、大きく超えた。基準は 2 つの条件を
  別々に見るので、失うものと得るものの差は結果に表れない
- **この 10 本の 1 回目を置き換えていたら、失うのは 8 件（Minor 5、Trivial 3）、得るのは 26 件だった。** 26 件は、上の 21 件（Major 2、
  Minor 13、Trivial 6）に、`/code-review` も出した 5 件を足したものである。これは `/code-review` を当てないときの差で、Medium の PR を
  測ったものではない。`/code-review` も当てる PR（`packages/` を変える High）では、その指摘を両方から除いて 7 件と 21 件になる
- 1 本あたりの本物は、`/engineering:code-review` が 2.9 件、`/branch-review` が 4.6 件である
- 21 件のうち 15 件は、その PR の記録に最後まで出てこない。記録に無くても直っているものはあり、#4287 のコメントの例は同じ PR の中で、
  #4265 の changeset はリリースのときに直った。#4547 はそのままリリースされた
- 失う 8 件は、古い記述が 4 件、テストの範囲が 2 件、利用者に届く動作が 1 件（#4290。`/code-review` も出した）、今は起きないものが 1 件である

## 未解決の問い / 決めないこと

- **`packages/` を変える High 以外の PR での効き目**: 測らない。置き換えた場合の様子は、通常の記録から読む
- **書き込みの範囲の宣言**: fork のツールを絞るかは、置き換えると決まったときに実装の PR で決める。Bash を渡す限り、
  編集のツールを外しても書き込みは止まらない
