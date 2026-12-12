---
id: ADR-3977
title: Dependabot security alert 2026-12-03（minimatch は lsp group を vscode-languageclient 12 へ対で上げて直し、cross-spawn は同じ major の中で、開発時だけの tar・glob・minimatch は major をまたいで override する）
status: accepted
date: 2026-12-03
topic: build
scope:
  packages: [lsp, vscode, vscode-e2e]
  concerns: [security, dependencies]
related_to: [ADR-3586, ADR-3399, ADR-2337, ADR-2115, ADR-2401, ADR-2628, ADR-1038, ADR-2341, ADR-3077]
assumptions:
  # 決めたのは修正済みの major へ寄せることで、patch 番号ではない（ADR-2628）。
  # 親が新しい major に移って override のキーを外すときは、この ADR の frontmatter も合わせて直す。
  - "grep: pnpm-workspace.yaml :: cross-spawn: \\^7\\."
  - "grep: pnpm-workspace.yaml :: tar@7: \\^8\\."
  - "grep: pnpm-workspace.yaml :: glob@10: \\^14\\."
  - "grep: pnpm-workspace.yaml :: glob@13: \\^14\\."
  - "grep: pnpm-workspace.yaml :: minimatch@9: \\^11\\."
  - "grep: pnpm-workspace.yaml :: minimatch@10: \\^11\\."
  - "grep: packages/vscode/package.json :: \"vscode-languageclient\": \"\\^12\\."
---

# ADR-3977: Dependabot security alert 2026-12-03（minimatch は lsp group を vscode-languageclient 12 へ対で上げて直し、cross-spawn は同じ major の中で、開発時だけの tar・glob・minimatch は major をまたいで override する）

