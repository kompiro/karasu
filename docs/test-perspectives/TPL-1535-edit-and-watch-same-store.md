---
id: TPL-1535
title: "自分で書き込みつつ監視するストアでは、書き込みを直列化し自己エコーと非同期 read レースを処理する"
status: active
date: 2026-06-13
applicable_to:
  - "エディタのオートセーブのように、同じファイル/キーへ自分で write しつつ、その変更を watch/subscribe して buffer に反映する UI"
  - "高速に切り替わる選択（ファイルツリーのクリック、タブ切替）で非同期 read → state 反映する箇所"
  - "read 失敗時に「空」へフォールバックし、その空 buffer が後続の書き込みで永続化されうる箇所"
known_consumers:
  - editor-autosave
  - file-selection
discovered_from:
  - issue: "#1535"
  - issue: "#1536"
  - issue: "#3626"
  - issue: "#4056"
  - issue: "#4057"
  - issue: "#4059"
  - issue: "#4075"
  - issue: "#4478"
  - root_cause_file: "packages/app/src/components/AppShell.tsx"
  - root_cause_file: "packages/app/src/hooks/useFileSelection.ts"
related_to:
  - TPL-1530
topic: app-ui
scope:
  packages:
    - app
---

# TPL-1535: 自分で書き込みつつ監視するストアでは、書き込みを直列化し自己エコーと非同期 read レースを処理する

## 観点

「同じファイルへ自分で write し、かつその変更を watch して buffer に反映する」ループ（エディタのオートセーブ）と、「高速に切り替わる選択で非同期 read → 反映」する経路には、ハッピーパスでは出ない 3 つの罠がある。いずれも **ユーザーの入力が静かに巻き戻る / 上書き消失する** 形で表面化する。

1. **書き込みの非直列化（reorder）** — キーストロークごとに `writeFile` を並行発火すると、OPFS は `close()` でコミットするため **古い write が新しい write の後にコミット** し、ディスクに古い内容が残る。次回ロードで直近の入力が失われる（#1535）。
2. **自己エコーの誤検知** — write を watch しているので、自分の write も change イベントで返ってくる。echo ガードを「現在の buffer と一致したら無視」だけで実装すると、**中間の自己 write（新しい write の後にコミットした古いキーストローク）は buffer と異なる** ため「外部変更」と誤認し、エディタを古い内容に巻き戻す（#1535）。
3. **非同期 read レース + 空フォールバックの上書き** — A をクリック→B をクリックで、A の read が B より後に解決すると最後の dispatch が A になり誤ったファイルを表示する。さらに read 失敗時に空内容へフォールバックすると、**存在するファイルに対する一時的な read 失敗で空 buffer に着地** し、次のキーストロークが実ファイルを空で上書きする（#1536）。

## 想定される失敗モード

- タイプ中に直近の数文字が突然消える / 古い内容に戻る（write reorder・自己エコー巻き戻し）
- ファイルを素早く切り替えると違うファイルの内容が出る（read レース）
- 編集した直後に別のファイルへ移って戻ると、保存前の古い内容が開く（保存の待ち行列を読み取りが知らない。#4057）
- 外からの変更がエディタに出ず、次の打鍵で取り消される（自分が少し前に書いた内容と同じだったので、自己エコーと見なした。#4059）
- 2 つのタブで同じファイルを編集すると、古い buffer を持つタブの次の打鍵が、もう一方の編集を丸ごと消す（別のタブの write は通知が来ない。#4075）
- 一瞬の I/O エラーの後にタイプすると実ファイルが空で保存される（空フォールバック上書き）
- いずれも単発操作のテストは緑。並行・高速操作・エラー注入でしか出ない

## チェックリスト

watch + write するストア / 非同期選択を実装・修正するとき:

