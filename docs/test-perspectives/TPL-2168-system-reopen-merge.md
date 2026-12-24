---
id: TPL-2168
title: "同名 system / deploy / organization の再オープンは children を union し、property は import-graph root に近い側が勝つ"
status: active
date: 2026-05-14
applicable_to:
  - "コンテナ的なブロック（`system` / `deploy` / `organization`）を複数ファイルに分割して書ける構文の resolver"
  - "import / include / require などで取り込んだブロックを既存のブロックに合流させる merge ロジック"
known_consumers:
  - import-resolver
discovered_from:
  - root_cause_file: "docs/spec/syntax.md#multi-file-import-semantics"
  - issue: "#1381"
  - issue: "#3720"
related_to:
  - TPL-1383
  - TPL-2169
topic: resolver
scope:
  packages:
    - core
---

# TPL-2168: 同名 system / deploy / organization の再オープンは children を union し、property は import-graph root に近い側が勝つ

## 観点

同じ id の `system` / `deploy` / `organization` ブロックが複数ファイルに現れた場合、karasu は **重複エラーではなく union merge** する（再オープン）。これにより 1 つの大きな system を複数ファイルに分割して書ける。

merge 規則:

- **本体プロパティ** (`label` / `description`): `ImportResolver.resolve()` に渡された entry file（= App / CLI で開いているファイル）に近い側が勝つ。bottom-up に merge するので、値は埋めたファイルの距離を持ち続け、衝突は距離で決まる（近い側が、深いファイルから先に埋まった値を上書きする。同じ距離なら先にマージした側）。**異なる non-empty 値の衝突は警告 `system-property-conflict`** を発し、採用値 / 無視値を持ち、負けた側の宣言の location を指す。
- **タグ・アノテーション・`facets`・`link`**: すべての宣言のものの和集合で、診断は出さない。root に近い宣言のものが先に並び（距離と同じ距離での決め方は本体プロパティと同じ）、同じものは 1 つにまとめる。アノテーションのパラメータは、それを書いたいちばん近い宣言のもの。`organization` が持つのは `link` だけ、`deploy` は何も持たない（#3809）。
- **children**: id ごとに find-or-create で union。重複 id は既存の `duplicate-node-in-system` エラー。
- **edges**: union（exact 重複のみ dedup）。

「root に近い側が勝つ」は WYSIWYG mental model（今開いているファイルの宣言がプレビューに見える）と一致する。同じファイル群でも、開くファイルを変えれば top-level 表記が切り替わる。

## 想定される失敗モード

- importee が `label "X"` を書き importer が `label "Y"` を書いたとき、無言で X が勝つ / Y が勝つの混乱
- 警告を出さずに無言で上書きすると、サブファイルで `label` を変えても見た目が変わらず、ユーザーは「壊れている」と誤解する
- children の merge を「先勝ち」「後勝ち」のような順序依存にすると、import 宣言の並び替えで結果が変わる非決定的バグになる
- `deploy` / `organization` を merge 対象から外すと、physical / org ビューが部分的に欠ける（TPL-2169）

## チェックリスト

container 系ブロックの再オープン / merge を実装 / 変更するときに確認する:

- [ ] 本体プロパティの優先規則を `ImportResolver.resolve()` の entry を root としたグラフ距離で決めているか
- [ ] 衝突時に warning（採用 / 無視 / location 含む）を発しているか
- [ ] children を id ごとの find-or-create で union しているか（順序依存になっていないか） [guard: `packages/core/src/fs/import-merge-tables.test.ts`]
- [ ] 同じ id を持つ 2 つのファイルが entry と sub-import で逆転したとき、テストで「開いているファイルが変わると採用値も変わる」ことを assert しているか
- [ ] `deploy` / `organization` にも同じ規則が適用されているか（spec S3 + S4） [guard: `packages/core/src/fs/import-merge-tables.test.ts`]
- [ ] タグ・アノテーション・`facets`・`link` のように一つを選ばない欄は、どの宣言のものも落とさず和集合にし、並びが import の順ではなく距離で決まるか（import の順が効くのは、同じ距離のときの決め方だけ）
- [ ] ブロックを持ち込むどの import の形（whole-file・ディレクトリ・`import { S }`・ブロックを通る path import `import { S.A }`・deploy unit の名前付き import）でも、ブロックが既にあるときに上の規則を通るか。形ごとに合流の経路が別なので、1 つの形だけが照合を飛ばすことがある（#3720）

## 既知の対処パターン

- 本体プロパティの照合は 1 か所（`PropertyReconciler`）にまとめ、空なら埋め、衝突なら距離で決める。警告はマージの後で、最終的に採った値に対して負けた値ごとに 1 回出す（途中のマージの判定は根で覆りうる）。衝突した値はブロックに持たせてマージ先へ運び、モデルに残ったブロックからだけ読む。id で集めると、named import の取り込み元の中でだけ起きたマージ（取り込み元のブロック自体はモデルに入らない）が警告を決めてしまう
- entry からの距離は、merge の前に import グラフを幅優先でたどって最短経路で測り、埋めた値と一緒に運ぶ。再帰呼び出しの深さや merge の順では表せない: bottom-up の merge では深いファイルの値が先に埋まり、後から来た近いファイルに勝ってしまう（#3713）

