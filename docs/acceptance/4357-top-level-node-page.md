# AT-4357: `system` の外にあるノードのページ

- **関連 Issue**: [#4357](https://github.com/kompiro/karasu/issues/4357)、[#4377](https://github.com/kompiro/karasu/issues/4377)

> `system` の外に書いた `service` などを開くと、カードのパスが擬似 system（`__unassigned__`）から始まり、パスをキーにした索引をどれも引けなかった。`boundary` と team の枠、facet の輪、担当が出なかった。パスから擬似 system の段を落とし、`system` の中に置いた同じノードのページと同じ図にする。

## 受け入れ条件

### AC-1: `system` の中に置いたときと同じ図になる

- [x] AT-A: `service`・`domain`・`database` のページで、中に書いた `boundary` の枠と、ファイル先頭の `contains Web.A` の枠が出る。外枠の名前を除いて、`system` の中のページと SVG が一致する

  > ✅ Automated — `packages/core/src/compile/top-level-canvas-scope.test.ts` › the page of a node outside any system (#4357) › frames a boundary $where on the page of a $kind

- [x] AT-B: team の枠と担当バッジ、facet の輪、折りたたんだ team と external のカードの輪も、`system` の中のページと一致する

  > ✅ Automated — `packages/core/src/compile/top-level-canvas-scope.test.ts` › the page of a node outside any system (#4357) › draws %s

- [x] AT-C: 同じ id のノードが `system` の中にもあるとき、カードは自分のスタイルと `column` で描かれる

  > ✅ Automated — `packages/core/src/compile/top-level-canvas-scope.test.ts` › the page of a node outside any system (#4357) › draws a card with its own style and column where a system has one of the same id

### AC-2: 比較・書き出し・詳細パネル

- [x] AT-D: 比較で消えたカードが、元の `boundary`・team の枠に戻り、facet の輪を持つ

  > ✅ Automated — `packages/core/src/compile/top-level-canvas-scope.test.ts` › the page of a node outside any system (#4357) › gives a card that a compare removed its %s back

- [x] AT-E: drill-down の書き出しと Show All Layers でも、枠と輪が出る

  > ✅ Automated — `packages/core/src/compile/top-level-canvas-scope.test.ts` › the page of a node outside any system (#4357) › frames and rings the page in %s

- [x] AT-F: カードの `data-node-path` は `Web.A` で、そのパスの詳細に担当 team が入る。そのパスで開くと同じノードに着く

  > ✅ Automated — `packages/core/src/compile/top-level-canvas-scope.test.ts` › the page of a node outside any system (#4357) › gives the details of a card its team, by the path on the card ／ `packages/core/src/compile/top-level-same-id-drill.test.ts` › a top-level node sharing its id with a system's child (#3113) › opens $card's children from its card on [$canvas]

### AC-3: `system` と同じ id のノードと混ざらない

`system Web` と、`system` の外の `service Web` が 1 つのモデルにあるとき。

- [x] AT-G: それぞれのページが、相手のいないモデルのページと一致する（枠・facet の輪・スタイル・`column`）

  > ✅ Automated — `packages/core/src/compile/top-level-system-id.test.ts` › a node outside any system that has the id of a system (#4357) › draws the page of each as if it were alone: %s

- [x] AT-H: 書き出しでも、カードは自分の facet の輪だけを持ち、`service Web` のカードは自分のページへつながる

  > ✅ Automated — `packages/core/src/compile/top-level-system-id.test.ts` › a node outside any system that has the id of a system (#4357) › rings each card by its own facet in %s ／ … › links the card of the service, and no other, to the service's level

- [x] AT-I: アプリで `service Web` のカードをクリックすると、`system Web` ではなく `service Web` のページが開く。そこで再読み込みしても同じページに着く

  > ✅ Automated — `packages/e2e/tests/at-3113-top-level-same-id-drill.spec.ts` › AT-4357 clicking a top-level service opens it, not the system of its id

- [x] AT-J: `owns Web.A` は末尾一致の仕様どおり、両方の `A` の担当になり、`owns-target-ambiguous` が出る

  > ✅ Automated — `packages/core/src/compile/top-level-system-id.test.ts` › a node outside any system that has the id of a system (#4357) › gives both nodes the team that owns a path they share, and warns

- [x] AT-K: 比較で `system Web` が片側にしかなくても、`service Web` は両側で同じノードとして対応する

  > ✅ Automated — `packages/core/src/compile/top-level-system-id.test.ts` › a node outside any system that has the id of a system (#4357) › in a compare › pairs the service with itself where the system was %s

- [x] AT-L: `service Web` のページを開いたまま、`system Web` を書き足すか、`system Web` のあるファイルとの比較を始めても、`service Web` のページが開いたままになる。`system` が無くなるか比較を終えても同じで、選んだノードも外れない

  > ✅ Automated — `packages/app/src/hooks/useAppViews.test.tsx` › useAppViews: a system takes the id of the open top-level node › stays on the node when … / follows the node when the compare ends

## 手動確認

N/A — 自動テストですべて覆っている。
