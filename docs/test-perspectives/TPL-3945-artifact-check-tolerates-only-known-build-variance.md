---
id: TPL-3945
title: "2 回のビルドの成果物を照合するときは、同じコミットでも変わる部分を洗い出し、その差だけを狭く許す"
status: active
date: 2026-11-30
applicable_to:
  - "別の run・別のマシンで作った成果物どうしを比べて、一致しなければ止める検査（公開した tarball と手元の pack の照合、staged publishing の承認前の照合、ビルドの再現性の検査）"
  - "照合が許す差（環境で変わるファイル・フィールド）を足す・広げる変更"
known_consumers:
  - release-confirm
  - release-approve
discovered_from:
  - issue: "#3945"
  - root_cause_file: "scripts/release/tarball.mts"
  - root_cause_adr: "ADR-3240"
related_to:
  - TPL-1681
  - TPL-3240
topic: build
scope:
  packages:
    - cli
    - core
    - skills
---

# TPL-3945: 2 回のビルドの成果物を照合するときは、同じコミットでも変わる部分を洗い出し、その差だけを狭く許す

## 観点

公開した成果物を、同じコミットから作り直したものと比べる照合は、**同じコミットから 2 回作れば同じものになる**ことを前提にしている。前提が崩れる部分（ビルドしたマシンや、実行のたびに変わる出力）があると、照合は改ざんの無い公開を止める。止まった照合を毎回人が調べて誤検出と判断するようになると、本物の改ざんも同じ扱いで流される。

変わる部分は「バイト単位で比べる」設計のときには見えない。見つけ方は 1 つで、**同じコミットを、照合が実際に比べる 2 つの環境（CI と手元、2 回の run）で作り、差を出す**。見つかった差は、その差を生む仕組みに合わせて**狭く**許す。ファイルごと除く・JSON を全部正規化するといった広い許し方は、意味のある差（`exports` のキーの順は解決の順なので、並び替えると別の挙動になる）まで消す。

#3945 では、`pnpm pack` が `workspace:` から置き換えた依存を、実行のたびに違う順で表の末尾に書いた。`release-confirm.yml` は `package.json` をバイト単位で比べていたので、公開された `karasu@0.11.0` が照合に落ちた。`workspace:` の依存を持たない core と skills は通った。承認前の照合はたまたま同じ順を引いて通っていた。

## 想定される失敗モード

- 照合を作ったときの試験は 1 回の pack どうしを比べただけで、2 回の pack の差を見ていない。最初の本番のリリースで誤検出する（#3945）
- 差が出るのが一部のパッケージだけ（`workspace:` の依存を持つものだけ）で、ほかのパッケージの照合が通ることから原因を環境の外に探す
- 誤検出を避けるために、差の出たファイル全体を照合から外す、または JSON 全体をキーの順を無視して比べる。依存の追加や `exports` の条件の並び替えが照合をすり抜ける
- 承認前と公開後の照合で、片方だけが差を許す。どちらかが誤検出を続ける

## チェックリスト

- [ ] 照合が比べる 2 つの成果物を、実際に違う環境（CI と手元、別の run）で同じコミットから作り、差が無いことを確かめたか。差があれば、どの仕組みがその差を生むかを特定したか [judgment]
- [ ] 許す差は、その差を生む仕組みの範囲に限っているか（ファイル全体・JSON 全体ではなく、変わるフィールド・節だけ）。許した範囲の外の変化（値の変更、項目の追加、範囲の外のキーの順）がなお検出されることを、テストで示しているか [mechanized: scripts/release/tarball.test.ts]
- [ ] 正規化してから比べるときは、正規化で消える違い（重複したキー・書式）を、元のテキストが想定の形であることを確かめてから正規化しているか [mechanized: scripts/release/tarball.test.ts]
- [ ] 同じ照合の規則を、承認前と公開後の両方の照合が使っているか（1 つの関数を共有しているか）
- [ ] 許した差と、それを許す理由を、照合が落ちたときに読む手順（`docs/release.md`「公開後の照合に落ちたとき」）に書いたか

## 既知の対処パターン

`scripts/release/tarball.mts` の `compareTarballs` が、許す差を 2 つだけ持つ。どちらも承認前（`approve.mts`）と公開後（`confirm.mts`）の照合が共有する。

- `THIRD_PARTY_NOTICES.md` は、プラットフォーム固有のパッケージの節だけが違ってよい
- ルートの `package.json` は、依存の表（`dependencies` / `devDependencies` / `optionalDependencies` / `peerDependencies` / `peerDependenciesMeta`）のキーの順だけが違ってよい。両方のテキストが `JSON.stringify(<parsed>, null, 2)` の形（`pnpm pack` が書く形）であるときだけ並べ替えて比べ、そうでなければバイト単位で比べる

## 関連テスト

- `scripts/release/tarball.test.ts` の `compareTarballs` › `the root package.json`: #3945 で観測した 2 つの順が一致すること、依存の版の変更・依存の追加・依存の表の外のキーの順・ルート以外の `package.json`・想定の形でないテキストはなお差として報告されること

## 関連 TPL

- [TPL-1681](TPL-1681-publishable-tarball-completeness.md): tarball に何が入るかを扱う。本 TPL は、2 回作った tarball を比べる照合が、同じコミットの成果物を同じと判定できることを扱う
- [TPL-3240](TPL-3240-exact-pinned-dependency-installable-after-its-target.md): `workspace:` の依存を pack で完全一致の版にする点が共通する。その置き換えの順が、本 TPL の誤検出の原因になった
