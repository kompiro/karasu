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

費用を知るため、#4325 の `7bc29c99f` に当てた。PR 本文と後のコミットを読んでいないことは、実行の記録で確かめた。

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

| PR | コミット | PR | コミット |
| --- | --- | --- | --- |
| #4265 | `d126cc675` | #4301 | `af8237e0d` |
| #4267 | `94b6bc1ae` | #4307 | `59705089e` |
| #4276 | `4a889234d` | #4325 | `7bc29c99f`（上で測った 1 本。数に入れる） |
| #4287 | `24390e61d` | #4336 | `c67090328` |
| #4290 | `1efde61bd` | #4338 | `9e30fb0a1` |

1. コミットごとに専用の worktree を作り、依存を入れる。テストはその中だけで走らせる。ほかの場所の `node_modules` への
   リンクやコピーは作らせない
2. `/branch-review <PR>@<sha>` を 1 回だけ呼ぶ。引数で、worktree のパスと、次を読まないことを伝える:
   PR の本文・コメント・レビューのスレッド、`<sha>` より後のコミット（`origin/main` を含む）。意図は Issue とコミットメッセージから、
   `CLAUDE.md` と `.claude/rules/` は `<sha>` の版で読ませる。スキルは規則を `origin/main` でも読むように書いているが、#4336 と
   #4338 は規則も変えており、修正後の内容が漏れうるので、引数の指示を優先させる
3. 次の 2 つを確かめる。どちらかに外れた回は捨てて当て直す
   - Skill の結果が `forked execution` である。呼んだセッションの中で動くと、ほかのレビュアーの指摘が見えている
   - 実行の記録に、読まないものを読んだ跡が無い。例外は #4325 の回で、`origin/main` の規則を読んでいるが、#4325 は規則を
     変えていないので数に入れる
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

1. 本 Design Doc のマージ後、残りの 9 本に当て、報告を kompiro に見せる
2. kompiro の決定を ADR にする。同じ PR で本 Design Doc を消し、#3684 を閉じる（`Closes #3684`）。試行の結果は本 Design Doc に
   足さず、ADR に直接書く。足しても同じ PR で消えるためで、ADR-3818 の「結果を Design Doc に足す」の例外とする
   - **置き換えるとき**: `docs/process.md` の手順 8、`docs/process/review.md`、`docs/process/stacked-pr.md`、`local-review` と
     `coderabbit-converge` のスキル、`scripts/review/local-review-record.ts` の既定の `Reviewers:`、
     `scripts/coderabbit/ready-gate.sh` の案内、`.claude/rules/adr.md`、PR テンプレートを直す。`branch-review` のスキルには、別の場所の
     `node_modules` をリンクして `pnpm` を走らせないことを書く。記録のレビュアーの名前は `branch-review` とする
   - **やめるとき**: `.claude/skills/branch-review/` と、そこを指す記述を消す

AT は置かない。製品の挙動は変わらず、確かめるのは報告の表である。

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし（開発の手順だけ）
- 費用: 残りの 9 本で、#4325 と同じなら約 45 分、入力は約 1300 万トークン

## 未解決の問い / 決めないこと

- **`packages/` を変える High 以外の PR での効き目**: 測らない。置き換えた場合の様子は、通常の記録から読む
- **書き込みの範囲の宣言**: fork のツールを絞るかは、置き換えると決まったときに実装の PR で決める。Bash を渡す限り、
  編集のツールを外しても書き込みは止まらない
