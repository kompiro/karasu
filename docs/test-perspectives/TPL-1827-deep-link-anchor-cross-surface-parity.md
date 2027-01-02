---
id: TPL-1827
title: "deep-link アンカーは id ベースの単一文法を全サーフェスで共有する"
status: active
date: 2026-06-30
applicable_to:
  - "URL fragment / アンカーで構造要素や view を指し、複数のサーフェス（静的 SVG の CSS :target / SPA の history hash / サーバ unfurl 経路）が同じアンカーを解決する機能"
  - "同じ「要素アドレス」文法を 2 箇所以上の producer が独立に組み立てるコード（例: 静的 SVG の `<g id>` と SPA の `buildHash`）"
  - "外部 URL から渡るアドレス値を解決して画面遷移 / ドリル / フォーカスする経路"
known_consumers:
  - renderer
  - app-shell
discovered_from:
  - issue: "#1827"
  - issue: "#4138"
  - issue: "#4241"
related_to:
  - TPL-219
  - TPL-2167
  - TPL-168
  - TPL-1415
topic: navigation
scope:
  packages:
    - core
    - app
---

# TPL-1827: deep-link アンカーは id ベースの単一文法を全サーフェスで共有する

## 観点

構造要素 / view を指す deep-link アンカーは、それを生成・解決するすべての
サーフェスで**1つの文法**を共有しなければならない。文法（prefix・正規化・
identity キー）を各サーフェスが独立に組み立てると、一方で解決するアンカーが
他方で解決しない「片肺 permalink」になり、しかもどちらのサーフェスも単体では
正しく見えるため検出が遅れる。

具体的には:

- アンカーの identity キーは要素の `id`（[TPL-2167](TPL-2167-id-not-label-for-identity.md)）であり、`label` や翻訳 / 表示文字列ではない。
- 文字列正規化（`sanitizeId`）と prefix 組み立ては**単一の関数**（`anchorId`）に集約し、producer が直書きの template literal で再現しない（[TPL-219](TPL-219-parallel-function-parity.md) の parallel parity）。
- 外部 URL から来る target 値は解決前に validate / canonicalize し、未知 view / rename 済み id は throw せず安全側（モデル全体 / view root）に degrade する（[TPL-168](TPL-168-trust-boundary-input-validation.md)）。

## 想定される失敗モード

- 静的 SVG が `krs-system-Payment` を吐くのに SPA の `buildHash` が別正規化
  （例: 別の sanitize 規則 / prefix）を使い、SVG からコピーした fragment が
  app で root にフォールバックする。逆もある。
- producer の一方だけが新しい view（`matrix` など）に対応し、もう一方が
  古い分岐のままで、その view への deep-link が片方で無言に壊れる。
- target 値を `label` で組み立て、rename / i18n でアンカーが静かに陳腐化する。
- 未検証の target を解決経路に流し、不正値で例外 / 誤遷移が起きる。
- アンカーに ASCII 以外の文字が入り、ブラウザがパーセントエンコードして返した `location.hash` を
  そのまま比べたり引いたりする。再読み込みで root に落ち、書いた hash と読んだ hash が一致しないので
  履歴の項目が増える。途中でアンカーを受け渡す正規表現が `%` を通さず、アンカーを捨てる（#4138）。
- 文法に新しい形を足したとき、書く側と読む側は両方直しても、受け渡しの正規表現が新しい区切り（org の `.`）を
  通さず、リンクが黙って最上位を開く。または、古い形で書かれたリンクをどちらかのサーフェスが読まなくなる（#4241）。

## チェックリスト

新しい deep-link / アンカー / fragment-addressing 機能を足すとき:

- [ ] element アンカー文字列は `anchorId` / `sanitizeId`（`@karasu-tools/core`。org の team は `orgAnchorId`）を経由し、各 producer が `krs-<view>-<id>` を直書きしていない（単一階層の whole-view タブ `#krs-deploy` / `#krs-matrix` / `#krs-org-tree` は element アンカーではない documented 例外 — `docs/spec/permalink.md`） [guard: `packages/app/src/permalink-corpus.test.ts`]
- [ ] identity キーは `id` であり `label` ではない（highlight / node / view すべて） [guard: `packages/app/src/permalink-corpus.test.ts`]
- [ ] 静的 SVG（`drill-down-svg.ts`）と SPA（`buildHash`）が同一入力で同一アンカーを返す parity test がある [guard: `packages/app/src/permalink-corpus.test.ts`]
- [ ] 外部 URL から来る target を validate し、未知 view / 解決不能 id は throw せず degrade する
- [ ] URL から読んだアンカーを、ASCII 以外の id（`編集`）の生の形とパーセントエンコードされた形の両方で試す。読む側・比べる側・受け渡す側のどれも対象にし、区切り（`:` と `?`）で分けてからデコードする（エンコードされた `%3A` は id の一部で、highlight の区切りではない）
- [ ] 新しい `view`（`ActiveView` / `ShareTargetView`）を足したら両 producer・両パーサが網羅する（[TPL-1094](TPL-1094-enum-member-addition.md)） [guard: `packages/app/src/permalink-views.test.ts`]

## 既知の対処パターン

`anchorId(viewPrefix, id)` を core に置き、静的 SVG の `<g id>` / back / tab と
SPA の `buildHash` の両方をそこに通す。app 側の `decodeShare` で `target` を
`sanitizeTarget`（既知 view set 照合 + string/boolean 検証）してから解決経路に
渡す。`App.tsx` は share 復元時に `buildHash` で正典 `#krs-…` へ正規化してから
history hook をマウントさせ、既存のドリル / フォーカス解決を再利用する。

## 関連テスト

