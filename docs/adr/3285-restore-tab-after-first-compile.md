---
id: ADR-3285
title: deep link の復元は、索引の中身ではなく、開いたファイルのコンパイルが済んだことを待つ
status: accepted
date: 2026-12-31
topic: navigation
related_to:
  - ADR-3598
  - ADR-4289
  - ADR-4241
scope:
  packages:
    - app
  concerns: []
assumptions:
  - "symbol: packages/app/src/hooks/history-navigation-args.ts :: pathIndexStateOf"
  - "symbol: packages/app/src/hooks/useHistoryNavigation.ts :: pathIndexState"
---

# ADR-3285: deep link の復元は、索引の中身ではなく、開いたファイルのコンパイルが済んだことを待つ

- **日付**: 2026-12-31
- **ステータス**: 決定済み
- **関連**:
  - Issue [#3285](https://github.com/kompiro/karasu/issues/3285)（設計 #4470、実装 #4486）
  - [ADR-3598](./3598-first-run-tour-resume.md): hash の指すファイルを待ってから復元する。`pathIndexState` を入れた
  - [ADR-4289](./4289-auto-switch-once-per-opening.md): ファイルを開くたびに 1 回、自動でタブを切り替える
  - [ADR-4241](./4241-org-anchor-with-organization.md)
  - [TPL-1842](../test-perspectives/TPL-1842-restore-state-survive-later-reset.md)
  - AT [1094](../acceptance/1094-matrix-url-hash.md)、[3284](../acceptance/3284-deep-link-cold-boot-history.md)

## 背景

起動のとき、app は URL の hash が指すタブをいったん出す。その後にファイルが開くとタブは System に戻るので、
`useHistoryNavigation` はもう一度タブを当てる。「ファイルが開いた後」かどうかは、パスの索引に 1 件でも入っているかで見ていた。

索引に入るのは service・domain・client、最上位の database・queue・storage とその中身、組織の team である。どれも無いモデル
（空のファイル、`deploy` だけのファイルなど）ではいつまでも待ち、hash のタブに戻らなかった。空のファイルは System タブのまま、
`deploy` だけや `organization` だけのファイルは、自動の切り替え（ADR-4289）が選んだタブになった。索引が空になる 6 つの
モデルを 4 つの hash で開くと、24 通りのうち 21 通りで hash と違うタブになった。残りの 3 通りも、自動の切り替えがたまたま同じ
タブを選んだものである。後から service を書き足した時点で、起動時の hash のタブへ突然移ることもあった。

Issue は「プロジェクトの読み込みが終わった」を表す合図を足すことを提案していた。起票の後に、同じことを表す
`pathIndexState`（`compiling`・`current`・`failed`）が ADR-3598 で入り、戻る・進むの処理はすでにそれで判断していた。

## 決定

1. **起動時の復元は、`pathIndexState` が `compiling` でなくなるのを待つ。索引の件数は見ない。** タブ・ハイライト・drill の
   すべてがこれを待つ。索引が空でも、無い id の drill と同じく最上位を開いて、復元を終える。
2. **ファイルがまだ開いていないあいだも `compiling` とする**（`pathIndexStateOf`）。保存先が遅く、コンパイルが先に済んだときも、
   ファイルが開いてタブが System に戻った後に復元するためである。
3. **自動の切り替え（ADR-4289）より hash を優先する。** `deploy` だけのファイルを `#krs-matrix` で開くと、空の CRUD タブが開く。
   `#krs-system-root` は自動の切り替えに従う。
4. **復元の途中か直後に自動で切り替わったら、起動時の履歴の項目を置き換え、増やさない。** System タブのために残っていた
   ハイライトは捨てて、復元を終える。別のファイルから来た切り替えで、hash の指すファイルをまだ待っているときは捨てない
   （そのファイルが開けなければ捨てる）。

## 理由

- 合図が必要だった理由は、読み込みが終わったかを索引の中身から推測していたことにある。推測しなくて済む状態はすでにあった
- 起動の復元と、戻る・進むが、同じ状態で判断する
- 出来事ではなく状態なので、後から現れた受け手も今の答えを得られる。何回目に開いたかを区別する処理は、`viewResets` の値を
  控えて比べる

残る限界が 1 つある。`pathIndexState` が比べるのはファイルのパスで、中身ではない。最初のコンパイルがファイルを読んでから
エディターが開くまでの短い間に、別のタブなどが中身を変えると、drill は変わる前の索引で解決される。そのときは行き先が古いか、
最上位になる。Deploy と Org の図も、次に編集するか再読み込みするまで古いまま残ることがある。索引が空でないモデルでは前から
同じで、編集か再読み込みで直るので扱わない。回数で比べる必要が出たら、`useSystemView` の `settledOpening` と同じものを
`useOrgView` にも持たせる。

## 却下した案

- **reducer に `projectLoaded` を足す**: `currentFilePath !== null` と同じことを別の値で持ち、2 つがずれうる。drill の解決には
  コンパイルを待つので、`pathIndexState` も要る
- **出来事を知らせる仕組み（event bus）を足す**: 出来事は一度きりなので、後から現れた受け手は聞き逃す。React の描画と順序が
  揃う保証も無く、「どちらが後か」を受け手がまた推測することになる
- **復元の終わりを、自動の切り替えが済むまで延ばす**: 切り替えがハイライトを消すので、ハイライト付きの hash では復元が
  終わらなくなる
