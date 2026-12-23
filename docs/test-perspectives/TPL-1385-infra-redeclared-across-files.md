---
id: TPL-1385
title: "同名 database / queue / storage の再宣言は union merge、info 診断で surface する"
status: active
date: 2026-05-14
applicable_to:
  - "複数ファイルで同じ id の infra block (`database` / `queue` / `storage`) を宣言できる resolver"
  - "「視覚化はするが prescribe しない」事実を区別したい diagnostic レイヤ"
known_consumers:
  - import-resolver
discovered_from:
  - root_cause_file: "docs/spec/syntax.md#multi-file-import-semantics"
  - issue: "#1385"
  - issue: "#2754"
  - issue: "#2780"
  - issue: "#4234"
  - root_cause_adr: "ADR-1381"
related_to:
  - TPL-1383
  - TPL-2168
topic: resolver
scope:
  packages:
    - core
---

# TPL-1385: 同名 database / queue / storage の再宣言は union merge、info 診断で surface する

## 観点

infra block (`database` / `queue` / `storage`) が複数ファイルで宣言されたら、resolver は:

- **同一インスタンス** (DAG 経由で同じファイルが 2 回到達): silent dedup（S5 と同じ shape）
- **別インスタンス・同 id**: union merge — children (table 等) を find-or-create で結合し、`label` / `description` は S3 と同じく entry に近い宣言が勝ち、空なら深い宣言の値で埋め、タグ・アノテーション・`facets`・`link` は和集合にする（#4234）。同時に `infra-redeclared-across-files` **info** 診断を発火する

ここで重要なのは register の選択: **error でも warning でもなく info**。karasu は共有 infra（複数 service が同じ DB を読み書きする状況）を **可視化** するが、それが Database-per-Service 原則違反かどうかは流派 / 文脈次第なので、resolver が prescribe しない。文言は事実先行で「複数ファイルで宣言されている、merge した」だけを伝える。

## 想定される失敗モード

- **register が `error` だと**: マイクロサービス移行途中で同じ DB を 2 ファイル両方で記述するユーザーが、強制的に片方を消す or 別 id にする必要に迫られる。実装の段階的進化を spec が阻む。
- **register が `warning` だと**: warning は「修正すべき」のニュアンスが強く、shared DB が意図された設計の場合に noise になり、警告抑制タグの議論が際限なく始まる。
- **identity dedup なしだと**: 同じ infra.krs を 3 つのスライスがそれぞれ import すると、3 倍に複製されて duplicate-* が誤発火する（DAG 再到達のクラシックバグ）。
- **info を表示しないと**: ユーザーが「あれ、なぜ merge されたの？」とコードを追う羽目になる。情報量が下がるのは UX 後退。

## チェックリスト

新しい infra-style ノード種別を追加する / 既存 infra の merge 規則を変更するときに確認する:

- [ ] **同一性の判定**: 同一インスタンス（DAG 再到達）は黙って dedup、別インスタンス・同 id だけが union merge + `infra-redeclared-across-files` (info)、別 id はそれぞれ別ノードとして並ぶ
- [ ] **body の構成要素が漏れなく union される**: リーフ（table / queue-item / bucket）と**エッジ**（`sessions -> users`）の両方。merge 関数は写す field を数え上げる形なので、後から増えた field が黙って漏れる — リーフだけ結合してエッジを落とすと、テーブルは揃っているのに関係だけ消えた block ができる（#2754） [guard: `packages/core/src/fs/infra-merge.test.ts`]
- [ ] **エッジの重複判定は spec と同じ identity** で行う: `docs/spec/syntax.md` § multi-file import semantics の「same `from`, `to`, kind, label」。`kind` を落とすと重複が消えるのではなく sync/async の区別が消える（#2755 レビュー）。判定は `fs/merge-identity.ts` の `isSameEdge` 1 か所に集約されており、system reopen・infra body・named import の 3 経路すべてがこれを使う。経路ごとに比較式を書き直すと field の数え上げがずれる（#2780 で 2 経路が spec と食い違っていた）
- [ ] **情報が消える場所の扱い**: リーフの `(id, kind)` 衝突は先勝ち + `infra-leaf-redeclared-silently` (info) で surface し、本体プロパティ（label / description）の衝突は、近い宣言の値を silent に採る（S3 と非対称、warning は出さない）
- [ ] **ブロック自身の値が診断なしに消えない**: entry の宣言が空なら import した側の `label` / `description` で埋まり、タグ・アノテーション・`facets`・`link` は全宣言のものが残る。どれが勝つかと並びは、import の行の順ではなく entry からの距離で決まる（順が効くのは同じ距離のときだけ）。マージ先になった宣言の値を残すだけだと、2 段下のファイルが 1 段下に勝ち、しかも info は値が落ちたことを言わない（#4234）
- [ ] **診断の register と文言**: 事実先行（「複数ファイルで宣言されている」「merged」。「smell」「anti-pattern」等の流派用語を外す）で、LSP / App / CLI の表示パイプラインに `info` が通り `warning` より控えめに描画される

