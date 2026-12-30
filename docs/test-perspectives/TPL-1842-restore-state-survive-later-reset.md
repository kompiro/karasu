---
id: TPL-1842
title: "URL/共有から復元する state は、後発の seed reset を越えて再適用する"
status: active
date: 2026-06-30
applicable_to:
  - "mount 時に hash / 共有ペイロードから state を復元する hook（activeView / viewPath / highlight / 選択中ブロック など）"
  - "子 effect で復元 dispatch した後に、親の seed/初期化 effect が SELECT_FILE → VIEW_RESET 等で同じ state を巻き戻す構成（MemoryModeApp + useHistoryNavigation）"
  - "`popstate` で受けた hash の id を、図とは別に届く index で解決する hook"
known_consumers:
  - history-navigation
discovered_from:
  - issue: "#1842"
  - issue: "#3208"
  - issue: "#3284"
  - issue: "#4145"
  - issue: "#4155"
  - issue: "#3285"
  - root_cause_file: "packages/app/src/hooks/useHistoryNavigation.ts"
related_to:
  - TPL-1827
topic: navigation
scope:
  packages:
    - app
---

# TPL-1842: URL/共有から復元する state は、後発の seed reset を越えて再適用する

## 観点

mount 時に hash や共有ペイロードから復元した state（`viewPath` / `highlightedNodeId` / 選択中アイテム等）は、**子 effect で一度 dispatch しただけでは生き残らない**。React の effect 実行順は子 → 親なので、`useHistoryNavigation`（子）の mount effect ① が復元を dispatch した直後に、`MemoryModeApp`（親）の project-seed effect が `selectFileWithContent` → `SELECT_FILE` → `VIEW_RESET` を走らせ、同じ state を初期値に巻き戻す。

`viewPath`（drill 先 node）は effect ② が compile が落ち着いた後に index で再解決するため生き残るが、**同じ deferral を持たない復元値は seed reset で黙って消える**。#1842 では `target.highlight` を encode はしていたのに、開いたとき highlight が消える bug がこれだった（node だけ生き残り highlight だけ消える非対称）。

復元値ごとに「seed の VIEW_RESET より後に再適用する」遅延機構（pending ref → 合図で再 dispatch）を用意する必要がある。合図には「ファイルが開き、その compile が落ち着いた」という**状態**（`pathIndexState` が `compiling` でない）を使う。ファイルが開いた時点で reset は済んでいるので、reset の前に再適用してしまう取り違えを避けられる。

**index の中身を合図にしない（#3285）。** 「index が非空＝ファイルはもう開いた」は正しいが、逆は成り立たない。空のファイルや `deploy` だけのファイルでは、読み込みが終わっても index は空のままである。#3285 までは非空を待っていたので、そういうファイルでは hash のタブが開かず、後から service を書き足した時点で、起動時の hash のタブへ突然移った。空の index は「まだ」ではなく「drill する先が無い」という答えとして扱う。

### 復元が落ち着くまでの途中の state を history に積まない（#3284）

deferral を入れると、mount から再適用が commit されるまでのあいだ、hash を書く effect は
**復元前の state** を何度も見る。mount 直後の `system` root、seed の reset、effect ② の
dispatch が反映される直前の commit である。これらを `pushState` すると、deep link を
開いただけで history に途中の entry が積まれ、Back が `#krs-system-root` や reset 後の
タブを経由してからリンク元に戻る。#3208 は view の再適用だけを replace にしていたので、
mount 時の 2 件と、node・highlight の再適用の直前の 1 件が push のまま残っていた
（実アプリでは highlight 付きのリンクで `history.length` が 4 増えていた）。

判定は 1 つにまとめる: **hash が名指す全フィールドが再適用され、その値が state に
commit されるまで、hash の書き込みはすべて replace にする。** pending ref が空になった
だけでは足りない。effect ② の dispatch は同じ commit の effect ③ にはまだ見えないので、
dispatch した値と state を突き合わせて「反映済み」を判定する。

### mount だけでなく、開いた直後の hash の移動も index を待つ（#4145）

