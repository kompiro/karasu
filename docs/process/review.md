# karasu — PR のレビュー

> PR ワークフロー（`docs/process.md`）の手順 8 に入る前に読む。手順 8〜11 のレビューの順序、段階の判定、指摘の扱い、ローカルレビューの記録を持つ。
>
> `docs/process.md` と同じ規律で書く。「今どうするか」だけを書き、経緯は ADR / Issue に置く
> （[ADR-2351](../adr/2351-process-md-holds-instructions.md)）。

**CodeRabbit の初回レビューは、手順 8 のレビューの修正を反映したコードに当てる。** CodeRabbit が
自分でレビューするのは、High と Design の PR が draft を外れたときの 1 回だけで、それ以降は頼んだときだけ
レビューする。どちらも review 枠を 1 回使い（rate limit で弾かれた試行は使わない）、枠の補充レートは直近 7 日の
利用量が増えるほど下がる。PR を ready で開いてから手順 8 のレビューを当てると、直す前の
コードと直した後のコードで 2 回使う。レビューは PR を作る前に base ブランチとの差分へ当てるので、
修正は PR の最初の push に含まれる。順序の決定と計測値は
[ADR-2898](../adr/2898-draft-first-code-review.md)、レビュー対象を base との差分にした決定は
[ADR-3052](../adr/3052-review-branch-diff-before-draft-pr.md)。

**CodeRabbit CLI は ready の前に 1 回だけ回す。** CLI の枠は PR の review 枠とは別に
数えられる（`coderabbit usage` で残りを見る）ので、ready の前に CLI の指摘を直しておけば、
同じ種類の指摘で PR のラウンドを使わずに済む。指摘が 0 件になるまで回し直すことはしない。
1 回に数分かかり、同じ差分でも実行ごとに違う指摘が出るので、回し続けると PR のラウンドと
同じ待ちが ready の前に移るだけになる。High と Design では CLI の後にも PR の初回レビューは走り、
Medium と Low では CLI が CodeRabbit の唯一の目になる。
`/coderabbit-converge` のラウンドでは、push の前にそのラウンドの修正分だけへ 1 回当てる
（ADR-3340）。CLI が使えない環境（未インストール・
未認証・枠切れ）では `docs/process.md` の手順 9 を飛ばし、手順 11 の ready を `KARASU_LOCAL_REVIEW_SKIPPED=<理由> gh pr ready <n>`
で実行する（理由を付けない ready は拒否される）。Low の PR は CLI を飛ばせない（下の「リスク段階」）ので、
draft を経ずに作る Low の ADR の PR でも CLI が使えなければ、`risk: medium` に上げて draft で作る。決定は
[ADR-3326](../adr/3326-coderabbit-cli-once-before-ready.md) と ADR-3342。

**手順 8〜10 のコマンドが比べる相手に書いた `origin/main` は、PR の base を指す。** base が `main` でなければ、先に
`git fetch origin <base>` を打ち、ここと [decisions.md](decisions.md) のどのコマンドでも `origin/<base>` に替える。`--base` を取る `tier.ts` の
コマンドと記録の `render` は、書かなければ `origin/main` と比べるので `--base origin/<base>` を付ける。`/branch-review` にはブランチ名の後に
`base=origin/<base>` を付け、`review-<N>` への依頼には base も書く。合意済みの Design Doc の版を読む `origin/main` だけは替えない。

### リスク段階

**到達状態**: どの PR にも段階のラベル（`risk: low` / `risk: design` / `risk: medium` / `risk: high`）が付き、
check「Review tier」が通っている（ruleset の required check ではない。#3364）。この check は、ラベルが変更から判定した段階より低い PR、
High 以外でローカルレビューの記録が無いか HEAD を覆っていない PR を落とす。ラベルの無い PR は
High として扱う。

```
node scripts/review/tier.ts classify          # PR を作る前、ブランチの差分で判定する
node scripts/review/tier.ts check --pr <n>    # CI と同じ判定
```

段階は変更から決め、作成者の判断や差分の行数では決めない。PR の段階は変更したファイルの段階の最大値で、
どの規則にも当たらないパスは Medium になる。作成者が信頼リスト（`kompiro`）にいなければ High になる。
規則の正本は分類器で、ここには要約だけを置く。

| 段階 | 変更したもの | PR での CodeRabbit | 通す条件 |
| --- | --- | --- | --- |
| Low | `docs/test-perspectives/**` の Markdown・新しいテストファイル（既存のテストファイルの変更は Medium）、新しい ADR、ADR の昇格（Design Doc の削除、リンクの張り替え、ADR へのリンクの追加）、既存 ADR の frontmatter、ADR の生成物と TPL の索引だけを変える再生成 PR | 回さない | 記録と CI が通れば Low PR merger がマージする（再生成 PR は記録なしで、スクリプトが REST でマージする） |
| Design | `docs/design/**` | ready の直後に 1 回だけ。ゲートにしない | 記録と人間のレビュー |
| Medium | ほかのすべて（`packages/*`・`docs/acceptance/**`・`docs/guide/**`・`examples/**`・既存 ADR の本文など） | 回さない | 記録と、人間の判断。描画やレイアウトが変わる PR（`rendering-change` ラベル、下）は人間が preview で動作を確かめる |
| High | workflow・release・依存の変更・`docs/spec/**`・`docs/concepts*.md`・`docs/process.md`・`docs/process/**`・`.claude/rules/**`・`.coderabbit.yaml`・レビューの仕組み（`scripts/review/**`・`scripts/coderabbit/**`・`scripts/render-equivalence/**`・`.claude/skills/**` など）・セキュリティの境界（下）・言語の挙動（下） | Critical / Major の未対応が無くなるまで回す（再レビューは 3 回まで） | 人間が High のファイルと `## For Reviewers` 節を読む。合意済みの Design Doc が裏付ける PR は、節と、summary が並べるファイル（セキュリティの境界と、決定・言語の挙動のパスの外の High のファイル）を読む（下の「High の PR で人間が読むもの」）。決定のパスのファイルは、差分が裏付けの Design Doc に載せた文面とちょうど一致すれば Medium に数える（下の「Design Doc に載せた仕様の文面」） |

