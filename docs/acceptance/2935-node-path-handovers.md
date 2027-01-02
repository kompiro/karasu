---
type: product
---

# AT: 同じ id のノードが 2 つあっても、アウトライン・ジャンプ・カーソル・コンテナのクリックは指したノードに着く（#2935）

- **日付**: 2026-12-25
- **関連 Issue**: [#2935](https://github.com/kompiro/karasu/issues/2935)
- **Related TPLs**: [TPL-2818](../test-perspectives/TPL-2818-cross-view-handover-carries-receiver-id-space.md)（ビューをまたぐ手渡しは受け手の id 空間で）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id のカードが 2 枚あるときの着地点）、[TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)（bare id の勝者は変えない）
- **対象ファイル**: `packages/app/src/utils/node-card.ts`（ノードのパスとカードの突き合わせ）、`packages/app/src/hooks/`（アウトライン・ジャンプ・ホストのカーソル・ビューの間の移動）、`packages/core/src/view/declared-node.ts`（宣言したファイルの中の行）、`packages/core/src/view/deploy-view-extract.ts`（コンテナが realize するノードのパス）、`packages/lsp/src/` と `packages/vscode/src/`（カーソルとジャンプ）
- **設計 (ADR)**: [ADR-2935](../adr/2935-node-path-handovers.md)

> [#2917](https://github.com/kompiro/karasu/issues/2917) でカードは自分のノードのパスを持ったが、アウトライン、エディタへのジャンプ、VS Code のカーソル、deploy コンテナのクリックは bare id を渡していた。`Admin.Api` を選んでも `Shop.Api` に着いていた。
>
> permalink と、URL から復元したハイライトは bare id のままで、この AT の対象ではない（AT-2917 の AC-8）。

## 入力

```krs
system Shop { service Api { domain Orders {} } }
system Admin { user Buyer { label "Buying desk" description "Places the orders" } service Api { domain Audit {} domain Buyer {} } Buyer -> Api }
organization Org { team Ops { owns Admin.Api } }
deploy prod { oci b { realizes Admin.Api } }
```

## 受け入れ条件

### AC-1: アウトラインの行は、自分のノードを指す

- [x] AT-A: `Admin` の `Api` の行を選ぶと、`Admin.Api` のカードだけが光り、その行だけが選択中になる

  > ✅ Automated — `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `an Outline row highlights and marks its own node alone`

- [x] AT-B: その行をダブルクリックすると `Admin.Api` の中が開く

  > ✅ Automated — `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `a double click on an Outline row drills into its own node`

### AC-2: ジャンプは、カードのノードを宣言したファイルと行に着く

- [x] AT-C: `Admin.Api` のカードを Cmd/Ctrl+クリックすると、`admin.krs` の `service Api` の行が開く

  > ✅ Automated — `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `Ctrl/Cmd+click opens the file and the line of the card's own node`

- [x] AT-D: `Admin.Api` を開いて、外側の `Buyer` を Cmd/Ctrl+クリックすると、`Admin` の `Buyer` の行が開く

  > ✅ Automated — `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `Ctrl/Cmd+click on the user outside an opened service opens its file`

- [x] AT-O: 開いた service の中に同じ id の `domain` があっても、外側の `Buyer` の ⓘ を押すと `user` の詳細が開き、「Jump to editor」で `Admin` の `Buyer` の行が開く。その `domain` を消した変更を compare で見ているときも、詳細が開く

  > ✅ Automated — `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `the ⓘ of that user opens its details, whose jump opens its file` ／ `packages/app/src/components/PreviewPane.test.tsx` › `opens them in a compare where the domain of its id was removed (#4346)`

- [x] AT-Q: 同じ compare で、消えた `domain` のカードをクリックしても、同じ id の `user` の詳細は開かない

  > ✅ Automated — `packages/app/src/components/PreviewPane.test.tsx` › `opens none for a removed domain, not even those of the user of its id (#4346)`

- [x] AT-E: import で system の中に置かれた top-level の `service` でも、宣言した行に着く

  > ✅ Automated — `packages/app/src/utils/find-node-line.test.ts` › `finds the node at a model path, and the import's own copy of it (#2935)`

### AC-3: カードのパスがモデルのパスと違っても、同じノードに着く

- [x] AT-F: `resource`、top-level のノードの子、外側の `user` のカードも、モデルのノードと両方向で引ける（複数の usecase が使う `resource` のカードは、宣言順で最初のものになる）

  > ✅ Automated — `packages/app/src/utils/node-card.test.ts` › `with %j open, names a node of the model that finds the same card` ／ … › `with %j open, finds the card of %j`

- [x] AT-G: ノードのカードが画面に無いとき、同じ id の別のカードは光らない

  > ✅ Automated — `packages/app/src/utils/node-card.test.ts` › `finds nothing for a node off the canvas, though its id is on it`

- [x] AT-M: 別の service の `domain` を写した ghost のカードも、写しているノードとして光り、そのノードの宣言に飛ぶ。同じ id の `service` とは取り違えない

  > ✅ Automated — `packages/app/src/utils/node-card.test.ts` › `stands for the domain it shows, and not for the service of its id` ／ … › `jumps to the domain it shows`

- [x] AT-R: 開いた service を呼び、そこから呼ばれてもいる service は両側に 1 枚ずつ描かれる。そのノードを指すと 2 枚とも光る

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `highlights both cards of a service that calls the one on screen and is called by it (#4347)`

- [x] AT-P: ghost のカード（別の service の `domain`、別の system の `service`）の ⓘ を押すと、写しているノードの詳細が開く。同じ id の別のノードの詳細は開かない。カードそのもののクリックは [AT-4366](4366-ghost-click.md)

  > ✅ Automated — `packages/app/src/components/PreviewPane.test.tsx` › `opens the details of the node it shows from its ⓘ: %s`

### AC-4: deploy と org からの移動も、名指したノードに着く

- [x] AT-H: 修飾か絞り込みの参照のコンテナをクリックすると、そのノードのカードだけが光る

  > ✅ Automated — `packages/e2e/tests/at-2818-cross-navigation-id-space.spec.ts` › `a qualified container lights the node it realizes, not the first of its id (#2935)` ／ … › `a narrowed ref lights the node it realizes, not the first of its id (#2935)`

- [x] AT-I: 複数のノードをまとめて指す参照と、service の中の `domain` を realize するコンテナは、パスを持たない

  > ✅ Automated — `packages/core/src/renderer/deploy-renderer.test.ts` › `names the node of a %s reference by its path`

- [x] AT-J: `owns Admin.Api` のボタンは `Admin.Api` を開く

  > ✅ Automated — `packages/e2e/tests/at-2935-node-path-handovers.spec.ts` › `a qualified owns opens the node it names`

### AC-5: VS Code のカーソルは、いまいる宣言のノードを光らせる

- [x] AT-K: `admin.krs` の `Api` の中にカーソルを置くと、`Admin.Api` のカードだけが光る

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `highlights the node declared where the host's cursor is, among nodes of one id (#2935)`

- [x] AT-L: 1 つの宣言が 2 つの system に載るときは、これまでどおり id で最初のカードが光る。モデルのどのノードにもならなかった宣言も同じ

  > ✅ Automated — `packages/app/src/utils/node-card.test.ts` › `names none for a service two systems hold, or a file outside the model` ／ … › `names none for a node left out of the model, though a sibling's child has its id`

- [x] AT-N: カーソルのあるファイルに切り替えた直後でも、コンパイルが終わればそのノードが光る。利用者がハイライトを消した後は光り直さない

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `keeps the highlight when the host switches to the file the cursor is in (#2935)` ／ `packages/app/src/hooks/useHostHighlight.test.ts` › `does not light it again once the user has %s it` ／ … › `lights it again when opening the file cleared it, and corrects it after the compile (#2935)`

## 手動確認

N/A — 自動テストですべて覆っている。
