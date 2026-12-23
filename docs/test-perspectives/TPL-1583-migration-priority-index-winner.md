---
id: TPL-1583
title: "1:1 index は migration 共存の重複から @migration_target を勝者に選ぶ — 全 index で一貫させる"
status: active
date: 2026-06-15
applicable_to:
  - "同一 ID / 同一被所有ノードが複数経路から到達しうる 1:1 の index を新規に構築するとき（nodePathIndex / ownerIndex など）"
  - "migration 共存（@migration_target / @deprecated）の最中に「主」を 1 つ選ぶ必要があるロジックを追加・変更するとき"
discovered_from:
  - issue: "#1583"
  - issue: "#2550"
  - issue: "#2934"
  - root_cause_adr: "ADR-477"
related_to:
  - TPL-1386
  - TPL-1352
topic: core-concepts
scope:
  packages:
    - core
---

# TPL-1583: 1:1 index は migration 共存の重複から @migration_target を勝者に選ぶ — 全 index で一貫させる

## 観点

karasu は逆コンウェイ戦略の過渡期（移行元 → 移行先の引き継ぎ中）に、同じものが
2 箇所に属する状態を **事実として描く**（[[TPL-1386]]）。一方、内部の
索引は 1:1 のものが複数ある:

- `nodePathIndex`（`Map<nodeId, path[]>`）— 同名 domain がどの service に属するか
- `ownerIndex`（`Map<nodeId, teamId>`）— あるノードの主オーナー team。主を選ぶのは organization を含むキーの
  `ownerTeamKeys` で、`ownerIndex` はそこから導く（#4237）

これらが migration 共存の重複に出会ったとき、**主**を 1 つ選ぶ規則は全 index で
同一でなければならない:

1. `@migration_target`（移行先）が勝つ（priority 2）
2. 無印が次（priority 1）
3. `@deprecated`（移行元）が負ける（priority 0）
4. 同 priority の tie は **first-wins**（最初の宣言を保持）

この規則は parser の `migrationPriority()` helper に集約し、各 index 構築箇所
（`buildNodePathIndex` / `buildOwnerIndex`）はこれを共有する。新しい 1:1 index を
足すときも同じ helper を使う。

## 想定される失敗モード

- **index ごとに規則がずれる**: ある index は first-wins、別の index は
  `@migration_target` 優先、という非対称が生まれる。ユーザーから見ると「カードの
  オーナーは移行先なのに、ナビゲーションは移行元に飛ぶ」のような一貫しない挙動になる。
- **priority のハードコード重複**: `migration_target ? 2 : deprecated ? 0 : 1` の
  三項を各所にコピペすると、新しい migration アノテーション（将来）を足したときに
  片方だけ更新され静かに drift する（[[TPL-1415]] と同型の dual-representation drift）。
- **tie 規則の取りこぼし**: 同 priority のとき「後勝ち」にしてしまうと、宣言順を
  変えただけで主が入れ替わり、差分が不安定になる。
- **継承の混同**: domain は親 service のアノテーションを継承して priority を決めるが、
  team の owns は「宣言した team 自身」で決める（継承しない）。index ごとに継承の
  有無が異なる点を取り違えると誤った勝者を選ぶ。

## チェックリスト

新しい 1:1 index、または migration 共存の「主」選択ロジックを追加・変更する PR を出す前に:

- [ ] 勝者選択に `migrationPriority()`（または同等の単一 helper）を使っているか。
      三項のコピペになっていないか
- [ ] `@migration_target` が勝ち、`@deprecated` が負け、tie が first-wins になっているか
- [ ] 重複が起きても info 診断（`duplicate-owner-assignment` / `domain-dispersal`）は
      引き続き発火し、severity が error に戻っていないか（[[TPL-1386]]）
- [ ] 継承の有無（domain=親 service を継承 / team=継承しない）を意識して priority の
      入力アノテーションを選んでいるか [judgment]
- [ ] 宣言順を入れ替えても勝者が変わらないこと（`@migration_target` が後置でも前置でも勝つ）を
      テストしているか
- [ ] per-node の Map を bare id キーで足すとき、1 ノードの値なら path キー（`nodePathRefId`）を
      primary にし、bare の見え方は `bareIdView(byPath, nodePathRanking)` で導いているか。
      id を持つノード全部の値（broadcast）なら、その旨を Map の doc comment に書いているか（#2934）

## 既知の対処パターン

- priority は `packages/core/src/parser/reference-validation.ts` の
  `migrationPriority(annotations)` に集約する。新 index は再実装せず同関数を呼ぶ
- index 構築時に「現在の主の priority」を併走 `Map` で持ち、より高い priority が来たら
  差し替える（`buildOwnerIndex` / `buildNodePathIndex` のインライン swap パターン）
- info 診断の文言は「採用した主」を事実先行で述べる（swap 後の値を読む）
- 1 ノードの値を持つ per-node Map（`nodeMetadata` / `nodeFileIndex` / style / diff 状態）は
  path キーの Map を primary にし、bare id の Map は `bareIdView()`（`parser/node-path.ts`）で
  `KrsFile.nodePathRanking` の順に導く。Map ごとに後勝ち・先勝ちを書き下さない（#2934）

## 関連テスト

- `packages/core/src/parser/parser.test.ts` — 重複 owns で `@migration_target` team が
  主になる（宣言順 前後 両方）/ `@deprecated` が負ける / 無印 tie は first-wins /
  info が依然発火するケース。domain 側は同名 domain の `@migration_target` が
  nodePathIndex の勝者になるケース
- `packages/core/src/renderer/multi-system-same-id.test.ts` — 同名 `Api` を持つ 2 system で、
  style・column hint・facet リング・metadata・file index・draw.io の cell・diff 状態がそれぞれ
  自分のノードの値になり、bare id の見え方が勝者になる（宣言順 前後 両方、tie、勝者が Map に居ない
  ケース）

## 派生元 spec

- `docs/spec/tags-annotations.md` §「Team contact convention」（team アノテーションと
  primary-owner 優先ルール）/ §「Migration annotations」（domain 側の共存ルール）
- `docs/spec/diagnostics.md` §「Identifier uniqueness」（`node-id-multiple-locations` の
  勝者規則。#2550 で collect-then-decide 化）
- ADR-477（deprecated-domain-migration-coexistence）、ADR-1566
  （duplicate-owner-assignment を info に下げる）