- **セキュリティの境界**：信頼できない入力（他人の `.krs`、URL、webview のメッセージ、ディスクのパス）を受ける
  コード。`packages/nest/**`、`karasu serve` と `render` のエンドポイント・ファイルアクセス、`packages/core/src/fs/**`、
  VS Code の webview とのやりとり、SVG のエスケープ、app のサニタイズ箇所。足した行か消した行に
  `dangerouslySetInnerHTML`・`innerHTML`・`DOMPurify`・`openExternal`・`eval(`・`new Function` を含むコードも
  ここに入る
- **言語の挙動**：`packages/core/src/` の lexer・parser・resolver・spec・style・formatter・annotations、
  `language-version.ts`、既定のスタイル、LSP の診断。`refactor` の PR もいまは High になる（等価の検査が required に
  なったら Medium に下げる。#3540）
- テストファイルはこの 2 つの規則から外れ、新しいファイルは Low、既存のファイルの変更は Medium のまま。ただし
  セキュリティの境界のテストから行を消す変更は High になる
- **外のドメインへのリンク**：Low になる Markdown（テストファイルを除く）が URL を足し、その URL が karasu の
  ドメインを指していなければ、そのファイルは Medium になる。karasu のドメインは `github.com/kompiro/` 以下、
  `karasu.kompiro.dev`・`karasu-nest.kompiro.dev`・`kompiro.github.io`・`karasu.pages.dev`・`taka.kompiro.dev`、登録できない名前
  （`localhost`・`127.0.0.1`・`example.com` など）で、パス・query・fragment に条件がある。読めない URL も外として数える。
  HTML の URL 属性（`href=`・`src=` など）を足すか書き換えると、行き先によらず外として数える。
  一覧の正本は分類器で、分類器は High のパスにあるので、Low の PR からは広げられない

- **`rendering-change` ラベル**：check「Render equivalence」が merge base と HEAD で描画・診断・整形の出力に差を
  見つけたか、比較を終えられなかった PR に、workflow が付ける。次の比較で差が無ければ外す。マージは止めない。比較が
  走るのは `render-equivalence.yml` の `paths`（`packages/**`、`package.json`、`pnpm-lock.yaml`、比較のスクリプトなど）に
  触れる PR だけなので、examples や AT だけを変える PR には付かない（`pnpm pr:shots` で before/after を見せる）。
  パスの判定は push ごとではなく PR 全体の差分で行うので、PR がそのパスを変えているあいだは、どの push でも比較が走って
  ラベルを判定し直す。そのパスの変更をすべて戻した PR では比較が走らず、最後の判定のラベルが残る。判定の表は
  `scripts/render-equivalence/label.ts`
- **差分がセキュリティの境界か `.github/workflows/**` に触れる PR は、段階とは別に `/security-review` を当てる**
  （分類器の `securityReview` が true になる）
- **レビューの subagent のモデル**：モデルを指定しない subagent（組み込みの Explore・Plan と Agent ツールの fork を除く）は、project の
  既定（`.claude/settings.json` の `CLAUDE_CODE_SUBAGENT_MODEL`、sonnet）で動く。`/code-review` も同じである。例外は次の 2 つで、
  どちらの指定も既定に勝つ（Claude Code 2.1.332 で確認。2.1.251 より前では、起動時の指定より既定が優先される）
  - `/security-review` は opus で動かす。`/security-review` を当てる subagent を、Agent ツールに `model: "opus"` を渡して起動し、その prompt に
    「スキルが求める subagent も、すべて `model: "opus"` を渡して起動する」と書く。`/security-review` は指摘を探す・ふるい分ける
    subagent を自分で起動し、そこにモデルを指定しないので、書かないとその部分は sonnet で動く
  - `/branch-review` は、スキルの `model: inherit` で、呼んだセッションのモデルで動く（ADR-3684 の試行は Opus でしか測っていない）
- **段階のラベルは draft のうちに付ける。** CodeRabbit は `risk: high` / `risk: design` の付いた PR だけを、draft を
  外れたときにレビューする。ラベルを上げるのはよい（人間が CodeRabbit に見せたいと判断した PR など）。ready の後に
  `risk: high` へ上げた PR でレビューが始まらなければ、`@coderabbitai full review` を投げる。Low の ADR の PR だけは
  draft を経ずに作るので、`gh pr create --label` で付ける（`.claude/rules/adr.md`「ADR PR のマージ（Low PR merger）」）
- **Low の PR を Low PR merger がマージするのは「PR のマージはユーザー確認を経る」という既定運用への例外である。**
  `.github/workflows/low-pr-merger.yml` が `main` に固定したコードで `risk: low` の PR を読み、段階と記録を `main` の
  分類器で判定し直し、ruleset の required check が通った head の SHA を固定して GitHub App の名義でマージする。
  `risk: low` を付けて PR を作ることがマージの依頼になり、Claude は `gh pr merge` を打たない（`--auto` も使わない）。
  マージを待つ手順と、PR を作った後に差分を足すときの扱いは `.claude/rules/adr.md`「ADR PR のマージ（Low PR merger）」。
  Low 以外の PR は人間がマージする。native の auto-merge は ruleset の required check しか待たず、Review tier が落ちても
  マージを止めなかった（#3386）ので、repo の設定で閉じた（`allow_auto_merge` が false。#3681）
