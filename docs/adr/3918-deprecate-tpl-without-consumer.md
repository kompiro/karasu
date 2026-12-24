---
id: ADR-3918
title: 当てるコードが無くなった TPL-2374 と TPL-2379 を deprecated にする
status: accepted
date: 2026-12-24
topic: testing
related_to:
  - ADR-3978
  - ADR-1192
  - ADR-2578
assumptions:
  - "grep: docs/test-perspectives/TPL-2374-long-call-bounded-by-silence-not-duration.md :: status: deprecated"
  - "grep: docs/test-perspectives/TPL-2379-expensive-failure-records-its-cause.md :: status: deprecated"
---

# ADR-3918: 当てるコードが無くなった TPL-2374 と TPL-2379 を deprecated にする

- **日付**: 2026-12-24
- **ステータス**: 決定済み
- **関連**:
  - Issue #3918（TPL の定期見直し 2026-11）、PR #4262
  - kompiro の回答: [PR #4262 のコメント](https://github.com/kompiro/karasu/pull/4262#issuecomment-8032152664)
  - [ADR-3978](3978-remove-chat-panel.md)（決定 8（D8）のうち、この 2 本の扱いを本 ADR が変える）
  - [ADR-1192](1192-test-perspective-library.md)（TPL の運用）
  - TPL: [TPL-2374](../test-perspectives/TPL-2374-long-call-bounded-by-silence-not-duration.md)、[TPL-2379](../test-perspectives/TPL-2379-expensive-failure-records-its-cause.md)

## 背景

TPL-2374 は分単位の外部呼び出しを無通信で打ち切ること、TPL-2379 は再現に実費がかかる失敗の記録に原因を残すことを確かめる観点である。どちらも nest の server-side reverse から生まれ、その廃止（ADR-2578）の後は app の Chat パネルだけが適用先だった。

Chat パネルを撤去した ADR-3978 の D8 は、2 本の適用先を「無し」と書き、観点としては残した。その後の最初の定期見直し（#3918）で、適用先の無い観点を `active` のまま残すかをあらためて問うた。

## 決定

TPL-2374 と TPL-2379 を `deprecated` にする。

- ADR-3978 の D8 のうち、この 2 本を残すとした部分だけを変える。ADR-3978 のほかの決定は有効なので、supersede しない
- 2 本のファイルは消さず、末尾に理由を書く。失敗が起こらなくなったとは書かない
- 分単位になりうる外部呼び出しか、再現に実費がかかる処理を足すときは、当たるほうを `active` に戻す

## 理由

- #3978 以降、2 本を当てるコードが repo に無い（kompiro の判断）

## 却下した案

### 2 本を `active` のまま残す

`docs/test-perspectives/README.md` は deprecated を「原理的に発生しなくなった」観点に使うとしており、この 2 本の失敗は、当たる処理を足せばまた起こりうる。Claude はこれを理由に残すことを勧めたが、kompiro は deprecated を選んだ。

残さない代わりに、当たる処理を足すときに `active` へ戻すことを、人が思い出す必要がある。`pnpm tpl:related` は deprecated の TPL を出さない。
