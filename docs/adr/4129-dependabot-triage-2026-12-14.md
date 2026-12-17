---
id: ADR-4129
title: Dependabot トリアージ 2026-12-14：16 件すべてを採用し、oxlint だけ差し替え PR で入れ、要らなくなった override の tar@7 を消す
status: accepted
date: 2026-12-16
topic: build
related_to:
  - ADR-4005
  - ADR-3977
  - ADR-3965
  - ADR-3915
  - ADR-2474
  - ADR-784
scope:
  packages: [app, cli, core, docs-site, e2e, vscode-e2e]
  concerns: [ci, dependencies, security]
---

# ADR-4129: Dependabot トリアージ 2026-12-14：16 件すべてを採用し、oxlint だけ差し替え PR で入れ、要らなくなった override の tar@7 を消す

- **日付**: 2026-12-16
- **ステータス**: 決定済み
- **関連**:
  - Design Doc PR: [#4129](https://github.com/kompiro/karasu/pull/4129)（本 ADR に昇格し削除）
  - 対象 Dependabot PR: [#4110](https://github.com/kompiro/karasu/pull/4110) 〜 [#4125](https://github.com/kompiro/karasu/pull/4125)（16 件）
  - `oxlint` の差し替え PR: [#4136](https://github.com/kompiro/karasu/pull/4136)
  - override の `tar@7` を消す PR: [#4137](https://github.com/kompiro/karasu/pull/4137)
  - 前回トリアージ: [ADR-4005](./4005-dependabot-triage-2026-12-07.md)、[ADR-3965](./3965-dependabot-triage-2026-11-30.md)（マージの条件、rebase で版が動いたときの扱い、`oxlint` を差し替え PR にした前例）
  - `tar@7` を足した判断: [ADR-3977](./3977-dependabot-security-2026-12-03.md)
  - 判定語彙: [ADR-2474](./2474-dependabot-replacement-pr-vocabulary.md)
  - cooldown 7 日: [ADR-784](./784-update-dependencies-20260421.md)
  - 途中で見つけたテストの問題: [#4128](https://github.com/kompiro/karasu/issues/4128)、[#4145](https://github.com/kompiro/karasu/issues/4145)

## 決定

1. **16 件をすべて採用する。** 15 件は bot PR のままマージし、#4122（`oxlint`）は close して差し替え PR #4136 で入れる。
   `@dependabot ignore` はどれにも設定しない
2. **bot PR より先に #4128 を直す。** 生成テストが 5 秒の上限に近く、どの PR の `Check` も落としうるので、明示の timeout を付ける（#4132）
3. **16 件の後に、override の `tar@7: ^8.0.2` を消す**（#4137）。#4117 で `vscode-extension-tester` が `tar` を `^8.0.4` で
   求めるようになり、このキーに当たる依存が無くなった

kompiro は 2026-12-16 に 3 つともこの形で承認した。

| PR | 依存 | from → to | 種別 | 対象 | リスク | 判断 | 反映 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #4110 | `actions/setup-node` | 7.1.0 → 7.2.0 | minor | workflow 25 本 | low | 採用 | そのままマージ |
| #4111 | radix group（4 component） | patch 3 つ分 | patch | app（runtime） | low | 採用 | rebase 後にマージ |
| #4112 | `knip` | 6.50.0 → **6.55.0** | minor | root（dev） | low | 採用 | rebase 後にマージ（6.53.0 から繰り上がり） |
| #4113 | `tailwind-merge` | 3.7.1 → 3.7.3 | patch | app（runtime） | low | 採用 | rebase 後にマージ |
| #4114 | `fflate` | 0.8.3 → 0.8.4 | patch | app（runtime） | low | 採用 | rebase 後にマージ |
| #4115 | `@playwright/test` | 1.65.1 → 1.65.2 | patch | root・e2e（dev） | low | 採用 | rebase 後にマージ |
| #4116 | `astro` | 7.4.13 → 7.4.14 | patch | docs-site（dev） | low | 採用 | rebase 後にマージ（推移依存が繰り上がり） |
| #4117 | `vscode-extension-tester` | 8.30.0 → 8.31.0 | minor | vscode-e2e（dev） | low | 採用 | rebase 後にマージ（推移依存が繰り上がり） |
| #4118 | `@vitejs/plugin-react` | 6.3.0 → 6.3.1 | patch | app（dev） | low | 採用 | rebase 後にマージ |
| #4119 | `lefthook` | 2.2.4 → 2.3.2 | minor | root（dev） | low | 採用 | rebase 後にマージ |
| #4120 | `@testing-library/user-event` | 14.6.13 → 14.6.14 | patch | app（dev） | low | 採用 | rebase 後にマージ |
| #4121 | `dompurify` | 3.5.0 → 3.5.1 | patch | app（runtime） | low | 採用 | rebase 後にマージ |
| #4122 | `oxlint` | 1.96.0 → 1.97.0 | minor | root（dev） | low | 採用 | close し、#4136 で差し替え |
| #4123 | `@babel/parser` | 8.1.3 → **8.1.6** | patch | root（dev） | low | 採用 | rebase 後にマージ（8.1.5 から繰り上がり） |
| #4124 | `oxfmt` | 0.81.0 → 0.82.0 | minor | root（dev） | low | 採用 | rebase 後にマージ |
| #4125 | `lucide-react` | 1.84.0 → 1.88.0 | minor | app（runtime） | low | 採用 | そのままマージ |

## 背景

2026-12-14（月）に週次の Dependabot PR が 16 件起票された（npm 15 件、GitHub Actions 1 件）。security update の起票は無く、
open な security alert も 0 件だった。

14 件は CI が green で、次の 2 件は required check の `Check` が落ちていた。

| PR               | 落ちた step | 原因                                                                                                    |
| ---------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| #4122 `oxlint`   | Lint        | 新しい版が、karasu のテストに前からあった未使用変数を見つけた。bump を入れるにはコードの修正が要る      |
| #4119 `lefthook` | Test        | bump とは無関係。`import-arrival.test.ts` の生成テストが 5 秒の上限を超えた（6.2 秒）。#4128 に起こした |

起票時の base は `b00aef3f6` で、トリアージの時点の `origin/main`（`09cf1ee68`）より古かった。その間に main の `pnpm-lock.yaml`・
`pnpm-workspace.yaml`・`package.json` は動いていなかった。

### リスク分析の方法

bump 種別を問わず、16 件すべてを見た。npm の 15 件は次の手順による。

1. **lock の依存エッジ**: merge-base と head の `pnpm-lock.yaml` から、peer suffix を落とした `<owner> <dep> <version>` の
   集合を作って比べた
2. **registry のメタデータ**: 新しく入る 188 版（うち platform binding が 113 版）のすべてについて、公開日時、publisher、
   lifecycle script、`repository`、maintainers、依存の増減を、lock にある前の版と比べた
3. **provenance の出どころ**: provenance を持つ 181 版について、ビルド元のリポジトリ・workflow・ref を読んだ
4. **tarball の差分**: platform binding と、`@shikijs/langs`・`@shikijs/themes`・lock に無かった `@radix-ui/utils` を除く 72 組で
   `npm diff` を取り、追加行に `child_process`・`eval`・`new Function`・ネットワーク API・token の名前などが出るかを数え、
   出たものは文脈を読んだ。`@radix-ui/utils` は前の版が lock に無いので、中身をそのまま調べた
5. **advisory**: 188 版すべてを npm の advisory API に問い合わせた。該当は 0 件
6. **karasu での使い方**: リリースノートの変更のうち karasu に当たるものを探した。CI が確かめない挙動（`fflate`・`tailwind-merge`・
   `lefthook`・docs-site のビルド）と、最新の main での lint・format・knip は手元で動かした

#4110 は action のタグ・commit・`actions.lock` の一致と、ソースの差分を見た。

全体の結果は次のとおり。

- 公開からの経過は、188 版すべてがトリアージの時点で 7.7 日以上
- lifecycle script の追加・変更は無い
- publisher と `repository` が前の版から変わったものは無い。maintainers の変化は `@vitejs/plugin-react` の 1 件だけ（下記）
- provenance の無い 7 版（`knip`・`globster`・`unbash`・`fflate`・`dompurify`・`js-yaml` 5.5.1・`brace-expansion` 5.1.4）は、
  前の版も provenance が無く、publisher も同じ
- lock に無かったパッケージ名は `@radix-ui/utils` の 1 つだけ（下記）

## 理由（PR ごとの分析）

16 件すべてを low と判断した。以下は起票時の版についての分析で、rebase で入った版は「結果」に書く。

### #4122 `oxlint` 1.96.0 → 1.97.0（差し替え PR）

provenance（`oxc-project/oxc` の `release_apps.yml`）と 19 個の binding の構成は前の版と同じ。`no-unused-vars` が、別の関数の
中での複合代入（`x += ...`）を「使っている」と数えなくなった。これで
[directory-argument.test.ts](../../packages/cli/src/directory-argument.test.ts) の `stdout` が error になる。代入だけされて一度も
読まれない変数なので、指摘は正しい。

最新の main に 1.97.0 を当てても、指摘はこの 1 件だけである。main の側でも直っていないので、rebase しても #4122 は green に
ならない。

そのため #4122 を close し、bump と未使用変数の削除を 1 本にした差し替え PR #4136 で入れた。ADR-3965 の #3976 で kompiro が
選んだ形と同じである。

### #4119 `lefthook` 2.2.4 → 2.3.2

provenance（`evilmartians/lefthook` の `release.yml`、tag `v2.3.2`）は前の版と同じ。`postinstall` は前の版からあり、
`postinstall.js` に差分は無い。変更は出力の整形（結果の表）と、ファイルの絞り込みの修正が中心。

CI は git のフックを動かさないので、手元の clone に 2.3.2 を入れて確かめた。

- `lefthook validate` が通る
- `main` の上のコミットは `refuse-commit-on-main` が止め、ブランチの上では通る
- `pre-push` は、渡したファイルに合わない glob の job を skip し、失敗した job があれば全体を失敗にする

### #4114 `fflate` 0.8.3 → 0.8.4

publisher は前の版と同じ 101arrowz。app は共有リンク（`inline-share.ts`）と zip の書き出し・取り込みに使う。共有リンクは
一度配ると残るので、古い版で作ったものが新しい版で読めることを確かめた。

- `examples/` の全 `.krs` と、空文字・絵文字・3 MB の文字列を含む 103 入力で、`deflateSync` の出力は新旧でバイト単位で同じ。
  旧→新、新→旧、新→新のどの組み合わせでも元に戻る
- zip も、非 ASCII のファイル名を含む 40 entry で、旧→新、新→旧、新→新とも元に戻る
- 壊れた入力では、新旧とも同じ例外になる
- zip の展開前に `filter` でサイズを見る取り込みの防御は、`originalSize` が引き続き渡るので変わらない

### #4121 `dompurify` 3.5.0 → 3.5.1

publisher は前の版と同じ cure53。変更は `WHOLE_DOCUMENT`・`IN_PLACE`・`RETURN_DOM` と DOM node を渡したときの挙動で、karasu は
どれも使わず、`NodeDetailPanel` と `EdgeDetailPanel` で `DOMPurify.sanitize(<文字列>)` を呼ぶだけである。`monaco-editor` の
下の `dompurify` も 3.5.1 に揃う。

override の floor `dompurify: ^3.5.0` は上げなくてよい。12-03 までに公開された advisory の範囲は `< 3.5.0` までで、floor と
交差しない。

### #4111 radix group

`@radix-ui/*` の 4 component と、その下の 24 個が `radix-ui/primitives` の trusted publishing で揃って上がる。lock に古い版は
残らない。`@radix-ui/primitive`・`@radix-ui/rect`・`@radix-ui/react-use-rect`・`aria-hidden`、
`tslib` 2.8.1 は lock から消える。

- **lock に無かったパッケージ `@radix-ui/utils` 0.0.5**: `@radix-ui/primitive` などの共有コードの移し先。npm では新しい名前ではなく、
  2020-12 から 2021-01 に 0.0.1〜0.0.3 が出た後、約 6 年止まっていて、12-06 の 0.0.4 で再開した。休眠していた名前の再開は乗っ取りの
  兆候でもあるので、出どころを確かめた。`repository` は 0.0.1 から `radix-ui/primitives` で変わらず、0.0.5 は他の 27 個と
  同じ workflow の trusted publishing で、maintainers は radix-ui の 4 名。dependencies と lifecycle script は無く、通信・`eval`・
  `process.env` を使うコードも無い。low と判断した
- **`aria-hidden` の内製化**: 外部パッケージ `aria-hidden` が、`@radix-ui/utils` の中の実装に置き換わった。modal を開いたときに
  背後を支援技術から隠す処理で、upstream は modal の挙動を変えないと書いている。ただし、描画されない要素に印を付けなくなり、
  `<script>` があっても祖先を隠すようになった
- **karasu に当たる bug fix**: iOS Safari で overlay のタップが modal を閉じないことがある問題（`ui/dialog.tsx` が overlay を描く）、
  IME の変換中の `Escape`・`Tab` の扱い（dialog での日本語入力）、閉じる途中の menu が focus を動かす問題（`ui/dropdown-menu.tsx`）など。
  `id` を渡した `Dialog.Title` の aria 参照の修正は、該当する 3 つの dialog が `aria-labelledby` を自分で渡しているので結果が
  変わらない。submenu の修正は、karasu が submenu を使わないので当たらない
- tarball が大きくなったのは、sourcemap のために `src` を同梱するようになったため

### #4113 `tailwind-merge` 3.7.1 → 3.7.3

provenance は前の版と同じ。3.7.2 は、font size が前にある `leading-*` を消す 3.7.0 までの挙動に戻す。3.7.3 は `truncate` などの
競合の扱いを直す。新旧の `twMerge` に app のソースの文字列を通して比べた。

- 1 つの文字列だけを渡した場合は、component の 1,780 個すべてで同じ結果になる
- `cn` か `cva` を使うファイルの文字列と、app 全体の文字列を組にすると（114 個 × 2,788 個の 317,832 通り）、`leading-*` を含む 7 個の文字列でだけ
  違いが出る。`TourPanel.tsx` の 6 個は `cn` に渡していない。残る 1 個は `DialogTitle` の既定のクラス（`leading-none`）で、
  `leading-*` を伴わない font size を渡したときに違いが出る
- `DialogTitle` に `className` を渡す呼び出しは `sr-only` と `text-lg leading-snug` の 2 種類で、どちらも新旧で同じ結果になる

したがって画面は変わらない。

### #4125 `lucide-react` 1.84.0 → 1.88.0

provenance は前の版と同じ。export は 7,388 から 7,511 に増え、減ったものは無い（`Accessibility` など 11 個は改名され、元の名前は
別名として残る）。icon の path の最適化と一部の描き直しで 512 ファイルのコードが変わったが、karasu が使う `Compass`・
`GitCompareArrows`・`Split`・`ChevronRight`・`X` は同じである。

### #4110 `actions/setup-node` 7.1.0 → 7.2.0

タグ `v7.2.0` の commit は `8fccf151e` で、`actions.lock` に入った SHA と一致する。lockfile の差分は同じ PR に入っていて、
`verify` は green。release は immutable で、公開は 12-02。6 commit はすべて署名が検証済みである。

変更は、manifest を取る API が失敗したとき（403 / 429 はすぐ、ほかは 3 回試した後）に `raw.githubusercontent.com` の同じファイルへ
切り替えること、`latest` から prerelease を外すこと、`mirror-token` を GitHub に送らないこと、`allow-alpha` の追加。新しい通信先は
この raw の URL だけ。karasu の workflow は `node-version: "24"` と cache の設定しか指定していないので、manifest の切り替え以外は
当たらない。

### #4117 `vscode-extension-tester` 8.30.0 → 8.31.0

provenance は前の版と同じ。破壊的変更は、terminal のコマンドの終了を待つようになったことの 1 件で、karasu の E2E は terminal を
使わない。glob で渡したテストをアルファベット順に読む変更は、karasu にも当たる。#4117 では WebView の E2E が 23 件とも通り、
extension host の job も green。追加行の `child_process` は、同梱されたテストの中だけにある。

lock の動きは次のとおり。

- `glob` 15.0.2 とその下の `minimatch` 11.0.11・`path-scurry` 4.1.1・`brace-expansion` 5.1.4 は `vscode-extension-tester` の下だけ
  （マージした版では `glob` 15.0.3 と `minimatch` 11.0.12。「結果」を参照）
- `tar` 8.1.5 と `js-yaml` 5.5.1 は、8.1.0 と 5.5.0 を置き換える
- `mocha` 11.8.0 と `test-exclude` の `glob` が 14.0.6 から 14.0.7 に移る。`glob` 14.0.7 の下の `path-scurry` は 3.0.3 から 3.0.0 に
  下がるが、3.0.0 は `glob` 14.0.6 の下で既に使っている版である

Linux ARM で ARM 版の ChromeDriver を取る修正が入った。手元の devcontainer（aarch64）で WebView の E2E を動かせるようになる
可能性があるが、試していない。

### #4116 `astro` 7.4.13 → 7.4.14

provenance は前の版と同じ。非公開の fork から入った修正が 3 件ある（文字列でない値の HTML エスケープ、action 名の二重
エンコード、`image.remotePatterns` の data URI）。docs-site は action も `remotePatterns` も使わない静的サイトで、影響は小さい。

lock では `sharp` 0.35.6、`shiki` 4.6.1、`undici` 8.14.1、`tinyexec` 1.5.1 などが動く。docs-site の `vite` が 8.3.8 から app と同じ
8.4.1 に移り、lock の `vite` は 1 版になる（マージした版では 8.4.2 になり、app の 8.4.1 と 2 版が残った。「結果」を参照）。`sharp` は override の floor `^0.35.5`、`undici` は `^8.12.2` の内側。

CI は docs-site をビルドしないので、#4116 の head で手元でビルドした。81 ページを出力して成功し、WARN は前回と同じ 2 件
（`i18n` collection が空、404 の entry が無い）。

### #4112 `knip` 6.50.0 → 6.53.0（マージしたのは 6.55.0）

publisher は前の版と同じ webpro。plugin の追加と誤検出の修正が中心。`globster` 1.0.1・`unbash` 6.0.6 は同じ作者、
`oxc-parser` 0.161.0・`oxc-resolver` 11.25.0 は trusted publishing。最新の main に #4112 の lock を当てて `pnpm run knip` を実行し、
指摘は 0 件だった。

`@oxc-resolver/binding-wasm32-wasi` が `@emnapi/core`・`@emnapi/runtime` を 2.0.0-beta.3 に固定する。wasm の環境でだけ使う
optional の binding である。

### #4124 `oxfmt` 0.81.0 → 0.82.0

provenance は前の版と同じ。差分の `child_process`・`new Function` は追加と削除が同数で、bundle の再ビルドによるもの。最新の main に
0.82.0 を当て、`format:check` と同じ範囲で整形の差は 0 件だった。

### #4115 `@playwright/test` 1.65.1 → 1.65.2

provenance は前の版と同じ。差分は、同梱の `cross-spawn` を 7.1.0 に上げたことと trace viewer の再ビルドだけで、browser の版は
変わらない。

### #4118・#4120・#4123

どれも provenance は前の版と同じ bug fix である。

- **#4118 `@vitejs/plugin-react`**: `server.fs.strict: 'extended'` のときだけの修正で、karasu は使っていない。maintainers に
  sapphi-red（Vite のコアメンバー）が加わった。publish は引き続き trusted publishing
- **#4120 `@testing-library/user-event`**: `month`・`week` の input の暗黙の submit の修正。karasu にこの型の input は無い
- **#4123 `@babel/parser`**（マージしたのは 8.1.6）: `@babel/types` など 4 パッケージが揃って上がる。`repository` は URL の書き方だけが変わった

## 結果

ADR-4005 と同じ条件で、15 本の bot PR を 1 本ずつマージした。12-17 に kompiro が #4136 と #4137 をマージし、決定の 3 つがすべて main に入った。

- **マージの条件**: PR の merge-base と、その時点の `origin/main` とで、`pnpm-lock.yaml`・`pnpm-workspace.yaml`・ルートと
  `packages/*` の `package.json` が同一であること。#4110 は `.github/workflows/` で同じ条件を見た
- **版の照合**: 新しい head が足す版が、分析した版であること。外側の版があれば
  分析し直し、low なら続ける。low でない版か新しいパッケージ名が出たら止めて kompiro に確認する（今回は該当なし）
- head は `--match-head-commit` で固定し、required check が green で mergeStateStatus が `CLEAN` であることを前提にした
- **事後の照合**: マージでできた main の commit の lock が、PR の head の lock と同一であること。15 本すべてで同一だった

マージの順序は #4110・#4125・#4117・#4123・#4112・#4116・#4118・#4120・#4115・#4121・#4114・#4113・#4111・#4119・#4124 で、
2026-12-16 の 12:59 から 20:29 UTC までかかった。次の版が早く cooldown を抜ける PR から入れるという Design Doc の順序から、
#4116 が #4120 より、#4118 が #4120・#4115・#4121・#4114・#4113 より先になった点がずれている。Dependabot が rebase を済ませた PR から取ったためである（下記）。

トリアージの時点の main（`09cf1ee68`）と 15 本を入れた後の main（`72b2ac91e`）の lock を比べると、増えた 189 版はすべて分析済みで、
新しいパッケージ名は `@radix-ui/utils` だけだった。同じ main で `pnpm install --frozen-lockfile` が通り、docs-site のビルドも
81 ページを出力して成功した（WARN はトリアージ時と同じ 2 件）。#4136 と #4137 を入れた後の main（`f7aefc2f7`）でも、
install・lint・docs-site のビルドが通った。

### rebase で入った版

4 本で、分析した版の外の版が入った。どれもトリアージと同じ手順で分析し直し、low だった。publisher と `repository` は前の版と同じで、
lifecycle script の追加、新しいパッケージ名、advisory の該当は無い。どれも公開から 7 日以上たっていた。

| PR | 版 | 経路 | 公開（UTC） | 分析の結論 |
| --- | --- | --- | --- | --- |
| #4117 | `glob` 15.0.3、`minimatch` 11.0.12 | `vscode-extension-tester` の下 | 12-08 | どちらも trusted publishing のまま |
| #4117 | `yargs` 18.2.0 → 18.2.1 | `vscode-extension-tester` の下の `c8` | 12-08 | trusted publishing（`release-please.yml`）のまま。変更は `extends` のパスの判定、`--no-` の補完の修正、翻訳。maintainers から `oss-bot` が外れた |
| #4123 | `@babel/parser`・`@babel/types` 8.1.6 | root | 12-08 | trusted publishing（`release.yml`、tag `v8.1.6`）のまま |
| #4112 | `knip` 6.55.0（直接の bump） | root | 12-09 | publisher は同じ webpro。#4112 の CI の knip は green |
| #4112 | `get-tsconfig` 4.14.6 | `knip` の下 | 12-04 | trusted publishing のまま |
| #4116 | `vite` 8.4.2 | docs-site | 12-08 | trusted publishing のまま。app の `vite` は 8.4.1 から動かない |
| #4116 | `rolldown` 1.4.0 と 16 個の binding、`@rolldown/pluginutils` 1.1.2 | `vite` 8.4.2 の下（docs-site） | 12-02、12-09 | trusted publishing のまま。挙動の変更を含む minor なので、#4116 の head で docs-site をビルドし、81 ページ、WARN は同じ 2 件 |

### Dependabot の rebase の動き

`@dependabot rebase` のコメントには、反応が付かないまま何も起きないことが何度もあった（#4120 では 4 回続いた）。一方で、
マージで lock が conflict した PR は、頼まなくても数分で rebase されることが多かった。そこで途中から、rebase が済んだ PR を
先に取り、しばらく待っても 1 本も済まないときだけ `rebase` と `recreate` を交互に頼む形に変えた。

### マージを止めたテスト

- **#4128**: `import-arrival.test.ts` の生成テストが、CI で 5 秒の上限を超えることがあった。#4132 で 30 秒の timeout を付けた
- **#4145**: #4120・#4121・#4124 の Playwright が、`at-3883-fit-diagram-to-pane.spec.ts` の entity view のテストで落ちた。
  bump ではなく、途中で main に入った #4103 の後から起きている app の不具合だった（手元の繰り返しで、#4103 の直前は 24 回中 0 回、
  #4103 では 24 回中 4 回）。落ちたのがこのテストだけのときに限って再実行し、green になってからマージした

### override の `tar@7`

#4137 で `tar@7` のキーを消した。lock を作り直しても変わるのは `overrides` の行だけで、解決される版は動かない。ADR-3977 の
`assumptions` はこのキーがあることを確かめていたので、同じ PR で外した。ADR-3977 の本文は変えていない。

同じ時期に足したほかのキーも 1 つずつ外して試した。`glob@10`・`glob@13`・`minimatch@9`・`minimatch@10`・`css-what@7` は
外すと解決が変わるので残す。`minimatch@11` は外しても何も変わらないが、同じ major の中の security の floor なので残す。

## 却下した案

### `tar@7` のキーを残す

**却下**。残しても害は無いが、当たる依存が無いキーは、次に override を読む人に「まだ要る」と思わせる。

### rebase で繰り上がった版を、分析した版に戻す差し替え PR で入れる

**却下**。ADR-3915・ADR-3965・ADR-4005 と同じ理由。繰り上がった版はどれも cooldown を抜けており、分析し直した結果は low だった。

## 対象外の観測

- マージの途中で、`semver` 7.8.5 の alert #136（ReDoS、medium）が開いた。lock では `@vscode/test-electron` の下だけにあり、今回の
  bump では動いていない。`/hane:security-alert` で扱う