- `skip-coderabbit` ラベルと本文の ignore コマンドは使わない。Medium 以下には CodeRabbit が走らないので、外す必要がない
- 仕組みと却下した案は [ADR-3286](../adr/3286-risk-based-review-tiers.md)

#### 段階の理由

**到達状態**: Low より上の PR では、`## Risk` に、段階を決めた理由が分類器の出したとおりの文で並んでいる。ラベルだけで
段階を上げた PR では、上げた理由が先に 1 行あり、その下に分類器の行が並ぶ（変更が Low なら分類器の行は無い）。

- 写すのは `node scripts/review/tier.ts classify` の JSON の `tierReasons`。段階を決めたファイルを 10 件まで並べ、残りは件数の
  1 行にまとめたものである（作成者が信頼リストにいないなど、ファイルによらない理由は先頭に来る）。合意済みの Design Doc が裏付ける PR では、check と同じ結果になるように `--closes <N>`（`Refs` の行で裏付ける PR では `--refs <N>=<Design Doc のパス>`）を付ける
- 1 行ずつコードの箇条書きにし、言い換えない。補足は一覧の後に書く。コミットを足して `tierReasons` が変わったら写し直す
- 同じ行を、check「Review tier」が PR の Checks タブに注釈（`Review tier is <段階>`）で出す。ラベルだけで段階が上がった
  PR では、注釈がそのことも書く

#### High の PR で人間が読むもの

**到達状態**: High の PR では、Review tier の job summary に変更したファイルを段階ごとに並べた表があり、PR 本文の
`## For Reviewers` 節に、kompiro の判断が要る論点のうち答えの無いものが 3 件まで載っている。論点が無ければ節に
「None」と書く。kompiro が読むものは次のどちらかで、summary が表の上にどちらかを出す。

| PR | kompiro が読むもの |
| --- | --- |
| 合意済みの Design Doc が裏付け、Design Doc との照合が HEAD を覆っている（下の「Design Doc との照合」） | `## For Reviewers` 節と、summary が「Files still read」に並べるファイル。ほかの差分は、節が指す箇所を確かめるときに開く |
| それ以外 | 表の High のファイルと `## For Reviewers` 節 |

- **合意済みの Design Doc** は Review tier が git の履歴だけで決める。PR の base が `main` で、PR が閉じる Issue
  （`Closes #N` など。無ければ、下の `Refs` の行の Issue）へのリンクを「引き金 Issue」の行に持つ Design Doc が merge-base にちょうど 1 本あり、PR がそれを
  変えておらず、`main` の先頭でも同じ blob で、作成から `main` の先頭までにそれを変えたコミットがすべて Design の段階
  （`docs/design/**` と Low のファイルだけ）で、名前を変えた履歴が無いこと。どれかが欠ければ裏付けは無く、summary が
  理由を出す。Design Doc を変えた High や Medium の PR では、kompiro はその Design Doc を読んでいないので、それ以降
  その Design Doc は裏付けにならない
- **`Refs #N` の PR を裏付けるには、行頭を `Refs #N` にし、同じ行に Design Doc のパスを書く**（例:
  ``Refs #4048 (slice B of `docs/design/same-id-arrival.md`)``）。試験導入やスライスなど、Issue の Plan の途中の段を終える
  PR が使う。`Closes` の Issue を挙げた Design Doc があれば、そちらだけを使う。`Related:` の行、文の途中の `Refs #N`、
  引用・表・コード・アラート・取り消し線の中の行は数えない。行頭とは、段落・箇条書きの項目・改行の先頭をいい、
  チェックリストの項目の中と `<details>` の中は入らない。`Refs #N` は太字や斜体でもよい。1 行で読む Issue は先頭の 1 つだけである。
  パスの無い `Refs #N` は文脈だけの言及として扱い、その Issue を挙げた Design Doc があれば、summary が足す行を知らせる
- **読まなくてよくなるのは、決定のパス（`docs/spec/**`・`docs/concepts*.md`・`docs/process.md`・`docs/process/**`・
  `.claude/rules/**`）と言語の挙動のコードだけである。** どちらも中身を Design Doc で合意し、ずれは照合が拾う。
  セキュリティの境界（テストファイルも含む）と、それ以外の High（レビューやリリースの仕組み、依存の変更など）は、
  文面が合意どおりでも挙動を確かめる必要があるので読む
- **kompiro に渡す直前に、Review tier を走り直させる。** ruleset は base に追いついていることを求めないので、検査の後に
  main で Design Doc が変わると、公開された summary が古いまま絞った範囲を示す。走り直した run は `main` の先頭の blob と
  比べ直し、違えば「merge main」を理由に裏付けを外すので、そのときは main を取り込む。渡した後の変化は拾わない。その改訂は
  kompiro がマージした Design の PR である

- 表は Review tier が HEAD から毎回作り直す。PR 本文にファイルの一覧を書かない（コミットを足すと古くなる。TPL-1032）。
  `## Risk` に写す段階の理由（上の「段階の理由」）だけは例外で、読むファイルは summary の表で決める
- job summary に表が無い PR（この表を書く前の Review tier の結果が残っている PR など）は、差分の全部を読むか、
  Review tier を走り直させて表を出してから読む
- 次の PR は差分の全部を読む（summary がそう出す）。作成者が信頼リストにいない PR、High のファイルが無く
  ラベルで（ラベルが無いことも含む）High になった PR、パスを読めない差分の節がある PR、High のファイルが表の行数
  （200）に収まらない PR
