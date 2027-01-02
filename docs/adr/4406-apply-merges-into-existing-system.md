---
id: ADR-4406
title: "`karasu apply` は、同じ `system` に入力を混ぜ、入力をすべて反映するか、断る"
status: accepted
date: 2026-12-30
topic: cli
authors: [kompiro]
refines:
  - ADR-464
related_to:
  - ADR-469
  - ADR-3809
scope:
  packages: [core, cli]
assumptions:
  - "symbol: packages/core/src/patch/apply-krs.ts :: applyKrs"
  - "symbol: packages/core/src/patch/declaration-end.ts :: openAtEnd"
  - "symbol: packages/cli/src/new-errors.ts :: newErrors"
  - "file: packages/core/src/patch/apply-krs.test.ts"
  - "file: packages/cli/src/apply.e2e.test.ts"
---

# ADR-4406: `karasu apply` は、同じ `system` に入力を混ぜ、入力をすべて反映するか、断る

- **日付**: 2026-12-30
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4406](https://github.com/kompiro/karasu/issues/4406)
  - 設計の PR: [#4433](https://github.com/kompiro/karasu/pull/4433)、実装 PR: [#4451](https://github.com/kompiro/karasu/pull/4451)
  - kompiro の決定: [中身の無いノード](https://github.com/kompiro/karasu/pull/4433#issuecomment-8184056249)、[設計とのずれを実装のとおり記録する](https://github.com/kompiro/karasu/pull/4451#issuecomment-8204909665)、[`#id` を持つ edge が先](https://github.com/kompiro/karasu/pull/4451#issuecomment-8207095811)
  - [ADR-464](464-translate-apply-option.md)（`apply` の「同じ ID は replace、無ければ append」。**accepted のまま、`system`、中身の無いノード、infra の扱いと、種類も見て探すことを本 ADR が改める**）
  - [ADR-469](469-cli-mutation-subcommands.md)（`append`・`insert`・`remove`。変わらない）
  - [ADR-3809](3809-reopen-unions-list-fields.md)（再オープンした `system` のリストを和集合にする）
  - [TPL-4406](../test-perspectives/TPL-4406-apply-places-or-refuses-all-input.md)

## 背景

`karasu apply` は標準入力の `.krs` を既存のファイルに反映する。反映できない内容があっても、多くの場合は何も言わずに終了コード 0 で終わっていた。

- `service` などと一緒に渡した `client`・`organization` などのトップレベルのブロックと、構文エラーの部分は、入力から消えた
- 同じ `system` があると、入力の子がすべてファイルにあるときは、入力の `label`・タグ・edge など `system` 自身の内容が消え、1 つでも無いときは、`system` ごと置き換わってファイルの子が消えた
- 子を id だけで探すので、`translate --from wrangler` の出力を 2 回反映すると、`system` が同じ名前の `service` に置き換わった
- 入力にトップレベルの infra があると全体を末尾に足すので、2 回反映すると同じ `database` が 2 つになった

## 決定

**標準入力の内容はすべてファイルに入るか、入らないものを知らせて終了コード 1 で終わる。例外はコメント（6）と、パーサーがもともと何も言わずに読み飛ばすもの（1 つのノードに 2 つ書いた `label`・`description`・`role` の前のほうと、タグの中などの読めない文字）である。** 関係しない行は 1 文字も変えない。

### 1. 同じ `system` には混ぜる

入力を「優先されるファイル」とみなし、複数のファイルの同じ `system` をまとめる規則（[spec の S3](../spec/syntax.md#multi-file-import-semantics)）に沿って混ぜる。

| 項目 | 両方にあるとき |
| --- | --- |
| `label`・`description` | 入力の値にする |
| タグ・アノテーション・`facets`・`link` | 1 つにまとめる。アノテーションのパラメータは、入力が書いていれば入力のものにする |
| 子・`boundary`・edge | 1 つずつ、入力のもので置き換える（中身の無いノードは 2、edge は 3） |

ファイルにだけあるものは残る。消すには `karasu remove` か手作業を使う。子は種類によらず id で、その `system` の直下からだけ探す。

### 2. 中身の無いノードは、ファイルの中身を残す

入力のノードに子・edge・`boundary` が無く、ファイルのものと種類が同じなら、ファイルの中身を残し、入力がノード自身について書いたことだけを混ぜる。`service`・`client`・`domain`・`user`・infra に、トップレベルでも `system` の中でも当てる。`translate --from wrangler` は、こうしたノードを出す。

- `capability` は名前で、`resource` は id（無ければ種類と名前）で同じものかを決める
- **ファイルのほうが多くを持っていれば残す。** `capability` は `label` と `description` を別々に混ぜ、ファイルにだけあるほうを残す。id を書いていない `resource` はファイルの id を消さず、パラメータの無いアノテーションはファイルのパラメータを消さない

### 3. edge は、確かなものから順に当てる

入力の edge とファイルの edge は、次の順に組にする。

1. 内容まですべて同じもの
2. `#id` が同じもの。**入力に書いた順によらず、ラベルで当たる edge より先に取る**
3. 両端・矢印の種類・ラベルが同じもの（両方に `#id` があって違えば別の edge）。入力の 2 本が同じ 1 本に当たるときは、先に書いたほうが取り、後のほうは足す
4. 両端と矢印だけの edge は最後に見る。置き換えた後に残る edge に同じ両端と矢印のものが 1 本でもあれば、何もしない。手で足したラベルや `#id` を残すためである

- 組になった入力の edge に、ラベルのほかに何も無ければ、ファイルの edge をそのまま残す。`#id`・タグ・`description` を消さないためである。同じものがファイルに 2 本以上あるときも、この edge は断らずに何もしない。入力の別の edge が先にそのファイルの edge を取っていても、それが元の場所に残っていれば、足さない
- `system S` の中の `A -> S.B` は `A -> B` と同じとみなす
- 混ぜるときは、入力にある内容まで同じ 2 本を 1 本とみなす。丸ごと足すか置き換えるブロックの中では、書いたとおり 2 本のまま入る

### 4. `system` 以外のトップレベル

- `service`・`client`・`domain`・`database`・`queue`・`storage`・`deploy`・`organization`・`boundary`・`facet` は、種類と id が同じものを丸ごと置き換え、無ければ末尾に足す。中身の無いノードは 2 に従う。ノードは `system` などの中にあるものも探す
- `import`・`@import`・`legend` は、同じものが無ければ足す

### 5. 断るとき

**何も書かない:**

- 入力にパースエラーがある。1 つの `system` の子の id や、`facet` の id の重複もこれに当たる
- ファイルか入力に、閉じていない括弧・コメント・文字列がある
- 反映した結果に、反映する前のファイルには無かった error が出る

**そのブロックだけを断り、ほかは反映する:**

- ファイルに同じものが 2 つ以上あって、置く場所を決められない。edge と、`capability`・id で当たる `resource` の行も同じである（種類と名前で当たる `resource` は、空いている最初の行に当てる）
- 入力に同じものが 2 つある。後のほうを断る。ほかのノードの中に入っているものも数える。`capability` と `resource` の行では、ファイルと同じ内容の行を先に採り、ほかを断る
- ファイルの側のブロックに構文エラーがあって、終わりの位置が決まらない

重複は、ファイルに残る結果で判定する。断ったブロックは、後のブロックを重複にしない。ファイルに 2 つあっても、同じ実行の置き換えで 1 つになれば反映する。断る子を持つ新しい `system` は、兄弟も含めて丸ごと断る。

ファイルが無いか空のときは、上の「何も書かない」に当たらないかぎり、重複があっても入力をそのまま書く（ADR-464 のまま）。

### 6. コメント

丸ごと足すブロック・edge・行のすぐ上か中にあるコメントと、ファイルの一部を置き換えるものの中にあるコメントは入る。ほかのコメントは警告なしで省かれることがあり、終了コードも変わらない。置き換えられる部分の隣にあるファイルのコメントは残る。

## 理由

- 黙って失うのがいちばん困る。置けないものは、理由と行を出して断るほうがよい
- 混ぜる規則を新しく作らず S3 に沿わせると、`.krs` を分けて書いたときと同じ結果になり、覚えることが増えない
- `translate` が中身を空で出すノード（`--from wrangler` の Worker や database など）に手で足した domain や table と、edge に手で足したラベルは、出力を反映し直しても残る。同じ出力の 2 回目では何も変わらない
- 書いた順だけで edge を組にすると、`A -> B "x" #e` があるファイルに `A -> B "x"`、`A -> A #e` の順で渡したとき、`#e` が 2 本になって全体が断られる。`#id` を先に見れば、順によらず反映できる
- 両端だけの edge を最後に見ないと、同じ実行で別の edge がその両端から離れたり、そこへ移ったりしたときに、入力の edge が消える

## 却下した案

- **置けない入力をすべて断る**: 実装は小さいが、edge を持つ `translate --from wrangler` の出力は 2 回目の `apply` が毎回断られる
- **`system` をいつも丸ごと置き換える**: ADR-464 の文面どおりだが、手で足したサービスが消える
- **両端が同じ edge を、ラベルが違っても同じとみなす**: `A -> B "read"` と `A -> B "write"` は別々の edge として正しく、片方を書くともう片方が消える
- **一致した `capability`・`resource` の行を、入力の行で置き換える**: 設計ではこうしていたが、ファイルにだけある `description` や id が黙って消える
- **断る子だけを除いて、新しい `system` を足す**: 入力の文字列から子を切り出すことになる。断った理由は両方について出す
- **infra のある入力を、いままでどおり丸ごと末尾に足す**: 種類も見て探せば `translate --from db` の `database` と `domain` を区別でき、例外を残す理由が無い

## 影響

- 入力から無くなった子が、`system` に残るようになった
- 中身のあるノードを渡すと、ファイルのそのノードに手で足した中身は消える。`translate --from db` を反映し直すと、手で足した table は残らない。ノードの `label` も、入力にあれば入力の値に戻る
- 入力から無くなったタグも残る。binding を KV から Vectorize に移すと `[cache]` と `[index]` の両方が付くので、古いほうは手で消す
- 構文エラーのある入力は、終了コードが 0 から 1 に変わった
- 新しい種類のブロックや `system` の項目を足すと、混ぜ方を決めるまで型検査が落ちる
