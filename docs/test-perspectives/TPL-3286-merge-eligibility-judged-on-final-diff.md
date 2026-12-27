---
id: TPL-3286
title: "人間を通らないマージを許す判定は、最終の差分で行い、どの規則にも当たらない入力を厳しい側に倒す"
status: active
date: 2026-10-18
applicable_to:
  - "PR の差分から、レビューを省く・自動マージを許すといった経路を決める判定（段階の分類器・ラベルの付与条件）を書く、または変えるとき"
  - "判定を PR の作成時に 1 回だけ行い、その後のコミットで差分が変わりうる運用を設計するとき"
  - "許可するパスや種類を列挙する allowlist / denylist 形式の判定に、新しい項目を足すとき"
  - "レビューを済ませたという記録（ローカルレビューの記録など）を、マージや自動レビューの省略の条件にする検査を書く、または変えるとき"
  - "PR の差分から、人間が読むファイルと機械の検査に任せるファイルを分ける判定や、Design Doc で合意済みとみなす判定を書く、または変えるとき"
known_consumers:
  - review-tier
  - adr-auto-merge
  - local-review-record
  - low-pr-merger
discovered_from:
  - issue: "#3286"
  - issue: "#3405"
  - issue: "#3505"
  - issue: "#3542"
  - issue: "#4042"
  - root_cause_adr: ADR-2331
related_to:
  - TPL-1725
topic: build
scope:
  packages: []
  paths:
    - "scripts/review/**"
    - ".github/workflows/review-*.yml"
    - "scripts/ci/review-*.test.ts"
    - "scripts/coderabbit/ready-gate*"
---

# TPL-3286: 人間を通らないマージを許す判定は、最終の差分で行い、どの規則にも当たらない入力を厳しい側に倒す

## 観点

差分から「この PR は人間が読まなくてよい」「CodeRabbit の再レビューを省いてよい」と決める判定は、
誤ると誰も読まないコードが main に入る。誤りは 2 つの形で起きる。

- **判定した差分と、マージされる差分が違う。** PR の作成時や初回レビューの時点で判定し、その後の
  修正コミット・main の取り込み・追加の変更で差分が判定の外に出ても、ラベルや auto-merge が
  そのまま残る
- **規則に当たらない入力が軽い側に倒れる。** 新しいディレクトリ、想定していない拡張子、
  `package.json` のように 1 ファイルの中に軽い変更と重い変更が同居するものが、どの規則にも
  当たらなかったときに「軽い」と判定される

判定はマージされる直前の差分（head コミットと base の差分）に対して行い、どの規則にも当たらない
入力は、自動マージを許さない側に倒す。

## 想定される失敗モード

- 初回レビューの指摘に対応するコミットで、docs だけだった PR に `packages/*` の変更が混ざるが、
  付いたラベルのまま auto-merge される
- 判定を Claude が PR 作成前にだけ行い、CI では検証しないため、ラベルの付け間違いが残る
- 新しく作ったディレクトリ（例: `docs/` の新しい区分）が allowlist の書き方次第で軽い段階に入る
- `package.json` の `scripts` の変更と `dependencies` の変更を同じ「package.json の変更」として扱い、
  依存の追加が軽い段階に入る（または逆に、scripts の変更がすべて重い段階に入る）
- 判定する検査にパスフィルタを付けたため、docs だけの PR、つまり最も軽い段階になる PR で検査そのものが
  走らない（[TPL-1725](TPL-1725-gated-test-suite-detection-gap.md)）
- ローカルレビューの記録がレビューしたコミットより後に修正コミットが入っても、記録があるという事実だけで
  検査が通る（記録の `head` と PR の HEAD を比べていない）
- 記録の `fixed in <sha>` が、記録の `head` に含まれないコミットを指している（直したと書いたが、マージされる差分に入っていない）
- 誰でも書ける場所（public repo の PR コメント）の記録を、作成者を確かめずに読む
- 段階のラベルを実際より低く付けると、マージの経路だけでなく自動レビューの依頼まで省かれる。ラベルが低いことを
  検査が落とさない
- 検査が PR 側の分類器を実行するため、分類器を軽い側に書き換えた PR が、その分類器で自分を軽く判定して通る
- 重い指摘の却下を許さない段階で、重大度の列が空・未知の値・表記ゆれ（`major` / `High` など）の指摘を軽い側として扱い、
  却下したまま通る
- 差分を作る側の書き方の規則が変わり、例外が前提にしていた差分の形が現れなくなる。判定は厳しい側に倒れたままなので
  誤ってマージされることはないが、例外が意図した PR に届かない。AT が Design Doc ではなく Issue を指すようになって
  （ADR-2348）張り替える行が無くなり、AT に ADR へのリンクを足す昇格 PR がすべて Medium になった（#3405）