- `rendering-change` ラベルの付いた PR は、High でも人間が preview で動作を確かめる（上の表の Medium の行）
- 節に載せるのは、[decisions.md](decisions.md) が kompiro に聞くと決めた問い（P3、記録済みの決定に関わる問い、段階が
  「聞く」の原則の問い）だけである。指摘がどの経路で届いたかによらず同じ判定を使う。High より軽い PR でも、聞く問いが
  あれば同じ形の節を置く（無ければ `N/A`）。項目ごとに、
  論点・該当する記録・取りうる選択肢・議論している thread かコメントへのリンクを書く
- **一度に載せるのは 3 件まで。** 4 件以上あるときは、kompiro が載せた 3 件すべてに答えた後で、残りを見直して
  次の 3 件として載せる。答えによって残りの論点が消えたり変わったりするので、先に全部を並べない。まだ載せない論点は、セッションが
  終わっても残るように、節の中の HTML コメントに置く
- 答えが付いた項目は、答えを反映してから節から外す。どう反映したかは、その項目の thread かコメントに返す

#### Design Doc との照合

**到達状態**: PR が閉じる Issue か、Design Doc のパスを書いた `Refs #N` の行の Issue を「引き金 Issue」の行に挙げた
Design Doc があれば、PR を作る前に、実装の文脈を
持たない subagent がその Design Doc とブランチの差分を照合し、ずれがローカルレビューの記録にレビュアー `design` の
行として残っている。ずれが無ければ、`design` の行を 1 つ、対応 `no deviation` で残す。

- subagent に渡すのは Design Doc と `git diff origin/main...HEAD` だけにする。実装の文脈や、作成者が考えた
  ずれの説明を渡さない（照合が作成者の読み方に引っ張られる）
- 照合するのは、Design Doc の「現時点の方針」「実装の指針」「制約・前提」から外れた点である。ずれは 2 つに分ける

  | ずれ | どうするか |
  | --- | --- |
  | 実装が Design Doc を外れている | 実装を直す。対応は `fixed in <sha>` |
  | Design Doc の方が実態に合わない（実装して分かった制約など） | 直さずに `## For Reviewers` 節に載せる。記録済みの決定を変えるので、coderabbit-rounds.md「人間に確認する指摘の判定」と同じ扱い。対応は `declined: asked in For Reviewers` |

- `design` の行の場所の列には、照合した Design Doc を `<パス>@<blob>` で書く（blob は `git rev-parse origin/main:<パス>`、
  7 文字以上）。main が Design Doc を改めると blob が変わり、前の照合の行は数えられなくなるので、照合を当て直す
- ずれが無いときの行は `| <番号> | design | Trivial | <パス>@<blob> | No deviation | no deviation |` と書く
  （`local-review-record.ts render` の findings なら `{reviewer: "design", sev: "Trivial", where: "<パス>@<blob>", finding: "No deviation", disposition: "no deviation"}`）
- 照合は自己申告で、Review tier は中身を確かめない。確かめるのは形だけで、PR 本文に `## For Reviewers` 節があり、
  その節が空でなく（論点が無ければ「None」）、記録が `Waived:` でなく、`design` の行を持ち、そのすべてが裏付けの Design Doc を今の blob で名指し、Medium の記録と同じ検査を通る（HEAD を覆い、どの行にも対応がある）
  ことである。満たせば読む範囲を絞る（上の表の 1 行目）。満たさなくても check は落ちず、範囲が絞られないだけで、
  summary が理由を出す
- 記録の後にコミットを足したら、照合もそのコミットに当て直す。記録の `head` が HEAD を覆わなくなると、範囲は絞られない

#### Design Doc に載せた仕様の文面

**到達状態**: 裏付けの Design Doc（上の「High の PR で人間が読むもの」の条件）の `### 仕様の変更` 節に載せた文面と、
差分がちょうど一致する決定のパスのファイルは、Review tier が Medium に数える。ほかに High のファイルが無ければ PR は
Medium になり、CodeRabbit のラウンドは回らない。一致しなければ、これまでどおり High である。

```
node scripts/review/tier.ts classify --closes <N>   # PR を作る前。一致したファイルは reasons に "(the text the backing Design Doc agreed)"
node scripts/review/tier.ts classify --refs <N>=<Design Doc のパス>   # `Refs #N` の行で裏付ける PR
```

- **ブロックの書き方**：`### 仕様の変更` 見出しの直下（ほかの見出しより前）に、行頭から始まる fence を置き、情報文字列を
  `diff file=<パス>` にする。中身は unified diff の hunk で、文面を手元で決定のパスのファイルに入れてから
  `git diff -U3 --diff-algorithm=myers --indent-heuristic --inter-hunk-context=0 origin/main -- <パス>` が出す hunk を、
  文脈の行も含めてそのまま写す（Review tier も同じ指定で差分を作る）。hunk の間は `@@` の行で区切る（行番号は書かなくて
  よい）。空行は文脈の空行として読む。1 ファイルに 1 ブロックで、中身に fence を含むなら外側の fence を長くする。
  `### 仕様の変更` の見出しが 2 つある Design Doc と、閉じていない fence か HTML コメントのある Design Doc からは、どの
  ブロックも読まない。ほかの fence の中のブロック（説明用の例）と HTML コメントの中のブロック（GitHub が表示しない）は
  読まない。書き方の例は `docs/design/TEMPLATE.md`
- **一致の判定**：PR の差分（文脈 3 行）の hunk が、ブロックの hunk と、各行の符号と本文（行末の空白とタブを除く）と
  並びまで同じであること。ほかに hunk が無いこと。どの hunk も空行や表の区切りでない行を変えていること。hunk の文脈と
  削除の行が base のファイルのちょうど 1 箇所に当てはまること。新しいファイルは base に無いときだけ一致し、ファイルの
  削除・モードの変更・symlink・submodule は一致しない。**Design Doc が決定のパスにブロックを置いたファイルがすべて
  一致したときだけ、どれも Medium に数える。** 英語のブロックだけを入れて日本語を落とした PR は、どちらも High のままになる。
  changelog や `package.json` のように、決定のパスのほかの理由でも High のファイルは、一致しても High のまま
