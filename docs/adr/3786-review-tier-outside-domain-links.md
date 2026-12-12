---
id: ADR-3786
title: Low のファイルが karasu のドメインの外へのリンクを足したら Medium にする
status: accepted
date: 2026-12-12
topic: build
refines: [ADR-3286]
related_to: [ADR-2331, ADR-3620, ADR-1829, ADR-2969]
scope:
  concerns: [security, ci]
assumptions:
  - "symbol: scripts/review/tier.ts :: outsideLinks"
  - "symbol: scripts/review/tier.ts :: isKarasuDomain"
  - "symbol: scripts/review/tier.ts :: outsideAuthority"
  - "symbol: scripts/review/tier.ts :: decodeReferences"
  - "symbol: scripts/review/tier.ts :: collectLinks"
  - "symbol: scripts/review/tier.ts :: countLinks"
  - "symbol: scripts/review/tier.ts :: LOW_GLOBS"
  - "grep: scripts/review/tier.ts :: \"docs/test-perspectives/\\*\\*/\\*\\.md\""
  - "grep: docs/process/review.md :: \\*\\*外のドメインへのリンク\\*\\*"
  - "grep: .claude/rules/adr.md :: karasu のドメインの外への URL を足すと"
  - "file: docs/test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md"
  - "file: docs/test-perspectives/TPL-2287-detector-near-misses-are-the-spec.md"
---

# ADR-3786: Low のファイルが karasu のドメインの外へのリンクを足したら Medium にする

