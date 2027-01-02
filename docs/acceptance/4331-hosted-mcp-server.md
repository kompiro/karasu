---
type: product
---

# AT: 会話の中の図を掘り下げて戻れる（#4331）

- **日付**: 2026-12-26
- **関連 Issue**: [#4331](https://github.com/kompiro/karasu/issues/4331)、spike [#4285](https://github.com/kompiro/karasu/issues/4285)
- **Related TPLs**: [TPL-2993](../test-perspectives/TPL-2993-third-party-content-runs-outside-session-origin.md)（opaque origin の文書で動く）、[TPL-2291](../test-perspectives/TPL-2291-mocked-transport-does-not-verify-the-remote-contract.md)（テストのホストは、本物の Claude が受け付けるかを示さない）
- **対象ファイル**: `packages/app/src/viewer/mcp/main.tsx`、`packages/app/vite.mcp.config.ts`、`packages/app/src/hooks/navigation-history.ts`、`packages/core/src/patch/assemble-krs.ts`、`packages/mcp/src/server.ts`、`packages/mcp/src/http.ts`
- **関連 ADR**: [ADR-4331](../adr/4331-hosted-mcp-server.md)

> MCP のホスト（Claude など）は、図の HTML を `srcdoc` の iframe に入れる。掘り下げをブラウザの履歴に入れると、図が最初から出ないか、「戻る」で消える。

## 入力

`show` に渡す `krs`（概要）:

```krs
system Library {
  service Desk {
    label "Desk"
    domain Lending { label "Lending" }
  }
  service Archive { label "Archive" }
}
```

`parts` に渡す断片:

```krs
domain Lending {
  label "Lending"
  usecase Borrow { label "Borrow" }
}
```

## 受け入れ条件

### AC-1: 図の中を行き来できる

- [x] AT-A: Desk、Lending の順にクリックすると usecase Borrow まで出る。マウスの「戻る」で 1 段ずつ戻り、最初の段でもう一度押しても図は消えず、会話のページからも離れない。「進む」で 1 段進む

  > ✅ Automated — `packages/e2e/tests/at-4331-mcp-view-back.spec.ts` › `Back and Forward step through the drill and never empty the frame`

- [x] AT-B: 図の履歴は、ブラウザの履歴と URL を変えない

  > ✅ Automated — `packages/app/src/viewer/mount-viewer.test.tsx` › `keeps the drill in the host's history and out of the browser's (#4331)`

- [x] AT-F: 「Full screen」を押すと図が枠いっぱいに広がり、同じボタンで元に戻る

  > ✅ Automated — `packages/e2e/tests/at-4331-mcp-view-back.spec.ts` › `Full screen fills the frame, and the same button leaves it`

### AC-2: 概要と断片から 1 つのモデルができる

- [x] AT-C: 断片は、同じ id のドメインの場所に入る。同じ id のサービスは置き換わらない

  > ✅ Automated — `packages/core/src/patch/assemble-krs.test.ts` › `puts each part in the place of its domain and leaves the rest` ／ `replaces the domain, not a service of the same id around it`

- [x] AT-D: 図の「Save .krs」は、組み立てた後のモデルをホストに渡す

  > ✅ Automated — `packages/e2e/tests/at-4331-mcp-view-back.spec.ts` › `Save .krs hands the host the assembled model`

- [x] AT-G: 断片にドメイン以外（edge、サービス、import）があるか、概要に無いドメインの断片があるか、括弧が閉じていないと、黙って捨てずに拒否する。図の代わりに、組み立てられなかったことを表示する

  > ✅ Automated — `packages/core/src/patch/assemble-krs.test.ts` › `names the part for %s` ／ `refuses an unclosed declaration instead of taking its neighbour: %s` ／ `packages/e2e/tests/at-4331-mcp-view-back.spec.ts` › `${what} says so instead of leaving a blank box or half a model`

### AC-3: 図は 1 つの HTML で足りる

- [x] AT-E: ビルドは script と stylesheet を中に持つ HTML を 1 つだけ出し、別に読み込むファイルが混じると失敗する

  > ✅ Automated — `packages/app/src/viewer/mcp/build-config.test.ts` › `leaves one page that holds the script, the stylesheet and the storage shim` ／ `fails on a file the page would have to load`

### AC-4: MCP のクライアントから、手順書・検証・図の取得までできる

- [x] AT-H: `/mcp` につないで `guide` の例を `check` に渡すと指摘が無く、`show` は概要とリンクを返す。エラーのあるモデルは `show` が断る

  > ✅ Automated — `packages/mcp/src/server.test.ts` › `the outline in the skill has no finding at all` ／ `show returns an outline and a link; it refuses a broken model`

- [x] AT-I: `show` が指す URI から図の HTML が取れる。URI には図のハッシュが入り、前の deploy の URI を求められたら今の図を返す

  > ✅ Automated — `packages/mcp/src/server.test.ts` › `show names the view by its hash, and an address of an earlier deploy gets today's`

- [x] AT-J: ツールの中で例外が出たら、ツール名とエラーの種類だけがログに残り、モデルの内容はログにも応答にも出ない

  > ✅ Automated — `packages/mcp/src/server.test.ts` › `a tool that throws logs its name and the kind of error, and nothing of the model`

## 手動確認

N/A — 自動テストですべて覆っている
