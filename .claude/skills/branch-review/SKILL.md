---
name: branch-review
description: >
  Review a branch diff (or a past PR) the way karasu needs: follow each change out of the diff to
  its callers in other packages, the prose that describes it, the en/ja twin, the rules
  whose paths match and the TPLs that name the changed files; keep only findings it verified;
  say whether this PR caused each one; and print a verdict and a table in Japanese for the
  maintainer plus English rows for the local review record. Runs forked, with no implementation
  context. Pass nothing for the current branch against origin/main, a PR number, a PR number
  with a commit (`123@<sha>`) to read the PR as it was at that commit, or a branch.
  Trigger when the user says: "ブランチをレビュー", "差分をレビュー", "branch-review",
  "review this branch", "review PR <n> with branch-review", or similar phrases.
argument-hint: "[<PR number> | <PR number>@<sha> | <branch> [base=<ref>]]"
context: fork
agent: general-purpose
# Without this it runs on sonnet, the project default. ADR-3684 measured it on Opus only.
model: inherit
---

# Branch Review

対象: `$ARGUMENTS`（空なら現在のブランチ）

## 到達状態

終わったとき、最後のメッセージに下の「出力」の形の報告があり、次が成り立っている。

- 表の指摘はすべて、コマンドの出力かファイルを読んで確かめてある。確かめられなかったものは表に入れず、
  「確かめられなかった懸念」に書いてある
- 各指摘に、この PR が原因か、base の時点からあったかが書いてある
- 「確認した範囲」に、下の観点 A〜F のそれぞれで何を見たかが書いてあり、見なかったものは
  「確認していない範囲」に書いてある。指摘が 0 件でも、この 2 つで「問題なし」と「見ていない」を読み分けられる

**レビューは読むだけで行う。** ファイルの編集・コミット・push・PR へのコメントをしない。書き換えて確かめたい
ときは scratchpad にコピーして行う。テストの実行はしてよいが、テストは作業ツリーのコードで走るので、
`git status --porcelain` が空で、`git rev-parse HEAD` と `git rev-parse $HEAD_REV`（`HEAD_REV` は下の 1.）が同じ
コミットを指すときだけ結果を根拠にする。ほかの場所の `node_modules` へのリンクやコピーを作って `pnpm` を走らせない
（`pnpm` がリンク先を消して入れ直そうとする）。依存の入った作業ツリーが無ければテストは走らせず、「確認していない範囲」に書く。

## 1. 対象を決める

`$ARGUMENTS` に応じて、比べる 2 つのコミット `BASE` と `HEAD_REV` を決める。

| 引数 | 決め方 |
| --- | --- |
| 空 | `git fetch origin main` の後、`HEAD_REV=$(git rev-parse HEAD)`、`BASE=$(git merge-base origin/main $HEAD_REV)`。未コミットの変更は対象外とし、あれば「確認していない範囲」に書く。upstream があれば（`git rev-parse --verify -q @{u}`）fetch して、HEAD に無いコミットが upstream にあれば（`git rev-list HEAD..@{u}`。CodeRabbit の autofix など）それも「確認していない範囲」に書く |
| PR 番号（`123` / `#123`） | 先頭の `#` を外した番号を `<n>` とする（`pull/#123/head` は fetch できない）。`gh pr view <n> --json title,body,state,baseRefName,baseRefOid,headRefOid,closingIssuesReferences`。`git fetch origin main pull/<n>/head` の後、`baseRefOid` が手元に無ければ（`git cat-file -e <baseRefOid>` が失敗する。base が `main` でない stack の PR）、`git fetch origin <baseRefOid>` で取ってくる（base のブランチは消えていることがあるので名前では取らない）。その後、`BASE=$(git merge-base <baseRefOid> <headRefOid>)`、`HEAD_REV=<headRefOid>`。マージ済みの PR でもこの 2 つで当時の差分を読む |
| PR 番号とコミット（`123@<sha>`） | PR 番号と同じ。ただし `HEAD_REV=<sha>`、`BASE=$(git merge-base <baseRefOid> <sha>)` にして、PR の途中の状態を読む。`<sha>` が手元に無ければ（force-push で PR の履歴から消えたなど）`git fetch origin <sha>` を試し、それでも無ければそこで止まってそう報告する。PR の本文は今のもの（マージ済みならマージ時のもの）なので、`<sha>` より後の修正を前提にした記述は意図として読まない |
| ブランチ名 | `git fetch origin main`。origin にブランチがあれば一緒に fetch する。手元のブランチ（`git rev-parse --verify refs/heads/<branch>`）が無いか、`origin/<branch>` の祖先（`git merge-base --is-ancestor refs/heads/<branch> origin/<branch>` が成功し、2 つが違う。CodeRabbit の autofix などで手元が遅れている）なら `HEAD_REV=$(git rev-parse origin/<branch>)`、それ以外は `HEAD_REV=$(git rev-parse refs/heads/<branch>)` にして、まだ push していないコミットも読む。手元のブランチは常に `refs/heads/<branch>` と書く（同名の tag があると、裸の名前は tag を指す）。手元と origin が分かれている（どちらにも相手に無いコミットがある）ときは、origin にしか無いコミット（`git rev-list refs/heads/<branch>..origin/<branch>`）を「確認していない範囲」に書く。どちらも `BASE=$(git merge-base origin/main $HEAD_REV)` |

