---
id: ADR-4347
title: 表示中のサービスを呼び、そこから呼ばれてもいる別システムのサービスは、左右に 1 枚ずつ描く
status: accepted
date: 2026-12-27
topic: renderer
authors: [kompiro]
related_to:
  - ADR-328
  - ADR-460
  - ADR-1911
  - ADR-2223
scope:
  packages: [core, app]
assumptions:
  - "symbol: packages/core/src/view/ghost-synthesis.ts :: ghostSystemKeys"
  - "symbol: packages/core/src/view/ghost-synthesis.ts :: buildCallerGhostSystems"
  - "symbol: packages/core/src/view/ghost-key.ts :: ghostKeyName"
  - "file: packages/core/src/compile/service-on-both-sides.test.ts"
  - "grep: docs/spec/syntax.md :: a service that does both has a card on each"
---

# ADR-4347: 表示中のサービスを呼び、そこから呼ばれてもいる別システムのサービスは、左右に 1 枚ずつ描く

- **日付**: 2026-12-27
- **ステータス**: 決定済み・実装完了
- **関連**:
  - Issue [#4347](https://github.com/kompiro/karasu/issues/4347)（選択肢の比較と kompiro の決定）
  - 実装 PR: [#4379](https://github.com/kompiro/karasu/pull/4379)
  - [ADR-2223](2223-service-anchored-edge-renders-on-parent-canvas.md)（caller ghost を描くビュー）、[ADR-328](328-ghost-system-rendering.md)（別システムを ghost で描く）、[ADR-460](460-ghost-domain-edges.md)（ghost の置き場所）、[ADR-1911](1911-cross-domain-ghost-entities.md)（ghost の表示）
  - 関連 TPL: [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md)
  - AT: [2819-injective-node-path-keys.md](../acceptance/2819-injective-node-path-keys.md) の AT-V・AT-W
  - spec: [`docs/spec/syntax.md`](../spec/syntax.md) の「Edges inside a service block」

## 背景

サービスのビューでは、そのサービスを呼ぶ別システムのサービスを左に、呼ばれるほうを右に描く。両方に当たるサービスは、左右のカードのキーが同じだったので、右の 1 枚だけが残った。左にはシステムの空の枠が残り、入ってくる線は右のカードから図を横切っていた。

2 枚とも描くか、1 枚にまとめて空の枠をなくすかは、図の読み方の選択になるので、kompiro が決めた。

## 決定

**両方に当たるサービスは、左に呼ぶ側のカード、右に呼ばれる側のカードを 1 枚ずつ描く。入ってくる線は左のカードから出て、出ていく線は右のカードで終わる。**

- カードのキーは左右で別々に取る。呼ぶ側が先に取って、パスどおりのキー（`Pay.Gateway`）を持ち、呼ばれる側は、その前に予約済みの id を 1 段足したキー（`__unassigned__.Pay.Gateway`）になる
- `.krs.style` の規則に、左右の区別やキーの違いを書く必要は無い。`#Gateway` は 2 枚のカードに、`edge[from=Pay.Gateway]` は入ってくる線に、`edge[to=Pay.Gateway]` は出ていく線に当たる
- 足した 1 段はカードを区別するためだけのもので、edge のパネルの題名など、読み手に見せる名前には出さない（`ghostKeyName`）
- どちらか片側だけのサービスは、キーも位置も変わらない

## 理由

- **左右の意味が例外なく保たれる。** 左は「このサービスを呼ぶ」、右は「このサービスから呼ばれる」と読める。ほかのサービスの描き方と同じである
- **線が図を横切らない。** それぞれの線が、自分の側のカードで終わる。試作で比べた 3 つの案のうち、線がほかの線と交わらず、左右の意味も保てたのはこの案だけだった
- **呼ぶ側が先にキーを取ると、style の規則が両方の線に当たる。** 出ていく線は、モデルに書かれた宛先でも規則と照合する。入ってくる線は、モデルに書かれた端が裸の `Gateway` なので、パスの形（`Pay.Gateway`）で照合できるのはキーだけである。そのため、呼ぶ側がパスどおりのキーを持つ必要がある

## 却下した案

- **右に 1 枚だけ描き、両方の線をつなぐ。** 呼ぶ側のサービスが右にもいることになり、左右の意味が崩れる。同じシステムに呼ぶだけのサービスがあれば、システムの枠は結局 2 つになる
- **システムごとに 1 つの枠にまとめて右に置く。** 呼ぶだけのサービスまで右に移り、右側の線が交わる

## 影響

- 1 つのサービスが、1 枚の図に 2 枚のカードで出る。カードとサービスを 1 対 1 と見なすコードは、core の中なら ghost の `path` を、SVG を読む側なら `ghostKeyName` を通したキーを比べて、同じサービスだと判断する
- 右のカードの `data-node-id` は長いほうのキーになる。前は `Pay.Gateway` が右のカードを指していたが、いまは左のカードを指す