- **日付**: 2026-12-03
- **ステータス**: 決定済み
- **関連**:
  - トラッキング Issue: [#3977](https://github.com/kompiro/karasu/issues/3977)
  - 修正 PR: [#3980](https://github.com/kompiro/karasu/pull/3980)
  - glob と minimatch を open のまま保留した回: [ADR-3586](./3586-dependabot-security-2026-11-03.md)（本 ADR がその保留を変える）
  - major をまたぐ override の前例（mocha 11 の下の `serialize-javascript`）: [ADR-3399](./3399-dependabot-security-2026-10-30.md)
  - LSP の client / server を対で上げる不変条件: [ADR-2337](./2337-lsp-pair-upgrade-protocol-parity.md)
  - override キーを脆弱な major にスコープし、ツリーに major が 1 系統だけなら無印キーにする規則: [ADR-2115](./2115-dependabot-security-2026-07-22-second-batch.md)
  - override の置き場と `minimumReleaseAge`: [ADR-2401](./2401-pnpm-11-migration.md)、assumptions の書き方: [ADR-2628](./2628-adr-assumption-version-policy.md)
  - security fix は cooldown を待たない: [ADR-1038](./1038-dependabot-security-2026-04-29.md)、[ADR-2341](./2341-dependabot-security-2026-08-04.md)、[ADR-3077](./3077-dependabot-security-2026-10-06.md)
  - 同じ時期の Dependabot トリアージ: [#3965](https://github.com/kompiro/karasu/pull/3965)（これらの alert を範囲外とした）

## 背景

2026-12-01 から 12-02 にかけて alert が 22 件起票され、2026-11-05 から open だった #106 と合わせて 23 件になった。`state == open || auto_dismissed` で集めると 23 件すべてが `open` で、
`auto_dismissed` は 0 件だった。すべて transitive で、Dependabot の security update PR は 1 件も起票されていない。

| Alert | パッケージ | severity | advisory | main の解決版 | 脆弱範囲 | 修正版 |
| --- | --- | --- | --- | --- | --- | --- |
| #112 | `cross-spawn` | critical | GHSA-ghv9-86vm-4v8m | 7.0.6 | `>= 7.0.0, < 7.1.0` | 7.1.0 |
| #123 | `tar` | high | GHSA-ph3c-p786-j4rp | 7.5.23 | `>= 7.0.0, < 7.5.24` | 7.5.24 |
| #110、#115〜#122、#124〜#131（17 件） | `tar` | high ×16、medium ×1 | GHSA-25mm-r35j-6hgm ほか 16 件 | 7.5.23 | `< 8.0.0`（1 件は `< 8.0.2`） | 8.0.0 / 8.0.2 |
| #109 | `glob` | medium | GHSA-qxr8-q827-836c | 13.0.6 | `>= 13.0.5, <= 14.0.5` | 14.0.6 |
| #111 | `glob` | medium | GHSA-3g3m-2fjr-6pw4 | 10.5.0 / 13.0.6 | `>= 9.0.0, < 13.0.7` | 13.0.7 |
| #106 | `minimatch` | medium | GHSA-g3hv-75wg-m249 | 9.0.9 / 10.2.6 | `>= 7.0.0, < 11.0.1` | 11.0.1 |
| #113 | `minimatch` | medium | GHSA-c859-jr93-m5j4 | 9.0.9 / 10.2.6 | `>= 7.4.0, <= 11.0.7` | 11.0.8 |

利用元:

- **`minimatch` 10.2.6 は `vscode-languageclient` 11.0.1 経由で VS Code 拡張に同梱され、実行時に走る。** ほかに
  `@vscode/vsce`、`madge`（`@typescript-eslint/typescript-estree`）、vscode-e2e のテスト道具（`@vscode/test-cli`、mocha 12、
  glob 13、`test-exclude`）から届く。`minimatch` 9.0.9 は mocha 11 とその glob 10 からだけ届く
- `tar` は vscode-e2e の `vscode-extension-tester`（ExTester）だけが使う。VS Code の archive を展開する
- `glob` は vscode-e2e の `@vscode/test-cli`、mocha 11 / 12、`test-exclude`（`c8`）
- `cross-spawn` は vscode-e2e の ExTester（`clipboardy` → `execa`）と `@vscode/test-cli`（`c8` → `foreground-child`）

宣言レンジとの突き合わせ（`grep -n '<pkg>' pnpm-workspace.yaml; grep -rn '"<pkg>"' package.json packages/*/package.json`）では、
4 パッケージとも `overrides:` にも直接依存の宣言にも現れなかった。一方で `ws: ^8.21.0` の override の floor が、すでに lock では
直っている alert #114 の脆弱範囲 `>= 8.0.0, < 8.23.0` の内側に残っていた。

### ADR-3586 から変わったこと

ADR-3586 は glob と minimatch の alert（#104 / #105）を、修正版が新しい major にしか無いので open のまま保留した。override で
minimatch 11 を強制しなかった理由は、**出荷する `vscode-languageclient` 11 が、minimatch 11 で削除された `Minimatch#makeRe()`
を呼ぶ**ことだった。#104 と #105 は GitHub 側で取り下げられ（API が 410 を返す）、同じ advisory は今回の #111
（GHSA-3g3m-2fjr-6pw4、範囲を改訂）と #106（GHSA-g3hv-75wg-m249）として表にある。今回はその保留の前提が 2 つ変わった。

1. `vscode-languageclient` 12.0.0（2026-11-27 公開）が `minimatch: ^11.0.9` を宣言した。client を 12 へ上げれば、実行時の
   経路は override なしで直り、`makeRe()` の問題も消える
2. 新しい alert に critical（`cross-spawn`）と high ×17（`tar`）が入った。`tar` の 17 件は 8.x でしか直らず、ExTester の
   最新版（8.30.0）もまだ `^7.5.23` を宣言している。glob と minimatch の利用元（`@vscode/test-cli` 0.0.15、mocha 12.0.3、
   `test-exclude` 8.0.0、`@vscode/vsce` 4.1.1）も最新版で旧 major のままで、待っても閉じる見込みが立たない

## 決定

**実行時の経路は lsp group を対で上げて直し、`cross-spawn` は同じ major の中の override で、開発時だけの経路の `tar`・`glob`・
`minimatch` は major をまたぐ override で直す。23 件すべてを閉じる。** 開発時の経路も major をまたいで直すのは kompiro の
判断である（2026-12-02）。

| Alert | 方法 | 結果 |
| --- | --- | --- |
| #106 / #113 の実行時の経路 | lsp group を対で上げる: `vscode-languageclient` `^12.0.0`、`vscode-languageserver` `^11.0.2`、`vscode-languageserver-protocol` `^3.18.7` | client 12.0.0 が minimatch 11.0.9 を連れてくる |
| #112 `cross-spawn` | 新しい override `cross-spawn: ^7.1.0`（無印キー） | 7.1.2 に解決 |
| #110、#115〜#131 `tar` | 新しい override `tar@7: ^8.0.2` | 8.0.4 に解決 |
| #109 / #111 `glob` | 新しい override `glob@10: ^14.0.6`、`glob@13: ^14.0.6` | 14.0.6 に解決 |
| #106 / #113 の開発時の経路 | 新しい override `minimatch@9: ^11.0.8`、`minimatch@10: ^11.0.8` | 11.0.9 に解決 |
| #114 `ws`（lock では修正済み） | 既存 override の floor 引き上げ `^8.21.0` → `^8.23.0` | 解決版は変わらない |

マージ（2026-12-03）の直後に 23 件すべてが `fixed` になり、`open` と `auto_dismissed` の alert は 0 件になった。

## 理由

### 実行時の経路: lsp group の対 upgrade で ADR-2337 の不変条件が保たれる

- client 12.0.0 と server 11.0.2 は upstream の同じ release で、どちらも protocol 3.18.7 を exact pin する。client だけ major が
  上がったのは、minimatch 11 が Node 18 を外したためである。client の API と protocol は変わらず、`engines.vscode` も
  `^1.91.0` のまま
- client の tarball の 11.0.1 からの差分は 2 行で、`makeRe()` の呼び出しを `set.length === 0` の判定に置き換えている
- 対で上げたので ADR-2337 の不変条件（client と server の protocol 版を揃える）は保たれる。ADR-2337 の assumption は
  #3980 で `^12.` に直した（frontmatter だけ）
- client と minimatch 11 は esbuild で `out/extension.js` に同梱されるので、`karasu-vscode` に patch の changeset を付けた

minimatch 11 を client 11 の下に override で入れる形は採らなかった。ADR-3586 が退けたとおり、`makeRe()` が実行時に壊れる。

### cross-spawn: 同じ major の中で直る

修正版 7.1.0 は利用元の宣言 `^7` の内側にある。ツリーにある `cross-spawn` は 7 系だけなので、ADR-2115 の規則どおり（ADR-3399 の `launch-editor` と同じ）無印キーにした。

### 開発時の経路: 新しい major でも残る公開 API だけを使っている

修正版が新しい major にしか無く、利用元の最新版もまだ旧 major を宣言しているので、override で major をまたぐしかない。ADR-3399 が
mocha 11 の下で `serialize-javascript` を major をまたいで上げたのと同じ形である。

利用元の tarball を読み、呼んでいるのが新しい major でも残る公開 API だけであることを確かめた。

- `tar`: ExTester の `tar.x({ file, cwd, chmod })`（`mkdirp` の後）
- `glob`: `glob()`、`globSync()`、`Glob`、`hasMagic()`
- `minimatch`: `minimatch()`。`new Minimatch()` を呼ぶのは `@typescript-eslint/typescript-estree` の project service だけで、
  `madge` はそこを通らない

キーは ADR-2115 の規則どおり、脆弱範囲が含む major（`tar@7`、`glob@10` / `glob@13`、`minimatch@9` / `minimatch@10`）に
スコープした。

手元で確かめたこと:

- mocha 11.8.0 と 12.0.3 の `collect-files`、`@vscode/test-cli` と `test-exclude` の `glob()` / `globSync()` / `minimatch()` が、
  変更の前と同じ spec ファイルを集める（ignore のパターンも含む）
- `pnpm check:cycles`（`madge`、1116 ファイル）と `scripts/ci/raster-input.test.ts` が通る
- `vsce ls --no-dependencies` が `.vscodeignore` どおりのファイルを列挙する
- ExTester の `Unpack.unpack` に `tar` 8.0.4 を当て、VS Code の linux-arm64 の tar.gz の 3122 エントリを展開できた。
  `code` の実行ビットと symlink は保たれた

CI の 2 つの vscode-e2e job（VS Code extension host、ExTester の WebView）も通った。ExTester の job は、cache に
VS Code 1.147.0 が無かったので実際に `tar` 8 で archive を展開してから走った。cache が展開を飛ばすという PR を出した時点の
見込みは外れており、CI がこの経路を確かめている。

### 供給側の確認

新しく解決される版は 6 つで、新しいパッケージ名は無い（glob 14.0.6 と minimatch 11.0.9 は ExTester の下ですでに lock にあった）。

- `cross-spawn` 7.1.2: publisher は 7.0.6 と同じ `satazor`。provenance は前後とも無い。`lib/` の差分は Windows の batch ファイルの
  escape の修正で、依存は変わらない。足された `prepare`（`husky`）は registry からの install では走らない
- `tar` 8.0.4: `isaacs/node-tar` の `release.yml` から tag `v8.0.4` で出た SLSA provenance があり、7.5.23 と同じ。依存は無い
- `vscode-languageclient`、`vscode-languageserver`、`vscode-languageserver-protocol`、`vscode-jsonrpc`: publisher は従来どおり
  `microsoft1es`。差分は upstream の release note（client の minimatch 11 への移行、`vscode-jsonrpc` の cancellation の冪等化と
  semaphore の修正、pin の更新）と一致する

lock の依存エッジの差分（peer suffix を落として main と比較）で動いたのは上の対象だけで、28 エントリが外れた（脆弱版と置き換えた版、
それらだけが使っていた `minizlib`・`chownr`・`path-scurry` 1 / 2・`jackspeak` など、`brace-expansion` 2.1.7 と 5.0.13）。

security fix なので Dependabot の 7 日の cooldown は待たない（ADR-1038、ADR-2341、ADR-3077）。`minimumReleaseAge`（1 日）は
効いたままで、`tar` が 8.0.4 に解決したのはこのためである。lock を解決した 2026-12-02 の時点では、8.0.5 と 8.1.0 は公開から
1 日に満たなかった。

### ws: floor が脆弱範囲の内側に残っていた

#114 は lock では 8.23.0 に解決して直っていたが、override の floor `^8.21.0` が脆弱範囲の内側にあった。floor が脆弱範囲の内側にあると、
lock を作り直したときに脆弱版へ戻りうる。そのため floor を `^8.23.0` に上げた（`.claude/rules/dependabot.md`）。

## 却下した案

### ADR-3586 のとおり open のまま保留を続ける

**却下**。保留の理由だった client 11 の `makeRe()` は client 12 で消えた。残る経路はすべて開発時の道具で、利用元の最新版が
新しい major に移る見込みは立っていない。critical と high ×17 を open のまま待つ理由にはならないと kompiro が判断した。

### `tar` だけ保留し、glob と minimatch は override する

**却下**（kompiro の判断）。ExTester の archive の展開は手元と CI で確かめられ、`tar` だけを残す理由が無い。

### #123 だけを `tar` 7.5.24 で直す

**却下**。`tar` の 18 件のうち 1 件しか閉じない。残る 17 件は 8.x でしか直らない。

### alert を `tolerable_risk` で dismiss する

**却下**（ADR-3586 と同じ）。通知は止まるが、修正版が lock に入ったかを誰も見なくなり、後の収集（`open || auto_dismissed`）からも外れる。

## 影響

- 次の VS Code 拡張のリリースは `vscode-languageclient` 12 と minimatch 11 を同梱する（`karasu-vscode` の patch）。
  client の API と protocol は変わらない。`THIRD_PARTY_NOTICES.md` には `vscode-languageclient@12.0.0`、`minimatch@11.0.9`、
  `@isaacs/nonrecursive-glob-match@1.1.0`（BlueOak-1.0.0、allowlist にある）が載る
- 親が新しい major に移ったら、major をまたぐ override のキー（`tar@7`、`glob@10`、`glob@13`、`minimatch@9`、`minimatch@10`）を
  外す。これは revert ではない。外すときは本 ADR の assumptions も合わせて直す
- `brace-expansion@2` の override は lock の何にも当たらなくなったが、ツリーに 2.x が戻ったときの floor として残した
