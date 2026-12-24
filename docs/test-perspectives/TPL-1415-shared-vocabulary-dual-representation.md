---
id: TPL-1415
title: "同一語彙を複数の表現で持つときは片方更新による静かな drift を検証する"
status: active
date: 2026-05-19
applicable_to:
  - "同じマッピング / 語彙を 2 つ以上の表現（CSS 文字列と関数、enum とラベルマップ、スキーマと型定義 ...）で重複して持つコード"
  - "片方が描画に、もう片方が別の表示面 / 別経路の解決に使われ、両者の一致がユーザーに見える形で要求される場合"
  - "新しいメンバー（kind / variant / enum 値）の追加が複数ファイルの同時編集を必要とする構造"
discovered_from:
  - issue: "#1415"
  - issue: "#1856"
  - root_cause_file: "packages/core/src/builtins/icon-theme.ts"
  - root_cause_file: "packages/core/src/builtins/annotation-badge-rules.ts:ANNOTATION_LABEL_KEYS"
  - root_cause_file: "packages/app/src/components/icon-consistency.test.ts"
related_to:
  - TPL-1094
  - TPL-1001
topic: renderer
scope:
  packages:
    - core
    - app
---

# TPL-1415: 同一語彙を複数の表現で持つときは片方更新による静かな drift を検証する

## 観点

同じマッピング（`(kind, tags) → icon name` など）を 2 つ以上の表現で重複して
持つとき、片方だけ更新されてもコンパイルは通り、テストも個別には通る。
ずれは「2 つの表現を同じ入力に通すと違う結果が出る」という形でしか現れない。

新しいメンバーを足すときに **全表現を同時に更新する**こと、そして
**全表現が同じ入力に対して同じ結果を返す**ことをテストで固定する。

具体例（#1415）: Icon Mode のアイコン語彙は当初 `ICON_THEME_STYLE_SOURCE`
（CSS 文字列）と `iconNameForNode`（関数）の 2 表現で重複して持たれていた。
CSS だけに新 variant を足すと Outline view が古いアイコンを出し続け、Icon Mode
と Outline が静かに食い違う。この具体例は #1445 で単一真実源化して解消済み
（下記「既知の対処パターン」参照）— 観点としては今後の同型コードに対して有効。

## 想定される失敗モード

- CSS（または片方の表現）にだけ新しい kind / variant を追加し、もう片方の
  関数 / マップを更新し忘れる。型エラーにならず、追加した側のテストは通る。
- 表示面 A（renderer）と表示面 B（Outline / legend / export 等）が同じ
  ノードに別のアイコン・別のラベルを出す（cross-surface drift —
  [TPL-1001]）。
- enum に値を足したが対応するラベルマップ / switch 分岐を足さず、`undefined`
  や fallback が表示される（[TPL-1094] の派生形）。
- 同じ語彙のユーザー向けラベルが表現ごとに別の文字列・別の言語で定義される。
  2026-06-10 の spec 適合性監査では `@deprecated` のバッジラベルが
  `default-style.ts`（"廃止予定"）/ `reference-data.ts`（en: "Deprecated", ja: "非推奨"）
  の 3 表記に分かれ、en ロケールでも SVG 上は日本語バッジが出る状態だった。

## チェックリスト

同一語彙を複数表現で持つコードを追加・変更するとき:

- [ ] 表現が複数あること、どれが真実源（または相互ミラー）かをコメントで明示したか [judgment]
- [ ] 新メンバー追加時に「全表現を更新せよ」と分かる導線（コメント / TPL 参照）があるか [judgment]
- [ ] 全表現が同じ入力に対し同じ結果を返すことを検証するテストがあるか（理想は表現の網羅を 1 つのソースから駆動する parity テスト） [judgment]
- [ ] その parity テストが両表現の **key 集合の和（union）** を突き合わせているか — 片側の keys だけを反復し、もう片側にしか無い member を暗黙に除外すると、その member を足した drift が静かに通る（#1856: `icon-consistency.test.ts` が panel 側 keys のみ反復し、renderer にしか無い kind の追加を検出できなかった。既知の gap は明示的な allowlist に固定し、新規の片側追加は必ず落とす）
- [ ] 解決順序（first-match-wins / cascade last-wins など）が表現間で一致しているか
- [ ] Icon Mode の語彙では、複数の variant タグを持つノードの icon を、カスケード（resolver が
      負けた variant の出荷側ルールを外した後）と `iconNameForNode` が同じに選ぶか。 [guard: `packages/core/src/builtins/icon-theme.test.ts`]

## 既知の対処パターン

- 真実源を 1 つに定め、他の表現をそこから生成する。icon-theme は #1445 で
  `ICON_RULES` を真実源とし `ICON_THEME_STYLE_SOURCE`（CSS）と `iconNameForNode`
  をそこから導出する形に移行済み — 編集箇所が 1 つになり drift が構造的に
  起こらなくなった。
