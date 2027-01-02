---
id: ADR-3923
title: 実装セッションは、検証セッションがいなければ開くボタンを出し、受け渡しの行を prompt で渡す
status: accepted
date: 2026-12-20
topic: build
depends_on:
  - ADR-3969
related_to:
  - ADR-3920
scope:
  concerns: [ci]
assumptions:
  - "grep: scripts/session/name-from-prompt.sh :: ready-for-verify PR #\\[0-9\\]\\+ head=\\[0-9a-f\\]\\{40\\}"
  - "grep: scripts/session/name-from-prompt.sh :: additionalContext"
  - "grep: .claude/skills/impl/SKILL.md :: ### ボタンを出す"
  - "grep: .claude/skills/impl/SKILL.md :: converge の外では、送らず、ボタンも出さない"
  - "grep: .claude/skills/verify/SKILL.md :: ## 3. ボタンから開いたとき"
  - "grep: docs/process/review.md :: 検証セッションを開くボタン"
  - "file: docs/acceptance/3923-open-verify-session.md"
---

# ADR-3923: 実装セッションは、検証セッションがいなければ開くボタンを出し、受け渡しの行を prompt で渡す

- **日付**: 2026-12-20
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3923](https://github.com/kompiro/karasu/issues/3923)、[#3987](https://github.com/kompiro/karasu/issues/3987)（converge が送る `<sha>` の定義）
  - Design PR [#4033](https://github.com/kompiro/karasu/pull/4033)、実装 PR [#4078](https://github.com/kompiro/karasu/pull/4078)
  - 前提の ADR: [ADR-3969](3969-session-handoff-issue-or-pr.md)（セッション同士の受け渡しの規則の全体）
  - 関連 ADR: [ADR-3920](3920-session-handoff.md)（ほかのセッションを開く案の却下）
  - 関連 TPL: [TPL-3920](../test-perspectives/TPL-3920-session-message-is-a-wake-up-not-a-record.md)
  - 受け入れテスト: [AT-3923](../acceptance/3923-open-verify-session.md)
  - 残り: [#4049](https://github.com/kompiro/karasu/issues/4049)（Design PR のマージで実装を始める、`review-<N>` を開く、管理役のセッション）

## 背景

ADR-3969 では、`impl-<N>` は自分の作業が終わると `verify-<N>` に `ready-for-verify` を送り、`verify-<N>` が `/pr-verify` を
始める。これが働くのは、kompiro が先に新しいセッションで `/verify <N>` を打っていたときだけである。開いていなければ
`impl-<N>` は kompiro に PR を渡して終わり、kompiro が検証のセッションを開くところから始めていた。

kompiro は 2026-11-28 に、`verify-<N>` を開くところを最初に自動化すると決めた（#3923）。検証のセッションは kompiro に問いを
出し、マージの OK を受けるので、kompiro に見えるパネルで動く必要がある。この ADR が決めるのは、実装が終わった時点で
`verify-<N>` を開く方法だけである。

2026-12-12 に、VS Code 拡張（2.1.345）がセッションに渡す `suggestSession` ツールを試した（[#3923 のコメント](https://github.com/kompiro/karasu/issues/3923#issuecomment-7653054155)）。
題名と prompt を渡すとチャットにボタンが出て、kompiro が押すとその prompt で新しいセッションが始まる。hook は働いて
名前は `verify-3923` になったが、prompt はただの文として届き（`queueSkipSlashCommands: true`）、`/verify` は展開されなかった。
`/verify` は `disable-model-invocation: true` だったので Claude も呼べず、先に `/pr-verify 3923` を始めてエラーで終わった。
名前だけが付いてスキルが動かないのは、TPL-3920 の「名前を付ける仕組みが、その役割をしていないセッションに役割の名前を
付ける」に当たる。呼んだ側には、ボタンを出したことだけが分かり、押されたかは知らされない。

## 決定

**`impl-<N>` は、PR を渡す時点で `verify-<N>` がいなければ `suggestSession` でボタンを出し、その prompt の 2 行目に
`ready-for-verify` の行を入れる。`/verify` は Claude が呼べるスキルにし、hook はその 2 行の prompt に名前と「まず `verify` を
呼ぶ」の文脈を返す。** 決めたことは次のとおり。

1. **開き方**: `verify-<N>` の行が 0 のとき、題名 `verify-<N>`、prompt を次の 2 行にして `suggestSession` を 1 回呼ぶ。
   kompiro には PR へのリンクと、押さないなら新しいセッションで `/pr-verify <M>` を打てばよいことを伝える

   ```
   /verify <N>
   ready-for-verify PR #<M> head=<sha>
   ```

   ツールが無い（端末のセッションなど）か、呼び出しが失敗したら、今までどおり kompiro に PR を渡す。行が 2 つ以上なら、
   送らずボタンも出さずに kompiro に渡す（出すと同じ名前のセッションが増える）
2. **head の確かめ**: 送る前もボタンを出す前も、worktree の HEAD と PR の今の head（`headRefOid`）が同じことを確かめ、
   `<sha>` はその 40 桁で書く。違えば送らず、ボタンも出さずに、両方の SHA を添えて kompiro に PR を渡す
3. **1 回の受け渡しで 1 回**: 送るかボタンを出すかのどちらかを 1 回だけ行う。受け渡しは PR ごとに数え、差し戻しを直し
   終えて渡すのが次の受け渡しになる（HEAD が変わっていなくてもよい）
4. **High の PR を渡すのは `/coderabbit-converge` だけ**: converge が「人間に渡せる」で終わるときに `/impl` の 4 節の手順で
   渡し、最後のメッセージに「送った」「ボタンを出した」「kompiro に渡した」のどれかを書く。converge の外の `/impl` は、
   High の PR を送らず、ボタンも出さない。kompiro が converge を待たずに渡すと決めたときだけ、`/impl` が自分で渡す
5. **開いたセッション**: `verify-<N>` は自分の名前を確かめたあと、prompt の 2 行目を、`from` の確かめの代わりに PR M が
   `N` に紐付くことを確かめて、届いた `ready-for-verify` と同じに扱う。紐付かないか head が違えば始めず、`declined` は
   返さずに（送り手がいない）kompiro に知らせる。名前が自動のままか、同じ名前のセッションがほかにあって止まったときは
   2 行目を失わず、kompiro が直したあと `/verify <N>` を打ち直さずに続ける。別の役割の名前のセッションに届いたときは
   役割を始めず、2 行をそのまま新しいセッションの最初の prompt として送るよう kompiro に伝える。2 行目の無い `/verify <N>`
   （手で打ったとき）は、今と同じく `ready-for-verify` を待つ
6. **hook**: `scripts/session/name-from-prompt.sh` は、prompt が `/verify <N>` と `ready-for-verify PR #<数字> head=<40 桁の sha>` の
   2 行だけのときも `verify-<N>` を返し、`additionalContext` で、ほかのことより先に、`verify` スキルがまだ読み込まれて
   いなければ、`/verify ` を除いた 2 行を引数にして呼ぶよう伝える。2 行目を許すのは `verify` だけで、形が違えば今と同じく何も返さない
7. **`/verify` のフラグ**: `disable-model-invocation` を外す。`description` には「prompt が `/verify <番号>` で始まるときだけ使い、
   PR の検証を頼まれたら `pr-verify` を使う」と書く

ADR-3969 の決定のうち、次の 4 つを `/verify` についてだけ変える。`/impl` と `/local-review` は変えない。

| ADR-3969 の決定 | この ADR のあと |
| --- | --- |
| 起動スキルは kompiro だけが起動できる | `/verify` は、kompiro が打つか、`impl-<N>` の出したボタンを kompiro が押したときに始まる |
| hook は prompt の全体が起動スキルのときだけ名前を返す | `ready-for-verify` の行が続く 2 行の prompt にも返す |
| 宛先の行が無ければ、セッションを分けないときの手順で進める | `verify-<N>` の行が無ければボタンを出す。出せなければ今と同じ |
| 受け手は `from` を確かめ、依頼の head が違えば `declined` を返す | ボタンから開いたときは送り手がいないので、`from` の代わりに PR の紐付きを確かめ、head が違えば kompiro に知らせる |

## 理由

- **kompiro の操作がボタン 1 回で済み、検証を始める条件は `ready-for-verify` と同じままである。** 2 行目はメッセージと
  同じ文なので、`/verify` は届いたメッセージと同じ確かめ方で扱える。PR を探す規則も、実装が終わったかを推測する規則も要らない
- **起こす合図が、後から開くセッションにも届く。** ボタンを押す時点で `impl-<N>` のターンは終わっており、押されたことも
  知らされない。後から `ready-for-verify` を送ることはできないので、合図を prompt に持たせる
- **ただの文として届いても、スキルが動く。** 2026-12-13 に実装ブランチの最初のコミットで確かめた（[#3923 のコメント](https://github.com/kompiro/karasu/issues/3923#issuecomment-7673662756)）。
  worktree をプロジェクトとして開いたウィンドウでボタンを押すと、新しいセッションは worktree で開き、名前は `verify-99923`、
  prompt から約 2 秒後の最初の動きが 2 行を引数にした `Skill(verify)` で、`/pr-verify` は始まらなかった
- **名前の確かめが、Claude が `verify` を呼べるようになった分の安全を受け持つ。** ほかのセッションが誤って呼んでも、
  `verify-<N>` でなければ依頼を受けない
- **ボタンが使えないときは今と同じに戻る。** 端末のセッションでは `suggestSession` が無いので、kompiro に PR を渡す
- 手動確認 M1〜M8 は実装 PR の worktree で行い、すべて合格した（[M1〜M5・M7・M8](https://github.com/kompiro/karasu/pull/4078#issuecomment-7674711550)、
  [M6](https://github.com/kompiro/karasu/pull/4078#issuecomment-7701967115)）。PR の番号でも、`Refs #<N>` を持つ PR を Issue の番号で
  渡しても検証が始まり、ボタンのあとに head を進めると止まって両方の SHA を示し、同じ名前のセッションが残っているときは
  古いほうを閉じたあと打ち直さずに続いた

## Design Doc からの変更

実装 PR #4078 で次のとおり Design Doc と変わった。1 と 2 は kompiro が 2026-12-13 に実装のままでよいと決めた
（[PR #4078 のコメント](https://github.com/kompiro/karasu/pull/4078#issuecomment-7673992746)）。

1. **head の確かめを、送るときにも行う。** Design Doc はボタンを出す前にだけ HEAD と PR の head を比べていた。実装は
   `verify-<N>` がいて送るときも同じに比べるので、push が PR に届いていない受け渡しは、送る前に kompiro に渡る
2. **High の PR を渡すのは converge だけにした。** Design Doc は、`/impl` の 4 節が converge の最後のメッセージを読み、
   「送った」「ボタンを出した」「kompiro に渡した」のどれかがあれば渡さない、としていた。実装は、High では converge が
   いつも渡し、converge の外の `/impl` は、kompiro が converge を待たずに渡すと決めたときのほかは渡さない。前のメッセージを読んで決める形には、実装 PR のローカルレビューで穴が
   続けて見つかった（差し戻しのあとに 2 回目の受け渡しをする、converge が渡さずに止まったのに `/impl` も渡さない、
   converge の途中に届いた依頼で 2 回渡す）。渡す役を 1 つにして、これらをまとめて無くした。差し戻しを直し終えたときも、
   converge を回し直して、その終わりに渡す
3. **別の役割の名前のセッションに 2 行の prompt が届いたときの扱いを足した。** Design Doc は、名前の確かめで止まっても
   2 行目を失わない場合として、名前が自動のままのときと同じ名前のセッションがあるときだけを挙げていた。実装 PR への
   CodeRabbit のレビュー（f22f17be3 への指摘）で、このとき `/pr-verify <M>` を勧めると紐付きと head の確かめが抜けると指摘され、2 行を
   そのまま新しいセッションの最初の prompt として送るよう伝える形にした。kompiro が 2 行を手で打つとスラッシュコマンドが
   展開されて `verify` がすでに読み込まれるので、同じ修正（ab290928a）で hook の文脈も「まだ読み込まれていなければ呼ぶ」に変えた
4. **hook が渡す引数は、`/verify ` を除いた 2 行である。** Design Doc は「この 2 行を引数にして」と書いていた。手で打った
   `/verify <N>` の引数も `<N>` から始まるので、同じ 2 行として扱う（P1f、kompiro が 2026-12-14 に了承）

## 確かめて分かったこと

- 手動確認 M2 の実行中に、`impl-4085` がボタンを出した直後に `verify` スキルを自分で 1 回呼んだ。自分の名前が `impl-4085` で
  あるのを見て役割を取らずに進み、何も始めず、何も送らなかった。5 回の受け渡しのうち 1 回で、Claude が `verify` を呼べる
  ようにしたことで起きうるようになった。止めたのは `verify` の名前の確かめで、kompiro は 2026-12-14 に変更なしでマージすると
  決めた（[PR #4078 のコメント](https://github.com/kompiro/karasu/pull/4078#issuecomment-7701967115)）
- 新しいセッションは、ボタンを出したセッションのウィンドウで開いたチェックアウトのスキルと hook を読む。ルートで動く
  セッションのボタンはルートで開き、worktree をプロジェクトとして開いたウィンドウのボタンは worktree で開いた。ルートの
  `main` が古ければ古い規則で動くのは、起動スキルを手で打つときと同じで、この ADR では扱わない

## 却下した案

- **`/open` の URI でパネルを開く:** パネルの入力欄に `/verify <N>` が入り、kompiro が送信を押す。手で送るのでスキルが展開
  され、スキルを変えずに済む。届け方（`$VSCODE_IPC_HOOK_CLI` の IPC ソケット）がドキュメントに無く、ウィンドウごとの
  ソケットを選ぶ必要がある。ADR-3920 の却下の理由「届け方がドキュメントに無い」はそのまま当たり、ツールとして渡されて
  いる `suggestSession` には当たらない
- **`claude --bg -n verify-<N>` で起動する:** kompiro の操作は要らないが、動いているあいだはパネルで開けない。kompiro に問いを
  出すセッションには向かない（ADR-3920 で却下済み）
- **管理役のセッションが `/pr-verify` も行う:** `verify-<N>` を開く必要が無くなるが、セッションを開くのが kompiro から管理役に
  変わり、実装は `claude --bg` で動くのでパネルで見られない。複数の Issue を受け持つ管理役の文脈がどう膨らむかも分かって
  いない。ボタン 1 つで済む今回は採らず、#4049 で扱う
- **`/verify <N>` が起動時に PR の状態を読む:** hook を変えずに済み、手で打ったときも始められる。ただし、`gate.sh` が
  `proceed` でも実装が終わったとは限らない。Medium の手動検証（`docs/process.md` 手順 14）のように、PR に現れない作業が
  残っていることがあり、実装が終わる前に検証が始まりうる（kompiro が 2026-12-13 に却下）
- **開いた `verify-<N>` が `impl-<N>` に知らせ、`impl-<N>` が送り直す:** メッセージの種類が増え、`impl-<N>` を閉じていると届かない
- **`/verify` のフラグを残し、prompt に「`.claude/skills/verify/SKILL.md` を読んで従う」と書く:** 取り違えは起きないが、
  「kompiro だけが起動できる」という設定を残したまま、別の道で同じことをさせることになる。設定から実際の動きが分からない