図と node-path index は別々の compile から来るので、図が画面に出た時点で index がまだ前のもの（起動直後なら
空）のことがある。index が render された後も、`popstate` の listener が新しい index で張り直されるのは
描画の後の passive effect なので、そのあいだの移動は古い index を見る。ここで「index に無い id は root」と
解決すると、hash は drill 先を指したまま図だけが root に残り、後から index が届いても直らない。
図は root に置いて drill を退避し（前の index の path を当てない）、compile が落ち着いた effect で解決する。mount の退避と同じく、index が空でも compile が失敗しても、
落ち着いた時点で必ず解決するか捨てる。待ち続けると、次の操作が push でなく replace になり、後で書かれた node へ図が勝手に移る。
別のファイルを名指す移動（#4155）は、そのファイルの `SELECT_FILE` が view を reset するので、drill だけでなくタブと
highlight も退避し、そのファイルが開いて compile が落ち着いてから当てる。entry はすでに行き先を指しているので、待つあいだは
ファイルが開いた commit を含めて何も書かず、drill が commit されたときの書き込みだけを replace にする（push すると
Forward の履歴が消え、root を replace で書くと、待つあいだに Forward した後の Back が root に着く）。読み込みが失敗したとき、訪問者が先に別のファイルを
開いたときは捨てる。失敗したときは、entry を開いたままのファイルの状態で replace する（entry が、開いていない
ファイルを指したまま残らないように）。ファイルを名指さない hash の移動が最初のファイルが開く前に来たときは、まだ退避していない。

## 想定される失敗モード

- 共有リンクを開くと drill 先 node は復元されるのに highlight（選択強調）だけ消える、のような **復元値の非対称な欠落**
- **索引が空になる model でだけ復元が終わらない**（空のファイル、`deploy` だけのファイル）。index の大きさから読み込みの完了を推測していると起きる（#3285）
- ハッピーパス（seed reset の無いモード / reset 前に index が空のままのユニットテスト）は緑で、実アプリの mount 順でだけ再現
- 新しい復元フィールドを足したとき、node の deferral だけ真似て新フィールドの再適用を忘れる
- 再適用を「ファイルが開いて compile が落ち着くのを待たず」に行い、seed reset の**前**に走って結局上書きされる（順序の取り違え）
- 再適用が index 変化のたびに発火し、ユーザー編集で index が再計算されるたび古い highlight が蘇る（一度きりにしていない）
- **deep link を開いただけで history に entry が増え**、Back がリンク元に戻らず `#krs-system-root` などの途中の状態に着く（#3284）。replace の判定をフィールドごとに足すと、足し忘れたフィールドの再適用が push のまま残る
- 別のファイルの entry へ Back / Forward すると、そのファイルが root で開き、その root が新しい entry として push されて Forward の履歴が消える（#4155）
- 図が出た直後に hash のリンクを踏む・Back を押すと、hash だけ変わって図が root のまま残る（#4145）。負荷の高い CI でだけ落ちる E2E として現れ、テスト側の待ちを足すと製品の不具合が隠れる
- 復元の完了を「pending ref が空」だけで判定し、まだ commit されていない dispatch の直前の書き込みを push する

## チェックリスト

URL/共有から state を復元する hook を実装・修正するとき:

- [ ] 復元する各フィールドについて、後発の seed/初期化 effect（`SELECT_FILE` → `VIEW_RESET` 等）で巻き戻されないか確認したか
- [ ] 巻き戻されるなら pending ref に退避し、**seed reset より後**であることが保証される状態（ファイルが開いていて、その compile が落ち着いた）を合図に再 dispatch しているか。index の中身（非空など）から推測していないか [guard: `packages/app/src/hooks/history-restore-matrix.test.ts`]
- [ ] 再適用は **一度きり**か（pending ref を消費後 null にし、その後の index 変化で再発火しない） [guard: `packages/app/src/hooks/history-restore-matrix.test.ts`]
- [ ] node だけでなく highlight / 選択中ブロック等、**復元値すべて**に deferral があるか（非対称な取りこぼしがないか）
- [ ] 「mount → 子で復元 dispatch → 親 seed が reset → compile が落ち着く」を模した回帰テスト（`compiling` のあいだは再適用なし → `current` で再適用、を rerender で検証）があるか。index が空のまま `current` になる場合も確かめているか（#3285）
- [ ] mount から復元が commit されるまでの hash の書き込みがすべて replace で、cold boot 後の `history.length` が 1 だけ増えるか。復元が終わった後のユーザー操作は push に戻るか（#3284）
- [ ] `popstate` でも、開いているファイルの index が届く前の drill は退避し、届いてから解決しているか。待っているあいだに訪問者が動いたとき・index が空のとき・compile が失敗したときに捨てるか（#4145）
- [ ] 別のファイルを名指す `popstate` で、タブ・highlight・drill のすべてをそのファイルが開いて index が届くまで退避し、それまで entry に何も書かず、drill の commit を replace にしているか（#4155）

## 既知の対処パターン

