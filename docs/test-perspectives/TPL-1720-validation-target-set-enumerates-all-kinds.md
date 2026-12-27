---
id: TPL-1720
title: "cross-reference 検証の valid-target set は spec が許す全 kind を列挙し、重複する集合は同期させる"
status: active
date: 2026-06-23
applicable_to:
  - "`realizes` / `owns` / `handles` など他ノードの id を指す参照の解決可否を判定する valid-target set を構築するとき"
  - "新しい論理ノード kind（client / 将来の kind）を first-class node に追加するとき"
  - "同じ参照関係について parser と resolver が別々に valid-id 集合を持つとき（#1720 の INDEXED_KINDS と detector が実例）"
discovered_from:
  - issue: "#1720"
  - issue: "#2408"
  - issue: "#4334"
  - root_cause_file: "packages/core/src/resolver/realizes-owns-warnings.ts"
related_to:
  - TPL-907
  - TPL-1296
topic: resolver
scope:
  packages:
    - core
---

# TPL-1720: cross-reference 検証の valid-target set は spec が許す全 kind を列挙し、重複する集合は同期させる

## 観点

`unresolved-realizes` / `invalid-owns` のような cross-reference 検証は、「参照先 id が valid なノードか」を
**列挙した kind の集合（valid-target set）** で判定する。この集合に spec が許すはずの kind が 1 つでも抜けていると、
**正当な参照が false-positive warning になる**。[TPL-907](TPL-907-cross-reference-validation.md) は
「参照プロパティを追加したら validator を付ける」という観点だが、本 TPL はその逆 ——
**既存の validator が target kind を取りこぼす**失敗モードを扱う。

この観点を起こした #1720 の時点では、同じ参照関係の解決集合が **複数箇所に重複** していた:

- `detectUnresolvedRealizes`（resolver）が持っていた id の集合
- `detectInvalidOwns`（resolver）が持っていた id の集合
- parser `buildNodePathIndex` の `INDEXED_KINDS`（`owns-target-not-found` 用 — #2082 以降はこの用途から外れた）

これらは互いに独立した列挙で、共有の source-of-truth が無かった。新しい論理 kind を first-class node に
追加したとき、**一部の集合だけ更新して残りを忘れる**と、resolver は通すのに parser が warn する（あるいはその逆）
という非対称が生じる。#1720 では `client` が 3 集合すべてから抜けており、図は描けるのに 3 種類の warning が出ていた。

**この観点は「全 kind を足したか」だけでは閉じない — 列挙そのものを 1 つに畳むまで再発する。**
#2408 が実例: #1720 は 3 集合すべてに `client` を足したが、集合は 3 つのまま残った。その後 infra が
`owns` 対象になったとき `detectInvalidOwns` だけ取り残され、`owns <database>` は存在検査を通るのに
「所有できない kind」と警告される状態が残った。`owns` 側は `OWNS_TARGET_KINDS`（`types/ast.ts`）に
畳んで解決した。`realizes` も同じ列挙を `REALIZES_TARGET_KIND_SET` として読み、parser と resolver の判定は
どちらもこれを引く。**畳めない場合（意図的に集合が違う場合）は、違う理由をコメントに書き、両集合の関係を
テストで固定する** — `owns` では「resolution ⊇ presentation」を `owner-affordance-kinds.test.ts` が
assert している（presentation が狭いのは infra の図形にチップが載らないという別の理由）。

## 想定される失敗モード

- **図は正しく描けるのに warning だけ出る** — レンダラ（deploy-view-extract / org-renderer）は id でグルーピングするので
  valid-target set と独立に描画してしまい、検証だけが実態に追従していない不整合に気づきにくい
- ユーザーは warning を消すために正当なモデリング（`realizes Web` / `owns Web`）を削るしかなくなる（hato ドッグフーディングで実発生）
- parser と resolver で valid-id 集合がずれ、「resolver は OK だが parser が warn」のような切り分け困難な非対称が出る
- 同じ解決（bare `resource` → `entity`）を使う検査が、解決の対象にする範囲をそれぞれ組み立て、片方だけトップレベルの `domain` を入れ忘れる。同じ参照が `cross-domain-store-access` では解決し、`shared-infra-fan-in` では解決しなかった（#4334）。範囲は `storeScopes`（`packages/core/src/resolver/sharing-warnings.ts`）の 1 か所で作る
- 新 kind 追加時、片方の集合だけ更新して回帰テストが kind 網羅していないと、抜けがすり抜ける

