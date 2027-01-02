---
id: TPL-239
title: "consumer の境界では convenience API ではなく principled API を使う"
status: active
date: 2026-05-10
applicable_to:
  - "同じ責務に対して `convenience（軽量・限定）` と `principled（正規・full）` の 2 種類の API を持つ関数ペアを呼び分ける箇所"
  - "compile / compileProject、parse / parseAsync、Sync 系 / Async 系、single-file / multi-file など"
  - "package boundary / IPC / CLI / IDE プラグインなど、外部から karasu を呼び出すレイヤー"
known_consumers:
  - vscode-extension
  - cli-entry
related_to:
  - TPL-219
discovered_from:
  - issue: "#239"
  - issue: "#507"
  - issue: "#4533"
  - issue: "#4564"
  - root_cause_file: "packages/cli/src/index.ts :: program.parseAsync"
topic: cli
scope:
  packages:
    - vscode
    - cli
    - core
---

# TPL-239: consumer の境界では convenience API ではなく principled API を使う

## 観点

karasu の core は同じ操作に対して **「convenience（軽量・限定）」** と **「principled（正規・full）」** の 2 種類の API を提供することがある:

| convenience | principled | 違い |
|---|---|---|
| `compile(text)` | `compileProject(uri, fs)` | 後者は `import` / multi-file を解決する |
| `program.parse()` | `program.parseAsync()` | 後者は async handler の Promise を await |
| 内部限定 helper | 公開 API | 後者はエラー伝播 / cancellation など完備 |

convenience API は便利でシグネチャが小さいので **consumer が無自覚に選んでしまう**。だが consumer 境界（VS Code 拡張、CLI エントリ、IPC ハンドラなど）では、principled API が想定する完全な振る舞い（import 解決 / async 完了 / error 伝播）が必要なことが多い。**convenience を選ぶと「動いているように見えるが特定の構文で破綻する」「特定の経路で error が消える」** といった silent な機能欠落になる。

#239 では preview panel が `compile()` を使っており `import { ... } from "./other.krs"` を無視していた。複数ファイル構成の `.krs` で preview が壊れることに気付くのが遅れた。#507 では CLI エントリが `program.parse()` を使っており async action handler の Promise が await されず、handler 内例外が unhandled rejection として漏れる構造になっていた。

#4533 では、同じ画面の usecase ビューは `compileProject` で描きながら、エンティティビューだけが開いているファイルの文字列を `renderEntityView` に渡していた。`import` したドメインには切り替えボタンが出ず、別のファイルの entity への関連は警告もなく消えた。1 つの画面の中でも、サブモードごとに呼ぶ API を確かめる。

#4564 では、同じ画面の書き出しと all-layers のパネルも、開いているファイルの文字列を受け取っていた。`.krs.style` や `.svg` を開いていると「No diagram」になり、`import` した分は警告もなく抜けた。convenience を選ぶ理由を書いた opt-out のコメントがあっても、その理由で足りない機能は principled の側に足す。

## 想定される失敗モード

- consumer が動くように見えるが、**機能の一部だけサイレントに無効化** されている（multi-file 構成で preview が更新されない、async handler のエラーが exit code に反映されない）
- ユーザー報告ベースでしか発見されない（開発者の手元では single-file / sync ケースしかテストしないため）
- 後から principled API に切り替えるとシグネチャが大きく変わり、consumer 全体の書き換えが必要になる
- 同じ pattern の bug が 2 つ以上見つかった時点で、**convenience API の存在自体が rationale を持つか** を再評価すべきサイン

## チェックリスト

consumer 境界（拡張 / CLI / IPC / package public API）で karasu core を呼ぶとき、以下を確認する:

- [ ] 呼ぶ関数に **convenience / principled の双子が存在するか** 確認したか（grep で `compile` / `parse` などの名前を含む関数を一覧する） [judgment]
- [ ] convenience を選ぶ場合、principled が提供する追加の振る舞い（multi-file / async / error 伝播）が **不要であることが明確** か。Design Doc / コメントで根拠を残しているか [judgment]
- [ ] consumer 境界では **default で principled** を選び、convenience を選ぶのは「principled がオーバースペックである理由」が言える場合だけにしているか [guard: `scripts/ci/consumer-principled-api.test.ts`]
- [ ] convenience の存在が「テストやスクリプト用の補助 API」として明確にラベル付けされているか（公開 API として晒すと misuse を誘発する） [judgment]

## 既知の対処パターン

- consumer 境界で principled を default にする方針を README / CONTRIBUTING に明記する。convenience は **"internal use only" / "test fixture only"** とコメントを付ける
- 双子の API では関数名で区別を強める（`compileText` vs `compileProject`、`runSync` vs `run`）。同名で signature 違いだと consumer が type だけ見て選ぶリスクが高い
- convenience を呼んでいる consumer が見つかったら、そのコードに **TPL-239 を引用したコメント** を付けて「ここは principled でない理由」を明示するか、principled に切り替える
- consumer 境界の test では multi-file fixture / async error の経路を **必ず 1 件以上** 含めて、convenience を選んだ場合に regression を出せるようにする