- 例外を広げる判定を「差分から許す部分を削って、残りが元と同じか」で書くと、削る規則の隙から意味のある変更が
  入る。リンクを消すとラベルだけになる行を無視したため、任意の太字ラベルの行を足せた。リンクと区切りを行頭から
  消したため、チェックボックスや見出しを壊す挿入が通った。行の形を決め打ちにした後も、行を足す位置を見なかったため、
  frontmatter の上や表の中やコードフェンスの中に足せた。上の行だけを見て下の行を見なかったため、足した行が上の項目の
  続きの行や子リストを引き取れた（#3405 の実装 PR のレビュー）
- 作成者が書く宣言（PR のタイトルの型、本文の理由の行）で段階や検査が軽くなる規則で、宣言を偽ると軽い側に倒れる。
  言語の挙動に触れる変更を `refactor` と書いて Medium にする、修正を `feat` と書いてテストの要求を外す、など。
  宣言を裏付ける検査が無いか、裏付けの検査が走らない PR でも例外が効く（#3505）
- 宣言を書き換えても判定が走り直さない。タイトルを `refactor` から変えても、前の判定のラベルや check の結果が残る（#3505）
- 合意済みとみなす根拠（Design Doc に載せた文面など）を PR 側のファイルから読む。PR が同じ差分で Design Doc を書き換えれば、自分の変更と一致する「合意」を自分で作れる。根拠は base 側から読み、同じ PR が根拠のファイルを変えていたら使わない。base 側から読んでも、根拠のファイルの最後の変更だけを見ると、人間の読まない PR が足した中身を後の人間の読む PR が無関係な行の修正で通してしまう。merge-base だけを見ると、PR を開いた後に main で改められた合意が古いまま効く（#3542）
- PR 本文の宣言を生のテキストとして探すと、説明のために書いた例まで宣言として数える。インラインコードの中の
  closing keyword を「この PR が閉じる Issue」と読んだため、GitHub が紐付けていない Issue の Design Doc が裏付けになり、
  High のファイルが Medium に数えられた。コードの範囲を正規表現で取り除く直し方は、長さの違う fence・字下げの
  コードブロック・閉じていないバッククォートで、数えすぎと取りこぼしの両方を残した（#4042）
- 文脈を示すだけの言及にも使う書き方（`Refs #N`）を、合意済みの根拠への紐付けとして読む。
  `Refs #4300 (worked on in the same session)` のような行が、関係の無い Design Doc を裏付けにする（#3819）

## チェックリスト

- [ ] レビュー段階の判定は、マージ直前の差分に対して push のたびに走るか（PR 作成時の 1 回だけになっていないか） [guard: `scripts/ci/review-tier-policy.test.ts`, `scripts/review/tier-importers.test.ts`]
- [ ] 判定結果とラベルが食い違ったとき、マージを止める required check として失敗するか
- [ ] どの規則にも当たらないパスを入力したテストがあり、自動マージを許さない段階になると assert しているか [guard: `scripts/review/tier.test.ts`]
- [ ] 1 つのファイルの中で重さが変わるもの（`package.json` の依存と scripts など）を、ファイル名ではなく
      差分の中身で分けているか
- [ ] レビュー段階を判定する検査に、軽い段階の PR を飛ばすパスフィルタが付いていないか [guard: `scripts/ci/review-tier-policy.test.ts`, `scripts/review/tier-importers.test.ts`]
- [ ] レビューの記録を条件にする検査は、記録がレビューしたコミットと PR の HEAD を比べ、その間に main の取り込み以外の
      コミットがあれば失敗するか。main の取り込みだけでも、取り込みの前後で PR の差分の追加行と削除行の集合が
      変わっていれば（コンフリクトの解消で PR の行を書き換えた）失敗するか。比較はファイルごとの追加行と削除行の
      順序付きの並びと、行に現れない変化（変更の種類・リネーム元・ファイルモード・バイナリと空ファイルの blob）で行い、
      別ファイルへの移動、同じ内容の行の増減、同じファイルの中での行の入れ替え、モードやバイナリだけの変更を
      「同じ」とみなさないか [guard: `scripts/review/local-review-record.test.ts`, `scripts/review/tier.test.ts`]
