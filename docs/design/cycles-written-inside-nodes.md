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

1 つの service の中の domain の間では、これがいつも起きる。service のブロックに `a -> b` と書くと `edge-source-mismatch` のエラーになるので、domain の間の edge は domain の中に書くしかない。つまり、service の中の 2 つ以上の domain が作る循環は、エラーの無いモデルでは見つからない。

## 現状

手元の `.krs` 213 個（`examples/`、`docs/`、テストの fixture、実在の repo から起こしたモデル。同じモデルの日英の版などを含む）で、同じ親の子どうしの edge をまとめて探した。循環のある図は、いまの 2 枚から 13 枚になる。増える 11 枚は、すべて service の中の domain の循環である。service の間の循環は 1 枚だけで、いまも見つかっている。

重複を除いた、service の中の図の内訳。

| 図                          | 循環に入る線 / その図の domain の間の線 |
| --------------------------- | --------------------------------------- |
| Umami の `UmamiApp`         | 38 / 38                                 |
| karasu 自身の `KarasuApp`   | 13 / 13                                 |
| karasu 自身の `CoreLib`     | 15 / 16                                 |
| WordPress の `WordPressApp` | 101 / 200                               |
| sghtmltopdf の `EngineLib`  | 9 / 28                                  |
| 小さな図 3 枚               | 2 / 2、2 / 2、2 / 3                     |

線の多い 5 枚のうち 3 枚は、domain の間の線のほとんどが循環に入る。残りの 2 枚は一部だけである。

見つけるだけなら簡単だが、いまの規則のまま印を付けると、図の見た目が 2 つの点で変わる。

- **赤い線が増える。** 循環に入る線は赤い太線で描く
- **まとめた線が 2 本に戻る。** ADR-3027 は、往復の 2 本を両端に矢印のある 1 本の線で描き、循環の印が付いた線を対象から外している。`UmamiApp` では、まとめている 14 組がすべて 2 本に戻る

ADR-3027 は、この `UmamiApp` の図を読めるようにするための決定だった。domain の循環が見つかっていなかったので、2 つの決定の衝突が表に出なかった。

## 制約・前提

- 書き方が違っても、同じモデルなら同じ印と同じ警告になる（TPL-2184）
- 対象は、同じ親の子どうしを結ぶ sync の edge だけ（自分自身への edge を含む）。それ以外が作る循環は探さない（下の「決めないこと」）
- 警告の件数は #4389 で決めた「かたまりごとに 1 件」に従う。上の図の警告は `WordPressApp` が 2 件、ほかは 1 件ずつになる

## 検討した選択肢

どの案でも、service に直接書いた edge の循環は、書き方によらず赤い 2 本の線になる（案 2 だけは 1 本）。違うのは、service の中の domain の循環の見せ方である。

### 案 1: すべて赤くし、往復は 2 本で描く

いまの規則をそのまま当てる。

- 利点: 規則が 1 つで済み、赤い線と警告がいつも一致する。循環が図の一部だけなら、どの線かが赤で分かり、利用者は `edge[cyclic]` の style で見た目を変えられる
- 欠点: `UmamiApp` は、まとめた 14 組が 2 本に戻って線が増え、domain の間の線がすべて赤くなる。こういう図では、どこが問題なのかを赤で示せない

### 案 2: すべて赤くし、往復は 1 本で描く

ADR-3027 の条件を変え、両方とも循環に入る 2 本はまとめる。

- 利点: 赤の利点は案 1 と同じで、まとめた往復もいまと同じ 1 本のまま
- 欠点: `UmamiApp` のような図で線がすべて赤くなるのは案 1 と同じ。service の間の往復も赤い 1 本になり、「呼び合う 2 つの service は 2 本で描く」とした ADR-4385 を変える

### 案 3: service の間の循環だけ赤くし、domain の間は警告だけにする（採用）

両端が system の直接の子である edge の循環は、赤くする。それより下の階層の循環は、自分自身への edge も含めて、警告には出すが赤くしない。印は edge に付くので、どの図を開いていても同じになる。

