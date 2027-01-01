---
type: product
---

# AT: プロジェクト内の文書を図の横に開く（#4479）

- **日付**: 2026-12-30
- **関連 Issue**: [#4479](https://github.com/kompiro/karasu/issues/4479)、[#4447](https://github.com/kompiro/karasu/issues/4447)
- **Related TPLs**: [TPL-168](../test-perspectives/TPL-168-trust-boundary-input-validation.md)（文書は外から来る入力）、[TPL-3258](../test-perspectives/TPL-3258-host-supplies-whole-import-graph.md)（文書を読む判定と `link` の判定が一致する）、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)（文書の有無が変わったら図とパネルに届く）
- **対象ファイル**: `packages/core/src/fs/linked-documents.ts`、`packages/core/src/renderer/corner-buttons.ts`、`packages/cli/src/node-fs.ts`、`packages/app/src/`（`components/DocumentPane.tsx`・`components/LinkList.tsx`・`components/LevelDocuments.tsx`・`utils/document-html.ts`・`state/open-document.ts`・`utils/import-project-zip.ts`）

> `link` に `.md` の相対パスを書くと、その文書を図の横で読める。`karasu serve` での表示は [AT-4480](4480-serve-documents.md) に書く。VS Code での表示は [AT-4481](4481-vscode-documents.md) に書く。

## 入力

`index.krs`（`notes/Orders.md`、`notes/Admin.md`、`notes/Mail.md` があり、`notes/gone.md` は無い）:

```krs
import { Mail } from "./parts/mail.krs"

system Shop {
  service Orders {
    link "./notes/Orders.md" "Orders note"
    domain Billing { usecase Pay {} }
  }
  service Admin {
    link "./notes/Orders.md"
    link "./notes/Admin.md" "Admin note"
    domain Billing { usecase Refund {} }
  }
  service Stock {
    link "./notes/gone.md" "Lost note"
    link "../q/secret.md"
  }
  Orders -> Admin { link "./notes/Admin.md" "Why Admin" }
}
```

`parts/mail.krs`:

```krs
system Shop {
  service Mail { link "../notes/Mail.md" "Mail note" }
}
```

## 受け入れ条件

### AC-1: どの入口からも、同じ文書が図の横に開く

- [x] AT-A: カードの 📖、2 本あるカードから開いた詳細パネル、エッジのパネル、パンくずの横、ファイルツリーから文書が開く。`parts/mail.krs` が書いた `../notes/Mail.md` も開く。階層を移っても開いたままで、別のファイルを開くと閉じる。ツリーで文書を選んでも、エディタのファイルは変わらない

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `the card, the panels, the drill-path row and the tree open the documents (AT-A)`

- [x] AT-G: カードに hover して「関係」のボタンが出ているときも、📖 を押せる

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `the Relations pill leaves the card's document button free (AT-G)`

- [x] AT-I: 別のフォルダの 2 つのファイルが同じ書き方で `link` した文書は、どちらも残る

  > ✅ Automated — `packages/core/src/fs/linked-documents.test.ts` › `keeps two folders' documents of one spelling, on a host that checks and one that does not`

### AC-2: プロジェクトの外と、無い文書は開かない

- [x] AT-B: 無い文書と、プロジェクトの外を指す `link` は警告になり、📖 が出ない。ⓘ から開いた詳細パネルには、名前とパスが押せない形で出る

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `a document the project does not have is a name in the panel, and a warning (AT-B)`

- [x] AT-C: 文書の中のリンクは、見出しの位置まで開き、戻れる。プロジェクトの外を指すリンクは中身を出さない。開いている文書を消すと、見つからないことが出て、カードの 📖 も消える

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `links in a document stay in the project, and a deleted one is reported (AT-C)`

- [x] AT-J: `karasu check` が、無い文書、ルートの外の文書、ルートの外へ出る symlink を警告する

  > ✅ Automated — `packages/cli/src/node-fs.test.ts` › `judges a symlink by the file it leads to` ／ `packages/cli/src/check.test.ts` › `warns about a linked document that is missing or outside the project (#4479)`

- [x] AT-K: 共有リンクの図では警告が出ない。スナップショットとの比較では、スナップショットの側の文書を判定せず、今のファイルの側だけを判定する

  > ✅ Automated — `packages/app/src/fs/document-status.test.ts` › `does not answer for a snapshot, but does for the file compared with it` ／ `packages/core/src/fs/linked-documents.test.ts` › `says nothing where the host cannot tell`、`is on a card of a compare only when the after side is one the host checks`

### AC-3: 文書は app に影響しない

- [x] AT-E: 画像、`<style>`、`<script>`、`style` 属性、`<video>`、`<svg>`、`<form>`、`<iframe>`、`javascript:` を含む文書を開いても、外部への通信が起きず、図が見えたままになる

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `a document reaches no other host and leaves the app as it is (AT-E)` ／ `packages/app/src/utils/document-html.test.ts` › `lets through no element or attribute of the author's own`

### AC-4: 文書の id から図へ移れる

- [x] AT-D: 文書にコードとして書いた id を押すと、今の図のカードがハイライトされ、階層は変わらない。「関係」の画面が図を覆っていれば閉じる。今の図に無い id では、その階層へ移ってハイライトされる。候補が 2 つある id はリンクにならない

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `an id in a document lights its card, on this level or the one it is on (AT-D)`

- [x] AT-M: 押した id のカードが折りたたんだグループの中にあれば、グループが開いてカードがハイライトされる。ほかの階層から押したときも同じ

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `an id opens the folded group that has its card (AT-M)`、`an id opens a group folded in a folded category (AT-M)`

### AC-5: ペインの幅と取り込み

- [x] AT-F: 幅をドラッグとキーで変えられる。プレビューが狭いときは図に重なり、図の幅を取らない。焦点キャンバスやその上の詳細より手前に出て、Esc では文書だけが閉じる。ファセット所属一覧は文書の左に寄る

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `the pane is resized by dragging and by keys, and covers a narrow preview (AT-F)`
  >
  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `a document from the details over the focus canvas is in front, and Esc closes it alone (AT-F)`、`the facet overview stands beside the document that opened from it (AT-F)`

- [x] AT-H: モデルを編集して `link` を足すと、ある文書なら 📖 が出る

  > ✅ Automated — `packages/e2e/tests/at-4479-documents-beside-diagram.spec.ts` › `an edit of the model finds a document that is there (AT-H)`

- [x] AT-L: 最上位に `README.md` があり `shop/` にモデルがある ZIP は、今までと同じ場所と名前で取り込まれ、`shop/` の中の `.md` も残る

  > ✅ Automated — `packages/app/src/utils/import-project-zip.test.ts` › `finds the project's folder by its model, not by a document beside it (#4479)`

## 手動確認

N/A — 自動テストですべて覆っている