## 既知の対処パターン

- 専用 infra ファイル (例: `examples/ja/multi-file-system/infra.krs`) に 1 度だけ宣言し、使う側のスライスから `import "infra.krs"` で取り込む。S2 (whole-file completeness) + S5 (DAG memoization) によりこのパターンでは info 診断が出ない。
- info 診断は既存の `error` / `warning` と別管理。`error` の存在で「描画不可」と判定する箇所では `info` を含めない（`PreviewPane` の `hasErrors` 判定が precedent）。
- 流派系 diagnostic を新規追加する際は、まず info で出して `docs/concepts*.md` から原理を再導出できるようにする。warning に「昇格」したくなったら、それ自体が prescription なので慎重に。

## 関連テスト

- `packages/core/src/fs/infra-merge.test.ts`：infra block の全フィールドの merge 規則を `INFRA_MERGE_POLICY`（`fs/infra-merge.ts`）が `satisfies Record<…>` で持つ。鍵は `INFRA_BLOCK_KINDS` から導いた `InfraNode` の全ノード型のキーの和で、`properties` の中のキーは `INFRA_PROPERTY_POLICY` が同じ形で持つ。中身（children・edges・boundaries）は `mergeInfraBody`（`fs/node-arrival.ts`）の `Record`、ブロック自身の並び（タグなど）は `LISTS`（`fs/reopened-lists.ts`）が、方針表の型を鍵に持つ。フィールドを足すと方針表に分類を足すまで、`closest` か `union` にしたフィールドは merge を書くまで型検査が落ちる。テストは `INFRA_BLOCK_KINDS` を鍵にした表（kind ごとの葉のキーワード。infra の kind を足すと行を足すまで型検査が落ちる）の全 kind について、top-level の reopen と system 内の reopen の 2 経路で、フィールドごとに、fixture が 2 つの宣言で違う値を持つことを確かめたうえで、`kept` と `closest` は entry 側の値が残ること、`closest` は entry が空なら import した側の値で埋まること、`union` は両方の要素が揃うこと、`identity` は等しいことを assert し、共通のリーフで `infra-leaf-redeclared-silently`（info）がちょうど 1 件出て info より強い診断が無いことを assert する（「body の構成要素が漏れなく union される」のガード。守るのは infra block のフィールドの集合で、merge の経路ではない）。「情報が消える場所の扱い」には印を付けない。テストが回すのは `mergeInfraBody` を通る 2 経路で、merge の経路はコードが持つ閉じた集合ではない。名指しの import も同じ `mergeInfraBody` を通るが、この表は回さない。import の形の組み合わせは `packages/core/src/fs/import-arrival.test.ts` が持つ（[[TPL-4048]]）
- `packages/core/src/fs/infra-reopen-properties.test.ts`：ブロック自身の値の決め方（#4234）。top-level と system 内の `database` で、entry が空の宣言のとき全部が埋まること、2 段下と 1 段下では import の順によらず 1 段下が勝ち並びも変わらないこと、同じ距離なら先の import が勝つこと、パラメータと path import、import したファイル自身のブロックが変わらないことを assert する。形は手で並べた一覧なので、印は付けない
- `packages/core/src/fs/import-resolver.test.ts` の "S4.5: same-id infra reopen ..." 系ケース
- 同ファイルの "keeps ... differ in kind or label (#2780)" 2 件（system reopen / named import 経路のエッジ identity）
- `packages/i18n/src/render-diagnostic.test.ts` の `renderDiagnostic — i18n coverage for every DiagnosticCode`：`infra-redeclared-across-files` / `infra-leaf-redeclared-silently` を含む全コードの en / ja 文言が空でなく、kind と id（`database` / `OrderDB` など）を本文に出すことを固定する（診断の文言）
- `packages/lsp/src/diagnostics.test.ts` の `computeDiagnostics — resolver warnings (.krs)`：info register の診断が LSP に `Information` severity で届き、warning 系は `Warning` のままであることを固定する（例は単一文書で出せる `domain-dispersal` / `shared-infra-fan-in`。複数ファイルを要する `infra-redeclared-across-files` そのものは LSP 側では検査していない）

## 派生元 spec

- `docs/spec/syntax.md` §「Multi-file import semantics」 S4.5
- ADR-1381（spec の根拠）
- [ADR-1386](../adr/1386-style-prescription-stance.md)（info severity 採用の経緯。元の設計 doc は #1392 で ADR に昇格し削除済み）
