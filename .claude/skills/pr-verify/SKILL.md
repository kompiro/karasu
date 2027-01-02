---
name: pr-verify
description: >
  Check a PR for kompiro before kompiro merges it, and report in Japanese: stop
  early and hand back to the implementing session when CodeRabbit left an unresolved
  finding, a required check failed, or the PR conflicts with main; otherwise translate
  the Summary and For Reviewers sections, point out what needs kompiro's decision,
  summarise the local review record, drive the PR's Cloudflare preview with Playwright
  for its acceptance items (screenshots, and video of the e2e specs the PR adds or
  changes) into an Artifact report, give a merge opinion in a summary file opened in an
  editor tab beside the chat (or an Artifact page when no editor can open it), ask
  kompiro every open question the PR leaves (For Reviewers and the like) before asking
  about the merge, and on kompiro's OK tick the verified checklist items and
  squash-merge. Run it with a PR number. Trigger when the
  user says: "PR を検証して", "マージしていいか見て", "マージ前チェック", "PR #N を確認",
  "pr-verify", "verify PR", "is this PR ready to merge", or names a PR and asks whether
  to merge it, even without saying "verify".
---

# PR Verify

kompiro がマージする前に PR を確かめ、判断材料を日本語で渡す。PR 番号を 1 つ受け取る
（`/pr-verify 3721`）。番号が無ければ聞く。

## 到達状態

終わったとき、次のどれかが成り立っている。

- **差し戻した:** 手順 1 で直すべき点が見つかり、kompiro に日本語で理由を伝え、実装セッションに
  貼れる英語の依頼文を渡した。手順 2 以降には進んでいない
- **置き換え先を案内した:** 別の open PR がこの PR を置き換えていたので、直させずに置き換え先を伝えた
- **判断を渡した:** 手順 2〜4b の日本語の要約、手順 5 の検証レポート（対象の PR のみ。Artifact の
  リンク）、手順 6 のマージ意見を 1 つの検証サマリにまとめ、チャットの横（エディタのタブ、開けなければ
  ブラウザの Artifact）に開いた。未決事項はすべて kompiro に聞いて答えを PR に記録した。draft でも
  `risk: low` でもない PR ではそのあとでマージするかを聞き（`risk: low` は Low PR merger に任せる）、
  kompiro が OK と言った場合に限り、確かめたチェックリスト項目にチェックを入れ、squash でマージした
- **未決事項の答えで差し戻した:** kompiro の答えが PR の変更を求めたので、マージするかは聞かず、
  実装セッションに貼れる英語の依頼文を渡した
- **未決事項を残して止めた:** kompiro が答えなかった（ダイアログを閉じた、「後で決める」、
  「preview の再デプロイを待つ」）問いがあるので、マージするかは聞かず、決まったら `/pr-verify` をもう一度実行するよう伝えた

差し戻すとき、下の「実装セッションへの差し戻し」で宛先の実装セッションが決まれば、依頼文を kompiro に渡す代わりに、
依頼を PR のコメントに残してその実装セッションに送った（kompiro には送ったことを伝えた）。

マージは kompiro がこのセッションで明示的に OK したときだけ行う。意見が「マージしてよい」でも、
返事を待たずに `gh pr merge` を実行しない。kompiro は未決事項が決まるまでマージしないので、
**マージするかの質問は、未決事項がすべて答えられたあとにだけ出す。**

## 準備

スクリプトはすべて `.claude/skills/pr-verify/scripts/` にあり、リポジトリの checkout（依存が
入っているもの）から実行する。以下 `S=.claude/skills/pr-verify/scripts`、
`OUT=$PWD/reports/pr-verify/<pr>`（gitignore された置き場。`reports/README.md`）とする。

手順 2〜5 で書く日本語の文章はチャットに流さず、手順 6 で検証サマリのファイルにまとめる。チャットには
各手順の進み具合を 1 行ずつ書くだけにする。手順 1 で終わるとき（差し戻し・置き換え先の案内・
クローズ済み）は、これまでどおりチャットに書く。

kompiro への文章は日本語で書き、em dash（—）は使わない（読点・コロン・括弧で代える）。
「人間のレビュー」ではなく「kompiro の判断」のように名前で書く。

## 実装セッションへの差し戻し

**実装セッションに貼る依頼文を kompiro に渡して終わるところ（手順 1 の `fix`、手順 6 の冒頭と 6b の 3 で gate が
`fix`、6b の 4 で変更が選ばれた、OK のあとに gate が `fix`、NO で直す点を言われた）では、どこでも本節に従う。**
宛先が決まらなければ、今までどおり依頼文を kompiro に渡す。規則の大枠は `docs/process/review.md`「セッション同士の
やりとり」にあり、本節は `pr-verify` の側の細部を持つ。

宛先が決まるのは、次がすべて成り立つときだけである。

1. `ListAgents` の 1 行目で、このセッションの名前が `verify-<N>`（`N` は数字）である（deferred なら `ToolSearch` の
   `select:ListAgents,SendMessage` で読み込む）。kompiro がこのセッションで `/pr-verify` を直接打ったときも同じ
2. PR が `N` に紐付く: PR の番号が `N` であるか、PR 本文に `Closes #<N>` か `Refs #<N>` があり、`#<N>` の直後が数字でない
   （`N` が 3920 なら `#39201` は数えない）
3. 一覧に `impl-<N>` の行がちょうど 1 つある
4. PR がマージされていない（6b の 3 でマージ済みの PR に変更が選ばれたときの追いかけの PR は、新しい PR なので
   この往復に入れない）
5. 往復の上限に達していない: PR のコメントのうち、作者が kompiro の login（`gh api user --jq .login`）で 1 行目が
   `Hand-back by /pr-verify` のものが 3 件未満。HEAD が変わらない差し戻し（スレッドへの返信だけ、rate limit が
   明けたあとのレビューの頼み直しだけ）も 1 件と数える

決まったら、次の順で行う。

1. 依頼文（今までどおりの英語の依頼文）を PR に英語のコメントで残す（`gh pr comment <pr> --body-file <ファイル>`）。
   1 行目は `Hand-back by /pr-verify head=<headSha>:` にする。`<headSha>` は、`fix` を出した gate の実行（手順 1、
   手順 6 の冒頭、6b の 3、OK のあと）の `headSha`、6b の 4 と NO からなら手順 1 で控えた `headSha` にする（実装
   セッションは、これが PR の今の head と違う差し戻しを古いとみなして断る）。依頼文には、gate の `reasons` に加えて、
   kompiro が選んだ変更（6b の変更、NO で挙げた点）と、手順 3 で未対応だった `[change]` の答えのうち kompiro が「変更を
   待つ」と答えたものを書く。このコメントは実装セッションへの連絡で、記録ではない: kompiro が求めた変更は
   `Decisions by kompiro` の `[change]` の答えが持ち（NO で挙げた点も、下の「kompiro が NO と言ったとき」で先に書く）、
   手順 3 はそちらだけを差分で確かめる。だから前の `Hand-back` の行を写す必要はなく、宛先が決まらなかった回や
   `Hand-back (not delivered)` になった回の変更も確かめられる。コメントは kompiro のアカウントで書かれ、ほかの処理が
   読むので、CodeRabbit の指摘はスレッドかコメントの URL で書き、`cr-comment:v1:` で始まる文字列（CodeRabbit の
   指摘が答え済みに数えられる）も `@coderabbitai`（CodeRabbit がレビューを始める）も書かない
2. `impl-<N>` に、1 行目を `hand-back PR #<pr> <コメントの URL>` にして送る（`SendMessage`）。メッセージには PR 番号と
   URL だけを入れ、依頼の中身はコメントに置く