- **実装の途中で文面を直す**なら、先に Design の PR で Design Doc を直してマージし、main を取り込む。そうしないなら
  High のまま通す
- **Medium になった PR を kompiro に渡す直前に、Review tier を走り直させる。** 検査の後に main で Design Doc が変わっても、
  公開された結果は古いままである。走り直した run は裏付けを外してファイルを High に戻すので、`risk: medium` のラベルとの
  食い違いで落ちる。そのときは main を取り込む。走り直しは
  `gh run rerun "$(gh run list --workflow review-tier.yml --branch <ブランチ> --limit 1 --json databaseId --jq '.[0].databaseId')"`
- **Design の PR で `### 仕様の変更` に日英のブロックを置いたら**、ローカルレビューで、実装の文脈を持たない subagent が
  日英のブロックの意味の食い違いを列挙し、記録にレビュアー `design` の行として残す。場所の列は Design Doc の
  パスと行（`<パス>:<行>`）にし、食い違いが無ければ `| <番号> | design | Trivial | <パス> | No deviation between the ja and en blocks | no deviation |`
  と書く。kompiro が日本語だけを読んで合意しても、英語のブロックの食い違いが記録に残る

#### バグ修正のテストと、既存のテストの変更

**到達状態**: バグを直す PR はテストケースを足しているか、本文に `No test: <理由>` の行がある。既存のテストを
弱める PR は、`refactor` でなく、本文に `Test change: <理由>` の行がある。テストの実行範囲を決める runner の設定を
変える PR は、`refactor` を含めて `Test change:` の行がある。Review tier は段階によらずこれを検査し、
理由の行で通した PR は check の summary に理由を出す。理由の行は HTML コメントの外に書く。

- **バグを直す PR**：タイトルの型が `fix` か、`bug` ラベルの Issue を閉じる（`Closes #N` など）PR。テストケースは、
  新しいテストファイル、既存のテストファイルに足した `it(` / `test(` か `.each` の表の行、`examples/` の新しい `.krs`、
  renderer の新しい fixture、AT に足した `krs` fence のどれか
- **既存のテスト**：テストファイルに加えて、テストの API（`expect` / `test` / `describe` など）を import している
  テストファイル以外のモジュール（`packages/e2e/fixtures/` の helper など）を含む。helper かどうかはディレクトリでなく、
  base 側の import で決まる（`{ test as base }` のような別名や、`@playwright/test` などの名前空間の import も含む）
- **テストの入力**：ディレクトリを読むテストが拾うファイル。`examples/` の `.krs`、renderer の fixture、AT の `krs`
  fence で、足せばテストケースの追加になる。削除すると、AT なら PR の AT 全体で `krs` fence を減らすと、テストケースを
  消したことになる。同じ種類の入力（examples どうし、fixture どうし）のあいだで同じ内容のまま移したものは、
  足したことにも消したことにもならない
- **`refactor` の PR**：既存のテストで変えてよいのは、import の文と、コメントかモジュールのパスの文字列だけが
  違う行の対だけ。それ以外の変更、テストファイルの削除、テストの入力の削除は、理由の行があっても落ちる。挙動を変える refactor
  （廃止した API のテストを消すなど）はタイトルの型を変えて、`Test change:` を書く
- **それ以外の PR**：既存のテストから import 以外の行を消す、テストファイルを消す、`.skip` / `.fixme` /
  `.todo` / `.only` / `skipIf` / `runIf` や単独の `return` を足す、ブロックコメントや文字列で既存のテストを囲む、
  テストの入力を消す PR は、`Test change:` の行が要る
- **runner の設定**（`vitest.config.*` と `vitest.pack.config.*` のような中間名つき、`vitest.workspace.*`、
  `playwright.config.*`、`.vscode-test.*`、`.mocharc.json` / `.mocharc.js`）：コメントの行と空行以外を変える PR、
  変えていない行の周りのコメントを開け閉めする PR は、`refactor` でも `Test change:` の行が要る。どのファイルが走るかは glob や正規表現の
  データで決まり、変更が範囲を狭めるかを文面からは読めない。alias の変更のように範囲を変えない refactor もあるので、
  refactor でも落とさず理由の行で通す

#### 指摘の重大度と対応

**到達状態**: どの指摘も、直したか、[decisions.md](decisions.md) の原則に当てて却下・Issue に回したか、kompiro に
聞いてある。CodeRabbit の指摘にもローカルレビューの指摘にも、どの段階でも同じ規則を使う。

- **直すか、直さないか、聞くかは [decisions.md](decisions.md) で決める。** この PR が持ち込んだか、直すための PR である
  問題は、差分の外でも、迷ったらこの PR で直す。PR の前からあった別の問題は、decisions.md の「別の問題」の表で、直すか、
  Issue にするか、Issue にせず記録にだけ残すかを決める。文面だけの小さなずれ（decisions.md）は、表に当てずに直す。直さないなら、当てた原則の ID を対応に書く（聞いた指摘には付けない）
- **実装中やレビューの対応中に Claude が自分で見つけた問題も、同じ規則で扱い、同じ記録に入れる**（下の `impl` の行）
- 重大度はレビュアーが付けたものを使い、付け替えない。重大度の無い指摘は Major として扱う。重大度は、直すかどうかには
  使わない。CodeRabbit の再レビューを頼むか（[coderabbit-rounds.md](coderabbit-rounds.md)）と、Low で却下できるか
  （下の「ローカルレビューの記録」）が変わる
