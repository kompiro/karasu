# deep link の復元は、索引の中身ではなく、開いたファイルのコンパイルが済んだことを待つ

- **日付**: 2026-12-30
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3285](https://github.com/kompiro/karasu/issues/3285)
  - 関連 Issue: [#3208](https://github.com/kompiro/karasu/issues/3208)（タブの復元）、[#1842](https://github.com/kompiro/karasu/issues/1842)（ハイライトの復元）
  - 関連 ADR: [ADR-3598](../adr/3598-first-run-tour-resume.md)（hash の指すファイルを待ってから復元する）、[ADR-4289](../adr/4289-auto-switch-once-per-opening.md)（ファイルを開いた回数を数え、その回のコンパイルを待つ）、[ADR-4241](../adr/4241-org-anchor-with-organization.md)
  - 関連 TPL: [TPL-1842](../test-perspectives/TPL-1842-restore-state-survive-later-reset.md)
  - コード: `packages/app/src/hooks/useHistoryNavigation.ts`、`packages/app/src/hooks/useAppViews.ts`

## 背景・課題

中身がまだほとんど無いモデルで Deploy・Org・CRUD のタブを開き、ページを読み込み直すと、System タブに戻される。URL を
開いたときも同じである。

起動のとき、app は URL の hash が指すタブをいったん出す。その後にファイルが開くと、タブは System に戻る。そこで
`useHistoryNavigation` は、ファイルが開いた後にもう一度タブを当てる。「ファイルが開いた後」かどうかは、パスの索引に 1 件でも
入っているかで見ている。索引に入るのは service・domain・client と組織の team なので、どれも無いモデルでは索引が空のまま
で、いつまでも待つ。

実際の app で、索引が空になる 6 つのモデルを 4 つの hash で開いて確かめた。24 通りのうち 21 通りで、hash と違うタブになった。

| モデル | `#krs-deploy` | `#krs-org-root` | `#krs-org-tree` | `#krs-matrix` |
| --- | --- | --- | --- | --- |
| 空のファイル | System | System | System | System |
| コメントだけ | System | System | System | System |
| 中身の無い `system` | System | System | System | System |
| `system` と `user` だけ | System | System | System | System |
| `deploy` だけ | 正しい | Deploy | Deploy | Deploy |
| team の無い `organization` だけ | Org | 正しい | 正しい | Org |

`deploy` だけ、`organization` だけのファイルで合っているものは、復元されたのではない。空の System タブを避ける自動の切り替え
（ADR-4289）が、たまたま同じタブを選んでいる。

## 現状（インベントリ）

Issue は「プロジェクトの読み込みが終わった」を表す合図を app に足すことを提案している。**起票の後に、同じことを表す状態が
別の修正で入った。**

| 知りたいこと | 今ある状態 | 入れた修正 |
| --- | --- | --- |
| ファイルが開いたか | `AppState.currentFilePath` が `null` でない。プロジェクトを切り替えると `null` に戻る | 以前から |
| 何回目に開いたか | `AppState.viewResets`。タブを System に戻すたびに増える | #4289 |
| 開いているファイルの索引が届いたか | `pathIndexState`。`compiling`・`current`・`failed` のどれか | #3598 |
| その回に開いた内容のコンパイルが済んだか | `useSystemView` の `settledOpening` を `viewResets` と比べる | #4289 |

`useHistoryNavigation` も `pathIndexState` をすでに受け取っている。戻る・進むの処理（#4145、#4155）はこれだけで判断し、索引が
空でも待ち続けない。索引の件数を見て判断しているのは、`packages/app/src` では起動時の復元だけである。

## 制約・前提

- 復元を当てるのは、ファイルが開いてタブが System に戻った**後**でなければならない（TPL-1842）
- 起動で履歴の項目を増やさない（#3284、ADR-4289 の決定 4）
- 訪問者が先に動いたら、復元はそこで終わる（#3598）

## 検討した選択肢

### 案1: 今ある `pathIndexState` で待つ

索引の件数を見るのをやめ、`pathIndexState` が `compiling` でなくなるのを待つ。`useAppViews` は、ファイルがまだ開いていない
（`currentFilePath` が `null`）あいだも `compiling` を渡す。

- 良い点: 新しい状態を足さない。起動の復元と、戻る・進むが同じ状態で判断する
- 悪い点: 「プロジェクトの読み込みが終わった」という名前の合図はできない

### 案2: reducer に `projectLoaded` を足す

- 良い点: 名前のとおりに読める
- 悪い点: `currentFilePath !== null` と同じことを別の値で持ち、2 つがずれうる。drill の解決には結局コンパイルを待つので、
  `pathIndexState` も要る

### 案3: 出来事を知らせる仕組み（event bus）

- 悪い点: 出来事は一度きりなので、後から現れた受け手は聞き逃す。React の描画と順序が揃う保証も無く、復元で大事な「どちらが
  後か」を受け手がまた推測することになる

## 現時点の方針

**案1 を採用する。** 合図が必要だった理由は「読み込みが終わったかを、索引の中身から推測していた」ことで、推測しなくて済む
状態はもうある。足りないのは、起動の復元がそれを使っていないことだけである。

Issue の問いへの答え:

| 問い | 答え |
| --- | --- |
| 合図をどこに置くか | 新しく置かない。app の状態とコンパイルの結果から `useAppViews` が求め、使う hook に渡す |
| 「読み込みが終わった」のほかに、どの出来事を扱うか | ファイルが変わったことは `viewResets`、コンパイルが済んだことは `pathIndexState` と `settledOpening` が表す。「図が描かれた」は、待つ処理が無いので足さない |
| 一度きりか、繰り返すか | 出来事ではなく状態なので、いつ見ても今の答えが得られる。プロジェクトを切り替えると `compiling` に戻る。どの回を待っているのかを区別したい処理は、`viewResets` の値を控えて比べる |
| `useHistoryNavigation` をどう移すか | タブ・ハイライト・drill のすべてが、同じ `pathIndexState` を待つ。索引が空でも、無い id の drill と同じく最上位を開いて、復元を終える |

### 挙動の変わるところ

- 索引が空になるモデルでも、hash の指すタブが開く。そのタブに描くものが無ければ、空のタブが開く
- **自動の切り替えより hash が優先される。** `deploy` だけのファイルを `#krs-matrix` で開くと、今は Deploy に移るが、直した後は
  空の CRUD になる。索引が空でないモデルでは、今もそうなっている（team のある `organization` だけのファイルを `#krs-deploy` で
  開くと、空の Deploy になる）。`#krs-system-root` は今と同じく自動の切り替えに従う
- 復元がコンパイルの後に必ず終わる。今は索引が空のあいだ終わらず、後からモデルに service を書き足した時点で、起動時の hash の
  タブへ突然移ることがある

- 保存先が遅く、ファイルが開く前にコンパイルが先に済んだときも復元される。今は、索引が空でないモデルでもタブと drill が
  消えることがある（ファイルが開くのを 600 ms 遅らせて確かめた）

試作で確かめた。前の節の 24 通りはすべて hash のとおりのタブになり、履歴の項目の数は変わらなかった。hash と履歴の既存の e2e
（AT-0046、AT-1094、AT-1907、AT-3284、AT-4155、AT-4289）も通った。

**一緒に直すもの: ハイライト付きの hash と自動の切り替えが重なると、履歴の項目が 1 つ増える。** `deploy` だけのファイルを
`#krs-system-root:X` で開いた場合がこれに当たる。復元が先に終わり、その後に来る自動の切り替えが、訪問者の操作と同じように
履歴に積まれるので、Back で空の System タブに着く。今は team のある `organization` だけのファイルで起きていて、この設計だけを
入れると、索引が空のファイルにも広がる。

### 実装の指針

1. `useAppViews`: `currentFilePath` が `null` のあいだ、`pathIndexState` に `compiling` を渡す。型のコメントに、ファイルが
   開くまでも含むことを書く
2. `useHistoryNavigation` の復元の effect: `indexReady` と、索引が空なら待つ分岐を消す。`compiling` のあいだ待つ行は今のまま
   残る
3. 同じ hook の、hash を書く effect: 復元の途中で書いたときは、`openedHashRef` を消さずに、書いた後の `nav.hash()` に
   置き換える（ブラウザーは日本語の id をエンコードして返すので、書く前の文字列とは一致しない）。
   自動の切り替えが、起動時の項目を離れるものだと分かり、積まずに置き換える。復元の終わりを自動の切り替えまで延ばす方法は
   採らない。切り替えがハイライトを消すので、復元が終わらなくなる。同じ理由で、ハイライトを当てた直後の
   同じ commit で切り替わったときは、待つ相手からハイライトを外して復元を終える
4. 既存のテストの直し: 復元の単体テストのうち 28 件は、「まだ読み込み中」を空の索引だけで表し、`pathIndexState` には既定の
   `current` を渡している。app ではこの組は「済んだが空」を意味する。索引を渡すまでは `compiling` を渡すように直す。確かめる
   内容は変えない
5. 足すテスト
   - 単体: 索引が空のまま `current` になったら、タブとハイライトが当たって復元が終わり、次の操作が履歴に積まれる。ファイルが
     開く前は、当たらない。ハイライト付きの hash で `deploy` だけ、`organization` だけのファイルを開き、自動で切り替わっても、
     履歴の項目は増えず、復元が終わって次の操作が積まれる。日本語の id のハイライトと、ハイライトと切り替えが同じ commit に
     なる場合も確かめる
   - e2e: AT-1094 の AT-I に、上の表の「空のファイル」と「`deploy` だけ」を足す
6. TPL-1842 の、「索引が空でなければ、ファイルはもう開いた」と教えている箇所をすべて直す。観点の段落、チェックリストの合図の
   例（「model 由来 index の非空など」）と回帰テストの項目（「空 index で再適用なし → index 充填で再適用」）、対処パターン、
   関連テストの説明にある。戻る・進むの退避を「mount の退避と違い、index が空でも捨てる」と説明している文も、違わなくなる
   ので直す。`useHistoryNavigation` の `pendingMoveRef` のコメントも同じである。残すと、次の hook が同じ推測をする

1 つの PR で実装する。

### 影響範囲・マイグレーション

- URL の形は変わらない
- `docs/spec/` の変更は無い

## 未解決の問い / 決めないこと

- **`pathIndexState` は、開いた回数ではなくファイルのパスで比べている。** 同じファイルを開き直したときは、前の回の結果でも
  `current` になる。起動の復元は最初の 1 回だけなので、困らない。回数で比べる必要が出たら、`useSystemView` の
  `settledOpening` と同じものを `useOrgView` にも持たせる