## チェックリスト

valid-target set を構築・変更するとき、以下を確認する:

- [ ] valid-target set が **spec（`docs/spec/syntax.md`）が realize / owns 可能と定める全 kind** を列挙しているか（service / domain / client / infra …）。subset で済ませていないか
- [ ] 同じ参照関係について **複数箇所に valid-id 集合がある**なら、**列挙を 1 つの定数に畳んだか**（`types/ast.ts` の `OWNS_TARGET_KINDS` が `owns` の実装例）。「すべてに同じ kind を足す」で済ませると、次に kind が増えたとき同じ取り残しが起きる（#2408）
- [ ] 畳まずに集合を分ける場合、**分ける理由をコメントに書き、集合間の関係をテストで固定したか**（例: resolution ⊇ presentation を `owner-affordance-kinds.test.ts` が assert）
- [ ] **system 内に nest した kind** と **top-level 宣言（`file.clients` 等）** の両方を集合に入れたか
- [ ] 反対方向のテスト（**正当な参照に warning が出ない**）を、追加した kind について parser・resolver の両レイヤーで入れたか
- [ ] レンダラが既に id ベースで描いている場合、検証を実態（描画される＝有効）に合わせたか。逆にレンダラを検証に合わせて描画を削る後退をしていないか [judgment]

## 既知の対処パターン

- 新しい論理ノード kind を first-class node にする PR では、まず `packages/core/src/types/ast.ts` の共通定数に新 kind を加えるかを決め、次に `grep -rn '"service"' packages/core/src/resolver packages/core/src/parser` 等で、`INDEXED_KINDS` のように**定数を通らず既存 kind を列挙している箇所**が残っていないかを洗い出す
- valid-target kind の列挙は `types/ast.ts` の共通定数（`OWNS_TARGET_KINDS`、`REALIZES_TARGET_KIND_SET`）に置き、parser / resolver は同じ定数を参照する。`owns` と `realizes` の片方だけが許す kind ができたら、同じ配列を共有するのをやめて別の配列に分け、理由をその場に書く
- 回帰テストは kind を網羅する（service だけでなく client / domain / infra それぞれの positive ケース）

## 派生元 spec

- `docs/spec/syntax.md` / `docs/spec/syntax.ja.md` — §Writing physical diagrams（`realizes` の対象 kind）, §team node（`owns` の対象 kind）, §`entity` declaration（bare `resource` の解決先に `entity` を追加。resource→store の target set を `deriveInfraEdges` / `detectSharedInfraFanIn` / `detectUnassignedResources` で同期する）
- 関連決定: [ADR-1720](../adr/1720-client-realize-owns-target.md)（client を realizes / owns の valid-target に追加）
- `docs/spec/syntax.md` / `docs/spec/syntax.ja.md` — §Referencing a client storage from a usecase (experimental)（`<Parent>.<Child>` の解決先に client の storage を追加。infra の leaf と合わせて `indexPhysicalTargets` の 1 つの index と `resolvePhysicalRef` の 1 つの関数にし、検証・label・matrix・coverage・LSP がその結果だけを読む。#3794）

## 関連テスト

- `packages/core/src/view/client-storage-readers.test.ts` — client に解決した参照を、派生エッジ・fan-in・cross-domain store access が infra と扱わないこと（infra ブロックと client が同じ id の場合を含む。#3794）
- `packages/core/src/resolver/warnings.test.ts`（`unresolved-realizes` / `invalid-owns` の client positive ケース）
- `packages/core/src/parser/parser.test.ts`（`owns-target-not-found` の client positive ケース）
- `scripts/reference/gen-docs.test.ts`：`docs/spec/syntax.md` / `syntax.ja.md` の `owns` と `realizes` の対象 kind の表（`gen:reference:owns-target-kinds` / `realizes-target-kinds`）は `OWNS_TARGET_KINDS` / `REALIZES_TARGET_KIND_SET` から `scripts/reference/gen-docs.ts` が生成し、テストが生成結果と commit 済みの spec の一致を assert する。定数に kind を足すか外すと、spec を生成し直すまで CI（`test:scripts`）が落ちるので、spec と検証の集合は食い違えない。チェックリスト 1 項目目には印を付けない。spec がこの定数から作られるので、テストは集合が足りないことを見つけられない（ADR が許した kind を定数に足し忘れても、spec ごと抜けたまま通る）。`handles` のように別の対象集合を持つ relation も表に入っていない
