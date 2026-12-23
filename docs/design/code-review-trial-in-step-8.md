# 組み込みの `/code-review` を手順 8 に足す試行：どこで呼び、何を測り、どうなれば残すか

- **日付**: 2026-12-21
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4194](https://github.com/kompiro/karasu/issues/4194)
  - 同じ手順 8 を測る試行: [#3684](https://github.com/kompiro/karasu/issues/3684)（`/branch-review`。Design Doc はまだない）
  - 関連 ADR: [ADR-3052](../adr/3052-review-branch-diff-before-draft-pr.md)（手順 8 を `/engineering:code-review` にした決定。本試行はその隣にレビュアーを足す）、[ADR-3818](../adr/3818-trial-pr-keeps-issue-open.md)（試験の前に Design Doc を置き、結果をそこへ足す）、[ADR-3286](../adr/3286-risk-based-review-tiers.md)（ローカルレビューの記録）、[ADR-4160](../adr/4160-review-md-rules-from-tpls.md)（`REVIEW.md`）、[ADR-3342](../adr/3342-ready-gate-local-review.md)（ready のゲート）
  - 関連 TPL: [TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md)、[TPL-2658](../test-perspectives/TPL-2658-agent-write-scope-is-declared-not-prompted.md)、[TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
  - コード: `scripts/review/local-review-record.ts`、`.claude/skills/local-review/SKILL.md`、`docs/process/review.md`

## 背景・課題

PR #4170 の修正前のコミット（45f7305d0）に `/code-review high` を当てたところ、`/engineering:code-review` と指摘が 1 件も
重ならなかった。`/engineering:code-review` は文書の整合性を 7 件、`/code-review` はコードとテストを 5 件出した。`/code-review`
の 5 件のうち、確かめて本物だったのは 2 件（#4185 で直したテストの穴、#4183 の `loc` が無い診断）で、1 件は再現せず P1f で
却下し、2 件の nit は確かめていない。ほかのレビュアー（`/engineering:code-review`、CodeRabbit CLI、CodeRabbit の PR の
レビュー）は、本物の 2 件をどちらも出していなかった。

`/engineering:code-review` を `/code-review` に置き換えると文書の確認を失う。隣に足せば、今どのレビュアーも持たないコードと
テストの目が加わる。ただし根拠は PR 1 本なので、#4194 は手順を変えるのではなく、測る試行を求めている。ADR-3818 に従い、
試行の前に、どこで呼ぶか、何を測るか、どうなれば残すかをここで決める。

## 現状（インベントリ）

### 確認 1: fork で動いた `/code-review` は、呼んだセッションの文脈を受け継ぐか

2026-12-21 に、VS Code 拡張の Claude Code 2.1.347 で確かめた。

| 確かめたこと | 結果 | 根拠 |
| --- | --- | --- |
| `/code-review` は fork で動くか | 動く。ReportFindings ツールで報告する条件（環境変数 `CLAUDE_CODE_REPORT_FINDINGS`、または desktop / claude.ai の Web のアプリ）などのときは、呼んだセッションの中（inline）で動く | 2.1.332 の本体のコード（コマンドの `getContext` が条件に当たらなければ `"fork"` を返す）。2.1.347 で Skill ツールから呼ぶと、結果が `forked execution` だった |
| fork の子が受け取るもの | スキルの本文と引数。それに、呼んだセッションに届いたユーザーのメッセージが「呼んだセッションの背景」として、`CLAUDE.md`・メモリの索引・git の状態と一緒に届く | 2.1.332 のコード（プロンプトはスキルの本文から組み立てる）。2.1.347 で、受け取ったものを答えるだけの使い捨ての fork スキルを呼んで確かめた。子は、このセッションの最初の依頼文と、その後のユーザーのメッセージ 1 件を引用した |
| fork の子が受け取らないもの | 呼んだセッションのツールの呼び出しと結果、Claude の発言 | 同じ使い捨てのスキルへの答え |
| subagent の中から呼べば避けられるか | 避けられない。subagent から呼んだ fork の子も、同じ背景を受け取った | 同じ使い捨てのスキルを、新しい subagent から呼んだ |
| 今の手順 8 の「新しい subagent」は | 同じ背景（セッションのユーザーのメッセージ）を受け取り、ツールの記録と Claude の発言は受け取らない。そのうえで、実装しているセッションが書いた依頼文を受け取る | 新しい general-purpose の subagent に、受け取ったものを答えさせた |

結論: 実装しているセッションから fork で呼んだ `/code-review` は、手順 8 の「実装の文脈を持たない新しい subagent」と同じ
ものを受け取り、実装しているセッションが書く依頼文の分だけ、むしろ少ない。手順 8 の条件は満たす。満たさないのは inline で
動いたときで、そのときは実装の文脈をすべて持つ。

確かめたのは、ボタンで始めたセッション（このセッション）だけである。そこでは、作戦のセッションが書いた依頼文と、その後に
届いたユーザーのメッセージがレビュアーに背景として届いた。依頼文に仮説（この Issue の「経緯」のような）が書いてあれば、それも
届く。kompiro が `/impl <N>` を打って始めたセッションで何が届くかは確かめていない。`/engineering:code-review` の subagent
にも、#3684 の `/branch-review`（`context: fork`）にも、同じものが届く。

### 確認 2: 記録とスキルは reviewer `code-review` を受け付けるか

| 対象 | 今の扱い | 試行に要る変更 |
| --- | --- | --- |
| `scripts/review/local-review-record.ts` の行 | reviewer は自由な文字列。特別に扱うのは `coderabbit`・`design`・`impl` だけで、`code-review` はほかのレビュアーと同じに検査される | なし |
| 同じスクリプトの重大度 | `Critical` / `Major` / `Minor` / `Trivial` のほかは `Major` として数える（`severityOf`。TPL-3286） | なし。`/code-review` の `important` / `pre_existing` / `nit` は、記録に書くときに 4 つの名前へ写す（下の方針） |
| 同じスクリプトの `Reviewers:` 行 | `render` の既定は `/engineering:code-review (fresh subagent), coderabbit CLI --deep`。検査は `coderabbit CLI` の語を見る | なし。`--reviewers` で `/code-review high` を足す |
| Review tier | High の PR では、記録の対応（`verifyRecord`）を検査しない。記録を読めるかと `## Decided by Claude` の節は検査する（`recordErrors`） | なし（試行は High の PR だけで、行の形はほかのレビュアーと同じ） |
| ready のゲート（ADR-3342） | CodeRabbit CLI のレビューだけを見る | なし |
| `.claude/skills/local-review/SKILL.md` | 依頼は `step8`（`/engineering:code-review`）と `cli` の 2 種類で、返す行のレビュアーは `engineering` と `cli` | 下の案 1 なら不要。返った `engineering` の行のうち 1 回目のものは、実装しているセッションが記録に書くときに `engineering (same HEAD)` に書き換える（試行の節） |

## 制約・前提

- 試行の対象は #4194 のとおり、段階が High で `packages/` の下のファイルを変える PR に限る。Medium の PR に広げるかは試行の
  結果を見て決める（下の「未解決の問い」）
- `/engineering:code-review`・CodeRabbit CLI・CodeRabbit の PR のレビューは今のまま回す。試行は足すだけで、何も外さない
- `/code-review` には `--fix` と `--comment` を付けない。fork の子は general-purpose で書き込みのツールを持ち、書き込まないのは
  プロンプトの指示だけで決まる（TPL-2658）。手順 8 の `/engineering:code-review` の subagent と同じ状態で、本試行では
  変えない
- 範囲（`origin/main...HEAD`）で渡す。ブランチ名で渡すと、ルートの `REVIEW.md` だけを読み、フォルダの `REVIEW.md`
  （`packages/core/REVIEW.md` など）を読まない
- 試行のあいだの規約は、手順 8 に入るセッションがかならず読む `docs/process/review.md` に置く（`docs/process.md` 手順 8 が
  読ませる）。スキルだけに置くと、そのスキルで始めなかったセッションに届かない

## 検討した選択肢

### 論点 1: どのセッションが呼ぶか

**案 1: 実装しているセッションが Skill ツールで呼ぶ。** `review-<N>` に手順 8 を頼んでいても、`/code-review` は自分で呼ぶ。

- メリット: スキルにもメッセージの種類にも変更が要らない。確認 1 のとおり、fork の子が受け取るものは手順 8 の subagent より少ない
- デメリット: ボタンで始めたセッションでは、作戦のセッションが書いた依頼文がレビュアーに届く（今の subagent と同じ）

**案 2: `review-<N>` が `step8` の 1 回目で一緒に呼んで返す。**

- メリット: `review-<N>` は kompiro が `/local-review <N>` を打って始めるので、レビュアーに背景として届くものは最も少ないと
  見込む（打って始めたセッションで何が届くかは確かめていない）
- デメリット: `local-review` スキルと `review.md`「セッション同士のやりとり」を変える（TPL-3920 の観点を当て直す）。2026-12-21 に
  動いていたセッション 28 個のうち `review-<N>` は 0 個で、`review-<N>` のいない PR では結局案 1 が要る

**案 3: 実装しているセッションが新しい subagent を作り、その中で呼ぶ。** 却下。確認 1 のとおり、subagent の中から呼んでも
fork の子は同じ背景を受け取るので、層が 1 つ増えるだけになる。

### 論点 2: いつ、何回当てるか

**案 A: `/engineering:code-review` の 1 回目と同じ HEAD に、指摘を直す前に 1 回だけ。**

- メリット: 2 つのレビュアーが同じコードを見るので、重なりを数えられる。費用は PR あたり 1 回で決まる
- デメリット: 直した箇所を `/code-review` では見直さない（手順 8 の 2 回目以降の `/engineering:code-review` が見る）。
  手順 9 の CodeRabbit CLI と CodeRabbit の PR のレビューは、`/code-review` の指摘を直したあとのコードを見るので、それらが
  `/code-review` の指摘を見つけられたかは測れない（`/engineering:code-review` の指摘についても今と同じである）

**案 B: 手順 8 の回ごとに当てる。** 却下。`/code-review high` は差分の大きさに応じて 2〜8 個の subagent を走らせるので、費用が
回数の分だけ増える。直した箇所の確認は今の手順 8 が持っている。

**案 C: `/engineering:code-review` の指摘を直したあとに当てる。** 却下。見るコードが違うので重なりを数えられず、
`/engineering:code-review` が直させた問題を `/code-review` が見つけられたかが分からない。

### 論点 3: 重大度をどう記録するか

**案 i: 記録の 4 つの名前へ写す。** `important` と `pre_existing` を `Major`、`nit` を `Minor`。`/code-review` の 3 つの名前は
重さと原因をまとめて表す。Claude Code が `/code-review` の報告に使う ReportFindings ツールの定義では、`important` は「変更が
持ち込んだか悪くしたバグ」、`pre_existing` は「変更の前からあったバグ」、`nit` は「小さな問題」である。`pre_existing` も
バグなので重さは `important` と同じ `Major` に置き、変更の前からあったことは対応（decisions.md の「別の問題」の表）で表す。`review.md`
「指摘の重大度と対応」の「重大度はレビュアーが付けたものを使い、付け替えない」は重さを変えないという規則で、名前を写すだけの
この案はそれに当たらない。試行の節にもそう書く。

**案 ii: `/code-review` の名前のまま書く。** 却下。`severityOf` は 4 つの名前のほかを `Major` に数えるので、`nit` も `Major`
になり、記録の件数の内訳が `/engineering:code-review` と比べられなくなる。

## Related TPLs

- [TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md): 「重大度が 4 つのどれでもない指摘を Major
  として判定するか」。試行はスクリプトを変えず、`nit` を `Minor` に写してから書くので、この判定に頼らない
- [TPL-2658](../test-perspectives/TPL-2658-agent-write-scope-is-declared-not-prompted.md): fork の子の書き込みは、プロンプトの指示
  （`--fix` を付けない）だけで止めている。手順 8 の subagent と同じで、本試行では宣言にしない。#3684 の Plan 2 が同じ問いを持つ
- [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md): 案 1 はメッセージの種類を変えないので、
  当て直す項目はない。案 2 を採るなら、`step8` の返事の中身を変えることになり、「メッセージで運んだ指摘が記録に残るか」を当て直す

## 現時点の方針

**論点 1 は案 1、論点 2 は案 A、論点 3 は案 i を採る。** 試行に要るのは `docs/process/review.md` に節を 1 つ足すことだけで、
スクリプトとスキルは変えない。

### 測ること

試行の PR ごとに、PR 本文のローカルレビューの記録と、PR のレビューのスレッドから数える。試行の PR は、記録の `Reviewers:` に
`/code-review high` があるもの（`(inline, not counted)` を除く）で、指摘が 0 件の PR も数える。

| 数えるもの | 数え方 |
| --- | --- |
| 出した指摘 | レビュアーごとの行の数（`engineering (same HEAD)`・`engineering`・`code-review`・`cli`・`coderabbit`） |
| 本物 | 対応が `fixed in <sha>`、`→ #<Issue>`、P1a〜P1c の `declined:` の行 |
| 当たらない | 対応が P1f の `declined:` の行（指摘の事実が誤りか、事実は正しいが何の主張にも規則にも反していない） |
| 聞いた | kompiro に聞いた行。答えで直したか Issue にしたなら本物に入れる。答えが却下（`declined: <答え> (asked: <URL>)`）なら、答えを読んで、指摘の事実が誤りか何にも反していないと答えたものは当たらないに、ほかは本物に入れる。報告のときに答えが無ければこの欄に残す |
| 重なり | `engineering (same HEAD)` と `code-review` の行のうち、同じ問題（同じ場所の同じ原因）を指す組。報告を書くときに行を読んで決める |
| `/code-review` だけの本物 | `/code-review` の本物の行のうち、`engineering (same HEAD)` の行に重ならないもの |
| `/engineering:code-review` だけの本物 | `engineering (same HEAD)` の本物の行のうち、`code-review` の行に重ならないもの |
| `/branch-review` との重なり | `/branch-review` も当てた PR で、`code-review` の行と `/branch-review` の行（レビュアーの名前は #3684 の Design Doc が決める）が同じ問題を指す組。採否の基準には使わず、報告に添える |

採否の基準で比べるのは、同じ HEAD を見た `/engineering:code-review` の 1 回目と `/code-review` だけである（`/branch-review` との重なりは報告に添えるだけである。下の「#3684 と測り方を共有する」）。記録でその行を見分けられるように、
試行の PR では 1 回目の行のレビュアーを `engineering (same HEAD)` と書く（仕様の変更のブロック）。回の番号で見分けると、PR を
作ったあとの確認（差し戻しの修正の確認は 1 回目から数え直す）が 1 回目に混ざるので、同じ HEAD を見た行のほうに印を付ける。手順 8 の 2 回目以降、CodeRabbit
CLI、CodeRabbit の PR のレビュー、`/pr-verify` は、1 回目の指摘を直したあとのコードを見るので、比べる相手に入れない（論点 2）。
それらの指摘は、試行の PR の様子として報告に件数だけ添える。

本物か当たらないかは、ほかのレビュアーの指摘と同じく、どの行も確かめて決める（`docs/process/decisions.md`。確かめずに却下する対応は
無い）。`nit` を確かめるのが手間でも、試行の PR ではそうする。

費用（`/code-review` の fork のトークンと時間）は、報告を書くときに、手元に残っているセッションの記録から読める分だけ添える。
採否の基準には入れない（下の「未解決の問い」）。

### 採否の基準

試行の PR が 10 本に達したら報告を書き、kompiro が決める。数えるのは、試行の PR のうち PR を作った順に最初の 10 本で、報告を
書くあいだに増えた PR は報告に件数だけ添える。基準は次のとおりで、kompiro はこれと違う判断をしてよい。

- **残す**（手順 8 のレビュアーに足す）: 10 本のうち 3 本以上に、`/code-review` だけの本物がある
- **やめる**: `/code-review` だけの本物がある PR が 1 本以下
- **2 本のとき**: その本物の中身（データ・図・診断に届く問題か、テストの穴か）と費用を見て kompiro が決める
- **置き換え**（`/engineering:code-review` を外す）は、`/engineering:code-review` だけの本物がある PR が 10 本のうち 1 本以下の
  ときにだけ問いとして報告に書く。#4170 では文書の指摘がすべて `/engineering:code-review` だけだったので、この形になる見込みは
  低い

### #3684 と測り方を共有する

#3684 は同じ手順 8 で `/branch-review` を `/engineering:code-review` と比べる。上の「測ること」の表は、レビュアーの名前のほかに
`/code-review` に固有のものを持たないので、#3684 の Design Doc はこの表と数え方をそのまま引いてよい。そうすれば、2 つの試行の
報告を同じ表で並べられる。

**#3684 の Design Doc が入ったあとは、試行の PR のすべてで `/code-review` と `/branch-review` の両方を当てる**（kompiro の決定、
2026-12-23）。どちらも、`/engineering:code-review` の 1 回目と同じ HEAD に、指摘を直す前に当てるので、3 つのレビュアーの重なりを
同じ PR で数えられる。当て始める時点は次の段落のとおりで、Design Doc が入った時点ではない。

両方を当て始める時点は、`/branch-review` の当て方が `review.md` の本試行の節に書き足された時点とする。当て方が書かれる前には、
セッションは `/branch-review` を手順のとおりに当てられないからである。決定の「Design Doc が入ったあと」とのあいだを短くするため、
#3684 は試行を始める PR を Design Doc のすぐあとに置く。判定は、PR を作った時点ではなく、手順 8 に入った時点（`/code-review` を
当てる時点）で行う。

- **本試行は #3684 を待たずに始める。** `/branch-review` の項が書き足される前に手順 8 に入った試行の PR は `/code-review` だけを
  当て、そのまま本試行に数える
- **`/branch-review` の当て方は #3684 が書き足す。** 当て方（引数、fork で動いたかの確かめ方）と記録のレビュアーの名前は #3684 の
  Design Doc が決め、その試行を始める PR が、当て方を `review.md` の本試行の節に、名前を「ローカルレビューの記録」のレビュアーの
  一覧に書き足す。同じ PR が、節の到達状態と `--reviewers` の行にも `/branch-review` を足す（0 件の PR でも、どの PR に当てたかを `Reviewers:` から読めるように）。本試行の節は、その項が書き足されたあとに手順 8 に
  入る PR から両方を当てると書いておく（仕様の変更のブロック）。#3684 の Design Doc はこの要求を前提に、試行を始める PR を
  Design Doc のすぐあとに置く
- **本試行の基準は変えない。** 「`/code-review` だけの本物」は今の定義のまま、`engineering (same HEAD)` の行との比較で数える。
  `/branch-review` の行との重なりは、両方を当てた PR について「測ること」の表の「`/branch-review` との重なり」で報告する。2 つの試行の採否を併せてどうするか（たとえば
  `/code-review` と `/branch-review` の片方だけを残す）は、両方の報告が揃ったときに kompiro が決める
- 両方を当てた PR は、2 つの試行のどちらにも数える

確認 1 の結果（fork の子は、呼んだセッションのユーザーのメッセージを背景として受け取る）は、`/branch-review` の
「実装の文脈を持たない」という前提にも同じに当たる。#3684 の Design Doc はこれを前提として引く。

### 仕様の変更

````diff file=docs/process/review.md
@@
 Issue を起こさずに残す別の問題は `declined: <理由> (P1a)` と書く。kompiro に聞いた指摘には付けず、`declined: asked in For Reviewers` などと書く（[decisions.md](decisions.md)「決めたことを残す」）。ID の付いた行があれば、`render` は `## Decided by Claude` 節も作って記録の
 直前に置く。レビュアーは `engineering`（/engineering:code-review）、`cli`
 （CodeRabbit CLI）、`coderabbit`（PR での CodeRabbit のレビュー）、`design`（Design Doc との照合）、`impl`（作業中に Claude が
-自分で見つけた問題）と書く。対応の
+自分で見つけた問題）と書き、試行中は `code-review` と `engineering (same HEAD)`（下の「試行中: 組み込みの `/code-review` を手順 8 に足す」）も使う。対応の
 `no deviation` は `design` の行にだけ使える。Design での CodeRabbit の 1 回の指摘も同じ表に
 足し、check は Design の `coderabbit` の行だけを判定から外す（レビューが届く前と後で結果が変わらないように）。
 
@@
 - 記録を作れない事情（人間が手で作った PR など）は `Waived: <理由>` と書く
 - 記録は自己申告で、check が見るのは形式と、記録が HEAD を覆っているかだけである
 
+#### 試行中: 組み込みの `/code-review` を手順 8 に足す
+
+**到達状態**: 手順 8 に入る前の段階が High で、そのときの差分（`git diff --name-only origin/main...HEAD`）に `packages/` の下の
+ファイルがある PR では、記録の `Reviewers:` に `/code-review high` があり、その指摘が `code-review` の行として対応つきで入っている。試行は
+[#4194](https://github.com/kompiro/karasu/issues/4194) が閉じるまで続き、測ることと採否の基準は
+[Design Doc](../design/code-review-trial-in-step-8.md) にある。
+
+- **当てるかの判定**：手順 8 に入る前に `node scripts/review/tier.ts classify` で段階を出し、そのときの段階と差分で決める。
+  後で段階や差分が変わっても判定し直さない（当てたものはそのまま記録し、後から条件に当たった PR には当てない）
+- **当てる時点**：`/engineering:code-review` の 1 回目と同じ HEAD に、指摘を直す前に 1 回だけ当てる。実装しているセッションが
+  Skill ツールで `/code-review high origin/main...HEAD` を呼ぶ（`review-<N>` に手順 8 を頼んでいても、これは自分で呼ぶ）。
+  範囲で渡す（ブランチ名で渡すと、フォルダの `REVIEW.md` を読まない）。`--fix` と `--comment` は付けない。直したあとに
+  当て直さない（直した箇所は手順 8 の 2 回目以降が見る）
+- **fork で動いたか**：Skill の結果が `forked execution` でなければ、呼んだセッションの中で実装の文脈ごと動いている。
+  その PR は試行に数えず、`Reviewers:` に `/code-review high (inline, not counted)` と書く
+- **`/branch-review` も当てる（#3684）**：#3684 の Design Doc が入ると、#3684 の試行を始める PR が、この節に `/branch-review` の
+  当て方を書き足し、到達状態と下の `--reviewers` に `/branch-review` を、上の「ローカルレビューの記録」のレビュアーの一覧にその行の
+  名前を足す。書き足されたあとに手順 8 に入る試行の PR では、`/code-review` と `/branch-review` の両方を同じ HEAD に、指摘を直す前に
+  当てる。それより前に手順 8 に入った試行の PR は `/code-review` だけを当て、そのまま試行に数える
+- **指摘の扱い**：ほかのレビュアーの指摘と同じに確かめて扱う（上の「指摘の重大度と対応」）
+- **記録**：レビュアーは `code-review`。`/code-review` と同じ HEAD を見た `/engineering:code-review` の行（手順 8 の 1 回目）は、
+  レビュアーを `engineering (same HEAD)` と書く。`review-<N>` から `engineering` で返った行も、記録に書くときにそう書き換える。
+  ほかの回（手順 8 の 2 回目以降、PR を作ったあとの確認）の行は `engineering` のままにする。重大度は、`/code-review` が付けた名前を記録の 4 つの名前に写して書く。`important` と
+  `pre_existing` は `Major`、`nit` は `Minor` で、名前を写すだけで重さは付け替えない（上の「指摘の重大度と対応」）。指摘が
+  0 件の PR も試行に数えるので、`render` に次の `--reviewers` を渡す（CLI を飛ばしたときは、最後を
+  `coderabbit CLI skipped: <理由>` にする）
+
+  ```
+  --reviewers "/engineering:code-review (fresh subagent), /code-review high, coderabbit CLI --deep"
+  ```
+
 ### セッション同士のやりとり
 
 **到達状態**: Issue の実装・ローカルレビュー・検証を別々の Claude Code のセッションで動かすとき、依頼と差し戻しは
````

### 実装の指針

1. 試行を始める PR: `docs/process/review.md` に上の「仕様の変更」のブロックのとおりに足す（`Refs #4194`）。Review tier は
   Design Doc を、PR が閉じる Issue（`Closes #N`）からしか探さないので、`Refs #4194` のこの PR は裏付けを得ず High のままで、
   kompiro は `review.md` の差分を読む（ADR-3818「影響」、#3819）。ブロックは、その差分が合意した文面どおりかを見比べるのに使う
2. 試行: 条件に当たる PR で、節のとおりに当てて記録する。試行の PR が 10 本に達したら止めずに続け、報告を書く
3. `/branch-review` の項: #3684 の Design Doc が入ったら、#3684 の試行を始める PR（`Refs #3684`）が `review.md` の本試行の節に
   `/branch-review` の当て方を書き足し、節の到達状態と `--reviewers` の行に `/branch-review` を、「ローカルレビューの記録」のレビュアーの一覧に記録の名前を足す。書き手は #3684 の実装しているセッションで、本試行の PR ではない。
   その PR がマージされたあとに手順 8 に入る試行の PR から、両方を当てる
4. 報告の PR: 「測ること」の表を試行の PR ごとに埋め、本 Design Doc に結果の節として足す（`Refs #4194`。ADR-3818）。両方を
   当てた PR は、`/branch-review` との重なりも添える
5. 決定の PR: kompiro の決定を ADR にする。手順 8 を変えるなら ADR-3052 を supersede か改める。`review.md` の試行の節は、
   残すなら手順の文に書き直し、やめるなら消す。本 Design Doc は同じ PR で消す（`Closes #4194`）

AT は置かない。試行の節は手順の文で、確かめるのは試行の PR の記録そのものである。

### 影響範囲・マイグレーション

- 既存ユーザーへの影響: なし（開発の手順だけ）
- ドキュメント更新: `docs/process/review.md`（試行を始める PR）
- 費用: 条件に当たる PR は 2026-11-21〜12-21 のマージで 55 本（High は 88 本）あった。すべてに当てれば、10 本には 1 週間ほどで
  届き、そのあいだ PR ごとに `/code-review high` の fork が 1 回ずつ増える。#3684 の `/branch-review` の項が入ったあとは、試行の
  PR ごとに手順 8 のレビュアーが 3 つ（`/engineering:code-review`、`/code-review`、`/branch-review`）になり、その上に CodeRabbit
  CLI が 1 回走る

## 未解決の問い / 決めないこと

- **Medium の PR に広げるか**: Medium の PR では、手元のレビュアーと CodeRabbit CLI のあとは kompiro しか見ない（#3684 の
  「Why」）。`/code-review` の目が最も効くのはそこかもしれないが、#4194 は High に絞っているので、本試行の結果を見てから決める
- **費用を基準に入れるか**: `/code-review high` の費用は差分の大きさで変わり、PR ごとの記録に残す手段が今はない。基準には入れず、
  報告で読める分だけ示す
- **ボタンで始めたセッションの依頼文**: 依頼文に書いた仮説はレビュアーに背景として届く（確認 1）。これは `/engineering:code-review`
  の subagent も同じで、本試行では変えない。依頼文の書き方を変えるかは、試行で影響が見えたときに別の Issue にする