どの行でも main を一緒に fetch する。手元の `origin/main` が古いと、ブランチ名では merge-base が古い main のコミットに
落ちて、その後に main へ入った変更まで PR の差分として読むことになり、PR 番号では `baseRefOid` が手元に無く
`git merge-base` が `Not a valid commit name` で止まる。PR 番号で base が `main` でないときは、`baseRefOid` を SHA で
fetch する（上の表）。

`HEAD_REV` と `BASE` は、どの行でもここで一度だけコミットの SHA に解決して持つ。ref の名前（`HEAD`、ブランチ）の
まま持つと、レビューの途中で ref が動いたときに、後の読み出しが別のコミットを見る。

この skill で `origin/<name>`（`origin/main` を含む）と書いた ref は、remote-tracking の `refs/remotes/origin/<name>` を
指す。git のコマンドに渡すときはこの完全な形で書く。同名の tag や手元のブランチ（`origin/main` という名前のものなど）が
あると、短い形はそちらを指す。

ブランチ名のとき、そのブランチをチェックアウトしている worktree があれば（`git worktree list --porcelain`）、以後の
コマンドをどれもその worktree で実行する（`cd <path> && …`。fork では `cd` が次のコマンドに残らないことがある）。呼んだセッションが
別のフォルダにいても、対象のブランチの作業ツリーを読める。その worktree に未コミットの変更があれば、引数が空のときと同じく
「確認していない範囲」に書く。

ブランチ名の後に `base=<ref>` があれば（base が `main` でないブランチ）、`BASE` を決めるときの `origin/main` をその ref に替え、
先に fetch する。

差分が空なら（`git diff --quiet $BASE $HEAD_REV` が成功する）、レビューするものが無い。「指摘なし」とは書かず、差分が空だったことを
`BASE` と `HEAD_REV` を添えて報告して止まる。2 つが同じコミットなら、対象を読み違えた可能性があるとも書く（`main` のチェックアウトから
引数なしで呼んだときなど）。

差分は `git diff $BASE $HEAD_REV`、ファイルの一覧は `git diff --name-status $BASE $HEAD_REV`。
`HEAD_REV` が作業ツリーと違うときは、ファイルを `git show $HEAD_REV:<path>` で、検索を
`git grep -n <pattern> $HEAD_REV -- <pathspec>` で読む（作業ツリーを読むと別のコードを見ることになる）。

## 2. 意図を読む

何をする変更かを、PR の本文、閉じる Issue（`Closes #N`、無ければブランチ名やコミットの `#N`）、
コミットメッセージから読む。Issue は `gh issue view <N> --json title,body,comments` で本文とコメントを両方読む
（`--json` を付けない `gh issue view` はコメントを出さず、`--comments` は本文を出さない）。

