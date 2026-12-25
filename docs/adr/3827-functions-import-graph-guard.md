---
id: ADR-3827
title: Pages Functions のバンドルに残るモジュールを最後までたどり、境界の外のものはディレクトリ単位で理由を付けて認める
status: accepted
date: 2026-12-25
topic: build
authors: [kompiro]
refines:
  - ADR-3799
related_to:
  - ADR-3286
scope:
  packages: [app, core]
  concerns:
    - ci
    - security
assumptions:
  - "symbol: scripts/review/function-imports.ts :: checkReach"
  - "symbol: scripts/review/function-imports.ts :: checkImports"
  - "symbol: scripts/review/function-imports.ts :: Stop"
  - "symbol: scripts/review/function-imports.ts :: WRANGLER_DEFINE"
  - "symbol: scripts/review/tier.test.ts :: STOPS"
  - 'grep: scripts/review/tier.ts :: "packages/core/src/share/synthesize.ts"'
---

# ADR-3827: Pages Functions のバンドルに残るモジュールを最後までたどり、境界の外のものはディレクトリ単位で理由を付けて認める

- **日付**: 2026-12-25
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue: [#3827](https://github.com/kompiro/karasu/issues/3827)
  - PR: [#4280](https://github.com/kompiro/karasu/pull/4280)
  - 関連 ADR: [ADR-3799](./3799-pages-functions-security-boundary.md)（function が直接 import するモジュールのガード）, [ADR-3286](./3286-risk-based-review-tiers.md)（リスク段階）

## 背景

ADR-3799 のガードは、`functions/**` の各 function が直接 import するモジュールだけを security 境界と照合する。2 段目から先は見ない。グラフ全体をたどる作業は #3827 に回していた。

2 段目から先には、境界に無いモジュールがあった。`packages/core/src/share/synthesize.ts` は、permalink が指す repo のファイルを束ねる。`packages/app/src/render/repo-permalink.ts` が `@karasu-tools/core` を通して使うが、このファイルを変える PR は境界の変更に数えられず、`/security-review` を求められなかった。

ADR-3799 は esbuild の metafile を読む案を却下している。グラフ全体を歩くことと、解決できない import が 1 つあるとビルドごと失敗することが理由だった。#3827 ではグラフ全体を歩くことが目的なので、1 つ目は理由にならない。2 つ目は、プラグインが解決の失敗を import 元とともに記録し、その import を external にすれば避けられる。

## 決定

`functions/**` を wrangler と同じオプションでバンドルし、tree shaking の後に残った repo のモジュールをすべて照合する（`scripts/review/function-imports.ts` の `checkReach`）。各モジュールは、`SECURITY_TIER_GLOBS` に入っているか、`tier.test.ts` の停止リスト（`STOPS`）に理由付きで載っているかのどちらかでなければ落ちる。

- `packages/core/src/share/synthesize.ts` を境界に加える
- 停止リストはディレクトリ単位で認める。`packages/core/src/renderer` と `packages/core/src/shapes` も含む（kompiro の判断、2026-12-24）。`packages/app/src/routes.ts`（karasu 自身のパスの先頭部分を並べた定数の表）だけはファイル単位で載せる
- 停止リストに載ったモジュールの先もたどる。リストに無いディレクトリのモジュールや、許可していないパッケージと Node 組み込みに届いたら落ちる
- 何にも当たらない停止リストの行も落とす。残しておくと、後から入ったモジュールを黙って通すため
- 計算される specifier、バンドルされず実行時に残る `import()`、function より下のモジュールでの `require` への参照も落とす
- ADR-3799 の 1 段のガードは置き換えずに残す。`define` と、実行時に残る呼び出しの判定は `checkReach` とそろえた。function が直接 import するモジュールは停止リストでは認めず、境界に入れる

## 理由

- **照合の対象は、実際に配られるコードにする。** `@karasu-tools/core` の入口は core のほぼ全体を再エクスポートしている。import の辺だけをたどると、function が使わない exporter なども対象になる。tree shaking の後に残ったものだけを見れば、function が使うモジュールに絞れる
- **全部を境界に入れると、High が増えすぎる。** PR #4280 で数えた時点で、function が届く repo のモジュールは 220 個あり、うち 190 個が境界の外にあった（`synthesize.ts` を含む）。`main` の直近 3 か月の 832 commit で数えると、増え方は次のとおり

  | 境界に加えるもの | パス | 触る commit | 新しく High になる commit |
  | --- | --- | --- | --- |
  | `synthesize.ts` だけ（採用） | 1 | 1 | 0 |
  | `renderer/` 以外のすべて | 108 | 97 | 25 |
  | すべて | 190 | 137 | 60 |

- **停止リストに載せたモジュールの多くは、コンパイル済みのモデルをメモリの中で扱うだけ。** リクエストも URL もネットワークも扱わない。SVG に入るテキストのエスケープは、境界にある `svg-builder.ts` が受け持つ。id は `svg-renderer.ts` の `sanitizeId` が使える文字を絞り、アイコンの色は `style/` が不正な値を落とす。この 2 つは停止リストの側にある
- **wrangler の `define` も合わせる。** `NODE_ENV` を渡さないと、本番でだけ残る分岐を esbuild が捨て、その先のモジュールを見逃す

## 却下した案

- **届くモジュールをすべて境界に入れる。** 停止リストは要らなくなるが、3 か月で 60 commit が新しく High になる。描画の変更の多くに `/security-review` を求めることになり、境界の意味が薄れる
- **停止リストをファイル単位で書く。** 認めたディレクトリに新しいモジュールが増えるたびに落ちるので、見落としは減る。ただ、190 個近い行を保守することになり、ほとんどは同じ理由の繰り返しになる
- **停止リストに載ったモジュールで歩くのを止める。** 速くなるが、その先で新しいパッケージや境界の外のディレクトリに届いても分からない
- **1 段のガードを `checkReach` に置き換える。** function が直接 import するモジュールまで停止リストで認められるようになり、ADR-3799 の決定が緩む

## 残る制限

- `sanitizeId` と `style/` の色の検査を変える PR は、境界の変更に数えられず、`/security-review` を求められない
- 認めたディレクトリに入った新しいモジュールは、ガードを通る。`ogp-frame.ts` のようにリクエストの値を自分で受け取るモジュールを足すときは、人が境界に加える
- インストールしたパッケージは名前だけを照合する。そのパッケージが先で何を読み込むかは見ない
- バンドルの出力からは、実行時に残った `import()` をどのモジュールが書いたか分からない。同じ specifier を書いた別のモジュールの名前が報告に混ざることがあるが、見逃しにはならない
