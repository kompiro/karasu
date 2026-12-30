---
type: product
---

# AT: その場で展開した service の中に、同じ id のカードと並ぶ domain を描く（#4383）

- **日付**: 2026-12-27
- **関連 Issue**: [#4383](https://github.com/kompiro/karasu/issues/4383)
- **関連 ADR**: [ADR-1815](../adr/1815-expand-container-in-place.md)（その場の展開）、[ADR-2917](../adr/2917-multi-system-root-same-id-nodes.md)（同じ id のノードをパスで見分ける）
- **Related TPLs**: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)（キーが見分けるべきものをすべて含む）、[TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md)（同じ id の要素が 1 枚の図に 2 つあるとき、着く先を決める）
- **対象ファイル**: `packages/core/src/view/expanded-services.ts`、`packages/core/src/view/ghost-key.ts`、`packages/app/src/components/focus-canvas/edge-selectors.ts`

> 図はカードを id 1 つで見分けていた。展開した service の domain が、その service・user・隣の service・別の展開した service の domain と同じ id を持つと、線が domain に届くか、どちらかのカードが消えていた。id がかぶる domain だけに、図の中で使うキーを持たせる。

## 受け入れ条件

### AC-1: id がかぶっても、かぶらないときと同じ図になる

- [x] AT-A: domain の id が、その service・user・隣の service のどれと同じでも、カードと線の位置は、かぶらない id のときと変わらない

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `is drawn like any other domain when it has the id of %s`

- [x] AT-B: service への線は、同じ id の domain ではなく、service の枠で終わる

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `ends the service's edges on its frame`

- [x] AT-C: 展開した 2 つの service が同じ id の domain を持つとき、両方が描かれ、それぞれ自分の service の注釈を受け継ぐ

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `draws both domains of one id when two services are expanded`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives each card the annotation of its own service`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives the annotation of a service to its own domain only, not to a card of the same id`

- [x] AT-D: チーム別・boundary 別のグループ化、その折りたたみ、facet の選択、カードのボタンを使っても、SVG はキーの属性を除いて、かぶらない id のときと同じになる

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `a domain %s`

- [x] AT-I: `system` のないモデルで service を展開しても、枠、その service への線、閉じるボタン（⊖）が描かれる

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `has its frame, its edges and its control with a domain %s`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives the panel the metadata of the domain by the path of its card`

### AC-2: モデルに書いた id は変わらない

- [x] AT-E: カードの名前、`data-node-id`、エッジのスタイル指定はモデルの id のまま。キーの属性は id がかぶるカードとその線だけに付く

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `keeps the ids of the model in the SVG, and adds the key the card goes by`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `adds no key where every id is free`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `styles the domain's edge by the id the model writes, and only that edge`

- [x] AT-J: キーが、図の中のほかの名前（表のラベル、別の system からの線の端）と取り違えられない

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `does not draw the label of a table with the same path`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `is not the end of an edge from another system`

### AC-3: カードを読む機能が 2 枚を取り違えない

- [x] AT-F: Relations は、user には user の線だけ、domain には domain の線だけを出し、カードに重ねたときも、そのカードの線だけを残して他を薄くする

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `tells a user from a domain with its id in an expanded service (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › `shows the user its own relations beside a domain %s`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/build.test.ts` › `leaves the edges on the frame out of the relations of a domain with its id`

- [x] AT-G: 詳細パネルが読む情報は、パスごとに user と domain で分かれる

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives the panel the metadata of the domain and of the user, each by its path`

- [x] AT-H: 比較モードで、同じ id の user が増えても減っても domain は変更なしのままで、削除された domain は自分のパスで示される

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `leaves the domain unchanged when a user with its id is %s`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `names a removed domain by its own path`

- [x] AT-K: 比較モードで、図の system が 1 つなら、削除された domain は service の枠の中に描かれ、削除された service への線も残る。domain がすべて増えた、または減った service は、枠だけで描かれる。system が 2 つのモデルをすべて消しても、domain は削除として示される

  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `keeps the frame of a removed service, for its domains and the lines to it`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `draws a service that %s all its domains as its frame alone`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `holds a removed domain in the frame of its service`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `draws an added service as a card, though another system had one of its id to expand`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `marks the domains removed when the whole model of two systems is`

- [x] AT-L: Relations とパネルを開いたまま、ほかの service を展開しても、同じ id の user を足しても、見ているノードは入れ替わらない。system の名前を変えても、どの system にもない service の階層で別のノードを足しても開いたままで、同時に同じ id の user が消えても見ているノードを追う。見ているノードが図から消えたら、同じ id の別のノードには移らず、Relations もパネルも閉じる。1 回の描き直しで、別の system に同じ id のノードが増えたときも閉じる（#4414）。別の図に移ったときも閉じる。展開して枠になった service のパネルは、Relations ボタンなしで残る

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `stays on its node when a new card takes the node's key (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `stays on its node when the system is renamed or wrapped around it (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `follows its node through a rename of the system that %s (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `stays on a node of a renamed system when another system gets one of its id`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `follows a rename of a system that has a service of its id, with a domain like the node`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps the panel of a service that is expanded in place, without Relations`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps the panel of an expanded service when its system is renamed or wrapped around it`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes when a node outside a system is replaced by another`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `does not open again, on that node or on another of its id, once its node is gone`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes the panel and Relations when the pane moves to another diagram`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes when its node goes and another system, which %s, gets its id`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes when its system goes and one that was there gets its id`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes when one system is renamed and another taken away, and either node may be its own`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps Relations on its node, not on the removed one at its old path, when a system is put around it`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `stays open on the level of a service outside a system when %s`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `does not move from a removed node to %s (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `offers a ghost's Relations, and closes on another domain with its id (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `tells the two ghosts of one node apart by their keys (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `follows the panel's node when its system is renamed`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes the panel for good when its node is drawn as removed`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `offers no Relations of a removed node whose place an expanded service took`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `offers Relations for a card with the id of a removed one in another system`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `stays on its ghost of the two when the keys change (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `stays on its ghost of the two when that gets its first line out (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps Relations in the panel when the system around the node goes away (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `closes the panel and Relations of a domain when another service replaces its own (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/PreviewColumn.test.tsx` › `keeps the details of a node open when its system is renamed (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `opens nothing for a highlighted node with no card, though another card has its id (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps focus in the canvas when an edit takes the Back button away (#4383)`
  >
  > ✅ Automated — `packages/e2e/tests/at-4383-back-button-goes-away.spec.ts` › `the canvas keeps the focus when an edit takes the Back button away (AT-L)`

- [x] AT-M: 2 つの system に同じ id の service があるとき、Relations とカードへのホバーは、そのカードの線だけを扱う（#4411）。system をまたぐ線は、両端のカードの線として扱う

  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `offers Relations for a card with the id of one in another system (#4383)`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `keeps only the lines of the hovered card lit, not of one with its id in another system`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives the second card a key, and its own lines the same key`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `adds no key where the systems share no id`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives the card its key at the near end of a line to another system`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `gives each card a key of its own when a service is expanded too`
  >
  > ✅ Automated — `packages/core/src/compile/expanded-same-id.test.ts` › `names the card at the far end of a line to another system, its id %s`
  >
  > ✅ Automated — `packages/app/src/components/focus-canvas/FocusCanvas.test.tsx` › `shows a line between two systems in the Relations of both its cards`