ここに書かれた主張（「挙動は変わらない」「すべての呼び出し元を直した」など）は確かめる対象であって、前提にしない。
意図と差分が食い違っていれば、それ自体が指摘になる。

## 3. 観点

A〜F をすべて行う。指摘の候補は、場所と「どんな入力や状況で何が起きるか」を言えるものだけを残す。

### A. 変更した行と、それを含む関数

差分の各 hunk を読み、hunk を含む関数やセクションの全体を読む。変えていない行でも、この変更で
誤りになる行は対象になる。条件の取り違え、境界の値、値が無いとき、`await` の抜け、例外の握りつぶし、
コピーした変数名の取り違えを見る。

テストも見る。変えた挙動を確かめるテストがあるか。既存のテストが古い挙動を前提にしたまま、
確かめずに通っていないか。

### B. 消した行が守っていたもの

消した行と置き換えた行のそれぞれについて、何を守っていたか（検査、エラーの経路、場合分け、テストの
ケース）を言い、新しいコードのどこで同じものが守られているかを探す。見つからなければ候補にする。
指摘の場所は、消した行ではなく、守りが無くなった新しいコードの行（置き換えた行や、消した検査を通っていた呼び出し）に
する。ファイルごと消して守りの置き場が無いときは、消したファイルを場所にし、4. の「（差分外）」を付けない。

### C. 変更した名前の利用者

差分で変わった、または消えた名前を挙げる。関数・型・export、CLI のコマンドとオプション、診断コード、
設定のキー、ラベル名、ファイルのパス、出力の文言などが対象になる。
それぞれを repo 全体で検索し（`git grep -n <name> $HEAD_REV`）、使っている箇所が変更後も正しいかを確かめる。

- package の境界を越えて探す。`packages/core` の変更は app・lsp・cli・vscode・nest・skills から使われる
- コードだけでなく、`docs/**`・`examples/**`・`.claude/**`・`packages/skills/**`・`README*`・テストも探す
- `docs/adr/**` の本文は当時の記録なので、古い名前が残っていても指摘しない（`.claude/rules/adr.md`）

### D. 一緒に変わるべきもの

下の表のうち、変更に当てはまる行を確かめる。ここで見るのは、CI が見ていない中身（記述が正しいか）である。
CI が検査している部分は、その検査の script を実行する step が `$HEAD_REV` で走って通ったときだけ CI に任せる。
check の名前と結果だけでは決めない。変更したパスによっては、同じ名前の check が検査を走らせない skip の stub
（`.github/workflows/*-skip.yml`）で通る。`gh api repos/kompiro/karasu/commits/$HEAD_REV/check-runs` で run を引き、
`gh run view <run id> --json jobs --jq '.jobs[].steps[] | "\(.name) \(.conclusion)"'` で、その script の step が
`success` になっていることを確かめる。そうでない（push 前のブランチ、stub だけが走った、落ちている）ときは、作業ツリーが `$HEAD_REV` なら同じ検査を手元で走らせ（`pnpm -s lint:cli-reference-links` など、
`package.json` の同名の script）、そうでなければ中身を直接比べるか、「確認していない範囲」に書く。

| 変更したもの | 一緒に確かめるもの | CI が見ている部分（ここでは見ない） |
| --- | --- | --- |
| 構文・解決・スタイル・整形（`packages/core/src/` の lexer / parser / resolver / style / formatter） | `docs/spec/*.md` と `*.ja.md` の該当箇所の記述、LSP の補完・hover・診断（`packages/lsp`）、`packages/vscode/syntaxes/*.tmLanguage.json`、`examples/` と AT の `krs` | 日英の見出しの構造（`spec-structure-sync`）、fence が parse できるか（`krs-fences`） |
| 診断コード・warning | `docs/spec/diagnostics.md` / `.ja.md` の説明文、`packages/i18n/src/diagnostics/*.ts` の英語と日本語のメッセージ | catalog にコードがあるか（`diagnostics-catalog.test.ts`） |
| `docs/spec/**` | skill の本文（`packages/skills/skills/*/SKILL.md`）が spec の内容を述べている箇所の記述 | `karasu reference` が出す資料の原本とリンク先があるか（`cli-reference-links`） |
| CLI のコマンド・オプション・出力 | `docs/tools/**`・`docs/guide/**`・skill（`packages/skills/skills/**`・`.claude/skills/**`）の手順と、そこに書かれた期待する出力 | コマンド名が存在するか（`skill-cli-refs`） |
| app の UI・ショートカット | `docs/tools/**` の説明、AT、`packages/e2e` | ショートカットの一覧（`app-shortcut-docs-sync`） |
| レビュー・CI・workflow の仕組み（`scripts/**`・`.github/**`） | `docs/process.md`・`docs/process/**`・`.claude/rules/**`・`.claude/skills/**`・PR テンプレートの記述 | ADR の assumptions（`adr:check-assumptions`） |
| 振る舞いの変更全般 | その振る舞いを説明している散文（docs、コメント、skill、エラーメッセージ） | なし |

