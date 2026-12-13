# Low PR merger がマージした PR の `Closes` で Issue が閉じるようにする

- **日付**: 2026-12-12
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4028](https://github.com/kompiro/karasu/issues/4028)
  - 関連 ADR: [ADR-3673](../adr/3673-low-pr-merger-workflow.md)（merger と App の権限。本設計はその「Contents と Pull requests の write だけ」を改める）、[ADR-3271](../adr/3271-close-issue-with-pr.md)（実装 PR は `Closes #N` で Issue を閉じる）
  - 関連 TPL: [TPL-3673](../test-perspectives/TPL-3673-privileged-workflow-treats-pr-as-data.md)（書き込み権限を持つ workflow）、[TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)（失敗を通過扱いにしない）
  - コード: `.github/workflows/low-pr-merger.yml`（merge job）、`scripts/review/await-low-merge-flow.ts`、`scripts/ci/low-pr-merger-triggers.test.ts`

## 背景・課題

Low の PR #4026 は本文に `Closes #3673` を持ち、GitHub も #3673 を「閉じる Issue」として認識していた（`closingIssuesReferences`）。それでも、Low PR merger が 2026-12-12 14:14 UTC にマージした後、#3673 は open のまま残り、手で閉じた。どこにもエラーは出なかった。

ADR-3271 は、PR と Issue が同時に閉じることで Issue の open / closed がそのまま作業の残りを表す、としている。merger がマージした PR ではこれが黙って破れる。

原因は、App（`low-pr-merger`）に Issues の書き込み権限が無いことだと考える。根拠は次の 3 つで、権限を足して試してはいない。

- 同じ日に kompiro がマージした #3893 では、`Closes #3681` が 1 秒後に #3681 を閉じた。repo の設定や書き方の問題ではない
- merger は 2026-11-13 からの 23 本をマージし、`Closes` を持つのは #4026 だけだった。ほかに反例は無い
- GitHub の community の [discussion 24869](https://github.com/orgs/community/discussions/24869) に、API で PR をマージする App に Issues の書き込み権限が無いと、`Closes` が何も言わずに失敗する、という報告と解決がある（2019 年の利用者の報告。GitHub の公式文書はマージする側に要る権限を書いていない）

## 制約・前提

- **App の鍵を持つ job は repo のコードを実行しない**（ADR-3673、TPL-3673）。merge job に checkout やスクリプトを足さない。
- **App の権限は kompiro だけが変えられる。** App の設定で権限を足し、`kompiro/karasu` への install で新しい権限を承認する、の 2 段になる。
- **`create-github-app-token` は、App に無い権限を求めるとトークンを作れずに失敗する。** 設定より先に workflow が入ったり、後から権限が外れたりすると、merge job が失敗し、Low の PR が 1 本もマージされなくなる（run は赤くなる）。
- **本番でしか確かめられない。** `Closes` を持つ Low の PR を merger がマージするまで、権限で直ったとは言えない。
- 対象外: #4026 より前にマージされた PR（`Closes` を持つものは無い）。再生成 PR の routine（`Closes` を書かない）。

## 検討した選択肢

### 案 1: App に Issues の書き込み権限を足す

App に `Issues: write` を足し、merge job のトークンで `permission-issues: write` を求める。Issue は GitHub が閉じる。

**メリット**

- 変更は workflow の 1 行と設定だけ。閉じる処理も、その重複や失敗の扱いも自分で持たない
- 人がマージしたときと同じ記録になる（Issue に「#N で閉じた」と残る）

**デメリット**

- 鍵が漏れたときにできることが増える。Issue を作る・閉じるほか、既にある Issue の本文・コメント・ラベルを書き換えられるようになる。Claude のセッションは Issue を作業の依頼として読み、kompiro の認証情報で動くので、書き換えた Issue からセッションを誘導する経路ができる
- 原因の見立てが違っていれば、足しても閉じず、エラーも出ない

### 案 2: マージの後に、`GITHUB_TOKEN` で Issue を閉じる job を足す

merge の次に、`issues: write` の `GITHUB_TOKEN` を持つ job を置く。`main` のスクリプトで、merger がマージした PR の `closingIssuesReferences` を読み、open の Issue を閉じる。

**メリット**

- App の鍵は何も得ない
- 閉じられなければ run が失敗する

**デメリット**

- GitHub がふつう自動で行うことを、スクリプトとテストで持ち続ける。PR の読み直し、既に閉じた Issue、途中で失敗したときの再実行を自分で扱う
- Issue には `github-actions[bot]` が閉じたと残り、どの PR で閉じたかは別にコメントで書く必要がある
- マージの後に run が止まると、次の run はマージ済みの PR を見ないので、Issue は残る。PR の close で起動する別の workflow（`pull_request_target: closed`）にすればこれは避けられるが、スクリプトを持ち続けることは変わらない

### 案 3: 手順で確かめる

`.claude/rules/adr.md` に、マージの後に Issue が閉じたかを確かめて手で閉じる、と書く。

**メリット**

- 権限も workflow も変わらない

**デメリット**

- マージがセッションに依存しないようにした ADR-3673 の目的から戻る。PR を作ったセッションが終わっていれば、誰も閉じない

### 案 4: Low の PR では `Closes` を使わない

**メリット**

- 何も変えなくてよい

**デメリット**

- ADR-3271 に反する。Low の PR だけで終わる Issue（テストの追加など）が毎回 open のまま残る

## 比較

| 観点                       | 案 1                                                    | 案 2                 | 案 3                    | 案 4              |
| -------------------------- | ------------------------------------------------------- | -------------------- | ----------------------- | ----------------- |
| セッションが無くても閉じる | ○                                                       | ○                    | ×                       | ×                 |
| 足すコード                 | 1 行                                                    | job 1 つとスクリプト | 無し                    | 無し              |
| App の鍵でできること       | Issue の書き込みが増える                                | 変わらない           | 変わらない              | 変わらない        |
| 失敗に気づけるか           | 権限が外れれば run が失敗する。見立てが違えば気づけない | run が失敗する       | 確かめた人が気づく      | 当たらない        |
| 既存の決定                 | ADR-3673 の App の権限を改める                          | 変えない             | ADR-3673 の目的に反する | ADR-3271 に反する |

## 現時点の方針

**案 1 を採用し、閉じなかったことに気づけるように `await-low-merge.ts` に確認を足す。**

- **鍵で増える範囲は、今の範囲に比べて小さい。** いまの鍵でも、ファイルを commit して PR を開き、required check が通れば `main` にマージできる（ADR-3673「代償」）。Issue の書き込みは、それより弱い。#4028 では「#4022 が狭めようとしている範囲を広げる」と書いたが、#4022 が狭めるのは deploy の secret に届く経路で、Issue の権限はその経路を増やさない。
- **Issue の書き換えからセッションを誘導する経路は、知ったうえで受け入れる。** 鍵を持つ者は、いまでもセッションが従う `CLAUDE.md` や `.claude/` を変えて `main` に入れられるので、届く先は増えない。`issues` や `issue_comment` で起動する workflow は無く、そこから動くものも無い。ラベルや本文を読む仕組み（`bug` ラベルでテストを求める Review tier、`release` ラベルの Issue があると止まるリリース準備）は誤らせられるが、検査を緩めるか手順を止めるだけで、鍵がいま直接できることを超えない。ADR にもこの経路を書く。
- **閉じなかったことは、確認で分かるようにする。** 権限が外れたときは merge job が失敗するので気づける。残るのは、原因の見立てが違っていた場合と、GitHub がほかの理由で閉じない場合で、どちらもエラーが出ない。Low の PR を作ったセッションは `await-low-merge.ts` でマージを待つので、マージを見たら、その PR が閉じるはずの Issue を読み、まだ open のものを `openIssues` として出す。閉じる操作はしないので、スクリプトは読み取りだけのままである。セッションが既に終わっていれば誰も気づかないが、`kompiro/karasu` の Issue を閉じること自体は GitHub が行うので、失うのは知らせだけである（別の repo の Issue は「決めないこと」）。
- **権限を足しても閉じなければ、案 2 に移る。** 原因は試して確かめたものではないので、最初の 1 件で判断する。移るときは、使わない権限を残さないよう、先に案 1 を下の「戻し方」の順で戻す。

### 仕様の変更

```diff file=.claude/rules/adr.md
@@

 | `outcome` | すること |
 | --- | --- |
-| `merged-by-merger` | 終わり。下の「マージ後の後始末」をする |
+| `merged-by-merger` | 終わり。下の「マージ後の後始末」をする。`openIssues` が空でなければ、PR が `Closes` で指した Issue が閉じていない。その Issue を手で閉じ、JSON 行と一緒に kompiro に知らせる。`null` なら読めていないので、`Closes` で指した Issue が閉じたかを `gh issue view` で確かめ、open なら同じようにする |
 | `merged-otherwise` | merger の App 以外（人の手など）がマージした。下の「マージ後の後始末」をする |
 | `fix-pr` | `reasons` の問題を PR で直し、もう一度走らせる。コミットを足すなら下の「PR を作った後に差分を足すとき」に従う |
 | `checks-stuck` | 止まった check を `gh run rerun <run-id>` で走らせ直す。必須 check が 1 本も現れていなければ PR を close して reopen する。もう一度走らせる |
```

### 実装の指針

順序を守る。1 が済むまで 2 の PR をマージしない。

1. **kompiro**: App `low-pr-merger` の設定で Repository permissions の Issues を Read and write にし、`kompiro/karasu` への install で新しい権限を承認する。既存の workflow は求める権限を名指ししているので、merger の動きは 2 が入るまで変わらない（鍵でできることは、承認した時点で増える）。
2. 実装 PR（`Refs #4028`。理由は下の「Issue を閉じる時点」）:
   - `low-pr-merger.yml` の merge job のトークンに `permission-issues: write` を足し、理由（#4028）をコメントに書く
   - `low-pr-merger-triggers.test.ts` で、トークンが求める権限が `contents`・`pull-requests`・`issues` の 3 つちょうどであることを固定する
   - `await-low-merge-flow.ts` の `merged-by-merger` に `openIssues: string[] | null` を足す。`closingIssuesReferences` のうちまだ open のものを `owner/repo#N` の形で入れる。別の repo の Issue も外さない（App は `kompiro/karasu` にしか入っていないので、閉じない）。マージの直後は GitHub が閉じる前のことがあるので、open があれば 1 回だけ待って読み直す
   - 読めなければ `null` とし、空とは分ける（TPL-2786）。読み取りの失敗を外へ投げない。投げると待ちのループが読み直しを続け、マージ済みの PR が `timeout` になる。`outcome` は `merged-by-merger` のままにする
   - `.claude/rules/adr.md` を上の文面のとおりにする
   - TPL-3673 のチェックリストに「人の操作に付いてくる動作（Issue の自動クローズなど）が、その名義の権限でも起きるか。起きなければ黙って失敗しないか」を `[judgment]` の項目として足す
3. 本番での確認: 2 の後、`Closes` を持つ Low の PR を merger が初めてマージしたとき、Issue が閉じ、`openIssues` が空であることを見る。`Closes` を持つ Low の PR は 23 本に 1 本しか無かったので、先に現れなければ 4 の PR の `Closes #4028` がこの確認になる。
4. ADR 昇格（`Closes #4028`）: `docs/adr/4028-merger-closes-linked-issues.md` とし、本 Design Doc は同じ PR で削除する。ADR-3673 は supersede せず、App の権限だけを改めたと書く。ADR-3673 は frontmatter だけを変え、`related_to` に ADR-4028 を足し、App の権限を書いた `assumptions` の行に Issues を足す。

4 の PR で確かめる場合は、ADR に「本番での確認はこの ADR の PR で行う」と書き、閉じなかったときの行き先として案 2 の内容も残す（Design Doc は消えているため）。閉じなければ #4028 は open のまま残るので、そこで案 2 を進め、ADR-4028 は新しい ADR で supersede する。

**Issue を閉じる時点**: 実装 PR で `Closes #4028` と書かず、ADR の PR で閉じるのは、ADR-3271 と ADR-3818 の書き方から外れる例外である。原因の見立てが本番で確かめられるまで #4028 が直ったとは言えず、外れていれば同じ Issue で案 2 を進めるので、そうする。代わりに、Review tier は `Closes` からしか裏付けの Design Doc を探さないので、上の「仕様の変更」のブロックは一致に数えられず、`.claude/rules/adr.md` は High のまま人が読む（実装 PR は workflow を含むので、どのみち High である）。この例外は ADR-4028 にも書く。

受け入れテスト（AT）は作らない。変わるのは開発の運用だけで、vitest と上の 3 で確かめる。

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし（開発の運用だけ）
- ドキュメント更新: `.claude/rules/adr.md`、TPL-3673
- 戻し方: 実装 PR を revert してから、App の権限を外す。逆の順では merger が止まる

## 未解決の問い / 決めないこと

- Low 以外の PR は人がマージするので、対象にしない。
- 閉じなかったことを、セッションが無いときにも知らせる仕組みは足さない。必要になれば案 2 の job を確認だけに使える。
- 別の repo の Issue を指す `Closes`（`Closes kompiro/hane#N` など）は、案 1 の後も閉じないと見ている（App がその repo に入っておらず、権限が届かない）。Low の PR にはまだ例が無いので、閉じる仕組みは足さない。`openIssues` に出たものをセッションが手で閉じ、セッションが既に終わっていれば open のまま残ることを受け入れる。
- `Closes` が PR の本文に無くコミットメッセージにだけあると、`closingIssuesReferences` に入らず、`openIssues` にも出ない。PR の本文に書くのが決まり（ADR-3271）なので、対象にしない。