- 単一真実源化が未着手の間の暫定策としては、両表現を同一ファイルに co-locate
  し、相互参照コメントと本 TPL への参照でフェンスする（#1415 で採用）。

## 関連テスト

- `packages/core/src/builtins/icon-theme.test.ts` — 真実源 `ICON_RULES` を
  網羅入力とし、そこから生成した `ICON_THEME_STYLE_SOURCE` と `iconNameForNode`
  が全エントリで一致することを検証する parity テスト。
  `a multi-variant node is drawn by its first variant tag` は、`iconNameForNode` が描く kind の
  タグ付き規則をすべて（scope を問わず）集め、variant タグ単独・順序付きの組・先頭を繰り返した組・全部を正逆の順で
  icon mode の `resolveStyles` と突き合わせ、shape mode でも最初のタグ単独と同じ形になることを見る。variant を足すと
  組が増え、順序の規則を片方だけ変えると落ちる（チェックリスト 6 項目目）。#3775 までは複数 variant の `resource` が
  カスケードで後に宣言された variant を描き、`CASCADE_ORDER_KINDS` で免除していた。いまは resolver が負けた variant の
  出荷側ルールをカスケードの前に外すので（`packages/core/src/resolver/variant-rules.ts`）、免除は無い。5 項目目は語彙ごとに表現の組が違い、組の閉じた集合が無いので印なし
- `packages/core/src/builtins/default-style.test.ts` — builtin シートの
  アノテーションバッジラベルが `reference-data.ts` の en ラベルと一致する
  parity テスト（#1508 で badge ルールを reference-data から生成する形に
  移行し、@deprecated の 3 表記問題を構造的に解消）。
- `packages/app/src/components/icon-consistency.test.ts` — panel の
  `KIND_TO_ICON_NAME` と renderer の `ICON_THEME_STYLE_SOURCE` を **両 key
  集合の和** で突き合わせる cross-surface parity テスト。renderer-only kind
  は `KNOWN_PANEL_GAPS` allowlist に明示したものだけ許容し、新規の片側追加
  （panel-only / renderer-only いずれも）を落とす（#1856 で intersection-only
  から union へ是正）。
- `packages/core/src/resolver/warnings.test.ts` — `tag-not-builtin` /
  `annotation-not-builtin` の register と `REFERENCE_DATA` の parity。
  `stays silent for every builtin annotation` は `REFERENCE_DATA.annotations`
  から入力を生成して builtin 追加時の取りこぼしを落とし、
  `allows every tag in the spec's System-assigned tags table (dual-representation guard, TPL-1415)`
  は spec の System-assigned tags 表と register を突き合わせる。
- `packages/core/src/builtins/reference-spec-sync.test.ts` — `docs/spec/*.md`
  の表と `REFERENCE_DATA` という同一語彙の 2 表現を突き合わせる parity テスト
  （spec → reference の片方向 subset。向きの選択は TPL-1296）。
- `packages/app/src/components/krs-monarch-language.test.ts` — app のエディタの
  色分けが lexer のキーワードとずれないこと（#3795）。キーワードは lexer の
  `KRS_KEYWORD_NAMES` から取り、テストは全キーワードを実際にトークン化する。
  lexer に無いのに色付く語は `store` だけに固定する。
- `packages/core/src/builtins/reference.test.ts` — `lists exactly the icons core registers, each with the declaration that draws it`
  が、reference の一覧（`docs/spec/style.md` の表とアプリの reference の元）と、レジストリに入る組み込みアイコンの
  名前集合を両方向で突き合わせる（#2858）。

## 派生元 spec

- [`docs/spec/i18n.md`](../spec/i18n.md) — core 節「組み込みアノテーションバッジのラベル」（ラベルの単一情報源は reference-data で、注入はそこからの生成で行う）
- [`docs/spec/tags-annotations.md`](../spec/tags-annotations.md) — shape タグ節（infra sub-resource kind `table` / `queue-item` / `bucket` と shape タグ `[table]` / `[queue]` / `[storage]` は同じ語彙の 2 表現。`INFRA_SUB_KIND_TO_TAG`（`packages/core/src/resolver/style-resolver.ts`）が dot 記法 resource の shape を infra kind から推論するため、両表現は整合し続ける必要がある）
- [`docs/spec/syntax.md`](../spec/syntax.md) — Infra layer 節（同上。infra leaf kind を追加・変更するときは shape タグ集合・shape registry・推論マップを同時に更新する）
- [`docs/spec/style.md`](../spec/style.md) — 「Built-in icons」節（組み込みアイコンの名前の表。spec・アプリの reference・レジストリは `builtin-icons.generated.ts` の 1 つから出す）
