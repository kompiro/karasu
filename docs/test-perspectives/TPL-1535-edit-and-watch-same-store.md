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
- 一瞬の I/O エラーの後にタイプすると実ファイルが空で保存される（空フォールバック上書き）
- いずれも単発操作のテストは緑。並行・高速操作・エラー注入でしか出ない

## チェックリスト

watch + write するストア / 非同期選択を実装・修正するとき:

- [ ] 自分の write を **直列化**しているか（`SerialQueue` 等）。並行 write が reorder してディスクが古い値で終わらないか
- [ ] watch の echo ガードが **中間の自己 write も識別**できるか。「現在 buffer と一致」だけでなく **最近自分が書いた値の集合**（または世代トークン）で判定しているか。外部 write は素通しされるか
- [ ] その自己 write 記録は **開いているファイルにスコープ**されているか（別ファイルで書いた値が現在ファイルの外部更新を誤抑止しないか）。content 一致での識別はフルコンテンツ衝突で誤抑止しうる点を理解しているか（世代トークンなら回避可能）
- [ ] 開いているファイルを **読み直す経路**が、コミット前の保存を古い内容で巻き戻さないか。読み直した値はそのあと届く自分の write の echo ガードで見逃され、次の打鍵が古い内容を元に上書きする。開いているなら読まずに buffer を使えないか
- [ ] 非同期選択に **シーケンストークン**があり、最新の選択だけが state を更新するか（遅い先行 read が後勝ちしないか）
- [ ] read 失敗時に **「存在しない（→空で良い）」と「存在するが read 失敗（→空で着地させない）」を区別**しているか。空 buffer が後続書き込みで実ファイルを上書きしないか
- [ ] 巻き戻り / 取り違え / 空上書きの **negative テスト**（並行 write・out-of-order read・exists+read失敗）があるか

## 既知の対処パターン

- editor 書き込みを `SerialQueue.run()`（`packages/app/src/fs/serial-queue.ts`、TPL-1530 と共用）で直列化 → ディスクは最新値で終わる
- 直近 write の値を bounded set に記録し、watcher は `isOwnWrite(fresh)` で自己エコー（中間含む）を抑止。外部 write は集合に無いので反映される（`useSerializedFileWrite` + `useEditorExternalRefresh`）。**集合は開いているファイルにスコープする**（ファイル切替でクリア）— 別ファイルで打った値が現在ファイルの外部更新を誤抑止しないように
- 非同期選択は `const seq = ++latest.current; … if (seq !== latest.current) return;` で最新のみ反映（`useFileSelection`）
- read 失敗時は `fs.exists()` で分岐し、存在するなら空 buffer に着地させず選択を中止する
- 開いているファイルを選び直すガイドのシーンは読まずに buffer を保ち、view の初期化と進行中の読み取りの追い越しだけを行う（`useFileSelection` の `keepOpenFile`、#3600）。ファイルツリーで開いているファイルをクリックする経路も同じ（`clickFile`、#3626）。**読まない判定は `selectFile` の中に置かず、クリックの側に置く**: 開いているファイルがディスクから消えた後（フォルダごとの削除、別タブの削除）に同じ名前で作り直す経路は、作成後の読み直しに頼っている（ファイルが残っていれば作成を断る。#4058）。引き換えに、watcher が拾わなかった変更（自分の write と同じ内容の外部 write（#4059）、別タブの write）をクリックで読み直すことはできなくなる
- プロジェクトの切り替えで `index.krs` を開く effect は、プロジェクトのオブジェクトではなく id に依存させる。名前の変更でオブジェクトが入れ替わると、開いているファイルを読み直すことになる（`useProjectInitialization`、#4056）
- 別のファイルへ移り、保存のコミット前に元のファイルへ戻ると、元のファイルは開いていないので読み直しが残る（#4057）

## 派生元 spec

なし（retrospective TPL — #1535 / #1536 の bug 修正から抽出）。

## 関連テスト

- `packages/app/src/hooks/useSerializedFileWrite.test.ts`（直列化・自己 write 追跡・bounded 退避・ファイル切替でのクリア）
- `packages/app/src/hooks/useEditorExternalRefresh.test.ts`（中間自己 write の抑止 / 外部 write は反映）
- `packages/app/src/hooks/useFileSelection.test.ts`（out-of-order read で最新が勝つ / exists+read失敗で空上書きしない / `keeps an edit whose save has not committed, in the buffer and on disk`: 書き込みの遅い fs で、打鍵の直後に開いているファイルをクリックしても編集が残る / `reads the open file again when it was gone and is created anew`: 作成後の読み直しは残す）
- `packages/app/src/hooks/useProjectInitialization.test.ts`（`keeps the open file when the open project is renamed`: プロジェクトの名前を変えても、開いているファイルを読み直さない）
- `packages/e2e/tests/at-0005-file-management-ui.spec.ts`（`clicking the open file keeps an edit that is still being saved (AC-7)`: 同じことを実ブラウザの OPFS で、書き込みの完了を止めて確かめる）
- `packages/app/src/components/first-run/use-guided-scene.test.ts`（`keeps an edit made just before Next, in the buffer and on disk`: 書き込みの遅い fs で、打鍵の直後に同じファイルのシーンへ進んでも編集が残る）
- `packages/app/src/fs/observable-provider.test.ts`（`update (serialized read-modify-write)` › `serializes concurrent updates to the same path (no lost update)` / `serializes a writeFile against an update on the same path`: 同一 path への並行 write が直列化され、古い値で終わらない）
- `packages/app/src/lib/append-style-rule.test.ts`（`upsertEdgeDirectionRule` › `does not clobber a concurrent editor save when run through the serialized provider`: スタイル追記とエディタ保存が同じストアに並行 write しても上書き消失しない）