- `packages/app/src/hooks/useHistoryNavigation.test.ts` — `buildHash` ↔ `anchorId` parity
- `packages/core/src/renderer/drill-down-svg.test.ts` — 静的 SVG の `<g id>` が `anchorId` 文法に一致
- `packages/app/src/utils/inline-share.test.ts` — `decodeShare` の `target` round-trip と不正 view の degrade
- `packages/app/src/hooks/useHistoryNavigation.test.ts` — "a hash with a non-ASCII id (#4138)" / "a drill into a non-ASCII id (#4138)"（5 つ目の項目）
- `packages/core/src/renderer/anchor-ids.test.ts` — "anchorIdIndex › finds the id of every element anchor the example bundles draw"。静的バンドルが描くアンカーがすべて、SPA が引く id（`modelAnchorIds` を `anchorIdIndex` で引いた 1 つ）に戻ること。`sanitizeId` が書き換える id のアンカーも含む（#4138）
- `packages/app/src/render/share-page.test.ts` — "bounces #%s to the SPA with its anchor"（`/s` の受け渡し。5 つ目の項目）
- `packages/app/src/utils/deep-link-anchor.test.ts` — `resolveDeepLinkHash` が `?krs=` と `#s=` payload target のどちらからでも `#krs-…` を返す
- `packages/app/src/permalink-corpus.test.ts` — 同梱の全 example と、`sanitizeId` が書き換える id・id と違うラベル・全アンカー view（system / deploy / org / entity）を持つ fixture を静的バンドルに描き、差分出力のバンドル（`bundleSingleLevelViews`）も anchor を持たない 1 階層の SVG で描く。出てきた `id="krs-…"` がすべて、その view が指せる id（system / entity は論理ノード、org はチーム、deploy は `root` だけ）の `anchorId(view, id)`（team は `orgAnchorId` も）で、`href="#krs-…"` がすべてそのどれかに着くこと（1 つ目の項目）。全要素のラベルを変えて描き直しても、アンカー・リンク・SPA が復元した highlight と drill を照合する属性（`HighlightAttribute` の全要素への `Record` と `data-node-path`）が変わらないこと（2 つ目の項目）。静的バンドルが出した element アンカーのそれぞれについて、同じ view で、その id への drill path（system と entity は `nodePathIndex` にあればその path。この索引が持つのは service・domain・client とトップレベルの infra で、ほかの usecase などのレベルはモデルを下る path。org は全 team の path を `orgAnchorId` と比べる。root は `[]`）を渡して `buildHash` を呼んだ結果が `#` とそのアンカーに一致すること（3 つ目の項目）。確かめるのは書く向きだけで、app がその hash からレベルを復元できることは、このテストでは確かめない（アンカーから id に戻る向きは上の `anchor-ids.test.ts` が見る）。view から `buildHash` の呼び方への対応は `ANCHOR_VIEWS` の全 view に対する `Record` で持ち、知らない view のアンカーは 1 つ目のテストで赤くなるので、新しいアンカー view は対応を書くまで型検査を通らない。`deploy` は比べない。SPA の deploy は `#krs-deploy` の 1 階層タブで、`docs/spec/permalink.md` はこれを `anchorId` の文法の外と書いている。静的バンドルの deploy のレベルは `#krs-deploy-root` で、SPA の `parseHash` はこれを読まない。静的な deploy のアンカーは app では deploy の view を開かない。この違いは `docs/spec/permalink.md` に書くと決まった（#4190 で kompiro が判断した。spec の追記は #4247）。最後のテストが、corpus がこの形を含むことを確かめる（sanitize で変わる id のレベルが system・entity・org のそれぞれにある）。producer を直書きにして sanitize しない、カードのリンクをラベルで引く、の 2 つで赤くなるのを確かめた。`buildHash` の org を sanitize しない形に変える、entity の sub-mode で system の prefix を出す、path の末尾でなく `viewPath.join("/")` からアンカーを作る（system・entity・org のそれぞれ）、のどれでも 3 つ目のテストが赤くなるのも確かめた
- `packages/app/src/permalink-corpus.test.ts` — "holds each older org anchor in the level of the team the SPA opens for it"。静的バンドルが残す古い形 `#krs-org-<team>` の要素が、SPA が同じ古い形で開く team の階層の中にあること（#4241）
- `packages/core/src/renderer/org-same-id-teams.test.ts` — "names the level the static bundle opens, by either form"。同じ id の team を持つモデルで、静的バンドルのアンカーを新旧どちらの形で引いても、SPA が描く中身がその階層と同じになること（#4241）
- `packages/app/src/permalink-views.test.ts` — `ActiveView` と `ShareTargetView` が同じ集合であることを型で検査する。両側の producer とパーサ（`buildHash` の switch、`PARSE_DISPATCHERS`、`SHARE_TARGET_VIEWS`、静的バンドルの `BUNDLE_VIEWS`）はそれぞれ自分の union について網羅的なので、どちらの union に view を足しても全 producer・全パーサが型検査で落ちる（6 つ目の項目）。静的バンドルで落ちるのは「描くかどうか」の決定までで、描くと決めた view の pane の CSS や level の収集は手で足す
- 4 つ目の項目は印なし。外部入力の入口（`parseHash`・`decodeShare`・`resolveDeepLinkHash`・`parseRepoPermalink`）を列挙する閉じた集合がコードに無く、入口を足しても fuzz の対象に加わらない

## 派生元 spec

- `docs/spec/permalink.md` / `docs/spec/permalink.ja.md` — 「Deep permalink アンカー」。本 TPL はこの spec のアンカー文法 contract（id ベース・単一 `anchorId`・全サーフェス共有）が破られたときに検出する proactive TPL。
