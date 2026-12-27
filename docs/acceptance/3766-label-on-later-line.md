---
type: product
---

# AT: target や URL の次の行に書いた label が error になり、値は残る（#3766）

- **日付**: 2026-12-22
- **関連 Issue**: [#3766](https://github.com/kompiro/karasu/issues/3766)（#3752 で切り出した判断）
- **Related TPLs**: [TPL-3752](../test-perspectives/TPL-3752-optional-trailing-token-stops-at-next-statement.md), [TPL-2133](../test-perspectives/TPL-2133-parser-acceptance-documented-in-spec.md)
- **対象ファイル**: `packages/core/src/parser/property-readers.ts`, `packages/core/src/parser/edge-parser.ts`, `packages/i18n/src/diagnostics/edges.ts`
- **設計 (ADR)**: [ADR-3766](../adr/3766-label-on-later-line.md)

> edge の label と link の label は、target や URL の次の行に書いても黙って受理されていた。「後の行の文字列は、
> その行に矢印が続かなければ label」という、spec に無い規則である。label は target（link では URL）が終わる行に
> だけ書けることにし、後の行の文字列は、edge を始めなければ `label-on-later-line` の error にする。

## 受け入れ条件

### AC-1: 後の行の label は error 1 件になり、値は label として残る

次の入力では、`"calls"` と `"Runbook"` にそれぞれ error が 1 件出る。

```krs invalid
system Shop {
  service Web {
    link "https://example.com/web"
      "Runbook"
  }
  service Api {}

  Web -> Api
    "calls"
}
```

- [x] AT-A: edge（system 直下と node の block の中、`->` と `-->`、path の target、複数行の target と label）と link（node・edge の block・infra・team の中）で、error が文字列の範囲に 1 件出て、label の値が残る

  > ✅ Automated — `packages/core/src/parser/label-on-later-line.test.ts` › `a label on a later line than its edge's target or its link's URL (#3766)` › `reports %s once, on the string, and keeps it`

- [x] AT-B: `-> b` / `"calls"` / `-> c` では `"calls"` だけが error になり、`-> c` は別の edge として残る

  > ✅ Automated — `packages/core/src/parser/label-on-later-line.test.ts` › `a label on a later line than its edge's target or its link's URL (#3766)` › `reads the implicit-source edge after the string as its own edge`

- [x] AT-C: メッセージが、label を target（link では URL）と同じ行に書くことを、英語と日本語で伝える

  > ✅ Automated — `packages/i18n/src/render-diagnostic.test.ts` › `label-on-later-line (#3766)`

### AC-2: ほかの行の分け方と、次の行で始まる edge は変わらない

- [x] AT-D: 同じ行の label、複数行の target が閉じる行の label、後の行の矢印・target・path の段・tags・`#<id>`・block・URL、次の行で始まる引用符付きの source の edge は、error にならない

  > ✅ Automated — `packages/core/src/parser/label-on-later-line.test.ts` › `what may still continue on a later line (#3766)`
  >
  > ✅ Automated — `packages/core/src/parser/optional-string-next-edge.test.ts` › `an optional string stops at an edge on a later line (#3752)`

- [x] AT-E: 名前の無い client の `capability` と、CRUD の語の無い `operations read:` は、次の行の edge の source を値として読まず、edge が残る

  > ✅ Automated — `packages/core/src/parser/label-on-later-line.test.ts` › `a value missing before the next line's edge (#3766)`

## 手動確認

N/A — 自動テストですべて覆っている