3. kompiro には、送ったことと送り先、理由、PR へのリンクを 1〜2 行で伝えて終わる。送信が失敗したら、コメントの
   1 行目を `Hand-back (not delivered) by /pr-verify head=<headSha>:` に書き換え（`gh api -X PATCH
   repos/{owner}/{repo}/issues/comments/<id> -f body=<本文>`。往復の数がこのコメントを数えないように）、
   依頼文を今までどおり kompiro に渡す

## 手順 1: 差し戻すべきか

```bash
$S/gate.sh <pr>
```

1 行の JSON が出る。`verdict` で分ける。

- **`closed`**: PR はすでにマージ済みかクローズ済み。そう伝えて終わる。マージ済み（`gh pr view <pr>
  --json state` が `MERGED`）で、PR の `Decisions by kompiro` のコメント（手順 3 の読み方で読む）に
  「一緒に close する」と答えた Issue があれば、終わる前に `gh issue close` する（Low PR merger が
  マージした PR など）。close するのは PR の本文が参照している Issue に限る
- **`superseded`**: 別の open PR（`supersededBy`）の本文が、この PR を置き換えると書いている。この PR を
  直させても無駄になるので、実装セッションへの依頼文は出さない。置き換え先の PR の本文から、この PR を
  いつ閉じる段取りか（例: 置き換え先のマージ後）を読んで伝え、置き換え先を `/pr-verify` するよう勧めて
  終わる。`reasons` にほかの問題（コンフリクトなど）があっても、置き換え先で解消済みかどうかを書くに留める
- **`fix`**: 実装セッションの作業が残っている。`reasons` と、その根拠（`unresolvedThreads` の各指摘、
  `coderabbit.bodyFindingIds` / `threadReplyUrls`、`failedChecks` の名前とリンク、コンフリクト、
  CodeRabbit の rate limit が明けてレビューを頼み直す必要があること）を
  kompiro に日本語で短く伝える。失敗した check はリンク先のログ（`gh run view <run-id> --log-failed`）
  から失敗の要点を 1〜2 行で添える。続けて、実装セッションへそのまま貼れる英語の依頼文を
  コードブロックで渡す（PR 番号、直すもの、各リンク）。宛先の実装セッションが決まれば、渡す代わりに上の
  「実装セッションへの差し戻し」で送る。**ここで終わる。** 手順 2 以降は行わない。
  依頼文を kompiro に渡したときは、実装セッションが直したあとに `/pr-verify` をもう一度実行すればよいことを
  一言添える。差し戻しで送ったときは添えない（`impl-<N>` が直して `ready-for-verify` を送り、その前に打ち直すと
  `fix` がもう一度出て、往復の 1 件に数えられる）
- **`wait`**: 直す点は無いが、まだ落ち着いていないものがある（check が走っている・cancel された・
  ready の PR で skip されたまま HEAD で走っていない、
  CodeRabbit がレビュー中か rate limit 中、CodeRabbit がまだ一度もレビューしていない、CodeRabbit の
  状態を読めなかった、GitHub がコンフリクトの有無をまだ出していない）。`reasons` を伝えて手順 2 へ進む。
  cancel や skip で走っていない check は最新の run を走り直せば済む（コードの修正は要らない）と添える。手順 6 の前に
  `gate.sh` をもう一度実行する
- **`proceed`**: 手順 2 へ進む

CodeRabbit がレビューするのは `risk: high`（または段階のラベルなし）と `risk: design` の PR だけなので、
それ以外では `coderabbit` は `null` になる。`coderabbitReviewedHead: false` は CodeRabbit の PR レビューが
HEAD を見ていないことを表すので、手順 4 で使う。`otherFailedChecks`（必須でない check の失敗）は判定を
変えないが、手順 6 の根拠で触れる。`isDraft: true` は差し戻しの理由にしないが、手順 6 で触れる。
次の 3 つも判定を変えないが、実装セッションでは片付けられないので手順 6 の「マージ前に決めてほしいこと」に
入れる。

- `otherUnresolvedThreads`: CodeRabbit 以外（kompiro 自身のインラインの依頼、Copilot など）が開いた
  未解決スレッド。各スレッドの `firstLine` と URL を挙げる
- `coderabbitUnmarkedBodyFindings` が 1 以上: CodeRabbit がレビュー本文で数えたが ID を付けなかった指摘。
  PR 上のコメントでは消せず、扱いは kompiro が決める
- `coderabbit.unreviewedFiles` が空でない: CodeRabbit の HEAD へのレビューが変更を読めなかったファイル。どの bot も
  読んでいないので、ファイルを挙げ、kompiro が読むかを決める（#3730）

`headSha` は手順 6 でマージする commit と照らし合わせるので控えておく。

`gate.sh` が JSON を出さずに失敗したら、エラーを kompiro に伝えて終わる（判定できないまま先へ進まない）。

## 手順 2: PR の要約（日本語）

`gh pr view <pr> --json title,body,url,closingIssuesReferences,labels,files` で本文を読み、
`## Purpose` と `## Summary` から「何を・なぜ変えたか」を日本語の文章 3〜5 文にまとめる。閉じる Issue と
リスク段階（`risk: *` ラベルと `## Risk` の理由）も 1 行で添える。

変更点の一覧（`## Changes` の訳、ファイルごとの説明、関数名や識別子を並べた箇条書き）は書かない。
kompiro は変更の中身を PR の diff で見るので、本文の言い換えは読まれない。ユーザーに見える挙動の変化の
うち kompiro の判断が要るもの（意図した副作用、既存の挙動を変えたもの）は、要約に書き込まず手順 6 の
「マージ前に決めてほしいこと」に回す。

## 手順 3: For Reviewers（日本語）

`## For Reviewers` の各項目を日本語にし、項目ごとに次のどちらかを付ける。

- **判断が必要:** kompiro に決めてほしい問い（選択肢がある、「OK?」と聞いている、記録済みの決定に
  関わる）。問い・選択肢・著者の推奨と、書いてあれば原則の ID（P1g・P2。`docs/process/decisions.md`）を短く書く。PR のコメントやスレッドで kompiro がすでに答えて
  いれば（`gh pr view <pr> --json comments,reviews` で確認。`--comments` は `--json` と併用できない。
  以前の `/pr-verify` が手順 6b で残した `Decisions by kompiro` のコメントも答えに数える）
  「回答済み: …」と書く。回答済みでないものが手順 6b で聞く未決事項になる
- **情報のみ:** 読んでおけばよい補足

`None` / `N/A` なら「判断が必要な項目はありません」と書く。本文にこの節が無ければそう伝える。

### `Decisions by kompiro` のコメントの読み方

手順 6b は kompiro の答えを、1 行目が `Decisions by kompiro (via /pr-verify) head=<sha>:` のコメントで
PR に残す。実装セッションが受けた答えは、1 行目が `Decisions by kompiro (in the implementing session) head=<sha>:` の
同じ形のコメントにあり（`docs/process/decisions.md`「決めたことを残す」）、同じように読む。答えとして読むのは、作者が kompiro の login（`gh api user --jq .login`）のコメントだけにする
（fork の PR では誰でも同じ文面を書ける）。同じ問いに複数の答えがあれば、いちばん新しいコメントの
ものを使う。同じ問いかどうかは、行の先頭の問いの要点で決める（下の 6b の 1 で、前の答えを変える行は前の行の要点を
そのまま写して書く）。For Reviewers 以外の問い（Issue の close、却下した指摘など）の答えも持つので、手順 6 で
「マージ前に決めてほしいこと」を集めるときも、答えがある問いは聞き直さない。

