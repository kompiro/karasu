# node の中に書いた循環を見つけ、図でどう見せるかを決める

- **日付**: 2026-12-27
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#4404](https://github.com/kompiro/karasu/issues/4404)
  - 先に決めるもの: [#4389](https://github.com/kompiro/karasu/issues/4389)（循環に入る edge の見つけ方と、警告の件数。Design Doc は PR [#4407](https://github.com/kompiro/karasu/pull/4407)）
  - 関連 ADR: [ADR-2791](../adr/2791-cyclic-flag-at-model-construction.md)（循環を edge の並びごとに探す決定。本 Design Doc が変える）、[ADR-3027](../adr/3027-mutual-edge-pair-merge.md)（往復の 2 本を 1 本の線で描く）、[ADR-4385](../adr/4385-cyclic-edges-routed-like-others.md)（循環に入る線の描き方）
  - 関連 TPL: [TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md)、[TPL-3027](../test-perspectives/TPL-3027-visual-merge-only-when-indistinguishable.md)、[TPL-2221](../test-perspectives/TPL-2221-merge-only-facts-decided-on-merged-model.md)
  - コード: `packages/core/src/parser/cyclic-dependencies.ts`、`packages/core/src/renderer/mutual-pair.ts`

## 背景・課題

次の 2 つは同じモデルだが、循環が見つかるのは 2 つ目だけである。

```krs
system Shop {
  service Cart { -> Payment }
  service Payment { -> Cart }
}
```

```krs
system Shop {
  service Cart {}
  service Payment {}
  Cart -> Payment
  Payment -> Cart
}
```

ADR-2791 は、edge の並び（system の edge、各 node の edge）ごとに独立して循環を探すと決めている。1 つ目では、`Cart` の edge は `Cart` の並び、`Payment` の edge は `Payment` の並びにあり、どちらの並びにも循環の全体が無い。

domain の間では、これがいつも起きる。service のブロックに `a -> b` と書くと `edge-source-mismatch` のエラーになるので、domain の間の edge は domain の中に書くしかない。つまり、エラーの無いモデルで domain の循環が見つかったことは一度も無い。

## 現状

手元の `.krs` 213 個（`examples/`、`docs/`、テストの fixture、実在の repo から起こしたモデル）で、同じ図に描く兄弟の edge をまとめて探した。

| 見つけ方               | 循環のある図 | 内訳                           |
| ---------------------- | ------------ | ------------------------------ |
| いま                   | 2            |                                |
| 兄弟の edge をまとめる | 13           | service の間 1、domain の間 12 |

増えるのはすべて domain の間の循環である。しかも 1 枚の図の線の多くが入る。

| 図                          | 循環に入る線 / sync の線 |
| --------------------------- | ------------------------ |
| Umami の `UmamiApp`         | 38 / 38                  |
| WordPress の `WordPressApp` | 101 / 200                |
| karasu 自身の `CoreLib`     | 15 / 16                  |
| karasu 自身の `KarasuApp`   | 13 / 33                  |

見つけるだけなら簡単だが、いまの規則のまま印を付けると、図の見た目が 2 つの点で変わる。

- **赤い線が増える。** 循環に入る線は赤い太線で描く
- **まとめた線が 2 本に戻る。** ADR-3027 は、往復の 2 本を両端に矢印のある 1 本の線で描き、循環の印が付いた線を対象から外している。Umami の `UmamiApp` では、まとめている 14 組がすべて 2 本に戻る

ADR-3027 は、この `UmamiApp` の図を読めるようにするための決定だった。domain の循環が見つかっていなかったので、2 つの決定の衝突が表に出なかった。

## 制約・前提

- 書き方が違っても、同じモデルなら同じ印と同じ警告になる（TPL-2184）
- 対象は、これまでどおり同じ図に描く node の間の sync の edge だけ。service A の中の domain から service B の中の domain へ、のように階層をまたぐ循環は探さない
- 警告の件数は #4389 で決める。推奨の「かたまりごとに 1 件」なら、上の図の警告は `WordPressApp` が 2 件、ほかは 1 件ずつになる

## 検討した選択肢

どの案でも、service の間の循環は、書き方によらず赤い 2 本の線になる（案 2 だけは 1 本）。違うのは、service の中の domain の循環の見せ方である。

### 案 1: すべて赤くし、往復は 2 本で描く

いまの規則をそのまま当てる。

- 利点: 規則が 1 つで済み、赤い線と警告がいつも一致する
- 欠点: `UmamiApp` は、まとめた 14 組が 2 本に戻って線が増え、service の中の線がすべて赤くなる。どこが問題なのかを赤で示せない

### 案 2: すべて赤くし、往復は 1 本で描く

ADR-3027 の条件を変え、両方とも循環に入る 2 本はまとめる。

- 利点: 線の本数はいまと同じになる
- 欠点: service の中の線がすべて赤くなるのは案 1 と同じ。service の間の往復も赤い 1 本になり、「呼び合う 2 つの service は 2 本で描く」とした ADR-4385 を変える

### 案 3: service の間の循環だけ赤くし、domain の間は警告だけにする（推奨）

system の図の循環は赤くする。service の中の図の循環は、警告には出すが、線はいまのまま描く。

- 利点: `UmamiApp` などの図は 1 つも変わらない。赤は、数の少ない service の間の循環だけを指す。ADR-3027 も ADR-4385 も変えずに済む
- 欠点: 警告に出る循環が、domain の図では赤くない。どの線かは警告の文から読む

## 比較

| 観点                          | 案 1                                          | 案 2               | 案 3                 |
| ----------------------------- | --------------------------------------------- | ------------------ | -------------------- |
| service の間の循環            | 赤い 2 本                                     | 赤い 1 本          | 赤い 2 本            |
| domain の間の循環             | 赤い 2 本                                     | 赤い 1 本          | いまのまま、警告だけ |
| `UmamiApp` の赤い線           | 38 本中 38 本                                 | 38 本中 38 本      | 0 本                 |
| `UmamiApp` でまとまる往復     | 0 組                                          | 14 組              | 14 組                |
| 変える決定（ADR-2791 のほか） | 無し（ADR-3027 の効果が domain の図で消える） | ADR-3027、ADR-4385 | 無し                 |

図での比較は、この Design Doc の PR の本文にある。

## 現時点の方針

**案 3 を採用する。** `docs/concepts.md` は、sync の循環を警告する理由を、起動の順序や呼び出しの連鎖の問題に置いている。これは別々に動く service の間で起きる。1 つの service の中の domain は一緒に動くので、互いに参照していても同じ問題にはならない。密に結び付いていることを知らせる価値はあるので、警告には出す。

線のほとんどが赤い図では、赤が何も教えない。domain の循環も図で見せたくなったら、赤い線とは別の見せ方として考える。

### 実装の指針

1. `findCyclicDependencies` が、図ごとに、親のブロックに書いた edge と、子がそれぞれ自分の中に書いた兄弟への edge をまとめて探す。entity の中の edge は、これまでどおり除く
2. 印（`KrsEdge.cyclic`）を付けるのは、system の図の edge だけにする。警告は system の図と service の中の図の両方で出す
3. #4389 の実装の後に行う。見つけ方の計算はそのまま使い、渡す edge の集め方だけを変える
4. テスト: 外に並べる・中に書く・混ぜるの 3 つの書き方で、印と警告が同じになること。domain の循環は、警告が出て印が付かないこと。`dense-domain-canvas.krs` の SVG が変わらないこと
5. `docs/concepts.md`、`docs/spec/diagnostics.md`、`docs/spec/tags-annotations.md` の日英に、赤くする範囲と警告する範囲を書く。AT-0045 に項目を足す
6. 実装後に ADR-4404 へ昇格する

### 影響範囲

- 中に書いた service の循環のある図で、線が赤くなり、まとまっていた往復は 2 本になる
- domain の循環のあるモデルで、新しい警告が出る。`karasu check` などの終了コードは変わらない

## 決めないこと

- 階層をまたぐ循環（ADR-287 の残課題のまま）
- domain の循環を図の上で見せる方法