- [ ] 自分の write を **直列化**しているか（`SerialQueue` 等）。並行 write が reorder してディスクが古い値で終わらないか
- [ ] watch の echo ガードが **中間の自己 write も識別**できるか。「現在 buffer と一致」だけでなく、**読み取りと自分の write の順序**（または世代）で判定しているか。外部 write は素通しされるか
- [ ] 自己エコーを **書いた内容の一致で見分けていないか**。外部 write は、自分が少し前に書いた内容をもう一度書くことがある（スタイルの方向を戻す、空のファイルを作り直すなど。#4059）
- [ ] buffer を更新する経路が、**どのファイルの内容か**を伝えているか。ファイルを切り替えている途中に前のファイルの内容が届くと、次のファイルの buffer に入り、次の打鍵がそのファイルを丸ごと上書きする
- [ ] 保存が失敗したとき、ディスクに残った 1 つ前の内容で buffer を戻さないか
- [ ] watch の通知を受けて始めた読み取りが、再描画で捨てられないか。最後の外部 write のあとには、読み直すきっかけになる通知が来ない
- [ ] 同じファイルの **読み取りが、先に頼んだ write の結果を返す**か。write の待ち行列は 1 つか（上の層に別の待ち行列があると、そこで待っている write を読み取りは知らない。#4057）
- [ ] 開いているファイルを **読み直す経路**が、コミット前の保存を古い内容で巻き戻さないか。次の打鍵が古い内容を元に上書きする。開いているなら読まずに buffer を使えないか
- [ ] 保存の直前に、ディスクが **buffer の元になった内容のままか** を確かめているか。通知の来ない write（別のタブなど）があれば、上書きせずに聞く（#4075）
- [ ] 比べる相手の「元の内容」を、**エディタに入ったときと保存したときだけ** 控えているか。読んだだけで控えると、エディタに出ていない変更を見たことにして、次の保存が消す
- [ ] 別のタブからの知らせを、**自分の write と同じ口（`watch`）に流していないか**。`watch` を聞く側は「同じタブの中では後から書いたほうが勝つ」として聞かずに buffer を置き換えるので、未保存の編集が消える（#4478）
- [ ] 別のタブで名前が変わったファイルへの、**待っている保存と質問への答え**を、新しい名前に移しているか。元の名前のまま書くと、消えたファイルが作り直されて 2 つに分かれる（#4478）
- [ ] 「写してから元を消す」操作は、**元を消す直前に、元と写した先の両方を**写したときの内容と比べているか。別のタブの write は通知に頼れず、写した先もほかのタブから見えている（#4478）
- [ ] 非同期選択に **シーケンストークン**があり、最新の選択だけが state を更新するか（遅い先行 read が後勝ちしないか）
- [ ] read 失敗時に **「存在しない（→空で良い）」と「存在するが read 失敗（→空で着地させない）」を区別**しているか。空 buffer が後続書き込みで実ファイルを上書きしないか
- [ ] 巻き戻り / 取り違え / 空上書きの **negative テスト**（並行 write・out-of-order read・exists+read失敗）があるか

## 既知の対処パターン

- 同じファイルへの write と読み取りを、`ObservableFileSystemProvider` のパスごとの `SerialQueue`（`packages/app/src/fs/serial-queue.ts`、TPL-1530 と共用）1 本で直列化する → ディスクは最新値で終わり、読み取りは先に頼んだ write の結果を返す。読み取りの途中に頼んだ write は、読み取りを待つ。エディタの側に別の待ち行列を置かない（#4057）
- 自己エコーは、内容の記録ではなく順序で見分ける（`useEditorExternalRefresh`、#4059）。通知を受けた読み取りは待ち行列に並ぶので、先に頼んだ write のうち最後のものの結果を返す。それが自分の write なら buffer と一致し、中間の打鍵の通知でも同じになる。読み取りを頼んだ後に編集があれば（`editCountsRef`。ファイルごとに数える）、その編集のほうが新しいので読み取りを捨て、その編集の通知に任せる。保存が失敗したときも数を進める。ディスクは 1 つ前の保存のままなので、読み取った内容で打った文字を戻さないため
- buffer の更新は、どのファイルの内容かを持たせる（`UPDATE_FILE_CONTENT` の `path`）。ファイルを選んでから画面に出るまでの間に届いた前のファイルの内容は、reducer が捨てる
- 非同期選択は `const seq = ++latest.current; … if (seq !== latest.current) return;` で最新のみ反映（`useFileSelection`）
- read 失敗時は `fs.exists()` で分岐し、存在するなら空 buffer に着地させず選択を中止する
- 開いているファイルを選び直すガイドのシーンは読まずに buffer を保ち、view の初期化と進行中の読み取りの追い越しだけを行う（`useFileSelection` の `keepOpenFile`、#3600）。ファイルツリーで開いているファイルをクリックする経路も同じ（`clickFile`、#3626）。**読まない判定は `selectFile` の中に置かず、クリックの側に置く**: `selectFile` は、作成の後のように開いているファイルの今の内容が要る経路でも呼ばれる。watcher が拾わない別タブの write は、クリックではなく、ウィンドウにフォーカスが戻ったときに読み直す（#4075）
- 別のタブの write は、内容の比較で見つける（#4075）。`ObservableFileSystemProvider` がファイルごとに「エディタとそろっていた内容」を控え、`save` が書く前にディスクと比べる。フォーカスが戻ったときの確認（`useEditorExternalRefresh`）も同じ控えを使う。未保存の編集が無ければ聞かずに読み直し、あれば `useOutsideChange` で聞く。答えは、見せた内容にだけ効かせる
- 別のタブからの知らせは `BroadcastChannel` で受け、`watch` ではなく `watchOutside` に流す（`fs/tab-store.ts`、#4478）。中身は種類とパスだけで、内容はいつもディスクから読む。届かなかった分は、タブに戻ったときの読み直しで埋める。保存は、書き始める前にディスクを読むところまでを `withDisk` に置き、そのあいだに名前が変われば新しい名前の待ち行列に並び直す（`followMove`）
- プロジェクトの切り替えで `index.krs` を開く effect は、プロジェクトのオブジェクトではなく id に依存させる。名前の変更でオブジェクトが入れ替わると、開いているファイルを読み直すことになる（`useProjectInitialization`、#4056）
- 別のファイルへ移り、保存のコミット前に元のファイルへ戻るときは、元のファイルは開いていないので読み取りが要る。読み取りが保存を待つので、直前の編集を含む内容が開く（#4057）