- 直さない指摘は、理由か Issue へのリンクを返して閉じ、議論を続けない。Issue にするのは decisions.md の原則に当たるときだけで、重複を検索してから起こす
- 指摘された行が PR の差分の hunk に含まれるかは `node scripts/review/tier.ts in-diff <path> <line>` で分かる。差分の外は
  別の問題（P1a）かを見る手がかりの 1 つで、それだけでは決めない。CodeRabbit の「Outside diff range」は使わない。差分の外の指摘は、
  記録の場所の後に ` (outside diff)` を付ける

#### ローカルレビューの記録

**到達状態**: PR 本文に記録の節が 1 つあり、その `head` が PR の HEAD で、すべての指摘に対応が書かれている。
High 以外では Review tier がこれを検査する。High でも、Claude が作る PR では同じ形で残す。
例外は ADR の生成物と TPL の索引（`docs/test-perspectives/index.md`、#3289）だけを変える Low の再生成 PR（`pnpm adr:regenerate-pr`、#3416）で、記録を求めない。
生成物が head から生成し直した結果とちょうど一致することを `Validate` が確かめるので、読む差分が無い。

```
node scripts/review/local-review-record.ts render --findings <findings.json> --reviewers "<当てたレビュアー>" --into <本文ファイル>
gh pr edit <n> --body-file <本文ファイル>
```

`render` は見出しの下を `<details>` に畳み、summary に指摘の件数と対応の内訳を書く（#3875）。
`Reviewers:`・`Waived:`・`Verification:` の行と表のセルは、`<` の直後にゼロ幅スペースを入れて書くので、
渡した文にタグがあっても畳みは閉じず、読み戻すときに取り除く。記録を直すときは本文を手で書き換えず、`render` を
やり直す。`render` が前の記録を読めないと言ったときだけ、その記録を本文から消し、`--reviewers` を付けて作り直す。1 行の対応だけなら `answer --into <本文ファイル> --row <#> --disposition <対応>` で直せる。PR 本文の
`## TPL impact` も同じく `<details>` に畳み、summary に `Cited: <引用した TPL の ID>` か `N/A` を書く。

`<findings.json>` は `{reviewer, sev, where, finding, disposition}` の配列で、対応は `fixed in <sha>`・
`declined: <理由>`・`→ #<Issue>: <理由>` のどれかで書き、後の 2 つには当てた原則の ID を付ける（`→ #3900: <理由> (P1a)`）。
Issue を起こさずに残す別の問題は `declined: <理由> (P1a)` と書く。kompiro に聞いた指摘には付けず、`declined: asked in For Reviewers` などと書く（[decisions.md](decisions.md)「決めたことを残す」）。ID の付いた行があれば、`render` は `## Decided by Claude` 節も作って記録の
直前に置く。レビュアーは `engineering`（/engineering:code-review）、`branch-review`
（/branch-review）、`code-review`（組み込みの `/code-review`。この 2 つは下の「手順 8 の 1 回目に足すレビュアー」）、`cli`
（CodeRabbit CLI）、`coderabbit`（PR での CodeRabbit のレビュー）、`design`（Design Doc との照合）、`impl`（作業中に Claude が
自分で見つけた問題）と書く。対応の
`no deviation` は `design` の行にだけ使える。Design での CodeRabbit の 1 回の指摘も同じ表に
足し、check は Design の `coderabbit` の行だけを判定から外す（レビューが届く前と後で結果が変わらないように）。

- **作業中に自分で見つけた問題のうち、直さなかったものは、すべて `impl` の行にする。** Issue を起こしたものも起こさなかった
  ものも、kompiro に聞いたものも入れる。`sev` は、decisions.md の「別の問題」の表の 3 行目に当たれば `Minor`、ほかは `Major` と
  書く。`impl` の行の対応は、原則の ID の付いた `→ #<Issue>: <理由>` か `declined: <理由>`、`fixed in <sha>`、kompiro に聞いた形の
  どれかで、ID の無い後回しと却下は Review tier がどの段階でも落とす。悪用できる脆弱性だけは記録に入れず、会話で kompiro に
  知らせる（decisions.md）。記録を作り直すときは、前の `impl` の行を `<findings.json>` に残す
- **記録の後にコミットを足したら、そのコミットにも `docs/process.md` の手順 8 の確認を当てて記録を作り直す。** `head` から HEAD までが
  main の取り込みだけで、PR の変更が変わっていなければそのままでよい
- **Low では、Critical / Major の却下・kompiro の答えを待つ指摘（`asked in For Reviewers`）・CLI を飛ばした記録・`Waived:` の記録を通さない。** 要るならラベルを
  `risk: medium` に上げる
- 記録を作れない事情（人間が手で作った PR など）は `Waived: <理由>` と書く
- 記録は自己申告で、check が見るのは形式と、記録が HEAD を覆っているかだけである

#### 手順 8 の 1 回目に足すレビュアー

**到達状態**: 手順 8 を行ったどの PR でも、記録の `Reviewers:` に `/branch-review` がある。手順 8 に入る時点の段階が High で、
そのときの base との差分（`git diff --no-renames --name-only origin/main...HEAD`。`packages/` の外へ移したファイルも移動元が出る）に
`packages/` の下のファイルがある PR では、`/code-review high` もある。
それぞれの指摘は `branch-review`・`code-review` の行として対応つきで入っている（0 件なら `Reviewers:` だけ）。決定は
[ADR-3684](../adr/3684-branch-review-beside-engineering-review.md) と [ADR-4194](../adr/4194-code-review-in-step-8.md)。

| 当てる PR | 呼び方 |
| --- | --- |
| すべて（段階を問わない） | `/branch-review <作業ブランチ名>` |
| High で `packages/` を変える | `/code-review high origin/main...HEAD`（作業ブランチの worktree で） |