1 行目が `Hand-back by /pr-verify` のコメント（上の「実装セッションへの差し戻し」が残したもの）と
`Hand-back (not delivered)` のコメントは、実装セッションへの連絡なので読まない。差し戻しに挙げた点のうち、kompiro が
選んだ変更（6b の変更、NO で挙げた点）は同じ回の `Decisions by kompiro` の `[change]` の答えとして確かめ、gate の `reasons` から
来た点（未解決のスレッド、失敗した check、コンフリクト、rate limit が明けたあとの頼み直し）は手順 1 の `gate.sh` が PR から
読み直す（HEAD を変えずに片付くものもあるので）。

ただし答えは、そのコメントの `head=` の PR について出たものである。`head=` が今の HEAD と違えば、
その間の差分（下の compare）が問いの対象（選んだ選択肢を実装している箇所、確かめないまま進めた手動項目の
機能、却下した指摘の箇所など）に触れているかを見る。触れていれば答えを使わず、前の答えを添えて手順 6b で
聞き直す（後のコミットが別の選択肢に変えた、確かめる対象が変わった、など）。触れていなければ回答済みに
数える。`[change]` と `[keep]` の答えはこの規則によらず、次の段落で確かめる（求めた変更が入れば、また戻されれば、
差分は必ず対象に触れるので）。

答えの行に `[change]` の印があるものは、PR の変更を求めた答えなので「変更を確かめる項目」にする。
コメントの `head=` から今の HEAD までの差分（`gh api repos/{owner}/{repo}/compare/<head=>...<headSha>`）に、
求めた変更が入っているかを確かめる。入っていれば「変更済み」として回答済みに数え、サマリにどのコミットで
入ったかを書く。入っていなければ未対応として手順 6 で扱う（6b を参照）。PR 本文に書く変更（手順 4b の
「試行の記録」の `skip` と、`item` のうち PR 本文のチェックリストに足すもの）は差分に出ないので、今の PR 本文にあるかで
確かめる（下の、compare が読めないときの規則は当てない）。`item` でテストか AT に足すものは、ほかの変更と同じに差分で確かめる。
項目とテストのどちらでもよいと言われていれば、どちらかにあればよい。

答えの行に `[keep]` の印があるものは、未対応か差分で確かめられなかった `[change]` の項目に kompiro が 6b で「入っている」と
答えたもの（求めた変更が答えの `head=` より前から入っていて差分に現れない、など）で、これも「変更を確かめる項目」にする。コメントの `head=` から今の HEAD までの差分が、その変更を戻していないか
（差分がその箇所に触れていない、または触れていても今の HEAD に変更が残っている）を確かめる。戻していなければ
「変更済み」、戻していれば未対応にする。起点が kompiro の答えた HEAD に進むので、force-push や 300 件の上限で読めなく
なった差分も、次からは読める差分に戻る。

compare が読めないとき、または読めても `status` が `ahead` / `identical` でないとき（force-push で
`head=` が今の HEAD の祖先でない、置き換え先の PR に写したコメント、など。三点の compare は merge base
からの差分なので、`head=` にあって後で消えたものが見えない）、`files` が 300 件に達しているとき（API が
変更ファイルの一覧を 300 件で切るので、問いの対象のファイルが漏れうる）は、どの答えも（`[change]` を含む）差分で
確かめたことにしない（`[keep]` も同じ）。
`gh pr diff` は base との差分なので、base に戻した箇所が見えず、確かめる根拠にならない。前の答えを添えて
手順 6b で聞き直す。`[change]` と `[keep]` の項目は 6b の冒頭で、選択肢に「入っている」（継続）も足して聞く（kompiro が
今の HEAD で変更を確かめられれば、取り下げずに終えられるように）。
## 手順 4: Local review の傾向

本文の `<!-- local-review:v1 base=… head=… -->` から `<!-- /local-review -->` までの表を読み、
数字と所見で傾向を伝える。表を訳し直す必要はない。

- レビュアー別・重大度別の件数（例: engineering 26 件 / cli 1 件 / coderabbit 2 件、major 9・minor 15・trivial 4）
- 対応の内訳: `fixed in <sha>` / `declined: …` / `→ #<issue>`。fix のコミット数から何ラウンド回ったか
- **却下（declined）と先送り（→ #N）は全件、理由と一緒に日本語で挙げる。** kompiro の判断が
  入りうるのはここなので。対応の末尾に原則の ID（`(P1a)` など）があるものと無いものに分ける
  - ID のあるものは Claude が原則に従って決めたもので、PR 本文の `## Decided by Claude` 節に同じ行が並んでいる。
    「Claude が決めたこと」の一覧にし、項目ごとに番号・指摘・対応・ID と、ID の意味を短く書く。P1a〜P1c の項目は、
    Issue を起こしたものと起こさなかったもの（`declined:`）に分け、それぞれ理由を 1 行で書く（対応に理由が無ければ Issue の
    本文から取る）。`impl` の行は、レビューではなく作業中に Claude が見つけた問題である。当て方が原則の文に
    合わないと思ったものには、その理由を添える。手順 6b で一覧のまま 1 回だけ聞く
  - ID の無いものは手順 6 の「マージ前に決めてほしいこと」に入れて 1 件ずつ聞く。ただし、kompiro がすでに答えたもの
    （末尾に `(asked: <答えのコメントの URL>)` があるもの）は聞き直さず、`asked in For Reviewers` は For Reviewers の問い
    として 1 回だけ聞く
- 指摘が集中した箇所や種類（例: 「設計書の節どうしの整合が多い」）
- 記録の `head=` が PR の HEAD と違えば、記録のあとに入ったコミットを `git log <head>..<PR head>`
  で見て、main の取り込みだけか、レビューされていない変更があるかを伝える
- 記録が HEAD を指していても、最後の指摘を直したコミットのあとに誰もレビューしていないことがある
  （High で CodeRabbit の PR レビューが最後に見たコミットが HEAD より古い、つまり手順 1 の
  `coderabbitReviewedHead` が `false` のとき、など）。そういうコミットが
  あれば、その diff を自分で読み、指摘が意図どおりに直っているか、新しい問題が入っていないかを
  所見として書く

記録が無い PR（High では任意）はそう書き、CodeRabbit のレビューとスレッドから同じ観点で傾向を伝える。

## 手順 4b: エラー表示の洗い出し（試行中）

**到達状態**: この PR の変更で起こりうる失敗の表示が、出る画面か欄の名前つきで検証サマリに並び、どれも
「項目あり」「確かめないと書いてある」「項目なし」「場所を決められない」のどれかに分かれている。

