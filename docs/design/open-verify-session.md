# 実装セッションが検証セッションを開くボタンを出す

- **日付**: 2026-12-12
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3923](https://github.com/kompiro/karasu/issues/3923)
  - 関連 ADR: [ADR-3969](../adr/3969-session-handoff-issue-or-pr.md)（セッション同士の受け渡しの規則の全体）、[ADR-3920](../adr/3920-session-handoff.md)（ほかのセッションを開く案の却下）
  - 関連 TPL: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
  - コード: `.claude/skills/impl/SKILL.md`、`.claude/skills/verify/SKILL.md`、`.claude/skills/coderabbit-converge/SKILL.md`、`scripts/session/name-from-prompt.sh`、`docs/process/review.md`

## 背景・課題

`impl-<N>` は、自分の作業が終わると `verify-<N>` に `ready-for-verify` を送り、`verify-<N>` が `/pr-verify` を始める。
これが働くのは、kompiro が先に新しいセッションを開いて `/verify <N>` を打っていたときだけである。開いていなければ
`impl-<N>` は kompiro に PR を渡して終わり、kompiro が検証のセッションを開くところから始める。

kompiro は 2026-11-28 に、`verify-<N>` を開くところを最初に自動化したいと決めた（#3923）。このセッションは kompiro に
問いを出し、マージの OK を受けるので、kompiro に見えるパネルで動く必要がある。

この Design Doc が決めるのは、**実装が終わった時点で `verify-<N>` を開く方法**だけである。

## 現状（インベントリ）

### ADR-3969 で決まっていること

- `verify-<N>` に送るのは、`impl-<N>` の作業が残っていない状態で kompiro に PR を渡すとき。High は
  `/coderabbit-converge` の終わり、Medium と Design は `/impl` の 4 節で送る。Low は送らない
- 宛先の行がちょうど 1 つでなければ送らず、kompiro に PR を渡す
- `verify-<N>` は、自分の名前、`from`、PR の今の head を確かめてから `/pr-verify` を始める
- 起動スキルは kompiro だけが起動でき（`disable-model-invocation: true`）、hook は prompt の全体が起動スキルのときだけ
  名前を付ける

### 2026-12-12 に試したこと

VS Code 拡張（2.1.345）は、セッションに `suggestSession` というツールを渡している。題名と prompt を渡すとチャットに
ボタンが出て、kompiro が押すとその prompt で新しいセッションが始まる。prompt を `/verify 3923` にして試した
（手順は [#3923 のコメント](https://github.com/kompiro/karasu/issues/3923#issuecomment-7653054155)）。

| 確かめたこと | 結果 |
| --- | --- |
| セッションの始まり方 | ルートのチェックアウトで、auto mode で始まり、prompt は約 1 秒後に送られた |
| 名前 | hook が働き、`verify-3923` になった |
| `/verify` の展開 | **されなかった。** transcript の prompt に `queueSkipSlashCommands: true` が付き、ただの文として届いた |
| そのあとの動き | Claude は `/verify` を呼べず、先に `/pr-verify 3923` を始めた。3923 は Issue なのでエラーで終わり、そのあと自分で `verify` の SKILL.md を探して読み、待機に入った |
| 呼んだ側に分かること | ボタンを出したことだけ。押されたかは知らされない |

名前だけが付いてスキルが動かないのは、TPL-3920 の「名前を付ける仕組みが、その役割をしていないセッションに役割の名前を
付ける」に当たる。`N` が PR の番号だったら、名前と head を確かめないまま `/pr-verify` が始まっていた。

## 制約・前提

- **マージと未決事項の判断は kompiro に残す。** 増やすのは、セッションを開くボタンだけである
- **ボタンが使えないときは今と同じに戻る。** `suggestSession` は VS Code 拡張のセッションにしか無い。端末のセッションや、
  ツールの呼び出しが失敗したときは、今までどおり kompiro に PR を渡す
- **起こす合図は、後から開くセッションにも届かなければならない。** ボタンを押す時点で `impl-<N>` のターンは終わっている。
  押されたことも知らされないので、`impl-<N>` が後から `ready-for-verify` を送ることはできない
- **新しいセッションは、開いたチェックアウトのスキルと hook を読む。** ルートで動くセッションが出したボタンでは、ルートで
  開いた。ルートの `main` が古ければ古い規則で動く。起動スキルを手で打つときと同じ制約で、この設計では扱わない。worktree を
  プロジェクトとして開いたウィンドウのボタンがその worktree で開くかは、まだ試していない
- `suggestSession` の説明には「今の作業の一部には使わない」とある。kompiro が頼んだ使い方であることをスキルに書く
- 範囲の外（#4049 で扱う）: Design PR のマージで実装を始めること、`review-<N>` を開くこと、PR のイベントを見張ること。`review-<N>` が
  いなくても、`impl-<N>` は実装の文脈を持たない新しい subagent で同じレビューをするので、開かないことで失うものが小さい

## 検討した選択肢

決めることは 3 つある。

### 1. 検証セッションをどう開くか

- **1a. `suggestSession` のボタン（採用）:** kompiro の操作は 1 回押すだけ。パネルで開くので、問いとマージの OK を
  そのまま受けられる。スラッシュコマンドが展開されない点は 3 で扱う
- **1b. `/open` の URI:** パネルの入力欄に `/verify <N>` が入り、kompiro が送信を押す。手で送るのでスキルが展開され、
  スキルを変えずに済む。届け方（`$VSCODE_IPC_HOOK_CLI` の IPC ソケット）がドキュメントに無く、ウィンドウごとのソケットを
  選ぶ必要がある
- **1c. `claude --bg -n verify-<N>`:** kompiro の操作は要らないが、動いているあいだはパネルで開けない。kompiro に問いを出す
  セッションには向かない（ADR-3920 で却下済み）
- **1d. 管理役のセッションが `/pr-verify` も行う:** kompiro が 2026-11-28 に #3923 で挙げた、1b と並ぶもう 1 つの候補。
  `verify-<N>` を開く必要が無くなる。名前・メッセージの種類・往復の上限は今のまま使える。ただし、セッションを開くのが
  kompiro から管理役に変わり、実装は `claude --bg` で動くので、動いているあいだはパネルで見られない。複数の Issue を
  受け持つ管理役の文脈がどう膨らむかも分かっていない。
  ボタン 1 つで済む今回は採らず、Design PR のマージで実装を始める話と一緒に、[#4049](https://github.com/kompiro/karasu/issues/4049) で扱う

### 2. 開いたセッションに、渡された PR をどう伝えるか

- **2a. prompt に `ready-for-verify` の行を入れる（採用）:** ボタンの prompt を次の 2 行にする

  ```
  /verify <N>
  ready-for-verify PR #<M> head=<sha>
  ```

  2 行目はメッセージと同じ文なので、`/verify` は届いた `ready-for-verify` と同じ確かめ方で扱える。PR を探す必要も、
  実装が終わったかを推測する必要も無い。`<sha>` は 40 桁で書く。hook が 2 行目を許すように変える
- **2b. `/verify <N>` が起動時に PR の状態を読む:** hook は変えずに済み、kompiro が手で `/verify <N>` を打ったときも
  始められる。ただし、`gate.sh` が `proceed` でも実装が終わったとは限らない。Medium の手動検証（`docs/process.md`
  手順 14）のように、PR に現れない作業が残っていることがある。Issue の番号から PR を探す規則も要る
- **2c. 開いた `verify-<N>` が `impl-<N>` に「開いた」と知らせ、`impl-<N>` が送り直す:** メッセージの種類が増え、
  `impl-<N>` を閉じていると届かない

### 3. ただの文として届いた `/verify <N>` で、どうスキルを動かすか

- **3a. `/verify` から `disable-model-invocation` を外す（採用）:** Claude が文を見て `verify` スキルを呼べる。
  ほかのセッションが誤って呼べるようになるが、`/verify` は最初に自分の名前を確かめ、`verify-<N>` でなければ依頼を受けない。
  「PR を検証して」と頼まれたときに `pr-verify` と取り違えないよう、`description` に「prompt が `/verify <番号>` で始まる
  ときだけ使い、PR の検証を頼まれたら `pr-verify` を使う」と書く。文を見て察することだけに頼らないよう、hook も
  「まず `verify` スキルを呼ぶ」と伝える（下の「hook の変更」）
- **3b. フラグは残し、prompt に「`.claude/skills/verify/SKILL.md` を読んで従う」と書く:** 取り違えは起きないが、
  「kompiro だけが起動できる」という設定を残したまま、別の道で同じことをさせることになる。設定から実際の動きが分からない

## 現時点の方針

**1a・2a・3a を採る。** kompiro の操作はボタン 1 回になり、検証を始める条件は今の `ready-for-verify` と同じままである。

### 動き

1. `impl-<N>`（High では `/coderabbit-converge`）が、今と同じ時点で、PR が `N` に紐付くことを確かめて `ListAgents` を見る
2. `verify-<N>` の行の数で分ける
   - 1 つ: 今までどおり `ready-for-verify` を送る
   - 0: `suggestSession` を、題名 `verify-<N>`、prompt を 2a の 2 行にして呼ぶ。kompiro には、PR へのリンクと、ボタンを
     押せば検証が始まること、押さないなら新しいセッションで `/pr-verify <M>` を打てばよいことを伝える。
     `<sha>` は worktree の今の HEAD の 40 桁で、PR の今の head（`headRefOid`）と同じであることを確かめてから出す。
     違えば（push が PR に届いていないか、PR が先に進んだ）ボタンを出さずに、両方の SHA を添えて kompiro に PR を渡す
   - 2 つ以上、または送信に失敗した: ボタンを出さずに kompiro に PR を渡す（出すと同じ名前のセッションが増える）
3. ツールが無い（`ToolSearch` でも見つからない）か、呼び出しが失敗したら、kompiro に PR を渡す
4. 1 回の受け渡しで、送るかボタンを出すかのどちらかを 1 回だけ行う。converge は最後のメッセージに、送ったか、ボタンを
   出したか、kompiro に渡したかを書く。`/impl` の 4 節は、今の「`verify-<N>` に送った」に加えて「ボタンを出した」
   「kompiro に渡した」のどれかがあれば、もう一度送らず、ボタンも出さない。
   差し戻しを直し終えたら、HEAD が変わっていなくても（スレッドへの返信だけなど）次の受け渡しとして 1 からやり直す
5. 開いた `verify-<N>` は、`/verify` の 1 節で自分の名前を確かめたあと、prompt の 2 行目を、`from` の確かめを除いて、届いた
   `ready-for-verify` と同じに扱う。代わりに PR M が `N` に紐付くことを確かめる。紐付いていないか、PR の今の head が
   `<sha>` と違えば始めず、`declined` は返さずに（依頼の送り手が無い）理由を kompiro に知らせる。head が違うときは、今の
   head を確かめてよければこのセッションで `/pr-verify <M>` を打てばよいこと（今の `/verify` と同じ）と、`impl-<N>` が
   新しいボタンを出していれば、このセッションを閉じてそちらを押せばよいことを伝える
6. 名前の確かめで止まったときも、2 行目を失わない。自動の名前のままなら kompiro に `/rename verify-<N>` を頼み、同じ名前の
   セッションがほかにあれば古いほうを閉じてもらう。kompiro が済んだと言ったら、名前を確かめ直して 5 の 2 行目の扱いから
   続ける。`/verify <N>` の打ち直しは頼まない（2 行目が消えて、届かないメッセージを待つことになる）
7. 2 行目の無い `/verify <N>`（kompiro が手で打ったとき）は、今と同じく `ready-for-verify` を待つ

`impl-<N>` のセッションは閉じずに残す。差し戻しは今と同じく `verify-<N>` から `impl-<N>` に届く。`verify-<N>` を閉じたあとに
差し戻しを直し終えたときも、行が 0 なので同じボタンが出る。

### hook の変更

`scripts/session/name-from-prompt.sh` は、prompt の全体が起動スキルのときに加えて、`/verify <N>` の次の行が
`ready-for-verify PR #<数字> head=<40 桁の sha>` で、ほかに行が無いときも `verify-<N>` を返す。2 行目を許すのは `verify` だけで、
形が違えば今と同じく何も返さない。

2 行の prompt のときは、名前と一緒に `hookSpecificOutput.additionalContext` で「この prompt は `impl-<N>` の出したボタンから
届いた。ほかのことをする前に `verify` スキルを、この 2 行を引数にして呼ぶ」と伝える。スラッシュコマンドが展開されなくても
スキルが動くようにするためで、手で打った 1 行の `/verify <N>` では展開されるので伝えない。それでも呼ぶのは Claude なので、
TPL-3920 の「起動スキルが実際に動くときだけ名前を付ける」は hook だけでは保証できない。実装 PR で TPL-3920 に、この失敗モード
（prompt がただの文として届き、名前だけが付く）と対処を足し、手動確認で確かめる。宛先が無ければ今までの手順に戻ることを
求める TPL-3920 のチェック項目も、`verify-<N>` ではボタンを先に出す形に直す。

### 仕様の変更

```diff file=docs/process/review.md
@@
 **到達状態**: Issue の実装・ローカルレビュー・検証を別々の Claude Code のセッションで動かすとき、依頼と差し戻しは
 セッション間のメッセージ（`ListAgents` で宛先を確かめ、`SendMessage` で送る）で届き、kompiro は文を運ばない。依頼の
 中身と往復の回数は PR に残り、メッセージは相手を起こす合図にだけ使う（TPL-3920）。役割のセッションがいなければ、
-ここまでの手順のとおりに進める。
+ここまでの手順のとおりに進める（`verify-<N>` だけは、先に下の「検証セッションを開くボタン」で開く）。
 
 - **名前と起動**：セッションの名前は `impl-<N>`・`review-<N>`・`verify-<N>`。`N` は作業の起点の Issue か PR の番号で、
   GitHub は Issue と PR に同じ並びの番号を振るので、番号だけでどちらかが決まる。PR がすでにあるときは PR の番号で
@@
   確かめ、規約の名前でなければ送らずにここまでの手順で進む（hook が効かなければ kompiro に `/rename <役割>-<N>` を
   頼む）。名前が規約に合わないセッションは送らず、受けた依頼も実行しない
 - **宛先**：送る直前に `ListAgents` で確かめ、その名前の行がちょうど 1 つあるときだけ送る。行が無い、2 つある、送信が
-  失敗した、のどれかなら、ここまでの手順で進める。送ったセッションは毎回 kompiro に、何をどこへ送ったかを 1 行で知らせる
+  失敗した、のどれかなら、ここまでの手順で進める（`verify-<N>` の行が無いときだけは、下の「検証セッションを開くボタン」に
+  従う）。送ったセッションは毎回 kompiro に、何をどこへ送ったかを 1 行で知らせる
 - **メッセージの種類**：1 行目で決まり、受け手は種類ごとに決めたことだけをする。ほかの 1 行目のメッセージは実行せず、
   kompiro に知らせる
 
@@
   とき、Medium は `docs/process.md` の手順 12（CI）と 14（手動検証）を終えたとき、Design はさらに CodeRabbit のレビューに
   答え終え、kompiro への問いを待つ thread が残っていないとき。Low は送らない。`verify-<N>` は `ready-for-verify` を
   受けたら `/pr-verify` を始める
+- **検証セッションを開くボタン**：上の時点で `verify-<N>` の行が 1 つも無ければ、PR が `N` に紐付くことを確かめ、VS Code 拡張の
+  ツール `suggestSession` で、prompt が `/verify <N>` と `ready-for-verify PR #<M> head=<sha>` の 2 行のセッションを勧める
+  （`<sha>` は push 済みの worktree の HEAD の 40 桁で、PR の今の head と同じ）。kompiro がボタンを押すと `verify-<N>` が
+  開き、2 行目を、届いた `ready-for-verify` と同じに扱う（送り手がいないので、`from` の代わりに PR が `N` に紐付くことを
+  確かめ、紐付かないか head が違えば、`declined` を返さずに kompiro に知らせて止まる）。ボタンが押されたかは分からないので、
+  押さないときは新しいセッションで `/pr-verify <M>` を打てばよいことも kompiro に伝える。1 回の受け渡しでは、送るのと
+  ボタンのどちらかを 1 回だけ行う。ツールが無いか、呼び出しが失敗したか、worktree の HEAD と PR の head が違えば、
+  ここまでの手順で kompiro に PR を渡す
 - **差し戻し**：`/pr-verify` が依頼文を kompiro に渡して終わるところで、PR がマージされておらず、PR が `N`（自分の名前の
   `N`）に紐付き、`impl-<N>` がいれば、依頼を PR に 1 行目が
   `Hand-back by /pr-verify head=<sha>:` のコメントで残し、その URL を `hand-back` で送る。コメントは kompiro のアカウントで
```

### 記録済みの決定との関係

ADR-3969 の次の 4 つを、`/verify` についてだけ変える。`/impl` と `/local-review` は変えない。

| ADR-3969 の決定 | 変えたあと |
| --- | --- |
| 起動スキルは kompiro だけが起動できる | kompiro が打つか、`impl-<N>` の出したボタンを kompiro が押したときに始まる |
| hook は prompt の全体が起動スキルのときだけ名前を返す | `ready-for-verify` の行が続く 2 行の prompt にも返す |
| 宛先の行が無ければ、セッションを分けないときの手順で進める | `verify-<N>` の行が無ければボタンを出す。出せなければ今と同じ |
| 受け手は `from` を確かめ、依頼の head が違えば `declined` を返す | ボタンから開いたときは送り手がいないので、`from` の代わりに PR の紐付きを確かめ、head が違えば kompiro に知らせる |

ADR-3920 の却下案「実装セッションが URI で VS Code にパネルを開かせる」は採らないままにする。理由だった「届け方が
ドキュメントに無い」は、ツールとして渡されている `suggestSession` には当たらない。実装のあと、この Design Doc を ADR に昇格させるときに、ADR-3969 との関係もそこに書く。

### 実装の指針

- 変えるファイルは「関連」のコードの 5 つと、`scripts/session/name-from-prompt.test.ts`、TPL-3920、新しい受け入れテスト、
  `docs/acceptance/3920-session-handoff.md`（AT-1 の「prompt の全体が起動スキルのときだけ名前を返す」が 2 行の prompt で
  成り立たなくなる）
- `suggestSession` は VS Code 拡張のツール名（`mcp__claude-vscode__suggestSession`）で呼ぶ。deferred なら `ToolSearch` で
  読み込む
- **3a は、Claude が届いた文を見て `verify` を呼ぶことに頼る。まだ試していない。** hook と `/verify` のフラグだけを変えた
  時点で、worktree をプロジェクトとして開いたウィンドウのセッションから、使い捨ての番号の 2 行の prompt で `suggestSession` を
  直接呼び、kompiro にボタンを押してもらう。新しいセッションが worktree で開き、ほかのことより先に `verify` スキルが
  動けば続ける。動かなければ実装を止め、1b か 3b をこの Design Doc で選び直す
- #3987（converge が送る `<sha>` の定義）は、converge と `/impl` の同じ段落に触れる。先にマージされたほうに合わせる。
  この設計の実装が先なら、40 桁の `<sha>` の定義もここで書く
- 実装 PR は `Closes #3923` にする。#3923 の残りは #4049 に分けた

### 受け入れテスト

自動（`scripts/session/name-from-prompt.test.ts`）:

- 2 行の prompt に `verify-<N>` と `additionalContext` を返す。1 行の `/verify <N>` には名前だけを返す
- 2 行目の形が違う（`head=` が 40 桁でないものを含む）、3 行目がある、`/impl`・`/local-review` に 2 行目がある、の
  どれにも名前を返さない

手動（kompiro の操作が要るもの）は、項目に断りが無ければ `verify-<N>` のいない状態で、実装 PR の worktree をプロジェクトとして開いたウィンドウで
行う（ルートで開くと `main` の古い hook とスキルが動く）。ボタンから開いたセッションが worktree で動かないと「実装の指針」の
確かめで分かったら、マージの前に確かめる方法をこの Design Doc で選び直す。

- `impl-<N>` が PR を渡すとボタンが出て、押すと `verify-<N>` が開き、`/pr-verify` より先に `verify` スキルが動いて、
  名前・紐付き・head を確かめてから `/pr-verify <M>` を始める
- ボタンを出したあとに PR の head を進めてから押すと、`/pr-verify` を始めずに kompiro に知らせる。`N` に紐付かない PR の
  番号を入れた prompt でも同じ
- `verify-<N>` がすでに開いていれば、ボタンは出ず、メッセージが届く
- 同じ名前のセッションがあるままボタンを押すと、古いほうを閉じたあと、`/verify <N>` を打ち直さずに検証が始まる
- High の PR で converge がボタンを出したあと、`/impl` が 2 つ目のボタンを出さない
- 端末のセッションで動く `impl-<N>` は、ボタンを出さずに kompiro に PR を渡す
- ふつうのセッションで「PR #<M> を検証して」と頼むと、`verify` ではなく `pr-verify` が動く

## 未解決の問い / 決めないこと

kompiro に聞く問いは残っていない。3a でスキルが動くかと、ボタンが worktree で開くかは、実装の最初の確かめで分かる（「実装の指針」）。
次の 3 点は、kompiro が 2026-12-13 に決めた。

- 渡す PR は、ボタンの prompt の 2 行目で伝える（2a）。起動時に PR の状態を読む案（2b）は、実装が終わる前に検証が始まることが
  あるので採らない
- `/verify` から `disable-model-invocation` を外す（3a）。ADR-3969 の「起動スキルは kompiro だけが起動できる」を `/verify` に
  ついてだけ変える
- #3923 はこの設計の実装 PR で閉じ、残りは #4049 に分ける

Design PR のマージで実装を始める方法、管理役のセッションを置くか、`review-<N>` を開くかは、ここでは決めない（#4049）。