日英の対は、片方だけ変わっていれば、もう片方が同じことを言っているかを読む。

### E. 規則

ルートの `CLAUDE.md` を読む。`.claude/rules/*.md` の frontmatter の `paths:` を読み、変更したファイルに
当てはまるルールを全部読む。差分がそのルールに反していれば候補にする。指摘にはルールのファイルと該当の文を書く。

`CLAUDE.md` もルールも、`origin/main` と `$HEAD_REV` の両方で読む（`git show <rev>:<path>`）。作業ツリーの
ファイルは、いまのブランチの未マージの変更を含みうるので使わない。`$HEAD_REV` 側には、この PR が足したり変えたり
したルールが入る。`origin/main` 側は今のルールで、まだマージしていない PR にはマージのときに当たる。
判定は文の単位で分ける。この PR が変えたり消したりした文（`git diff $BASE $HEAD_REV -- CLAUDE.md .claude/rules` の
hunk の行）は `$HEAD_REV` の文で判定し、消した文は当てない。それ以外の文は、この PR が変えたファイルの中にあっても、
`origin/main` の文で判定する（PR の後で main に足された文も、マージのときに当たる）。

マージ済みの PR では、今のルールに当時は無かった文も混ざる。マージ済みの PR で、指摘の根拠にした文が `$BASE` にも
`$HEAD_REV` にも無い（PR の後で足された）ときだけ、原因を「この PR」としたまま重大度を 1 段下げる。まだマージして
いない PR とブランチでは下げない。

### F. TPL

変更したファイルを名指しする TPL を引く。

```
pnpm -s exec tpl related --config tpl.config.json --limit 0 --changed-files <変更したファイル…>
```

返った TPL のチェックリストのうち、この変更に当てはまる項目を確かめる。`tpl related` は既定で作業ツリーの TPL を
読む。作業ツリーが `HEAD_REV` でない（冒頭のテストの条件を満たさない）ときは、`HEAD_REV` の TPL を scratchpad に
取り出し（`git archive $HEAD_REV docs/test-perspectives tpl.config.json | tar -x -C <scratchpad>/rev`）、
`--tpl-dir <scratchpad>/rev/docs/test-perspectives --config <scratchpad>/rev/tpl.config.json` を付けて引き、返った TPL の
本文も `git show $HEAD_REV:<TPL のパス>` で読む。この PR が足した TPL もこれで引ける。

TPL の一覧は今の `docs/test-perspectives/` のものなので、マージ済みの PR では当時に無かった項目も返る。TPL のファイル名や
ID は変わったことがあるので、パスでは判定せず、E と同じく文で判定する。マージ済みの PR で、根拠にした項目の文が
`$HEAD_REV` の TPL に無い（`git grep -F '<項目の文の一部>' $HEAD_REV -- docs/test-perspectives` が何も返さない）ときだけ、
その指摘は原因を「この PR」としたまま重大度を 1 段下げる。まだマージしていない PR とブランチでは下げない。

## 4. 確かめる

候補ごとに、指摘を確かめる。コマンドを実行するか、該当のファイルを読む。確かめた方法は表の「確かめた方法」に
短く書く（例: 「`git grep` で呼び出し元 3 件を確認」「日英を比較」「テストを実行して失敗を確認」）。