- **`/code-review` を当てるかの判定**：手順 8 に入る前に `node scripts/review/tier.ts classify` で段階を出し、そのときの段階と
  差分で決める。後で段階や差分が変わっても判定し直さない
- **当てる時点**：`/engineering:code-review` の 1 回目と同じ HEAD に、指摘を直す前に 1 回ずつ当てる。実装しているセッションが、
  `/engineering:code-review` を subagent か `review-<N>` に頼むのと同じ応答の中で、まとめて Skill ツールで呼ぶ（`review-<N>` には
  頼まない）。2 つは 1 つずつ動く。fork は、呼んだセッションに届いたメッセージ（`review-result` など）を背景として受け取るので、
  応答を分けると、ほかのレビュアーの指摘を知ったまま読むことになる。全員の指摘が揃ってから直す。直したあとに当て直さない（直した箇所は手順 8 の
  2 回目以降が見る）。PR を作ったあとに足したコミットにも当てない
- **引数**：`/branch-review` にはブランチ名を渡す（引数が無いと、呼んだセッションが今いるフォルダのブランチを読む）。base が `main` でないときの
  書き方は、この文書の冒頭にある。
  `/code-review` には範囲を渡す（ブランチ名で渡すと、フォルダの `REVIEW.md` を読まない）。`--fix` と `--comment` は付けない
- **読んだコミット**：`/branch-review` の報告の「対象」の HEAD が、1 回目に当てた HEAD と同じことを確かめる。手元のブランチが
  origin より遅れていると、`/branch-review` だけが origin のコミットを読む。そのときはブランチを origin に揃え、古い HEAD を
  読んだほうのレビュアーを当て直す
- **fork で動いたか**：Skill の結果が `forked execution` でなければ、呼んだセッションの中で実装の文脈ごと動いている。
  指摘は同じに扱い、`Reviewers:` に `/branch-review (inline)`・`/code-review high (inline)` と書く
- **記録**：指摘はほかのレビュアーのものと同じに確かめて扱う（上の「指摘の重大度と対応」）。`/branch-review` の重大度は
  そのまま書く。`/code-review` の重大度は、付いた名前を記録の 4 つの名前に写して書く。`important` と `pre_existing` と、
  重大度の名前が無い指摘は `Major`、`nit` は `Minor` で、名前を写すだけで重さは付け替えない。記録を初めて作るときは、指摘が 0 件でも、
  `render` に `--reviewers` を次の形で渡す。既定の `Reviewers:` は `/engineering:code-review` と CLI だけを書く（当てていないレビュアーを当てたと
  書かないため）。`/code-review` を当てていなければ外し、CLI を飛ばしたときは、最後を `coderabbit CLI skipped: <理由>` に
  書き換える。作り直すときは、`--reviewers` を渡さなければ前の行が残る

  ```
  --reviewers "/engineering:code-review (fresh subagent), /branch-review (forked), /code-review high, coderabbit CLI --deep"
  ```

### セッション同士のやりとり

**到達状態**: Issue の実装・ローカルレビュー・検証を別々の Claude Code のセッションで動かすとき、依頼と差し戻しは
セッション間のメッセージ（`ListAgents` で宛先を確かめ、`SendMessage` で送る）で届き、kompiro は文を運ばない。依頼の
中身と往復の回数は PR に残り、メッセージは相手を起こす合図にだけ使う（TPL-3920）。役割のセッションがいなければ、
ここまでの手順のとおりに進める（`verify-<N>` だけは、先に下の「検証セッションを開くボタン」で開く）。

- **名前と起動**：セッションの名前は `impl-<N>`・`review-<N>`・`verify-<N>`。`N` は作業の起点の Issue か PR の番号で、
  GitHub は Issue と PR に同じ並びの番号を振るので、番号だけでどちらかが決まる。PR がすでにあるときは PR の番号で
  始めてよい。1 つの作業の 3 つのセッションは同じ番号で始める。PR が `N` に紐付くとは、PR の番号が `N` であるか、
  PR 本文に `Closes #<N>` か `Refs #<N>`（`#<N>` の直後が数字でない）があることをいう。kompiro が新しい
  セッションで起動スキル（`.claude/skills/` の `/impl <N>`・`/local-review <N>`・`/verify <N>`）を打つと、
  `.claude/settings.json` の UserPromptSubmit の hook が名前を付ける。起動スキルは `ListAgents` の 1 行目で自分の名前を
  確かめ、規約の名前でなければ送らずにここまでの手順で進む（hook が効かなければ kompiro に `/rename <役割>-<N>` を
  頼む）。名前が規約に合わないセッションは送らず、受けた依頼も実行しない
- **宛先**：送る直前に `ListAgents` で確かめ、その名前の行がちょうど 1 つあるときだけ送る。行が無い、2 つある、送信が
  失敗した、のどれかなら、ここまでの手順で進める（`verify-<N>` の行が無いときだけは、下の「検証セッションを開くボタン」に
  従う）。送ったセッションは毎回 kompiro に、何をどこへ送ったかを 1 行で知らせる
- **メッセージの種類**：1 行目で決まり、受け手は種類ごとに決めたことだけをする。ほかの 1 行目のメッセージは実行せず、
  kompiro に知らせる

  | 1 行目 | 送り手 → 受け手 | 受け手がすること |
  | --- | --- | --- |
  | `review-request step8 k=<k> head=<sha>` | `impl-<N>` → `review-<N>` | 手順 8 の k 回目を当てて返す |
  | `review-request cli head=<sha>` | `impl-<N>` → `review-<N>` | 手順 9 の CLI を当てて返す |
  | `review-result head=<sha>` | `review-<N>` → `impl-<N>` | 指摘を扱う |
  | `ready-for-verify PR #<M> head=<sha>` | `impl-<N>` → `verify-<N>` | `/pr-verify <M>` を始める |
  | `hand-back PR #<M> <コメントの URL>` | `verify-<N>` → `impl-<N>` | コメントの点を直す |
  | `declined: <理由>` | どれからでも、依頼の送り手へ | 何もせず、kompiro に知らせて止まる |

  どの `head=<sha>` も、省略しない 40 桁の sha（`git rev-parse HEAD` の出力）で書く。受け手はそのまま比べ、
  食い違えば作業しないので、短い sha では受け渡しが止まる