- **日付**: 2026-12-12
- **ステータス**: 決定済み
- **関連**:
  - Issue #3786（起点。#3781 のレビューで kompiro が挙げた）。Design PR #3808、実装 PR #3849
  - kompiro の決定: [#3808 の For Reviewers への答え](https://github.com/kompiro/karasu/pull/3808#issuecomment-6913035658)（既にある URL と誤検出を受け入れる、taka を許す）、[2026-11-16 の決定](https://github.com/kompiro/karasu/issues/3786#issuecomment-6920381313)（拾い方を狭める、app のホストの fragment）、[2026-11-17 の決定](https://github.com/kompiro/karasu/issues/3786#issuecomment-6943653911)（HTML のタグを外として数える）、[#3849 の For Reviewers への答え](https://github.com/kompiro/karasu/pull/3849#issuecomment-7037951310)（Design Doc とのずれを受け入れる、SHA で固定した permalink を残す）
  - [ADR-3286](3286-risk-based-review-tiers.md)（段階の分類器と Low の範囲。本 ADR は Low の範囲を狭める）、[ADR-2331](2331-adr-automerge-scope.md)（ADR の PR を人間を通さずにマージする例外と、その判定）、[ADR-3620](3620-promotion-swap-sibling-link-and-label.md)（張り替えでは別のドメインへのリンクを作れないことと、本件への申し送り）、[ADR-1829](1829-adr-permalink-convention.md)（permalink の形）、[ADR-2969](2969-nest-operator-only-sign-in.md)（ギャラリーの投稿は operator だけ）
  - TPL: [TPL-3286](../test-perspectives/TPL-3286-merge-eligibility-judged-on-final-diff.md)（人間を通らないマージは、当たらない入力を厳しい側に倒す）、[TPL-2287](../test-perspectives/TPL-2287-detector-near-misses-are-the-spec.md)（検出器の境界の外側をテストで固定する）、[TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)、[TPL-2804](../test-perspectives/TPL-2804-guard-scan-set-fails-loud-on-the-unknown.md)、[TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)
  - コード: `scripts/review/tier.ts`（`LOW_GLOBS`、`outsideLinks`、`classifyChange`）

## 背景

Low の PR は人間が読まずにマージされる（ADR-3286。起票の時点では Low PR merger か native の auto-merge がマージした。native の auto-merge は #3681 で閉じ、いまは merger だけである）。新しい ADR、`docs/test-perspectives/**`、`docs/guide/**` は中身を問わず Low になっていたので、これらのファイルに外のドメインへのリンクを書くと、ローカルレビューの記録と CodeRabbit CLI の 1 回（どちらも作成者が自分で報告するもの）だけを通って `docs/` に入った。Low の PR を作れるのは信頼リストの作成者（kompiro）だけなので、想定するのは、そのセッションで動くエージェントがプロンプトインジェクションなどで外のリンクを書くことである。

ADR-3620 で広げた参照の張り替えは決まった形しか書けないのでドメインを足せない。開いていたのは、ファイルの中身が丸ごと Low になる経路だった。

kompiro の方針（#3781 のレビューのとき）: 「リンクの場合は変更内容を確認し、karasu の開発ドキュメント以外のドメイン等への変更の時は人のレビューを行う。フィッシング疑いを検出し、人のレビューに回す。」

## 決定

**`docs/guide/**` を Low から外し、残る Low の Markdown（テストファイルを除く）では、ファイル全体から URL になりうる形を変更の前後で数え、karasu のドメインの外を指す形が増えたらそのファイルを Medium にする。** Markdown の構造（リンク・コード・地の文）は見分けず、読めないものは外として数える。

1. **D1: Low の範囲。** `LOW_GLOBS` から `docs/guide/**` を外す（kompiro の決定。ドキュメントサイトは生の HTML と SVG をそのまま出すので、URL を書かずに外へ飛ばせる）。`docs/test-perspectives/**` は `.md` だけを Low に残す。
2. **D2: 対象。** 分類器がどの経路で Low を出したかによらず（TPL、新しい ADR、既存 ADR の frontmatter、昇格の差分）、テストファイルでない Low のファイルすべて。`fileTier` の後段の `classifyChange` で検査する。テストファイルの URL は描画されず読者に届かないので見ない（kompiro の決定）。分類器は Markdown のファイルと `docs/adr/**` の両側の全文を読み、読めないファイル（バイナリ、hunk の無い変更、読み出しの失敗）は外の URL を足したものとして扱う。
3. **D3: 正規化。** 変更の前後の全文に同じ正規化をかける。文字参照を文字に戻し（`decodeReferences`）、読めない名前付きの文字参照はそれ自体を読めない URL として数える。バックスラッシュは 2 通りに読む: すべてを `/` と読むもの（URL の解析が `\` を `/` と読むこと）と、Markdown のエスケープとして句読点の前のバックスラッシュを落とすもの。大文字と小文字は区別しない。
4. **D4: 拾い方。** 正規化した全文から次をすべて拾う（`collectLinks`）。
   - `http` と `https` の scheme のすべての出現
   - 危険な scheme（mailto・javascript・data・vbscript・file の 5 つ）の出現。ただし英数字・`+`・`.`・`-` の直後と、空白の直前のものは数えない
   - scheme を省いた `//` で、次の文字がホストを始めうるもの（ASCII の英数字、`_`、`-`、`%`、`@`、ASCII でない文字、IPv6 のリテラル）。句読点が続いても、その後でホストの名前になりうれば数える。連続した `/` は 2 つずつ読む
   - GFM が autolink にする、www で始まる名前
   - メールアドレスのうち、ドメインの最後のラベルに英字を含むもの（版の `ajv@8.20.0` は数えない）
   - 親ディレクトリへの区切りを含む相対パスのうち、リポジトリの根より上に出るものと、ドットをパーセントエンコードしたもの
   - **URL 属性を持つ HTML のタグ。** 行き先によらず外として数え、タグ全体をキーにする。タグと属性は HTML の tokenizer の属性の状態に沿って読む
5. **D5: URL の終わり。** URL の終わりを読むのは Markdown の URL の形（インラインのリンク先、山括弧の autolink、参照の定義、地の文の URL）だけで、ASCII の空白か、対になっていない `)` で終わる。山括弧の中は `>` か改行でだけ終わる。文字参照は URL の終わりにならない。
6. **D6: 新しい URL。** 拾ったものを D7 で読んだ形の文字列で数え、変更後の数が変更前より多いものを新しい URL とする（`countLinks`）。バックスラッシュの 2 つの読み方は、それぞれ同じ読み方の変更前とだけ比べる。行を直したり、ファイルの中でリンクを動かしたりしても数は変わらないので、既にある外のリンクは人に回らない。別のファイルから移したリンクは新しく数える。新しいファイルは変更前が空なので、すべて数える。
7. **D7: ホストの判定。** 次の形にちょうど当たるものだけを karasu のドメインとし（`isKarasuDomain`）、それ以外はすべて外として数える。ホストの後ろの句読点は、その後に何も続かないときだけ URL の外と見なす（文末の `.`、強調の `**`、コードスパンのバッククォート）。どのホストでも、ホストの後ろ（パス・query・fragment）に `..`・`%`・`//` を含むものは外として数える（`%3A` を含む Issue の検索の URL も外になる）。
   - `github.com` で、最初のパスの区切りが `kompiro` のもの（kompiro の決定。github.com には誰でもリポジトリや gist を置けるので、ホストだけでは信用しない）。ただし `raw` の区切り、`refs` の区切り、コミットの SHA の形をした区切り（7 文字以上の 16 進数。`.patch` などの接尾辞付きも）を含むものは外として数える。fork に push したコミットは親のリポジトリの URL からも見えるので、SHA を指す URL は他人の中身を出しうる
   - `karasu.kompiro.dev` と `karasu.pages.dev` で、query が無く、パスが空・`/`・`/kompiro/…` で、fragment が無いか `#krs-` で始まる要素の anchor だけのもの。app は query と fragment の payload から `.krs` を開くので、どちらも閉じる。branch の preview（`*.karasu.pages.dev`）は、`spike/**` への push だけで誰の中身でも出せるので許さない
   - `karasu-nest.kompiro.dev` で query が無いもの
   - `kompiro.github.io`
   - `taka.kompiro.dev` で、query と fragment が無く、パスが空・`/`・英数字と `-` `_` だけの 1 つの区切りのもの
   - 登録できない名前（RFC 2606・RFC 6761）: `localhost`、`127.0.0.1`、`example.com` などとそのサブドメイン、`.example`・`.test`・`.invalid`・`.localhost` で終わる名前
8. **D8: 結果と一覧の置き場。** 外の URL を 1 つでも新しく足したファイルは Medium になり、Review tier の reasons と summary にファイルとホスト（読めなかったものはその旨）を出す。1 ファイルにつき 10 ホストまで、1 ホスト 80 文字までで打ち切る。一覧は分類器（`scripts/review/tier.ts`）の中に定数で置く。分類器は High のパスにあるので、Low の PR からは一覧を広げられない。

`docs/process/review.md`「リスク段階」の「外のドメインへのリンク」と `.claude/rules/adr.md`「ADR PR のマージ（Low PR merger）」の補足が、この決定を運用の文面にしたものである。

## 理由

- **生の HTML の経路は、検出ではなく範囲で消す。** ドキュメントサイトに載る `docs/guide/` では、スクリプトや SVG で URL を書かずに外へ飛ばせる。範囲から外せば、残る ADR と TPL は GitHub がスクリプトを取り除くので、塞ぐものがリンクと画像の行き先だけになる。
- **構造を見分けずに広く拾う。** ADR-3620 では、正規表現で Markdown の構造を追うとレビューのたびに穴が見つかった。本件ではファイル全体から URL になりうるものをすべて拾い、読めないものを外として数える（TPL-3286）。誤検出は人が 1 回読むだけで済むので受け入れ、見逃しは受け入れない。
- **数で比べるので、既にあるリンクは人に回らない。** 行の書き換えやファイルの中での移動を新しいリンクと読まないことで、Low の ADR の PR（ADR-2331）の多くをそのまま通す。
- **一覧は Low の PR から変えられない場所に置く。** 分類器の外の設定ファイルに置くと、同じ Low の PR で一覧に足してリンクを入れられる。
- **実例で確かめた。** 2026-09-01 以降の main で、ADR か TPL に触れた 380 コミットのうち 37 件が外のリンクで Medium になり、その多くは本物の外のリンク（ほかの GitHub の owner、GitHub の公式ドキュメント、npm、ベンダーのドキュメント）だった。同じ期間に足された ADR と TPL 211 件のうち、外のリンクを持たないのに Medium になるのは 20 件（9%）で、コードの中の言及、メールアドレス、`//` で始まる例が多い。

### Design Doc からずれた点

Design Doc（#3808）から、実装の中で次の点を変えた。受け入れた経路は 3 つある。初めの 3 点は kompiro が #3786 で決めたものである。ローカルレビューと CodeRabbit の指摘で厳しくした点と `docs/process/review.md` の文面は、#3849 の For Reviewers 1 で kompiro が受け入れた。細かい点は、実装のローカルレビューで指摘され、理由を添えて見送ったもので、kompiro には個別に聞いていない。

- **拾い方を狭めた（kompiro の 2026-11-16 の決定）。** Design Doc のとおりに拾うと、9 月以降に足された ADR と TPL 209 件のうち 63 件（30%）が外のリンク無しに Medium になった（Design Doc の見積もりは 2 か月半で 12 件ほど）。危険な scheme は単語の中と空白の前を数えない（TPL の frontmatter で file の assumption を書いた行など）、メールアドレスは最後のラベルに英字を含むものに限る、`//` は次の文字がホストを始めうるときだけ数える、の 3 つで 14 件（7%）になった。mailto 以外の 4 つは、GitHub が描画したリンクからもともと取り除く。
- **app のホストの fragment を閉じた（同じ決定）。** `karasu.kompiro.dev` と `karasu.pages.dev` はどちらも fragment の payload から `.krs` を開くので、Design Doc が query について閉じた穴と同じである。両方のホストに同じ規則（D7）を当て、fragment は要素の anchor だけを許す。
- **URL 属性を持つ HTML のタグを、行き先によらず外として数えた（kompiro の 2026-11-17 の決定）。** URL がどこで終わるかの読み方に、レビューのたびに穴が見つかった（リンク先の中の引用符、終わりの文字として書いた文字参照、リンク先の中の `<`、HTML 属性の値の前や中の空白）。HTML の属性、Markdown、文字参照は URL を別の規則で終わらせるので、正規表現で両方を読むとどれかを見落とす。タグそのものを外として数え、終わりを読むのは Markdown の URL の形だけにした（D5）。改行を除いた文字列から拾う読み方は HTML の属性のためだけにあったので、なくした。9 月以降に足された ADR と TPL 207 件のうち HTML の形を含むものは 11 件で、ほとんどは地の文の `<base>` のような placeholder だった。決定の文面は「生の HTML を外として数える」で、タグか URL 属性のどちらかがあれば当たる書き方だったが、実装は URL 属性を持つタグに絞った。placeholder、URL 属性の無いタグ、タグの外に書いた属性の名前は数えない。この形は #3849 の本文に書き、kompiro がその PR をマージした。
- **ローカルレビューと CodeRabbit の指摘で厳しくした。** Markdown のエスケープで読む 2 つ目のバックスラッシュの読み方（D3）、ホストの後ろの句読点は何も続かないときだけ（D7）、`github.com/kompiro` の下の SHA の形と `refs` の区切り（D7）、`//` と句読点の後でもホストの名前になりうれば数える（D4）。最後のものは、2026-11-16 の決定で残りとして受け入れた `//` の直後が `.` の形も塞ぐ。どれも再現とテストを持つ。
- **`docs/process/review.md` の文面は Design Doc の仕様の変更と同じではない。** Design Doc の仕様のブロックは taka と HTML の決定より前に書いたので、`taka.kompiro.dev` の追加、「パス・query・fragment」の条件、HTML の URL 属性の 1 文を足した。そのため #3849 ではこのファイルを合意した文面と読めず、High として kompiro が読んだ。
- **細かい点。** 1 ファイルの出力を 10 ホストまで、1 ホスト 80 文字までで打ち切る（細工したファイルで summary が溢れないように）、分類器が Markdown のファイルと `docs/adr/**` の全文を読む（Design Doc は Low になりうる Markdown だけ）、ホストの後ろのコロンを許す、`//` の直後が `^` か `|` のものと、`//` と句読点の後の 1 つのラベルだけの名前は数えない。打ち切りは出力だけを変え、読むファイルを増やすのは検査を増やす側で、数えない 2 つの形はインターネット上のホストに届かない。コロンの後に何も続かなければ行き先のホストは変わらない。

### 残るリスクとして受け入れたもの

- **SHA で固定した repo-backed permalink（#3849 の For Reviewers 2 で kompiro が受け入れた）。** `karasu.kompiro.dev/kompiro/<repo>` に commit の SHA を付けた permalink は Low のまま通る。fork のコミットも親のリポジトリから SHA で辿れるので、kompiro が書いていない `.krs`（`link` 付き）を開かせうる。github.com では同じ理由で SHA の URL を外に数えているが、`.claude/rules/adr.md` は repo-backed permalink を 40 桁の SHA で固定するよう求めているので、app のホストでは許す。決めた時点で、`docs/adr` と `docs/test-perspectives` にこの形の permalink は 1 件も無かった。
- **taka の短縮リンクの行き先（#3808 の For Reviewers 3 で kompiro が許した）。** 行き先が外のサイトであること、マージの後に行き先を差し替えることを、分類器は見分けない。行き先は kompiro のドメインの上にある taka のレコードが決め、Low の PR の差分からは変えられない。ADR-1829 の permalink は `source:`（リポジトリの中の `.krs`）を必須にしているので、記録は短縮リンクの行き先に頼らない。
- **既にファイルにある外の URL を、数を増やさずにリンクへ書き換える変更（#3808 の For Reviewers 1 で kompiro が受け入れた）。** 本件の後にその URL が入ったなら、入ったときに人が読んでいる。末尾の句読点だけが違う外の URL（`/release` と `/release!`）が同じキーになるのもこれに当たる。
- **許可したドメインの中の中身**（Issue に貼った画像など）と、外のリンクの行き先の中身は確かめない。分類器は人に回すところまでを行う。
- **テストファイルの URL**（テストの実行時に取りにいく先）は対象外。新しいテストファイルが CI でコードを動かすのは ADR-3286 で受け入れた範囲である。

### 柵

- `scripts/review/tier.test.ts`「outsideLinks: links outside karasu's domains (#3786)」: Design Doc の受け入れる形と拒む形の一覧、kompiro の決定、ローカルレビューと CodeRabbit の各指摘を再現するテスト。許す形の周りの近い形が Low にならないことを固定する（TPL-2287）。
- 同じファイルで、`docs/guide/` の Markdown と SVG、`docs/test-perspectives/` の `.md` 以外のファイルが Medium になること、Medium・Design・High のファイルが外の URL を足しても段階が変わらないこと。

## 却下した案

### Low のドキュメントが足した URL のホストを判定するだけ（Issue の提案）

`docs/guide/` では URL を書かずに外へ飛ばせる（スクリプトや SVG）ので、URL を拾うだけでは塞げない。

### Low のドキュメントが URL を 1 つでも足したら Medium にする

ホストの解析の穴は無いが、ADR や TPL は `github.com/kompiro/karasu/issues/N` へのリンクを日常的に足すので、新しい ADR の多くが Medium になり、ADR-2331 の例外がほぼ効かなくなる。

### リンクを Markdown や HTML のパーサーで取り出す

形を正しく読めるが、分類器は依存を持てない（Review tier と Low PR merger は依存をインストールせずに分類器を動かす。ADR-3286、ADR-3620 で `marked` を読み込めなかったのと同じ）。2026-11-17 にも micromark と parse5 を同梱する案を比べたが、同じ理由で採らなかった。

### URL の終わりの読み方の穴を 1 つずつ塞ぐ

2026-11-17 の決定の前に比べた案。HTML の属性・Markdown・文字参照が URL を別の規則で終わらせるので、塞ぐたびに別の形が見つかっていた。

### Low の範囲から ADR と TPL も外す

判定が要らないが、ADR の昇格と TPL の追加がすべて人間のレビューに戻り、ADR-2331 と ADR-3286 が解いた問題が戻る。

## 影響

- 受け入れテストは作らない。変わるのは分類器の判定だけで、上の柵のテストで確かめる。
- `docs/guide/` の変更は Medium になり、kompiro が読む。
- 上流の Issue や PR を引く Dependabot のトリアージ ADR、公式ドキュメントへのリンクを足す ADR や TPL は Medium になり、kompiro が読む。
- 構造を見分けないので、コードブロックや地の文で外の URL や URL 属性を持つタグに触れるだけでも Medium になる（#3808 の For Reviewers 2 で kompiro が受け入れた）。ADR や TPL を Low に保ちたいときは、例を URL の形で書かない。
- ADR と TPL の索引の再生成 PR は、生成物が今 URL を含まないので影響しない。生成物が外の URL を含むようになると Medium になって再生成 PR のマージが止まるので、そのときに扱いを決める。
- ドメインの一覧は、実際に人に回ったリンクを見てから広げる。広げるのは分類器を変える High の PR で行う。