受け入れ項目は実装セッションが書くので、書き忘れたエラー表示と、わざと省いたエラー表示が見分けられない
（[#4003](https://github.com/kompiro/karasu/issues/4003)）。そこで差分から自分で洗い出して突き合わせる。

**対象:** app の preview がある PR（手順 5 の `preview-url.sh` の `app` が `null` でない）。AT も e2e spec も変えていない
PR でも行う。対象外なら「app の preview が無いため省いた」と書き、`preview-url.sh` が失敗したら手順 5 と同じに扱う。

1. テストと AT を除いた差分を読み、この変更で起こりうる失敗のうち、次のどれかに当たるものを挙げる。AT とテストは、
   挙げ終えてから開く。先に見ると、書いてある項目に引きずられる。PR 本文は手順 2 で読んでいるので、チェックリストに
   合わせて挙げるものを選ばない
   - **文言が新しいか変わった**エラー表示（入力の検証エラー、読み込みや保存の失敗など）。文言ごとに 1 行
   - **原因だけが新しい**エラー表示。変えた関数が新しく失敗を投げるか返すときと、前からある失敗しうる処理を新しく
     呼ぶようになったときに、失敗の行き先をたどって、前からある表示に届くもの。届く表示を 1 つずつ区分し、サマリでは同じ区分・同じ原因のものを 1 行にまとめて表示を並べる
   - **表示なし**: 利用者の操作が効かないのに、画面に何も出ない失敗。操作の結果に影響しない後片付けの失敗は挙げない

   ```bash
   B=$(gh pr view <pr> --json baseRefName --jq .baseRefName)
   git fetch -q origin "$B" && git fetch -q origin pull/<pr>/head
   git diff origin/$B...<headSha> -- . ':(exclude)docs/acceptance' ':(exclude)*.test.*' ':(exclude)*.spec.ts'
   ```

   `git fetch` か `git diff` が失敗したら、空の差分として扱わず、手順 4b を止めて「差分を読めず、確かめられなかった」と書く

2. それぞれに、出る画面か欄を画面上の名前で書く（「共有ダイアログの URL 欄」など）。「表示なし」には、操作する画面か欄を書く
3. 上から当て、最初に当たった区分に入れる
   - **確かめないと書いてある**: PR 本文の `## Manual Verification Checklist` に
     `Not checked: <エラー表示> on <画面>: <理由>` の行がある
   - **場所を決められない**: 出る画面か欄を決められないか、「表示なし」である。見に行く表示が無いので、「項目なし」とは分ける
   - **項目あり**: 次のどちらかがある
     - その表示を確かめる手動項目が、PR 本文か、この PR が足した・変えた AT にある。この PR が変えていない AT にだけ
       あるものは、この PR では誰も確かめないので数えず、根拠にその AT を書く
     - その失敗を起こして、画面に出た表示を確かめる自動テスト（e2e spec かコンポーネントのテスト）がある。AT の
       `✅ Automated` の項目も、指しているテストで決める。原因だけが新しい表示は、別の原因で同じ表示を確かめるテストでも
       数える。内部の戻り値や、表示する関数に渡した文言だけを確かめるテストは数えず、根拠に「文言を渡すところまでは
       テストあり」と書く
   - **項目なし**: どれでもない

   テストは `git grep -n '<文言か関数名>' <headSha> -- packages` で探し、`git show <headSha>:<パス>` で開いて assert を読む。
   名前では決めない

結果は検証サマリに載せ、試行の集計のために #4003 に記録するだけにする（下の「試行の記録」）。「項目なし」や「場所を決められない」があっても、差し戻さず、マージ意見の根拠にも 6b の
問いにもしない。直させるかは kompiro がサマリを読んで決める。求められたら「試行の記録」の 3 に従う。
分かるのは確かめたかどうかまでで、表示の中身が正しいかはここでは判断しない（エラーの出し方の指針がまだ無い）。

### 試行の記録

**到達状態**: 手順 4b を最後まで行い、サマリを開いた実行ごとに、コメントが #4003 に 1 つあり、kompiro が求めたことが `Asked:` に入っている。
試行が締めに達していれば、サマリの手順 4b の節にそう書いてある。

以下の「印」は「項目なし」（`not covered`）と「場所を決められない」（`no place`）の 2 つを指す。

**1. コメントを書く。** 6a で `summary.md` を書いたあと、開く前に、次の形の英語の文を `$OUT/error-states.md` に書き、#4003 に
コメントする。印が 0 件でも書く。手順 4b を省いたか途中で止めた実行では書かず、2 へ進む。6a に着く前に終わった実行は、
kompiro が印を見ていないので何も書かない。

打ち直した実行も、6a のあとに手順 1 からやり直した実行も、別の 1 回と数える。新しいコメントを書き、前のコメントは変えず、
以後の 3 では新しいほうの id を使う。

```
Error states of PR #<pr> head=<headSha>: not covered <a>, no place <b>, skip written <c>, covered <d>

- [not covered] [new text] <error state> (<screen or field>), <file>:<line>. Asked: none
- [no place] [silent] <operation that fails> (<screen or field>), <file>:<line>. Asked: none
- [skip written] [new text] <error state> (<screen or field>), <file>:<line>
```

- 件数も行も、表示 1 つを 1 と数える。サマリで 1 行にまとめた表示も、ここでは分ける
- 行を書くのは、印の付いたものと `skip written` だけ。2 つ目の角括弧は挙げたときの種類で、文言が新しいか変わったものは
  `new text`、原因だけが新しいものは `new cause`、表示なしは `silent`

```bash
OUT=$PWD/reports/pr-verify/<pr>
gh api repos/kompiro/karasu/issues/4003/comments -F body=@"$OUT/error-states.md" --jq .id   # 出た id を控える
```

書けなければ、サマリの手順 4b の節にそう書いて先へ進む。この実行を終える前か、手順 1 からやり直す前に（5b が `$OUT` を
消す）もう一度書き、それでも書けなければ、文面を kompiro に渡して #4003 に貼ってもらう。

**2. 締めを確かめる。** サマリを開く前に、手順 4b を省いた PR でも毎回確かめる。

```bash
C=$(gh api --paginate 'repos/kompiro/karasu/issues/4003/comments?per_page=100' \
  --jq '.[] | select(.user.login == "kompiro") | .body | split("\n")[0]') && {
  echo "flagged PRs: $(grep -E '^Error states of PR #[0-9]+ ' <<<"$C" | grep -v 'not covered 0, no place 0,' |
    grep -oE '#[0-9]+' | sort -u | wc -l), today (UTC): $(date -u +%F)"
  grep '^Trial report: ' <<<"$C" || echo 'no report yet'
}
```

`flagged PRs` が 10 以上か、日付が 2027-01-31 以降で、`no report yet` なら、サマリの手順 4b の節に「試行が締めに達した。
`/impl 4003` で報告を書く番である」と 1 行書く。コメントを読めなければ、締めを確かめられなかったと書く。

**3. 求められたことを書き足す。** 印の付いた表示について kompiro が何かを求めたら、いちばん新しく書いたコメントの本文を
取り出し、その行の `Asked: none` を書き換えて同じコメントを更新する。6b・6c の答えでも、サマリを渡したあとのチャットでも同じ。

| 求められたこと | `Asked:` | すること |
| --- | --- | --- |
| 表示を直す | `fix` | この PR への変更（`[change]`）として扱う |
| 項目かテストを足す | `item` | 同じ |
| 省く理由を書く | `skip` | 同じ |
| Issue にする | `issue #<番号>` | このセッションが英語で Issue を起こす。PR の差分は変えない（継続） |

`issue` は Issue を起こして `Asked:` を書き換えるだけで、`[change]` を付けず、差し戻さない。

変更（`fix`・`item`・`skip`）は、6b の答えなら 6b の手順で、6c の答えなら「kompiro が NO と言ったとき」の手順で、
`Decisions by kompiro` のコメントに残して差し戻す。チャットで求められたら、先に `$S/gate.sh <pr>` を実行し直す。

- `proceed` か `wait` で、`headSha` が手順 1 で控えたものと同じ: 「kompiro が NO と言ったとき」の手順に従う
- それ以外: 答えを `Decisions by kompiro` のコメントに残し、6b の 3 と同じに分ける（マージ済みなら追いかけの PR の依頼文を
  渡す、`headSha` が変わっていれば手順 1 からやり直す、など）。マージ済みの PR の `skip` は `Asked:` を書き換えるだけにする

`Asked:` は次のように書き換える。この実行のコメントをまだ書けていなければ（1 の失敗）、取り出さずに
`$OUT/error-states.md` の行を書き換え、1 の書き直しで投稿する。

```bash
OUT=$PWD/reports/pr-verify/<pr>; mkdir -p "$OUT"
gh api repos/kompiro/karasu/issues/comments/<控えた id> --jq .body > "$OUT/fetched.md" &&
  mv "$OUT/fetched.md" "$OUT/error-states.md"
# その行の Asked: を書き換えてから
gh api -X PATCH repos/kompiro/karasu/issues/comments/<控えた id> -F body=@"$OUT/error-states.md" --jq .html_url
```

更新できなければ、この実行を終える前にもう一度試し、それでもできなければ、書き換えた本文とコメントの URL を kompiro に渡す。

試行の報告が出るまで、手順 4b の挙げ方と区分は変えない。変えないと使えない問題を直したら、日付と中身を #4003 にコメントする。

## 手順 5: 受け入れテストを preview で確かめる

**対象:** 変更ファイルに `docs/acceptance/*.md` か `packages/e2e/tests/*.spec.ts` が含まれ、かつ
app の preview がある PR。preview は次で調べる。

```bash
$S/preview-url.sh <pr>    # {"app":{"url","sha","matchesHead"}|null, "docs":…}
```

`app` が `null` なら（Preview workflow は `packages/app` / `packages/core` を変えた PR にしか
デプロイしない）この手順は行わず、「app の preview が無いため画面での確認は省いた」と書く。
`preview-url.sh` が JSON を出さずに失敗したら、preview が無いとは書かず、読み取りの失敗として
エラーを伝えて手順 5 を省く。
docs サイトだけの preview も対象外。`matchesHead: false` なら preview が PR の HEAD より古いので、
その旨をレポートの冒頭に書く。

### 5a. 何を確かめるか

PR が追加・変更した AT 記録を読み、確かめる項目を 2 種類に分ける。

- **手動項目:** AT の `## 手動確認` と、PR 本文 `## Manual Verification Checklist` の未チェック項目。
  AT の書き方の正本（`.claude/rules/acceptance.md`）では、手動項目は「マージ前に preview か
  ローカルで確かめられるもの」に限られ、入力（埋めた `.krs`、操作）と期待結果が書いてある
- **e2e spec:** PR が追加・変更した `packages/e2e/tests/*.spec.ts`（`✅ Automated` が指す spec のうち、
  この PR で変わったもの）

app の画面で確かめられない項目（VS Code 拡張、CLI、本番環境、kompiro が文書を読むこと など）は
「Playwright では確かめられない」として kompiro に残す。

### 5b. PR の checkout を用意する

PR の spec と fixture はそのブランチにしか無いので、HEAD を一時 worktree に出す。この worktree では
PR のコード（lockfile の依存、`playwright.config.ts`、fixture）が手元で動く。手順 1 の
`isCrossRepository` が `true`（fork からの PR）なら、checkout の前に AskUserQuestion で kompiro に
実行してよいかを聞き、断られたら手順 5 を省いてその旨を書く。

```bash
D=$($S/checkout.sh <pr>)          # .claude/worktrees/pr-verify/<pr>
OUT=$PWD/reports/pr-verify/<pr>   # 準備で決めた置き場。Bash の呼び出しをまたいで変数は残らない
rm -rf "$OUT" && mkdir -p "$OUT/specs" "$OUT/shots" && echo '{"type":"module"}' > "$OUT/package.json"
CFG=$PWD/$S/playwright.preview.config.mts
```

`$OUT` は実行のたびに作り直す。前回の実行の spec やスクショが残っていると、PR から消えた項目の spec が
新しい preview に対して走ったり、古いスクショがレポートと一緒に公開されたりする。`$OUT/package.json` は、
5c の spec と、そこから import する fixture を Playwright に ES modules として読ませる（無いとリポジトリ直下の
`package.json` に従って CommonJS で読み、`import.meta` を使う fixture で落ちる）。`checkout.sh` か
`$OUT` の作り直しが失敗したら、手順 5 の残りは行わず、エラーを伝えて「画面での確認はできなかった」と書く。
同じ PR の検証は checkout も `$OUT` も 1 つを共有するので、同じ PR に対して並行して実行しない。

### 5c. 手動項目を操作してスクショを撮る

項目ごとに使い捨ての spec を `$OUT/specs/` に書く。ファイル名は `*.spec.ts` にする（Playwright は
既定でその名前のファイルしか拾わない。例: `M1-share-link.spec.ts`）。fixture は PR の checkout から
絶対パスで import する（`@playwright/test` をそこから解決させるため）。

```ts
import { test, expect } from "<D>/packages/e2e/fixtures/opfs.ts";
import { bootMemoryApp } from "<D>/packages/e2e/fixtures/boot.ts";
const OUT = process.env.PR_VERIFY_OUT!;

test("M1: <AT の項目名>", async ({ page, opfs }) => {
  await bootMemoryApp(page, opfs, KRS);                       // AT に埋められた .krs
  await page.screenshot({ path: `${OUT}/shots/M1-1-loaded.png` });
  // AT の操作を 1 つずつ行い、確認点ごとに撮る
  await page.screenshot({ path: `${OUT}/shots/M1-2-<確認点>.png` });
  await expect(/* 期待結果のうち機械で言えるもの */).toBeVisible();
});
```

fixture の使い方は `<D>/packages/e2e/fixtures/README.md` と、同じ領域の既存 spec を読んで合わせる
（project モードが要るなら `bootProjectApp`、ドリルダウンは `drill.ts` など）。`.krs` は AT に
埋められたものをそのまま使い、自分で書くときは文法を `docs/spec/syntax.md` で確かめる。

```bash
PR_VERIFY_E2E_DIR=$D/packages/e2e PR_VERIFY_TEST_DIR=$OUT/specs \
PR_VERIFY_BASE_URL=<app url> PR_VERIFY_OUT=$OUT \
  pnpm --dir $D/packages/e2e exec playwright test -c $CFG
```

撮ったスクショは Read で自分の目でも見て、期待結果と合っているかを判定する。見た目の項目は
assert が通っただけで「確認できた」としない。結果は項目ごとに **確認できた / 期待と違う /
確かめられなかった（理由）** のどれかにする。spec が自分の書き方のせいで落ちたのか、PR の不具合
なのかを切り分け、前者なら直して流し直す。

### 5d. PR が足した・変えた e2e テストを動画付きで流す

spec ファイルは多くのテストを抱えているので（`at-3563-first-run-experience.spec.ts` だけで 30 本以上）、
流すのは **PR の差分が触れた `test(...)` だけ**にする。PR の base（`gh pr view <pr> --json baseRefName`。
stack した PR では `main` ではない）を `B` として、`git -C $D fetch -q origin $B` のあと
`git -C $D diff origin/$B...HEAD -U0 -- <spec>` の hunk の行番号から、それを含む `test(` の開始行を
見つけ、`<spec>:<line>` で指定する。
`test.describe` の中の共通処理（`beforeEach`、ヘルパー）だけが変わったなら、その describe のテストを流す。

```bash
PR_VERIFY_E2E_DIR=$D/packages/e2e PR_VERIFY_BASE_URL=<app url> PR_VERIFY_OUT=$OUT/e2e \
  pnpm --dir $D/packages/e2e exec playwright test -c $CFG tests/<spec>.spec.ts:<line> …
```

テストごとに `$OUT/e2e/test-results/<test>/video.webm` と最後の画面の PNG が残り、結果は
`$OUT/e2e/results.json` に出る。Playwright の WebM は Safari などで再生できないので、レポートに
載せる前に MP4（H.264）へ変換する。変換後のほうがファイルも小さい。

```bash
$S/to-mp4.sh --dir $OUT/e2e     # 各 video.webm の隣に video.mp4 を書く
```
CI はローカルビルドに対して同じ spec をすべて流しているので、ここでは
「デプロイされた preview でも通るか」と「何が起きているかを動画で見せる」ことが目的になる。

### 5e. レポートを Artifact で公開する

Artifact を書く前に `artifact-design` スキルを読み込む。レポートは 1 枚の HTML ページで、日本語で書く。
ファイルの 1 行目には `<meta charset="utf-8">` を置く。公開時は Artifact が文書の骨組みを付けるので
無くても化けないが、`reports/pr-verify/<pr>/` の HTML を直接開いたときや、文字コードを伝えない
簡易サーバーで配信したときに日本語が化けるのを防ぐ。ページに載せる内容は次のとおり:

- 冒頭: PR 番号・タイトル・preview の URL と対象コミット（`matchesHead: false` ならその注意）、
  項目ごとの結果の一覧（確認できた / 期待と違う / 確かめられなかった / Playwright 対象外）
- 手動項目ごと: AT の項目文、行った操作、確認点ごとのスクショと所見
- e2e spec ごと: テスト名、結果、動画（`<video controls playsinline preload="metadata" poster="<最後の画面の PNG>"><source src="<….mp4>" type="video/mp4"></video>`。
  WebM は載せない。変換した MP4 は `ffprobe -show_entries stream=codec_name` でコーデックが `h264` であることを確かめる）
- 「期待と違う」があれば、何がどう違うかをスクショを指して書く

スクショと動画は `files` で一緒に公開し、HTML からは相対パスで参照する。ファイル 1 つあたり 15MB の
上限に注意する。公開したリンクを kompiro に渡す。

終わったら `$S/checkout.sh <pr> --remove` で worktree を消す（`reports/pr-verify/<pr>/` は残す）。

## 手順 6: マージしてよいかの意見

`wait` だった場合や手順に時間がかかった場合は、先に `$S/gate.sh <pr>` を実行し直す。`fix` に
変わっていれば手順 1 の差し戻しに、`closed` / `superseded` なら手順 1 のその判定の扱いに切り替える。
`wait` のままなら、その理由を意見の根拠に入れる。
`headSha` が手順 1 と違えば、確かめたあとにコミットが足されたので、チャットにそう 1 行書いて
手順 1 からやり直し、`headSha` を控え直す（以下の「手順 1 で控えた `headSha`」は控え直したものを
指す）。古い HEAD のまま先へ進んでも、OK のあとの手順 1 でマージを断ることになるので聞かない。

意見は **マージしてよい / 条件付き（kompiro の判断待ちの項目がある）/ マージしないほうがよい** の
どれかを最初に書き、根拠を 3〜5 点で添える。根拠には手順 1〜5（手順 4b を除く）のうち判断に効いたもの（判断が必要な
For Reviewers の項目、却下・先送りした指摘、レビュー後の未レビュー変更、手順 5 の「期待と違う」、
残った手動項目、draft のまま、など）を挙げる。kompiro の判断が必要な項目は、意見とは別に
「マージ前に決めてほしいこと」として並べる。For Reviewers に書かれたものだけでなく、ほかの手順で
見つかった判断も集める。たとえば、原則の ID を持たない却下・先送りをそのまま受け入れてよいか、ID を持つものの
一覧（手順 4 の「Claude が決めたこと」）がこのとおりでよいか（一覧全体で 1 つの問い）、この PR のマージで
役目を終える Issue（チェックリストが埋まっている など。PR の本文が参照している Issue に限る）を一緒に
close するか、Design Doc と実装のずれをどう扱うか、PR 本文の `## Manual Verification Checklist` の
未チェック項目のうち手順 5 で確認できなかったもの（手順 5 を行わなかった PR ではすべて。
`matchesHead: false` の preview でしか確かめていない項目を含む）を確かめないまま進めてよいか、
手順 5 で「期待と違う」だった項目を直させるか、手順 1 の `otherUnresolvedThreads`
と `coderabbitUnmarkedBodyFindings`。無ければ「特にありません」と書く。本文が参照していないが
役目を終えたように見える Issue（本文やルールから参照が消えた など）は、この skill では close しないので、
問いにせずサマリに「手で close を検討」として書く。

`risk: low` の PR は GitHub App（Low PR merger）が、draft でなく checks が通っていれば 10 分以内に自動で
マージする。この skill はそれを止めないので、未決事項がある Low の PR では「答える前にマージされることが
ある」と意見に添える。

### 6a. 検証サマリを開く

`mkdir -p "$OUT"` をしてから、手順 1〜6 の結果を `$OUT/summary.md` に日本語の Markdown で書く
（前回のファイルは上書きする。手順 5 を行わなかった PR では `$OUT` がまだ無い）。kompiro が最初に読むものから並べる:

1. 見出し: `PR #<pr> <タイトル>` と PR の URL、確かめた `headSha`
2. マージ意見と根拠
3. マージ前に決めてほしいこと（無ければ「特にありません」）。「Claude が決めたこと」の一覧があれば、その下に置く
4. 手順 1 の判定と `reasons`（`proceed` 以外のとき）
5. 手順 2 の要約、手順 3 の For Reviewers、手順 4 の Local review の傾向
6. 手順 4b のエラー表示（行わなかったならその理由）。「項目なし」「場所を決められない」「確かめないと書いてある」「項目あり」の順に、
   `<エラー表示>（<画面か欄>）: <根拠>` を 1 行ずつ書く。根拠は、出方を変えた差分のファイルと行、突き合わせた項目かテスト、
   書いてある理由。空の区分は書かない。1 つも無ければ「この変更で出るエラー表示は見つからなかった」と書く
7. 手順 5 の検証レポートのリンクと項目ごとの結果（行わなかったならその理由）

エディタで Markdown のまま読むので、表は使わず見出しと箇条書きで書く。書いたら、手順 4b の「試行の記録」の 1 と 2 を行い
（手順 4b を省いた PR では 2 だけ）、VS Code の CLI でチャットの横のタブに開く:

```bash
OUT=$PWD/reports/pr-verify/<pr>
mkdir -p "$OUT" && test -s "$OUT/summary.md" &&
  [ -n "${VSCODE_IPC_HOOK_CLI:-}" ] && command -v code >/dev/null && timeout 10 code -r "$OUT/summary.md"
```

終了コードが 0 でなければ（VS Code の外で動いている、CLI の接続が切れている など）、同じ内容を
Artifact で公開してブラウザで開く。`artifact-design` スキルを読み込んでから 1 枚の HTML ページにし
（1 行目に `<meta charset="utf-8">`）、手順 5 でレポートを公開していればそのページの冒頭に載せて
同じ URL に公開し直す。無ければ新しいページとして公開する。公開したら Artifact の `open` で開く。

チャットには、サマリをどこに開いたか（ファイルのパスか Artifact のリンク）と意見の 1 行だけを書く。
AskUserQuestion のダイアログが出ているあいだはチャットの文章が見えないことがあるので、判断の材料は
サマリの側に置く。

### 6b. 未決事項を聞く

先に、手順 3 で「変更を確かめる項目」が未対応だったもの（求めた変更が差分に入っていない）を、
下の未決事項と同じやり方で聞く。選択肢は「変更を待つ」（変更）/「変更を取り下げる」（継続）/「入っている」（継続）。「入っている」は、求めた変更が
答えの `head=` より前から入っていて差分に現れないとき（実装セッションが、すでに入っている点を直し直さずに返した）や、
差分で確かめられなかった項目（上の compare が読めない）のためのもので、そう答えた行は 1 のコメントに `[change]` ではなく `[keep]` を付けて残す（同じ
問いのいちばん新しい答えになるので、次の実行の手順 3 はそのコメントの `head=` から、変更が戻されていないかを確かめる）。
実装セッションが変更をできないと返した場合などに、kompiro が答えを変えられるようにするため。
取り下げた答えは下の 1 で新しいコメントに残すので、次の実行では新しいほうが使われる。

未決事項は、6a の「マージ前に決めてほしいこと」のうち kompiro がまだ答えていないもの（手順 3 で
「判断が必要」かつ「回答済み」でない For Reviewers の項目と、ほかの手順で見つかった判断）。For Reviewers 節の HTML コメントに
置かれた 4 件目以降の論点（`docs/process/review.md`「High の PR で人間が読むもの」）と、答えの無い `asked in For Reviewers` の行も
未決事項に数え、節に載っている 3 件の答えを受けてから、まだ答えの要るものを続けて聞く。1 つでも
あれば、マージするかを聞く前に AskUserQuestion で聞く。draft の PR でも聞く（答えは実装セッションの
材料になる）。

- 1 つの未決事項を 1 つの質問にする。1 回の AskUserQuestion には 4 問までなので、多ければ続けて呼ぶ
- 質問はダイアログだけを見て答えられるように書く: PR 番号、何についての問いか、PR が今どうして
  いるか。細部（コード片、比較）が要る問いは、サマリの該当箇所を見るよう質問文に書く
- 選択肢ごとに、PR をそのまま進めるもの（**継続**）、PR の変更を求めるもの（**変更**）、今は決めない
  もの（**保留**）のどれかを自分で控えておく。For Reviewers の問いは PR が挙げた選択肢を使い、PR が
  実装しているものが継続、ほかは変更。著者の推奨を先頭に置いて「（推奨）」を付ける。選択肢の無い
  「OK?」型は「PR のとおりでよい」（継続）/「変えてほしい」（変更。中身は Other で書いてもらう）。直していない指摘の
  扱いを聞く問い（P1g など）は、「この PR で直す」が変更、「Issue に回す」と「直さずに閉じる」は PR の差分を変えないので
  継続（下の「待ちの行を書き換える」で記録に反映する）
- **「Claude が決めたこと」の一覧は、一覧全体で 1 つの質問にする。** 選択肢は「このとおりでよい」（継続）/「違う項目が
  ある」（Other に番号と、どうしてほしいかを書いてもらう。この PR に変更を求めるなら変更、求めないなら継続）。違う項目を
  答えたら、続けて「残りはこのとおりでよい」かを聞く。以前の `Decisions by kompiro` に同じ問いの答えがあり、手順 3 の
  読み方で回答済みに数えられる項目は、一覧から外す
- ほかの手順で見つかった問いの例: 原則の ID を持たない却下・先送りは「受け入れる」（継続）/「直してほしい」（変更）、
  未解決のスレッドは「対応不要で進める」（継続）/「直してほしい」（変更）、確かめられなかった手動項目は
  「確かめないまま進める」（継続）/「preview の再デプロイを待つ」（保留）、「期待と違う」だった項目は
「直してほしい」（変更）/「このまま進める」（継続）、Issue の close は
  「一緒に close する」/「残す」（どちらも継続。マージのあとに使う）
- ダイアログを閉じた、Other で継続とも変更とも読めない答え（「後で決める」など）も保留にする

答えが手順 4b の印の付いた表示について何かを求めていれば、「試行の記録」の 3 も行う（6c の答えでも同じ）。
答えを受け取ったら、まず `$S/gate.sh <pr>` を実行し直し、答え（保留を除く）を PR に残してから
判定で分ける。答えを残すのは、PR がマージされていても、HEAD が変わっていても同じ:

1. 答えた問いを PR に英語のコメントで残す。1 行目を `Decisions by kompiro (via /pr-verify) head=<手順 1 で控えた headSha>:`
   にし、問いごとに問いの要点と答えを 1 行ずつ、変更を選んだ行には末尾に `[change]`、「入っている」と答えた行には `[keep]` を付けて書く
   （`gh pr comment <pr> --body-file <ファイル>`）。Claude の案との一致の印は、下の「一致の印」のとおりに付ける。保留の問いは書かない（次の実行でまた聞く）。前の答えを変える行（手順 3 の
   `[change]` や `[keep]` の項目を聞き直した答え、For Reviewers の答えを変えるもの）は、前の行の問いの要点を一字一句そのまま
   写して書く（手順 3 が同じ問いと読み、いちばん新しい答えを使うように）
2. サマリの「マージ前に決めてほしいこと」に答えを書き足す（6a で Artifact にしたなら公開し直す）
3. gate の判定で分ける。`closed` なら手順 1 の `closed` と同じ扱いにする。マージ済みで変更が選ばれて
   いれば、マージ後の追いかけの PR を頼む英語の依頼文も渡す。マージ済みで「Issue に回す」の答えがあれば、ここで英語の Issue を
   起こし（印の付いた表示の Issue は「試行の記録」の 3 で起こしてあるので、その番号を使う）、起こした Issue が要らないという答えがあれば、ここでその Issue を閉じ（下の「待ちの行を書き換える」と同じ）、番号を PR に
   コメントする（記録は書き換えない）。`fix` は手順 1 の `fix` の扱いにし、
   依頼文には gate の `reasons` に加えて、kompiro が選んだ変更も入れる。`superseded` は手順 1 の扱いに
   し、1 のコメントを置き換え先の PR にも残す（置き換え先の `/pr-verify` が読めるように。二重に数えないよう、`[agree]` /
   `[differ]` と原則の ID を除き、ほかは同じ文面にする）。`headSha` の変化は手順 6 の冒頭と同じ扱い（答えは 1 で残したので、やり直しでは手順 3 の読み方で読む。新しいコミットが問いの対象に触れていなければ聞き直さず、触れていれば聞き直す）
4. それ以外では、次のうち最初に当てはまるもので終わり方を決める
   - 変更が 1 つでも選ばれた（「変更を待つ」を含む）: サマリの意見を「マージしないほうがよい」に
     書き換え（Artifact なら公開し直す）、手順 1 の `fix` と同じ形で、実装セッションに貼れる英語の
     依頼文を渡して終わる（宛先の実装セッションが決まれば、上の「実装セッションへの差し戻し」で送る）。
     マージするかは聞かない。依頼文を kompiro に渡したときは、直したら `/pr-verify` をもう一度実行するよう添える
     （手順 3 が変更を確かめる。差し戻しで送ったときは添えない。`impl-<N>` が直す前に打ち直すと、手順 3 で変更が
     まだ入っていないので 6b でまた聞くことになり、差し戻しがもう 1 件数えられる）
   - 保留が残った: サマリに未決として残し、決まったら `/pr-verify` をもう一度実行するよう伝えて終わる
   - すべて継続: 下の「待ちの行を書き換える」を済ませて 6c へ進む

**待ちの行を書き換える:** ローカルレビューの記録に `declined: asked in For Reviewers` の行を残したままマージしない。変更が
選ばれて差し戻すときは実装セッションが書き換えるので、依頼文に継続の答え（「Issue に回す」「起こした Issue を閉じる」など）も 1 のコメントの URL と
一緒に入れる。差し戻さないときは、6c の前にここで書き換える。

- 書き換えるのは、答えの出た待ちの行（答えが前からあって行だけが残っているものを含む）と、「Claude が決めたこと」の一覧の
  うち、差分を変えない違う答え（却下ではなく Issue に回す、など）が出た行。「Issue に回す」なら、先に英語で Issue を起こす。
  起こした Issue が要らないという答えなら、答えのコメントの URL を添えて、その Issue を `gh issue close --reason "not planned"` で
  閉じる
- PR 本文をファイルに取り出し、行ごとに次を実行する（`<n>` は記録の `#` の列）。対応は `→ #<番号> (asked: <答えのコメントの
  URL>)` か `declined: <答え> (asked: <答えのコメントの URL>)` にする。記録と `## Decided by Claude` 節は、どちらもこの
  コマンドが書き直すので手で直さない

  ```bash
  node scripts/review/local-review-record.ts answer --into <本文のファイル> --row <n> --disposition '<対応>'
  ```

- 答えの付いた項目を `## For Reviewers` 節から外し（残りが無ければ `None`）、`gh pr edit <pr> --body-file <本文のファイル>` で
  戻す。Review tier の `startedAt` が編集より後になって終わるまで待ち（`gh pr checks <pr> --json name,bucket,startedAt`）、
  `$S/gate.sh <pr>` を 1 回実行する。`proceed` か `wait` なら 6c へ進み（`wait` の理由は意見に書く）、ほかは手順 1 と同じに扱う

**一致の印:** 1 のコメントの行は `- <問い> Answer: <答え> <印>` の形で書き、次の印を末尾に付ける（例:
`- Local review: the guard skips computed imports Answer: fix it in this PR [change] [P1b] [differ]`）。
`scripts/review/decision-agreement.ts` がこの形を読んで、原則ごとの一致を数える（`docs/process/decisions.md`「沿っているかを
確かめる」）。

- `[agree]` は Claude の案と同じ答え、`[differ]` は違う答え。案は、一覧の項目なら PR に書いた対応、聞いた問いなら著者の
  推奨で、推奨が無ければ PR が今している形。どちらも無い問いには付けない。`[change]`（この PR に変更を求めた）とは
  別の印で、`[change]` の無い `[differ]` もある（案と違うが、follow-up で直すなど）
- 原則の ID（`[P1a]` など）は、一覧の項目と、For Reviewers で ID を付けて聞いた問い（P1g・P2）に付ける。ID の無い問いには
  付けない
- For Reviewers の P1g・P2 の問いに kompiro がコメントやスレッドで答えていて、印の付いた行がどの `Decisions by kompiro` にも
  無ければ、今回のコメントに同じ形で書き足す（書かないと数えられない）
- 一覧の項目は、問いを指摘の文（`## Decided by Claude` 節の Finding）で書く。行の番号は記録を作り直すと変わるので使わない
- **一覧の項目のうち、kompiro が名指ししなかったものを `[agree]` で書くのは、「このとおりでよい」か「残りはこのとおりでよい」と
  答えたときだけ。** その答えが無ければ、名指ししなかった項目は書かない（同意に数えない）
- 変更が入ったかを確かめ直した行（「変更を待つ」と「入っている」）には、ID も一致の印も付けない。前の答えが数えられたまま
  残る。「変更を取り下げる」は答えが変わるので、前の行と同じ ID を付け、新しい答えを Claude の案と比べて印を付け直す
  （P1g は案が「直す」なので、直さないことにした答えは `[differ]`）
- 置き換えられた PR で印を付けて残した問いを、置き換え先の PR で聞き直して同じ答えが返ったら、ID も印も付けない
  （別の PR の行は別の 1 件に数えられる）。答えが変わったときだけ付ける

書いたあとに `node scripts/review/decision-agreement.ts --since <コメントの直前の時刻>` を実行し、この PR の行が読めないと
出たら、コメントを直す。

### 6c. マージするかを聞く

draft の PR はマージできない（ready にすると CI と CodeRabbit が走るので、ready にするのは実装
セッションの手順）。draft なら（`risk: low` も含む）、マージは ready にしてから `/pr-verify` を
もう一度実行するよう添えて終わる。マージするかは聞かない。

draft でない `risk: low` の PR は Low PR merger がマージするので、マージするかは聞かない。
PR 本文のチェックリストにはチェックを入れない（Low PR merger がどの HEAD をマージするかはこの skill の
あとで決まるので、確かめた HEAD と結び付けられない）。手順 5 で確認できた項目は、確かめた `headSha` と
一緒にサマリに書いたままにし、checks が通れば Low PR merger がマージすると伝えて終わる。
「一緒に close する」と答えた Issue があれば、マージのあとに `/pr-verify` をもう一度実行すると手順 1 の
`closed` で close されることも伝える。

それ以外なら AskUserQuestion でマージするかを聞く（選択肢: マージする / マージしない）。質問文には
PR 番号、意見の 1 行、サマリの場所を入れる。

### kompiro が OK したとき

1. `$S/gate.sh <pr>` を実行し直す。`proceed` で、`headSha` が手順 1 で控えたものと同じなら次へ進む。
   それ以外ではマージしない。`closed` ならすでにマージかクローズされている（Low PR merger が
   マージした、など）ので、手順 1 の `closed` と同じ扱いにして終わる。`superseded` なら置き換え先を伝えて終わる。`fix` なら
   差し戻しに切り替える。`wait` なら理由を伝えて、待ってから実行し直すか kompiro に聞く。
   `headSha` が変わっていれば、確かめていないコミットが入っているのでそう伝えて終わる
2. 手順 5 で **確認できた** 項目だけ、PR 本文の `## Manual Verification Checklist` の対応する
   `- [ ]` を `- [x]` にする。本文を `gh pr view <pr> --json body --jq .body > $OUT/body.orig.md` で
   取り出して `$OUT/body.md` に写し、その行だけを変えて `gh pr edit <pr> --body-file $OUT/body.md` で戻す。ほかの行は
   変えない（手順 5 を行わなかった PR はこの手順を飛ばす）。preview が `matchesHead: false` だった
   ときは、確かめたのは HEAD より古いデプロイなのでチェックを入れない。確かめられなかった項目と
   古い preview で確かめた項目は、6b で kompiro が「確かめないまま進める」と答えているので、ここでは
   聞き直さない
3. 本文を変えたら Review tier が本文を検査し直す。編集の直後は前の結果が残って見えるので、
   `gh pr checks <pr> --json name,bucket,startedAt` で Review tier の `startedAt` が編集より後に
   なったのを確かめてから `$S/gate.sh <pr>` をもう一度実行し、`proceed` になるまで待つ（`wait` の
   あいだは少し置いて実行し直す。ほかの判定なら 1 と同じ扱い）。本文を変えていなければ 1 の結果の
   ままでよい。このときの `headSha` が控えたものと違えば、入れたチェックは古い HEAD を確かめた結果
   なので、チェックを取り消して（下の「チェックの取り消し」）そう伝えて終わる。`fix` など
   `proceed` 以外で終わるときも、2 でチェックを入れていれば取り消してから終わる
4. `gh pr merge <pr> --squash --match-head-commit <headSha>` でマージする（リポジトリは squash のみ
   許可、ブランチは自動削除される）。`--match-head-commit` は、確かめたあとに push があれば
   マージを拒否させるために付ける。拒否されたら、2 でチェックを入れていれば取り消してから、そう伝えて
   終わる
5. マージできたことを `gh pr view <pr> --json state,mergedAt` で確かめて伝える。kompiro が
   「一緒に close する」と答えた Issue（この実行の 6b か、以前の `Decisions by kompiro` のコメント）が
   あれば、ここで `gh issue close` する（PR の本文が参照している Issue に限る）

**チェックの取り消し:** 2 で入れたチェックを残したまま終わらない。`gh pr edit <pr> --body-file
$OUT/body.orig.md` で編集前の本文に戻す。編集のあとに本文が別の理由で変わっていれば（今の本文と
`$OUT/body.md` が違う）、戻さずに今の本文の、2 で変えた行だけを `- [ ]` に戻す。取り消したことを
kompiro に伝える。

### kompiro が NO と言ったとき

マージはしない。直してほしい点を言われなければ、ほかに何もせずに終わる。言われたら、手順 4b の印の付いた表示についての点は
「試行の記録」の 3 も行い、先にその点を 6b の 1 と同じ形の `Decisions by kompiro (via /pr-verify)
head=<手順 1 で控えた headSha>:` のコメントに、1 点 1 行で末尾に `[change]` を付けて残す（「Claude が決めたこと」の項目への
答えなら、6b の「一致の印」も付ける）。前の `[change]` の答えを言い直す点（「X ではなく Y」）は、前の行の問いの要点を
そのまま写し、答えを新しい内容にする（同じ問いの新しい答えとして X を置き換えるように）（手順 3 は `Hand-back` を読まず、
このコメントから変更を確かめる。宛先が決まらなかったときや差し戻しが `Hand-back (not delivered)` になったときも同じ）。
そのうえで手順 1 と同じ形で実装セッション向けの英語の依頼文を渡す（宛先の実装セッションが決まれば、上の「実装セッションへの
差し戻し」で送る）。