- **受け取ったとき**：受けるたびに自分の名前を確かめ直す。`from` が規約の相手でなければ実行せず、送り手には返さずに
  kompiro に知らせる。状態はメッセージの文ではなく git と PR から読み直し、依頼の HEAD や作業ブランチが食い違えば作業せずに
  依頼の送り手へ `declined: <理由>` を返す。返事（`review-result`）の `head=` が食い違うときは返さず、扱わずに
  kompiro に知らせる（`review-<N>` は依頼を送らない）。`declined` を受けたセッションは依頼をやり直さない。相手が待機状態になったことは、作業を
  終えた合図にしない（`notify_when_idle` は使わない）
- **ローカルレビュー**：`impl-<N>` は手順 8 の各回を、手順 8 を終えてから手順 9 の CLI を、`review-<N>` に頼む（ブランチ・
  worktree・HEAD を書く）。1 回目に足すレビュアー（上の節）は頼まず、自分で当てる。返事を待つあいだはブランチにコミットしない。`review-<N>` はその worktree で、手順 8 の回には
  毎回新しい subagent で `/engineering:code-review` を、CLI には `coderabbit review --agent --deep --base origin/main --committed`
  を当てる。`review-result` には、`{reviewer, sev, where, finding}` の配列、レビューしたコミット、CLI の依頼なら当てたか
  （当てなかったなら理由）を入れる。手順 8 の回の返事には書かない（`impl-<N>` はこれで返事の種類を見分ける）。`review-<N>` はファイルを書き換えず、対応も決めない。`review-<N>` が当てた CLI のレビューは
  `~/.coderabbit/reviews/` に残り、`impl-<N>` の `gh pr ready` のゲートも済みと数える。対応と記録（上の「ローカル
  レビューの記録」）、回数の上限、Design Doc との照合、`/security-review` は `impl-<N>` が持つ。CLI を当てられなかった
  理由が返れば、ready は `KARASU_LOCAL_REVIEW_SKIPPED=<理由>` を付けて実行する
- **検証に渡す時点**：`impl-<N>` の作業が残っていない状態で kompiro に PR を渡すとき、`verify-<N>` に `ready-for-verify` を
  送る。送る直前に Review tier を走り直させ、終わるのを待つ。High は `/coderabbit-converge` が「人間に渡せる」で終わる
  とき、Medium は `docs/process.md` の手順 12（CI）と 14（手動検証）を終えたとき、Design はさらに CodeRabbit のレビューに
  答え終え、kompiro への問いを待つ thread が残っていないとき。Low は送らない。`verify-<N>` は `ready-for-verify` を
  受けたら `/pr-verify` を始める
- **検証セッションを開くボタン**：上の時点で `verify-<N>` の行が 1 つも無ければ、PR が `N` に紐付くことを確かめ、VS Code 拡張の
  ツール `suggestSession` で、prompt が `/verify <N>` と `ready-for-verify PR #<M> head=<sha>` の 2 行のセッションを勧める
  （`<sha>` は push 済みの worktree の HEAD の 40 桁で、PR の今の head と同じ）。kompiro がボタンを押すと `verify-<N>` が
  開き、2 行目を、届いた `ready-for-verify` と同じに扱う（送り手がいないので、`from` の代わりに PR が `N` に紐付くことを
  確かめ、紐付かないか head が違えば、`declined` を返さずに kompiro に知らせて止まる）。ボタンが押されたかは分からないので、
  押さないときは新しいセッションで `/pr-verify <M>` を打てばよいことも kompiro に伝える。1 回の受け渡しでは、送るのと
  ボタンのどちらかを 1 回だけ行う。ツールが無いか、呼び出しが失敗したか、worktree の HEAD と PR の head が違えば、
  ここまでの手順で kompiro に PR を渡す
- **差し戻し**：`/pr-verify` が依頼文を kompiro に渡して終わるところで、PR がマージされておらず、PR が `N`（自分の名前の
  `N`）に紐付き、`impl-<N>` がいれば、依頼を PR に 1 行目が
  `Hand-back by /pr-verify head=<sha>:` のコメントで残し、その URL を `hand-back` で送る。コメントは kompiro のアカウントで
  書かれ、ほかの処理が読むので、`cr-comment:v1:` で始まる文字列（CodeRabbit の指摘が答え済みに数えられる）も
  `@coderabbitai`（CodeRabbit がレビューを始める）も書かない。`impl-<N>` は、コメントの作者が kompiro で、PR の head の
  リポジトリが `kompiro/karasu`、head のブランチが自分の作業ブランチであることを確かめて直し、足したコミットの手順 8 の
  確認を `review-<N>` に頼み、上の時点でまた送る。直せなければ理由を PR に残して kompiro に知らせる
- **往復の上限**：PR にある、作者が kompiro の `Hand-back by /pr-verify` のコメントが 3 件に達したら送らず、依頼文を
  kompiro に渡す。HEAD が変わらない差し戻しも 1 件と数える
- **前提の設定**：どのセッションも auto mode で動かし（`bypassPermissions` にしない）、Claude Code の設定
  `crossSessionInbound` を `accept` にする