## 派生元 spec

なし（retrospective TPL — #1535 / #1536 の bug 修正から抽出）。

## 関連テスト

- `packages/app/src/hooks/useEditorExternalRefresh.test.ts`（中間自己 write の抑止 / 外部 write は反映 / `drops a read that an edit has overtaken` / `still refreshes when the app renders while the write is being read`）
- `packages/app/src/hooks/useEditorDocument.test.ts`（`the buffer follows the disk (#4059, TPL-1535)`: 読み書きの遅い fs で、エディタが少し前に書いた内容を外から書いても反映し、打鍵の途中の内容には戻らない / `keeps what was typed when its save fails` / `while the next file opens`: 切り替えの途中に届いた前のファイルの内容を、次のファイルに出さない。次のファイルへの外部 write は、前のファイルの保存が失敗しても反映する）
- `packages/app/src/state/app-reducer.test.ts`（`UPDATE_FILE_CONTENT (#4057)`: 別のファイルの内容では、開いているファイルの buffer を変えない）
- `packages/e2e/tests/at-1150-editor-external-refresh.spec.ts`（図で選んだ方向が、開いている `.krs.style` に反映される。エディタが先に書いた方向へ戻す場合も）
- `packages/app/src/hooks/useFileSelection.test.ts`（out-of-order read で最新が勝つ / exists+read失敗で空上書きしない / `keeps an edit whose save has not committed, in the buffer and on disk`: 書き込みの遅い fs で、打鍵の直後に開いているファイルをクリックしても編集が残る / `shows the open file empty when it was gone and is created anew`: ディスクから消えた後に作り直した内容が出る / `opens a file left a moment ago with the edit its save has not committed (#4057)`）
- `packages/app/src/hooks/useOutsideChange.test.ts`（別のタブの write を、ディスクへ直接書いて再現する。聞かずに読み直す、聞く、聞き直す、打った直後の操作 / `asks at the next save, though the diagram has read the change before` / `types on while the saves take their time, and gets the focus in between`: 自分の保存を別のタブの write と取り違えない）
- `packages/e2e/tests/at-4075-file-changed-in-another-tab.spec.ts`（同じことを、実ブラウザの 2 つのタブで確かめる）
- `packages/app/src/hooks/useProjectInitialization.test.ts`（`keeps the open file when the open project is renamed`: プロジェクトの名前を変えても、開いているファイルを読み直さない）
- `packages/e2e/tests/at-0005-file-management-ui.spec.ts`（`clicking the open file keeps an edit that is still being saved (AC-7)`: 同じことを実ブラウザの OPFS で、書き込みの完了を止めて確かめる / `a file left a moment ago opens with the edit that is still being saved (AC-7)`）
- `packages/app/src/components/first-run/use-guided-scene.test.ts`（`keeps an edit made just before Next, in the buffer and on disk`: 書き込みの遅い fs で、打鍵の直後に同じファイルのシーンへ進んでも編集が残る）
- `packages/app/src/fs/observable-provider.test.ts`（`commits writes to one path in the order they were asked for, one at a time` / `readFile waits for the writes asked for before it (#4057)` / `update (serialized read-modify-write)` › `serializes concurrent updates to the same path (no lost update)` / `serializes a writeFile against an update on the same path`: 同一 path への並行 write が直列化され、古い値で終わらない）
- `packages/app/src/lib/append-style-rule.test.ts`（`upsertEdgeDirectionRule` › `does not clobber a concurrent editor save when run through the serialized provider`: スタイル追記とエディタ保存が同じストアに並行 write しても上書き消失しない）
- `packages/app/src/fs/observable-provider.tabs.test.ts`（別のタブの write が `watch` に流れない / `has saves that wait write under the new name, in order, before later ones`: 待っている保存が、消えた元の名前のファイルを作り直さない）
- `packages/app/src/utils/file-tree-fs.test.ts`（`copyForRename, right before the old name is removed`: 元と写した先のそれぞれを、名前の変更の途中に、知らせを出さずに書き換える）
- `packages/app/src/hooks/useFollowOtherTabs.test.ts`（続けて名前が変わっても途中で止まらない、確かめているあいだに打たれたら閉じない）
- `packages/e2e/tests/at-4478-follow-other-tabs.spec.ts`（同じことを、実ブラウザの 2 つのタブで確かめる）