- 利点: `UmamiApp` などの、線の多い domain の図は変わらない。ADR-3027 も ADR-4385 も変えずに済む
- 欠点: 循環が一部だけの図でも、どの線かが図からは分からない。警告が挙げるのは node の名前なので、WordPress のような大きな循環では線を特定できない。`edge[cyclic]` の style も domain の線には当たらない
- 欠点: service をその場で開いた図では、service の循環は赤く、隣に見える domain の循環は赤くない

## 比較

| 観点                          | 案 1                                          | 案 2               | 案 3                  |
| ----------------------------- | --------------------------------------------- | ------------------ | --------------------- |
| service の間の往復            | 赤い 2 本                                     | 赤い 1 本          | 赤い 2 本             |
| domain の間の往復             | 赤い 2 本                                     | 赤い 1 本          | 灰色の 1 本、警告だけ |
| `UmamiApp` の赤い線           | 38 本中 38 本                                 | 38 本中 38 本      | 0 本                  |
| `UmamiApp` でまとまる往復     | 0 組                                          | 14 組              | 14 組                 |
| 循環が一部だけの domain の図  | 赤で分かる                                    | 赤で分かる         | 図では分からない      |
| 変える決定（ADR-2791 のほか） | 無し（ADR-3027 の効果が domain の図で消える） | ADR-3027、ADR-4385 | 無し                  |

図での比較は、この Design Doc の PR の本文にある。

## 確定した方針

**案 3 を採用する**（2026-12-27、kompiro の決定。循環が一部だけの図での欠点を示したうえで、もう一度確かめた）。線の多い domain の図では、ほとんどの線が循環に入ることがあり、そこでは赤が何も教えない。ADR-3027 で読めるようにした図も崩れる。

`docs/concepts.md` は、sync の循環を警告する理由を、起動の順序や呼び出しの連鎖の問題に置いている。1 つの service の中の domain はふつう一緒に動くので、この問題は service の間ほど起きない（`deploy` は domain を単独で割り当てられるので、必ずではない）。密に結び付いていることを知らせる価値はあるので、警告には出す。

### 実装の指針

1. `findCyclicDependencies` が、親ごとに、親のブロックに書いた edge と、子がそれぞれ自分の中に書いた edge のうち、兄弟へのものと自分自身へのもの（`domain D { -> D }`）をまとめて探す。entity の中の edge は、これまでどおり除く
2. 印（`KrsEdge.cyclic`）を付けるのは、両端が system の直接の子である edge だけにする。警告はどの階層でも出す
3. #4389 の実装の後に行う。見つけ方の計算はそのまま使い、渡す edge の集め方だけを変える
4. テスト: 外に並べる・中に書く・混ぜるの 3 つの書き方で、印と警告が同じになること。domain の循環は、自分自身への edge も含めて、警告が出て印が付かないこと。`dense-domain-canvas.krs` の SVG が変わらないこと
5. `docs/concepts.md`、`docs/spec/diagnostics.md`、`docs/spec/tags-annotations.md` の日英に、赤くする範囲と警告する範囲を書く。AT-0045 に項目を足す
6. 実装後に ADR-4404 へ昇格する

### 影響範囲

- 中に書いた service の循環のある図で、線が赤くなり、まとまっていた往復は 2 本になる。グループ化した図では、流れに逆らう破線でなくなり、印の無い線とまとまらなくなる（ADR-4385）ので、線の経路とカードの位置が動くことがある。draw.io の書き出しでも赤くなる。手元の 213 個には、新しく赤くなる図は無い
- domain の循環のあるモデルで、新しい警告が出る。差分のビューでも警告だけが出る。`karasu check` などの終了コードは変わらない
- いま赤いものが 2 つ赤くなくなる。domain の自分自身への edge（`domain D { -> D }`）と、`edge-source-mismatch` のエラーになる書き方をした domain の循環である。警告は残る

## 決めないこと

- **domain の edge から作られる、service の間の循環。** `service A` の中の domain が `service B` の中の domain を呼び、逆向きの呼び出しもあると、system の図には A と B の間に両向きの線が出る。これは domain の edge をまとめて描いた線で、いまもこの決定の後も、赤くならず、警告も出ない。ADR-2791 は、描画でまとめた線から循環を求める案を却下している。[#4417](https://github.com/kompiro/karasu/issues/4417) で扱う
- 複数の system にまたがる循環（ADR-287 の残課題のまま）
- domain の循環を図の上で見せる方法
