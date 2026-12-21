---
id: TPL-4060
title: "ドラッグで動かす描画面は、押した場所の文字を選択しない。読んでコピーする文字は選択できるまま残す"
status: active
date: 2026-12-20
applicable_to:
  - "押してドラッグすると図が動く（パンする）描画面"
  - "その面の上か横に、読んでコピーするための文字（詳細パネル・ラベルの一覧など）を置く配置"
known_consumers:
  - preview-pane
discovered_from:
  - issue: "#4060"
  - root_cause_file: "packages/app/src/styles/layout.css"
related_to:
  - TPL-2800
  - TPL-3180
topic: app-ui
scope:
  packages:
    - app
---

# TPL-4060: ドラッグで動かす描画面は、押した場所の文字を選択しない。読んでコピーする文字は選択できるまま残す

## 観点

ブラウザは、文字の上で押してドラッグすると文字を選択する。ドラッグで図を動かす描画面がこれを止めないと、カードの上から始めたパンがカードの名前を選択し、パンを終えても選択の背景色が残る。パンは動くので、機能のテスト（「図が動いたか」）は通る。

止めるのは、パンを受ける図の範囲だけにする。描画面の外側の要素ごと止めると、同じコンテナの中にある詳細パネルや focus canvas の文字までコピーできなくなる。

発見事例（#4060）: プレビューの `.preview-container` は mousedown でパンを始めるが、`user-select` の指定も `preventDefault()` も無かった。図を包む `.preview-zoom-clip` に `user-select: none` を置いた。詳細パネルと focus canvas はその兄弟なので、選択できるまま残る。

## 想定される失敗モード

- カードの上から始めたパンが、カードの名前を選択する。パンの後も選択の背景色が残る
- 選択を止める範囲が広すぎて、詳細パネルや focus canvas の文字を選択・コピーできなくなる
- 新しく足した描画面（別のビュー、サブモード）だけ、選択を止めていない

## チェックリスト

ドラッグで動く描画面を足す・パンの受け方を変える・描画面の中にパネルを置くときに確認する:

- [ ] 実ブラウザで、文字の上から始めたドラッグの後に `getSelection().toString()` が空であることをテストした
- [ ] 同じコンテナの中の、読んでコピーする文字（詳細パネル・focus canvas のラベル）が選択できることをテストした
- [ ] 足したテストが修正前のツリーで落ちることを確認した [judgment]

## 既知の対処パターン

- **図を包む要素にだけ `user-select: none` を置く**（#4060）。`.preview-zoom-clip`（`packages/app/src/styles/layout.css`）。mousedown の `preventDefault()` は使わない。フォーカスの移動も止めてしまう
- focus canvas は逆に、ラベルとカードの文字の上の押下をパンにせず選択にしている（`packages/app/src/styles/components/preview.css` の `.focus-canvas__label`）。ラベルの全文を読ませるための面なので、コピーを優先した

## 関連テスト

- `packages/e2e/tests/at-4060-pan-selects-nothing.spec.ts` › `AT-4060 a pan selects nothing`: カードからのドラッグが図を動かし何も選択しないこと（修正前のツリーでは選択が残って落ちる）と、詳細パネルと focus canvas の文字が選択できること