## 関連テスト

- `packages/cli/src/index.test.ts` — `program.parseAsync` 経由で CLI エントリの async handler 境界を exercise（#507）
- `packages/cli/src/render-endpoint.test.ts` — `compileProject` による multi-file 解決の principled 境界を exercise（#239 系）
- `packages/app/src/viewer/mount-viewer.test.tsx` › `hands the host the node and the file that defines it` — VS Code の preview が使う viewer を、`import` を含む fixture で動かす（#239 の consumer の今の柵）
- `scripts/ci/consumer-principled-api.test.ts` — consumer の test でないソースが core の convenience 側を import すると落ちる。consumer も双子も手で並べない。consumer は `package.json` の `dependencies`・`devDependencies`・`peerDependencies` に core を持つ workspace package すべて（CLI は core を `devDependencies` で bundle する）と、core か consumer に届く `functions/`（`import`・`import type`・`export … from`・`export * from`・`import()`・`require()`・`import("…")` 型のどれでも、名前でもパスでも。tsconfig の `paths` の別名は TypeScript の読み方でパスとして解決し、相対パスでも別名でも入っている package でもない specifier は落ちる）で、core に依存する package を足せばその場で走査に入る（外すには理由付きで test の表に書く）。双子は core の公開 export から「関数の `X` と `XProject` が両方ある `X`」を読むので、`…Project` を足した commit でその convenience 側も禁止になる。読むのは `.ts` / `.tsx` / `.js` 系のファイルと `.astro` の frontmatter・ブラウザが JavaScript として実行する `<script>`（`type` が無いか空か JavaScript のもの。どちらも Astro の compiler で見つける）で、core はパッケージ名のほか、core のディレクトリ・その `src`・`src/index` を指す `../` のパス（docs-site の scripts の届き方）でも入口として読む。それより奥の core の `src` へのパスは名前によらず落ちる。tsconfig の `paths` の別名で core に届くものは、どの読み込み方でも落ちる（oxlint は書いたままの specifier を読むので、別名を通すと双子も opt-out も見えない。core はパッケージ名で読む）。import は oxlint の `no-restricted-imports` で読むので、別名・型だけの import・再 export・複数行の import も落ちる。core の名前空間 import と `export *`（どの名前を使うか見えない）、commander の `Command` を持つ名前（commander からの import、その型の注釈、それを代入・初期化した変数とフィールド、それを返す関数とメソッド）に対する `.parse()`（#507）も落ちる。core の `import()`・`require()` は読み出す名前で判定する: 分割代入（`.then` の引数も）か `(await import(core)).compileProject` のようなメンバー参照で principled 側を読むものは通り、双子を読むもの、名前が読めないものは落ちる（キャスト・`!`・`satisfies`・括弧は await ではないので、`(import(core) as X).then(({ compile }) => …)` は `compile` を読む。値を誰も読まない `void import(core)` は通る）（遅延の双子に opt-out は無く、使うなら静的 import に分ける）。convenience を使い続ける箇所は、その名前 1 つだけの import の直前に `// oxlint-disable-next-line no-restricted-imports -- <理由>` を置く。規則名の無いもの、理由の無いもの、core の import に掛かるブロックの disable（oxlint と同じく、閉じる `enable` までを掛かる範囲とする。core の import の前に閉じたブロックはこの検査のものではない）、2 つ以上の名前や双子でない名前の import に付いたもの、1 行にある 2 つ以上の core の import にまとめて掛かるもの、もう何も黙らせていないもの（oxlint を `--report-unused-disable-directives` で走らせる）、core の import を消した後に残った `no-restricted-imports` のもの（下の行が何も import しないか、この検査も repo の lint（`.oxlintrc.json` を同じく `--report-unused-disable-directives` で走らせる）も制限しない別 module の import）は落ちる。repo の lint が別 module のために使っている opt-out は通る。見ないもの: `X` / `XProject` 以外の名前の双子、別の workspace package が再 export した双子、specifier を計算する遅延読み込み（``import(`./${locale}.ts`)``・`import(pathToFileURL(p).href)`。ふつうの遅延読み込みを通すため、core かどうか分からないものは通す）、分割代入・`.call` / `.apply`・型の無い別 module の値を経た commander の `parse`、同じファイルで別の物に使われている名前（名前はスコープを見ずにファイル単位で照合する）

<!-- absent-path-next-line: deleted test, named as history -->
> 旧 `packages/vscode/test/preview-panel.test.ts` は削除済み。#3312（ADR-2996）以降、拡張ホストの `packages/vscode/src/preview-panel.ts` は compile しない。webview の中で app の viewer が `useSystemView` 経由で `compileProject` を呼ぶので、#239 の consumer は app と同じ経路になり、上の `mount-viewer.test.tsx` が柵になる。frontmatter の `preview-panel.ts:143` の引用は、その行が無くなったので 2026-10 のレビュー（#3357）で外した。