- [ ] 判定に使う分類器は base 側のものか（PR が書き換えた分類器で、その PR 自身を判定していないか） [guard: `scripts/review/tier-self-check.test.ts`, `scripts/review/tier-importers.test.ts`]
- [ ] 記録が「直した」と書くコミットが、記録の `head` の祖先であることを確かめているか [guard: `scripts/review/local-review-record.test.ts`]
- [ ] 記録を読む場所は、作成者と maintainer しか書けない場所（PR 本文など）か
- [ ] ラベルが無いときは最も重い段階として扱ったうえで、その実効のラベルが差分から出した段階より低いときに失敗するか
- [ ] 記録を求める段階で、記録そのものが無い（節が無い・読めない）PR を失敗させるか [guard: `scripts/review/local-review-record.test.ts`]
- [ ] 記録のすべての指摘に対応が書かれていなければ失敗するか [guard: `scripts/review/local-review-record.test.ts`]
- [ ] 人間を通らない段階では、Critical / Major の却下・記録の省略・前段のレビューの省略を含む記録を通さないか
      （Minor / Trivial の却下は通す） [guard: `scripts/review/local-review-record.test.ts`]
- [ ] 重大度が Critical / Major / Minor / Trivial のどれでもない指摘を、Major として判定するか [guard: `scripts/review/local-review-record.test.ts`]
- [ ] 記録が前提にする base（merge-base）が、いまの PR の base と HEAD の merge-base と一致するかを見ているか [guard: `scripts/review/local-review-record.test.ts`]
- [ ] 作成者の宣言（タイトルの型・本文の理由の行）で段階や検査が軽くなる規則には、その宣言を機械で裏付ける検査
      （`refactor` なら等価の検査）があり、裏付けが成り立たないときに PR を落とすか。裏付けの検査が走らない PR では
      例外を効かせていないか
- [ ] 宣言を書き換えたとき（PR の `edited`）に、段階の判定と裏付けの検査が走り直すか
- [ ] 例外を広げる判定は、許す差分の形と位置を決め打ちにしているか（削って比べる形にしていないか）。
      許す形のすぐ外側（別のラベル、行頭、字下げ、値の途中、frontmatter・表・コードフェンス・本文の中、上の項目の続きの行の前、
      規約の対象外のファイル）を
      入力したテストで、Low にならないと assert しているか
- [ ] 例外の規則が前提にする差分の形を、その差分を作る側の書き方の規則（`.claude/rules/acceptance.md` など）が
      求める形と突き合わせたか。実際の PR の差分を分類器に通し、意図した段階になることを確かめたか [judgment]
- [ ] 合意済みとみなす根拠（Design Doc など）を main との merge-base から読み、同じ PR が根拠のファイルを変えたとき、
      根拠を変えたコミットのどれかが人間の読まない段階だったとき（最後のコミットが人間の読む段階でも）、根拠が
      merge-base と検査した時点の main の先頭で違うとき、根拠が PR と紐付かないとき（別の Issue の Design Doc、雛形）に、
      軽くならないと assert しているか。根拠との一致は、符号・本文・並びまでちょうど一致する形で比べているか
- [ ] GitHub も解釈する宣言（closing keyword など）を PR 本文から読む判定は、GitHub が宣言として扱わない場所
      （HTML コメント・コードブロック・インラインコード）の文字列を数えないか。取り除いた跡の前後がつながって、
      別の宣言にならないか
- [ ] 文脈だけの言及にも使う書き方で根拠に紐付けるとき、根拠そのもの（Design Doc のパスなど）を同じ行で名指すことを求め、
      名指しの無い行・文の途中・引用・表・コードの中の行で軽くならないと assert しているか

## 既知の対処パターン

- **差分の性質で判定する**（ADR-2331）：ADR-only の auto-merge は、変更ファイルの場所ではなく
  差分が決定の記録とリンクの整合だけかどうかで判定する。#3286 でこの判定は分類器の規則になり、
  PR を作る前の 1 回の手順から、push のたびに走る required check に移った。#3405 で、張り替えに加えて
  新しい ADR へのリンクを足すだけの差分も同じ扱いになった（ADR-3405）
- **既定値を厳しい側に置く**：段階の分類で、どの規則にも当たらないパスを中間の段階（人間が見る段階）にし、
  ラベルの無い PR と重大度の無い指摘を重い側（High・Major）に倒す
- **GitHub が解釈した結果を読む**：本文の closing keyword は、Markdown を自前で解釈せず、GitHub が描画した
  本文（REST の `body_html`）から読む。どこがコードかは GitHub がすでに決めている（#4042）
- **判定する仕組みを base 側から動かす**：required check は base ブランチの分類器を実行し、仕組みそのものの
  パスは最も重い段階に置く

## 関連テスト

