---
paths:
  - "docs/test-perspectives/TPL-*.md"
  - "**/REVIEW.md"
---

# REVIEW.md は TPL から引いた規則だけを持つ

**到達状態**: どの `REVIEW.md` の規則も、末尾に引いた TPL が `active` で、その TPL のチェックリストに
`[guard: …]` の無い項目が残っており、規則の文がその項目と同じことを言っている。次が通る:

```
pnpm lint:review-md-refs
```

`REVIEW.md`（ルートと各ディレクトリ）は、Claude Code Review・`/code-review`・CodeRabbit が読む
レビュー規則で、TPL のチェックリストのうちレビューする人が差分と repo から判定でき、プログラムでは判定
できない項目を規則に起こしたもの（[#4160](https://github.com/kompiro/karasu/issues/4160)）。

**TPL を足す・チェックリストの項目や印を変える PR は、その TPL を引いている `REVIEW.md` の行を同じ PR で
見直す。** 引いている行は `grep -rn 'TPL-<n>\b' --include=REVIEW.md .` で探す。

- 項目に `[guard: …]` が付いた: その項目から起こした規則を外す。TPL の項目がすべて `[guard: …]` になったら
  検査が引用を落とすので、引用を外し、ほかに引く TPL が無ければ規則ごと外す
- 項目の文を変えた: 規則の文が同じことを言っているかを確かめる
- TPL を deprecate した: `superseded_by` があればその TPL に引用を付け替え、無ければ引用を外し、ほかに引く TPL が無ければ
  規則ごと外す
- 新しい TPL か新しい項目で、レビューする人が判定でき、テスト・lint・型・CI では判定できないもの:
  `REVIEW.md` に規則を足す。足し方は下の通り

検査が見るのは引用先の状態と、規則がバッククォートで書いた名前が repo にまだあることだけで、規則の
文が TPL の項目と合っているかは見ない。そこは TPL を変える PR のレビューが見る。

## 規則を足すとき

- 置き場所は、TPL の `scope.packages` と規則が名指すコードで決める。1 つのパッケージの話は
  `packages/<name>/REVIEW.md`、パッケージをまたぐ話だけをルートの `REVIEW.md` に置く
- 「When a diff …, check that …」の形で、末尾に `(TPL-<n>)` を付ける。ユーザーから見える誤り・黙った
  取りこぼし・穴・検証せずに通るゲートにつながるものは `_(Important)_` を付ける（基準はルートの
  `REVIEW.md`「Severity」）
- 英語で書く。プログラムで判定できることは書かず、ガードの候補として扱う
