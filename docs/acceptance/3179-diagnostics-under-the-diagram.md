---
type: product
---

# AT: app の診断が図に重ならず、図の下の 1 つの一覧に出る（#3179）

- **日付**: 2026-12-24
- **関連 Issue**: [#3179](https://github.com/kompiro/karasu/issues/3179)
- **設計 (ADR)**: [ADR-3179](../adr/3179-diagnostics-list-under-diagram.md)
- **Related TPLs**: [TPL-3654](../test-perspectives/TPL-3654-cli-diagnostics-carry-stable-code.md)、[TPL-2715](../test-perspectives/TPL-2715-source-position-carries-its-document.md)、[TPL-1608](../test-perspectives/TPL-1608-diagnostic-absence-assertion-scope-severity.md)、[TPL-1032](../test-perspectives/TPL-1032-derived-state-staleness.md)
- **対象ファイル**: `packages/app/src/components/DiagnosticsPanel.tsx`、`packages/app/src/components/PreviewColumn.tsx`、`packages/app/src/hooks/useDiagnosticsOpen.ts`、`packages/app/src/hooks/useSystemView.ts`、`packages/app/src/hooks/useDeployView.ts`

> 診断のバナーは図の下端を隠し、警告のパネルは info だけのモデルでも開いて図を小さくしていた。

## 受け入れ条件

### AC-1: 診断が図を隠さない

- [x] AT-A: 一覧を開いても、一覧は図の領域より下にある

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `a model with only info notes starts closed, and opening the list leaves the diagram uncovered`

- [x] AT-B: parser の診断と resolver の警告が 1 つの一覧に、error、warning、info の順で並ぶ

  > ✅ Automated — `packages/app/src/components/DiagnosticsPanel.test.tsx` › `DiagnosticsPanel rows` › `lists both sources, errors first and info last`

### AC-2: 開いて始まるかは、モデルを開いたときに決まる

- [x] AT-C: info だけなら閉じて始まり、件数は見出しに出る。error か warning があれば開いて始まる

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `a model with only info notes starts closed, and opening the list leaves the diagram uncovered` / `a model with a warning starts open`
  >
  > ✅ Automated — `packages/app/src/components/DiagnosticsPanel.test.tsx` › `DiagnosticsPanel starting state`

- [x] AT-F: 読み手が閉じた一覧は、CRUD タブへ行って戻っても閉じたまま

  > ✅ Automated — `packages/app/src/components/PreviewColumn.test.tsx` › `keeps the diagnostics list as the reader left it across the matrix view`

- [x] AT-D: 別のプロジェクトを開くと、決め直す

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `opening another project decides again`

### AC-3: 入力中に図の大きさが変わらない

- [x] AT-E: あとから出たエラーは見出しの件数に現れ、一覧は閉じたままで、図の大きさは変わらない。直しても変わらない

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `an error typed later is counted without resizing the diagram`

- [x] AT-G: 一覧が開いているモデルでも、指摘が残っている間は、入力中に図の大きさは変わらない

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `the diagram keeps its size when the list is open`

- [x] AT-I: 開いた一覧は、CRUD タブへ行って戻っても同じ高さで、行が読める。0 件になって隠れている間に行って戻り、そのあと指摘が出たときも同じ

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `an open list keeps its height across the CRUD tab`

- [x] AT-H: 指摘の無いモデルでは見出しも一覧も出ず、図が高さをすべて使う。最初の指摘で閉じた見出しが現れ、直すと消えて図の大きさが戻る

  > ✅ Automated — `packages/e2e/tests/at-3179-diagnostics-under-the-diagram.spec.ts` › `a model without findings gives the diagram the whole height`
  >
  > ✅ Automated — `packages/app/src/components/DiagnosticsPanel.test.tsx` › `DiagnosticsPanel starting state`

## 手動確認

N/A — 自動テストですべて覆っている
