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

## 手動確認

N/A — 自動テストですべて覆っている。