- 確かめた結果、誤りでなかった候補は捨てる
- 確かめられなかった候補（実行環境が要る、判断が要るなど）は表に入れず、「確かめられなかった懸念」に書く
- 原因を決める。base の時点で同じ問題があったか（`git show $BASE:<path>`、`git grep -n <name> $BASE`）を見て、
  あれば「以前から」、この変更で生じたなら「この PR」とする。次の 2 つも「この PR」とする
  - この変更が直すべきだったのに直していない箇所（消した名前を使い続けている呼び出し元など）
  - この変更が書き換えた行やその文の中にある誤り。主張が base からあっても、書き直した時点でこの PR が引き受けている
- 指摘の場所が差分の足した行（`git diff --no-renames -U0 $BASE $HEAD_REV` の hunk のうち `+` の側。消しただけの
  hunk は含めない）の外なら、場所の後に「（差分外）」と書く。原因が「この PR」の
  指摘は、差分外でも PR で直す対象になる。「以前から」の指摘をこの PR で直すか、Issue にするか、Issue にせず記録にだけ
  残すかは、呼んだ側が `docs/process/decisions.md` の P1 と「別の問題」の表で決める。場所と原因はその手がかりに書く。引数が
  空のときは `node scripts/review/tier.ts in-diff <path> <line>` が同じ判定をする

## 5. 重大度

| 重大度 | 目安 |
| --- | --- |
| Critical | データやモデルを失う、セキュリティの境界を破る、main の CI を壊す、既存の利用者の手順が動かなくなる |
| Major | 利用者か開発者が普通に踏む誤った挙動。人が従う文書（spec・手順・skill）が事実と違う |
| Minor | 起きる条件が狭い誤り。読み手を迷わせる古い記述 |
| Trivial | 挙動にも理解にも影響しない表記 |

迷ったら重いほうにする。

## 出力

最後のメッセージを次の形にする。表示は日本語で書き、識別子とパスはそのまま書く。

````
**判定: <要修正 | 修正の推奨あり | 指摘なし>**（<Critical と Major の件数。うち「以前から」か差分外の件数>）

対象: `<BASE の SHA>`..`<HEAD_REV の SHA>`

| # | 重大度 | 場所 | 何が起きるか | 原因 | 確かめた方法 |
| --- | --- | --- | --- | --- | --- |
| 1 | Major | `path/to/file.ts:42` | <どんな入力や状況で、何が起きるか> | この PR | <方法> |

**確認した範囲**
- A: <読んだ関数やセクション>
- B: <消した行と、守り直されていた場所>
- C: <検索した名前と件数>
- D: <確かめた表の行>
- E: <読んだルール>
- F: <確かめた TPL。無ければ「該当なし」>

**確認していない範囲**
- <見なかったものと理由>

**確かめられなかった懸念**
- <あれば。無ければこの節を省く>

<details><summary>Local review record rows (English)</summary>

```json
[{"reviewer": "branch-review", "sev": "Major", "where": "path/to/file.ts:42", "finding": "<one sentence>", "disposition": ""}]
```

</details>
````

- 判定は、表に Critical か Major があれば「要修正」、表が空なら「指摘なし」、それ以外（Minor と Trivial だけ）は
  「修正の推奨あり」。扱いを決めるのは呼んだ側なので、判定には「以前から」と「（差分外）」も同じに数え、その件数を添える（4. を参照）
- 表は重い順に並べる。原因が「以前から」の指摘は、同じ重大度の中で後ろに置く
- 英語の行は、PR 本文のローカルレビューの記録（`docs/process/review.md`「ローカルレビューの記録」）に移すためのもので、
  対応（`disposition`）は空にしておく。対応と、直さないときの原則の ID を決めて記録を書くのは呼んだ側である（`Reviewers:` の書き方は
  review.md「手順 8 の 1 回目に足すレビュアー」）
- 表の「（差分外）」と原因は英語の行にも残す。差分外の指摘は `where` の後に ` (outside diff)` を付け、原因が「以前から」の
  指摘は `finding` の頭に `Pre-existing: ` を付ける
