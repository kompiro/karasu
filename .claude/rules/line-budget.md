---
paths:
  - ".oxlintrc.json"
  - "scripts/lint/function-budget.json"
---

# ソースと関数の行数予算

**到達状態**: `packages/*/src` の `.ts` / `.tsx` / `.mts` / `.cts`（テスト・`*.d.ts`・`*.generated.ts` を
除く）は、`.oxlintrc.json` の既定予算（600 行）以下か、ファイルごとの pin の行数ちょうどにある。同じファイルの
いちばん外側の関数は、どれも上限（150 行）以下か、関数ごとの pin の行数ちょうどにある。次の 2 つが通れば成り立っている:

```bash
pnpm lint
pnpm vitest run --config scripts/vitest.config.ts scripts/lint/line-budget.test.ts
```

`pnpm lint` の `eslint(max-lines)` はファイルが pin を超えて伸びたことを、
`scripts/lint/line-budget.test.ts` は pin がファイルの行数より高いまま残ったことを検出する。

## `eslint(max-lines)` で落ちたとき

**pin を上げる前に、コードを別のファイルへ移して行数を戻す。** 移せない理由があって pin を上げる
場合は、その理由（何をなぜ同じファイルに置く必要があるか）を PR 本文に書く。

- `eslint-disable` / `oxlint-disable` のコメントで `max-lines` を外さない（ルールを列挙しない
  全体の disable も同じ）。ratchet テストが予算の対象のソースにそのコメントがあると落とす。
- 既定予算を超える新しいファイルには pin を足さず、分割して予算内に収める。pin のあるファイルを
  rename・移動したときは、pin を新しいパスへ移す（新しいファイルとしては扱わない）。
- pin のあるファイルが縮んだら、同じ PR で pin を新しい行数に下げる。既定予算以下になったら
  pin の override ごと消す。ratchet テストが失敗メッセージで設定すべき値を示す。
- pin の override は既定予算の override より後ろに置く（oxlint は後ろの override を優先する）。
- 既定予算の値を変えること、既定予算の override の `excludeFiles` にパスを足すことは #3344 の
  決定を変えることなので、先に Issue を起こす。

## `Function budget` で落ちたとき

`pnpm lint` は oxlint のあとに `scripts/lint/function-budget.ts` を走らせる。pin は
`scripts/lint/function-budget.json` に `<ファイル>::<関数>` で 1 行ずつある。

**pin を上げる前に、関数の一部を別の関数へ切り出して行数を戻す。** 切り出せない理由があって pin を上げる
場合は、その理由を PR 本文に書く。

- 上限を超える新しい関数には pin を足さず、分割する。pin のある関数を rename・移動したときは、pin のキーを
  新しい名前に書き換える（新しい関数としては扱わない）
- pin のある関数が縮んだら、同じ PR で pin を新しい行数に下げる。上限以下になったら pin を消す。設定すべき値は
  失敗メッセージが示す
- 数えるのはいちばん外側の関数だけで、中の関数の行は外側の行数に入る。コメントと空行も数える
- `eslint-disable` / `oxlint-disable` のコメントはこの検査には効かない
- 上限の値と、対象から外すファイルの範囲を変えるときは、#3927 の決定を変えることなので、先に Issue を起こす
- pin を下げるか消すだけの変更は、この表を理由に PR を High にしない（この表は Medium に数え、PR の段階はほかの変更で決まる）。
  pin を上げる、行を足す（rename・移動でのキーの書き換えを含む）、上限を変える変更は High になる（#4474）