- `scripts/review/tier.test.ts`：どの規則にも当たらないパスが Medium になること、レビューの仕組みのパスが High に
  なること、既存のテストファイルの変更が Medium になること、`package.json` の依存と scripts の区別、ADR の昇格とリンクの張り替えだけが Low になること（張り替え以外の
  変更が混ざる・新しい ADR が無い・Markdown 以外は Low にならない）、記録の ADR の行に新しい ADR へのリンクを足すだけの差分が Low になること
  （`isLinkInsert`。AT 以外のファイル・ほかのラベルの行・メタデータの並びの外の位置・行頭への挿入・名前でないリンク文字列・URL の中の ADR のパス・同じ hunk のほかの変更は Low にならない）、既存 ADR の本文の変更が Medium になること、
  main の取り込みの判定（`diffFingerprint`）が行の移動・増減・入れ替え・モードやバイナリだけの変更を「同じ」と
  みなさないこと、Design Doc に載せた仕様の文面との一致（#3542。#3320 の spec の差分で、文面を 1 行変える・hunk を
  落とす・並べ替える・入れ子の fence の例・base の 2 箇所に当てはまる文脈・決定のパスの外のファイルは Medium にならない）
- `scripts/review/local-review-record.test.ts`：記録の無い PR、古い `head`、base の食い違い、main の取り込み以外の
  コミット、`head` の外の修正コミット、対応の無い指摘、Low での Critical / Major の却下・`Waived:`・CLI の省略、
  重大度の無い指摘を Major として扱うこと
- `scripts/review/test-changes.test.ts`：描画後の本文から閉じる Issue を読むとき、インラインコードとコードブロックの中の
  closing keyword を数えないこと、コードや表の区切りを挟んだ keyword と番号をつなげないこと（#4042）。`Refs #N` の行は行頭のものだけを読み、
  同じ行の Design Doc のパスだけを数えること（#3819）
- `scripts/review/tier-self-check.test.ts`：CI の中の `tier.ts check` と `tier.ts classify` が、次のどちらかのときに判定せずに失敗すること。
  どちらも分類器の側で確かめるので、どの workflow・スクリプト・composite action から走らせても効き、workflow の側を走査しない
  - 走っている workflow が `JUDGING_WORKFLOWS`（`review-tier.yml` と `low-pr-merger.yml`）に無い（項目 1・5 の裏打ち）。
    workflow が走ったときの確認なので、足した PR では走らない workflow や、失敗を握りつぶす呼び出しには届かない。それは
    `tier-importers.test.ts` が PR の時点で落とす
  - 自分か自分の読み込むファイルが base のものと違う（項目 7）。base に `tier.ts` が無いとき（それを足す PR）だけ head のもので
    判定する。比べるファイルの一覧が、Node が起動時に読み込んだものと一致することも見る
  - CI の外では確かめない（手元の判定はマージを止めない）。届かないもの：関数の中で後から読み込むファイル、この確認を消す変更
    （この test が落ちるので、test も一緒に消す変更だけが通る）
- `scripts/ci/review-tier-policy.test.ts`：`JUDGING_WORKFLOWS` のそれぞれに、いつ走るかを固定する test があり、job が増えていないこと
  （項目 1・5）。`review-tier.yml` は
  この test が固定する。PR の event だけで始まり、`types` に push・ラベル・本文の変更が揃い、`types` 以外の絞り込み（パス、
  ブランチ）が無いこと、job と step に `if`・`needs`・`continue-on-error` が無いこと、checkout が 1 つで `fetch-depth: 0` で
  あること、判定する step の script と `env:` がこの test に書いたものと一致すること（script の中に足した skip も落ちる）、
  同じ check 名を名乗る別の job（skip 用の stub）がどの workflow にも無いこと。届かないもの：job ではなく step が同じ
  check 名で出す status、`name:` が式の job。title や本文を step に渡す PR の workflow が `edited` で走り直すことも見るが、
  title や本文をスクリプトの中で取りにいく検査には届かないので、項目 17 の印にはしない
- `scripts/review/tier-importers.test.ts`：test 以外の追跡ファイルが `tier.ts` から取り込む値を構文木で読み、許した一覧と
  一致すること（項目 7）。分類器の関数を直接呼んで段階を決めるスクリプトは、上の確認を通らないので、新しい import が
  増えたら落とす。さらに、散文と test 以外の追跡ファイルで `tier.ts` か、それで判定する `low-pr-merger.ts` の名前を書いた行（コメント行を除く）が、許した一覧と
  一致すること（項目 1・5・7）。判定する workflow・composite action・スクリプトを足すと、その PR で落ちる。届かないもの：
  実行時に組み立てた名前と、分類器のコードの写し
- `scripts/review/low-pr-merger-flow.test.ts`：Low の PR の merger（#3673）が、判定した head の SHA で結論を出すこと、
  push で head が動いたら待つこと、実際の workflow が `skipped` で skip 用の stub が `success` の PR を通さないこと、
  結論を出せない PR をマージ可にしないこと
