# AT-0014: 診断パネルに loc 情報を表示

## 概要

`Warning.loc` が存在する場合、診断パネルに `Line N:` 形式で行番号を表示する。開いている文書以外のファイルにある位置は、`<パス>:N:` 形式で示す。

## 前提条件

- karasu アプリが起動していること
- 診断パネルが閉じているときは、見出しを押して一覧を開く（info だけなら閉じて始まる。#3179）

## 手動確認手順

### ケース1: loc なし Warning の表示

1. エディタに以下を入力する:

```krs
system "Example" {
  service "payments" { domain "billing" }
  service "orders" { domain "billing" }
}
```

2. 診断パネルに `domain "billing" appears under multiple services` のような info 通知が表示される（ℹ アイコン）
3. **確認**: 行番号プレフィックス（`Line N:`）が**表示されない**こと

### ケース2: loc あり Warning の表示

1. エディタに以下を入力する:

```krs
deploy "prod" {
  oci "api" {}
}
```

2. 診断パネルに `missing-runtime` / `missing-realizes` の警告が表示される
3. **確認**: `Line N: デプロイノード "api" に runtime が指定されていません` のように行番号プレフィックスが表示されること

## 自動テスト

`packages/app/src/components/DiagnosticsPanel.test.tsx` に以下のケースが含まれる:

- `loc` なし: メッセージのみ表示、`Line` プレフィックスなし
- `loc` あり (`start.line: 12`): `Line 12: <メッセージ>` 形式で表示