- `pendingHighlightRef` に退避し、effect ② で `pathIndexState` が `compiling` でなくなった時点で `SET_HIGHLIGHTED_NODE` を再 dispatch、消費後 ref を null にして一度きりにする（`useHistoryNavigation.ts`）
- 「ファイルが開くまで」も `compiling` に含める（`pathIndexStateOf`）。`compiling` でなければ SELECT_FILE は既に走っているので、reset 前の再適用を避けられる（#3285）
- highlight-only-at-root（pending node 無し）のケースも同じ合図で再適用する（node の有無に依存しない）
- 復元中かどうかを 1 つのフラグ（`restoringDeepLinkRef`）で持ち、effect ② が dispatch した値（`restoreTargetRef`）が state に揃い、pending が空になった effect ③ で下ろす。フィールドごとの replace 判定を並べない（#3284）

## 派生元 spec

なし（retrospective TPL — #1842 から抽出）。共有 encode/restore の anchor 文法側は [[TPL-1827-deep-link-anchor-cross-surface-parity]] が守る。

## 関連テスト

- `packages/app/src/hooks/useHistoryNavigation.test.ts` › `pending highlight restoration (#1842)`（compile が落ち着くまで再適用なし → 落ち着いたら再適用 / 一度きり）
- `packages/e2e/tests/at-0046-system-id-in-viewpath.spec.ts` › `reload restores the drilled service from the hash (AC5)`（実アプリの mount 順で、reload 後に drill 先 node が seed reset を越えて復元される）
- `packages/app/src/hooks/useHistoryNavigation.test.ts` › `pending view restoration (#3208)`（`activeView` も同じ deferral で再適用する。node・highlight より先、一度きり。#3208 まで deploy / org / matrix の hash は seed reset で System に戻っていた）
- `packages/e2e/tests/at-1094-matrix-url-hash.spec.ts` › `a cold boot at ${hash} lands on the ${tab} tab (AT-I)` / `reloading on the ${tab} tab in memory mode stays on it (AT-I)`（実アプリの cold boot と reload で、非 system のタブが seed reset を越えて残る）
- `packages/app/src/hooks/useHistoryNavigation.test.ts` › `a cold boot on a deep link adds no history entry (#3284)`（実 reducer で、復元が commit されるまで `pushState` が 0 回、その後のユーザー操作は push）
- `packages/e2e/tests/at-3284-deep-link-cold-boot-history.spec.ts` › `a cold boot at ${hash} adds one history entry, and Back leaves it (AT-B)`（実アプリの cold boot で `history.length` が 1 だけ増え、Back でリンク元に戻る）
- `packages/app/src/hooks/useHistoryNavigation.test.ts` › `a file whose path index stays empty (#3285)`（index が空のまま compile が落ち着いてもタブが開いて復元が終わり、その後の操作は push。app が自分でタブを切り替えても entry は増えない）と `packages/e2e/tests/at-1094-matrix-url-hash.spec.ts` › `a cold boot of ${model} at ${hash} lands on the ${tab} tab (AT-I)`
- `packages/app/src/hooks/history-restore-matrix.test.ts` — `parseHash` が返す全フィールド（`keyof` への `Record`。新しいフィールドは行を足すまで型検査で落ちる）について、Project mode の cold boot の順序を実 reducer の上で通す。seed のファイルが開いていて index もある状態で hash 付きで mount し、hook が hash の名指すファイルを `onFileChange` で開かせ、その `SELECT_FILE` が view を reset する。各フィールドの各部分（org tree なら tab と mode、entity なら drill と mode）が reset を越えて戻ること（2 つ目の項目）と、訪問者が離れた後に index が変わり再描画されても、どの部分も再適用されないこと（3 つ目の項目）を確かめる。dispatch の回数に上限を置き、消費しない pending ref の再適用ループもハングではなく失敗になる。highlight を退避しない・highlight / view の pending を消費しない・node を退避しない・名指すファイルを開かない・ファイルを待たずに再適用する、の 6 つで赤くなるのを確かめた。org tree と entity の mode は reducer の外の state なので、reset で消えないことは hook でなく持ち主の作りによる。Memory / Serve mode の順序（compile が後から落ち着く）は #3284 のテストが見る。対象はこの hook だけで、別の hook が URL から state を復元し始めても表には加わらない。このため 1・4・5 つ目の項目は印なし
- `packages/app/src/hooks/useHistoryNavigation.test.ts` › `a move that arrives before the open file's index (#4145)`（index が前のファイルのまま・index は render 済みで listener が張り直される前、の両方で drill が届き、その後のファイルの切り替えは 1 回ずつ push。後者は `act` が passive effect を commit と一緒に流すので、`act` を使わずに再現する。訪問者の操作・空の index・compile の失敗では捨て、終わった後の操作は push）
- `packages/e2e/tests/at-3883-fit-diagram-to-pane.spec.ts` › `another domain's entity view starts whole (AT-E)`（起動直後に hash で移る。修正前は並列 10 の繰り返し 250 回で 116 回落ちた）
