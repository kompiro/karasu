---
type: product
---

# AT: app のエディタの色分けが lexer のキーワードと一致する（#3795）、全レイヤーの図の名前が表示言語に従う（#3834）

- **日付**: 2026-12-16
- **関連 Issue**: [#3795](https://github.com/kompiro/karasu/issues/3795)、[#3834](https://github.com/kompiro/karasu/issues/3834)
- **Related TPLs**: [TPL-1415](../test-perspectives/TPL-1415-shared-vocabulary-dual-representation.md)（同じ語彙を 2 か所に持つと、片方だけの更新で静かにずれる）
- **対象ファイル**:
  - `packages/app/src/components/krs-monarch-language.ts`（色分けの定義。キーワードは core の `KRS_KEYWORD_NAMES` から取る）
  - `packages/app/src/components/EditorPane.tsx`
  - `packages/app/src/components/AllLayersFrame.tsx`

## 受け入れ条件

### AC-1: エディタの色分け

- [x] AT-A: lexer のキーワードは、すべてキーワードとして色付く。lexer に足したキーワードも、app を直さずに色付く

  > ✅ Automated — `packages/app/src/components/krs-monarch-language.test.ts` › KRS_MONARCH_LANGUAGE (#3795) › highlights every lexer keyword

- [x] AT-B: lexer のキーワードでないのに色付く語は、parser が綴りで見分ける `store` だけである

  > ✅ Automated — `packages/app/src/components/krs-monarch-language.test.ts` › KRS_MONARCH_LANGUAGE (#3795) › highlights no other word than `store`, which only the parser reserves

- [x] AT-C: ハイフンを含む名前（`label-offset`、`[team-1]` など）は 1 語として扱われ、前半だけが色付くことはない。文字列（引用符のエスケープと、複数行にわたるものを含む）とコメントの中のキーワードも色付かない

  > ✅ Automated — `packages/app/src/components/krs-monarch-language.test.ts` › KRS_MONARCH_LANGUAGE (#3795) › reads a hyphenated name as one word, and an arrow as an operator ／ tells a keyword from a name, a string and a comment ／ keeps a string with escaped quotes a string ／ keeps a %s string over several lines a string ／ reads %s as one name, as the lexer does

### AC-2: 全レイヤーの図の名前

- [x] AT-D: 全レイヤーの図の iframe の名前（`title`）は、英語と日本語の表示でそれぞれの言語になる

  > ✅ Automated — `packages/app/src/components/AllLayersFrame.test.tsx` › AllLayersFrame › names the frame in the selected locale (%s) (#3834)

## 手動確認

N/A — 自動テストですべて覆っている