## 関連テスト

- `packages/core/src/fs/import-resolver.test.ts` — `multi-file import semantics (#1381)` の S3 / S4。
  「S3: reopened `system` merges children and root entry wins for `label`」は children の union、entry 側の
  `label` 採用、`system-property-conflict` の params（`chosen` / `ignored`）を、「S3: importer with no `label`
  adopts the imported file's value silently」は衝突しない場合に警告が出ないことを、「S4: same-id `deploy` and
  `organization` blocks merge across files」は deploy / organization の子（deploy node と team）が union されることを
  固定する（deploy / organization での値の採用と `system-property-conflict` は、下の #3713 の block が見る）
- 同じファイルの `wildcard import` の「merges edges from same-named system across files」（edges の union）と
  「reports error for duplicate node ID in same-named system」（重複 id は `duplicate-node-in-system`）
- 同じファイルの「S3: the value closest to the entry wins, whatever the import order (#3713)」。2 段下から運ばれた値と
  1 段下の値が衝突したとき、import の順に依らず 1 段下が勝つことを system の `label` / `description`、deploy と
  organization の `label` で固定し、`system-property-conflict` が負けた側の宣言の位置（`loc.file`）を持つことを assert する
  （チェックリスト 1・2・5 項目目）。最短経路で数えること、同じ距離なら import の順で決まること、entry を入れ替えると
  採用値も入れ替わること（チェックリスト 4 項目目）、named import の取り込み元の中でだけ起きたマージが警告の `chosen` を決めないことも同じ block が見る。種類の一覧は
  手で持つ表なので、このテスト単体はガードではない（3・5 項目目は下のテストがガードし、1・2・4 項目目は下に書いた理由で印なし）
- `packages/core/src/fs/import-merge-tables.test.ts` — `every block kind reopened across files follows S3 / S4`：
  `system-property-conflict` の `blockKind` の union を鍵にした表 `REOPEN`（`satisfies Record<…>`）で、種類ごとに
  距離で値が決まること（両方の import 順）、警告が採用値・無視した値・負けた側の `loc.file` を持つこと、entry を
  入れ替えると採用値が入れ替わること、子の union と衝突の error が import の 6 通りの順で変わらないことを assert する。
  union に種類を足すと表に行を足すまで型検査が落ちる。union を経ずに開き直される種類は、同じファイルの `TOP_LEVEL`
  （`KrsFile` の全配列）を兄弟 2 ファイルの whole-file import で取り込み、「同じ id の block が 1 つにまとまる配列」を実測して、
  `REOPEN` と例外表 `MERGED_WITHOUT_S3`（S4.5 の infra。label は近い宣言が勝つが警告を出さない、TPL-1385）の和と
  一致することを assert して捕まえる。named import でだけ開き直す種類は、この実測に入らない。
  チェックリスト 3・5 項目目はこのテストがガードする。守るのは種類の側で、`deploy` / `organization` が S3 / S4 の種類から外れないことと、種類ごとの子の union（子は `SystemNode.children` / `DeployBlock.nodes` / `OrganizationBlock.teams` を読む。いまはどの block も子の配列を 1 つだけ持つ）である。プロパティの側は 1・2・4 項目目と同じ理由で守られない。
  1・2・4 項目目には印を付けない。値の規則を見るプロパティは `system-property-conflict` が名指せる `label` /
  `description` だけで、新しい本体プロパティもこの診断の union に入らない限り表に加わらない
- `packages/core/src/fs/system-reopen-lists.test.ts` — 和集合にする欄（#3809）。Issue の 3 通りの形（entry に無い・
  2 段下と 1 段下・両方にある）でタグがそろうこと、import の順を入れ替えても並びが変わらないこと、entry を入れ替えると
  並びが入れ替わること、named import（`import { S }`）でも同じこと、アノテーションとそのパラメータ・`facets`・`link`、
  organization の `link` を固定し、どれも診断を出さないことを assert する（6 項目目）。欄は手で並べた一覧なので、
  新しい欄が和集合から漏れても落ちない。印は付けない。path import（`import { S.A }`）が既にある `system` に届くときも、
  先に届いて後の whole-file import が開き直すときも、whole-file import と同じ和集合と並びになることを固定する（7 項目目）
- `packages/core/src/fs/import-merge-tables.test.ts` の同じ表の「a named import of a child decides it by the same rule」：
  ブロックを子 1 つのために持ち込む名前付き import（`system` は path import、`deploy` は deploy unit の名前付き import）でも、
  既にあるブロックに届くときも、whole-file import より先に届くときも、値が距離で決まり、警告が負けた側を指すことを
  assert する（7 項目目）。import の形は
  手で並べた一覧なので、新しい形が照合を飛ばしても落ちない。印は付けない

## 派生元 spec

- `docs/spec/syntax.md` §「Multi-file import semantics」 S3 / S4
