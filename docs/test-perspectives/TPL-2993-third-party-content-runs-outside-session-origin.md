---
id: TPL-2993
title: "第三者が書いた内容を描画する script は、セッションを持つ origin の権限で走らせない"
status: active
date: 2026-09-29
applicable_to:
  - "利用者が投稿した内容（label・description・link・任意のテキスト）を、ブラウザの script で描画する面を足すとき"
  - "セッション cookie を持つ origin のページに、script・iframe・外部の bundle を足すとき"
known_consumers:
  - nest-viewer
discovered_from:
  - issue: "#2993"
  - root_cause_adr: "ADR-2592"
related_to: []
topic: navigation
scope:
  packages:
    - nest
    - app
  concerns:
    - security
---

# TPL-2993: 第三者の内容を描画する script は、セッションの origin の権限で走らせない

## 観点

ブラウザで script が持つ権限は、その script を読み込んだ document の origin で決まる。script ファイルをどこから配ったかでは決まらない。セッション cookie を持つ origin の document で、他人が書いた内容を描画する script を動かすと、その描画経路の欠陥（XSS）がそのままセッションの権限になる。

cookie を `HttpOnly` にしても防げない。script は cookie を読めなくても、同じ origin へ cookie 付きのリクエストを送れ、`Origin` の一致検査も同じ origin なので通る。

守るべき状態は 2 つ: **第三者の内容を描画する script は、セッションの資格情報に触れられず、セッションの権限で状態を変える操作を送れない。** 手段は、cookie の届かない別ホストに置くか、`sandbox` から `allow-same-origin` を外して opaque origin で動かすかである。

opaque origin で動かす場合、script が出す fetch には `SameSite=Lax` の cookie が付かないが、script が起こすトップレベルの遷移（`GET`）には付く。なので「cookie が一切付かない」ではなく、上の 2 つを性質として置き、状態を変える操作はすべて `POST` + `Origin` 検査にしておく。`GET` で状態を変えるルートがあるなら、それが script から起動されても害が無いこと（例: OAuth の state の二重送信検査）を個別に確かめる。どのリクエストにも cookie を付けたくないなら別ホストを選ぶ

## 想定される失敗モード

- 投稿ページに viewer の `<script>` を直接載せ、投稿の label に仕込まれた XSS が、閲覧した投稿者のアカウントで削除やアカウント削除の POST を送る
- 「JS は別のサイトから配っているから安全」と判断して、`<script src="https://other.example/viewer.js">` をセッションの origin に載せる。権限は読み込んだ側の origin で決まるので、何も分離されていない
- iframe に `sandbox="allow-scripts allow-same-origin"` を付け、同じ origin のルートを埋め込む。`allow-same-origin` があると iframe の document は親と同じ origin になり、sandbox は分離として働かない
- viewer の document は opaque origin でも、viewer が本文を取りに nest の API を叩く作りにして、その API に CORS と credential を足してしまう

## チェックリスト

第三者の内容を script で描画する面を足すとき:

- [ ] その script が走る document の origin から、セッション cookie を読めないか（別ホスト、または opaque origin） [guard: `packages/nest/src/routes/session-pages.test.ts`]
- [ ] 状態を変える `POST` のルートがすべて `Origin` 検査を持つか。状態を変える `GET` のルートは、それぞれに script から起動されても効かない固有の検査（例: OAuth の state の二重送信）があるか
- [ ] 同じホストで分離するなら、応答の CSP に `sandbox` があり `allow-same-origin` が無いか（テストでヘッダを検査する）。iframe で埋め込む場合は iframe の `sandbox` 属性も同様か
- [ ] 描画に要る本文は document に埋め込まれていて、viewer がセッションを持つ origin の API を叩かずに動くか
- [ ] セッションを持つ document（一覧・コンソール）は、引き続きクライアント JS を持たないか [guard: `packages/nest/src/routes/session-pages.test.ts`]

## 既知の対処パターン

- セッションを持つ面にクライアント JS を置かない: [ADR-2592](../adr/2592-nest-as-a-gallery.md) §6（nest のコンソール）
- cookie を `__Host-` にしてホストに閉じる: `packages/nest/src/auth/session.ts`

## 関連テスト

- `packages/nest/src/routes/gallery.test.ts` の "answers 404 for an unlisted submission, exactly as for one that is not there": 描画経路を変えても保つべき公開範囲の契約（unlisted は存在しない投稿と同じ応答）を検査している
- 同じファイルの "serves the viewer as a sandbox without an origin (TPL-2993)": 本観点の中心。投稿ページの CSP に `sandbox` があり `allow-same-origin` が無いことを、匿名と所有者の両方の閲覧で検査する（#2998）
- 同じテストは viewer の CSP に `connect-src 'none'` があることも検査する。viewer はネットワークを使わない（本文は埋め込み、ビルドに動く
  fetch / XHR / WebSocket が無い）ので、viewer に足された通信はブラウザが止め、セッションの origin の API には届かない。ただし
  通信を足したことを CI は検出しない（壊れるのはデプロイ後のブラウザで、確かめるのは AT-M2）ので、4 つ目の項目は印なし
- 同じファイルの "puts no form on the page, not even for the owner" と "serves the viewer with the submission embedded, not a server-drawn diagram": ページに form を置かないこと、描画に要る本文がページに埋め込まれていること（viewer が本文を取りに行く必要が無い）。viewer が実際に通信しないこと自体は自動テストでは確かめておらず、受け入れテストの手動項目 AT-M2 で確かめる（スタイルシートが外部 URL を読まないことだけは `packages/app/src/viewer/build-config.test.ts` が検査する）
- `packages/nest/src/routes/session-pages.test.ts`: `Router.table` から全ルートを列挙し、サインイン済みの所有者としてそのメソッドで
  要求して（`POST` には同一 origin の空のフォームを送り、コンソールがエラーを載せて描き直すページを出させる）、ルートの無い path の
  404 と合わせて、応答に `<script` もイベントハンドラ属性も無いことを確かめる。例外は sandbox の viewer（`GET /g/:id`）だけで、
  その CSP も検査する。新しいルートは登録した時点で検査対象になり、埋められない path パラメータを持つルートは飛ばさずに失敗する。
  空のフォーム以外の入力でだけ描かれるページ（検証は通ったが別の理由で描き直す場合など）は、この 1 回の要求では出てこない
- `packages/e2e/tests/at-4331-mcp-view-back.spec.ts`: チャットの中に出す図（MCP の view）を、`allow-same-origin` の無い sandbox の中で動かし、図が描かれ操作できることを確かめる。実際の sandbox の属性はホスト（Claude など）が決めるので、それが付いていること自体はこのテストでは分からない（#4331）
- `scripts/ci/nest-viewer-assets.test.ts`: `/viewer.html` をセッションの origin でページとして開かせないこと。`packages/nest/cloudflare.config.ts` の `runWorkerFirst` が `/assets/*` 以外をすべて Worker に通す設定であることを検査する（#2998）。実際に 404 になることは受け入れテストの手動項目 AT-M3 で確かめる
- `packages/nest/src/routes/submit.test.ts` の "refuses a request from another origin": 投稿の `POST /api/submissions` が `Origin` 検査を持つこと
- `packages/nest/src/routes/console.test.ts` の各 describe にある "refuses a cross-origin form and ..." / "refuses a cross-origin request and deletes nothing": コンソールで状態を変える `POST`（投稿・公開範囲の変更・差し替え・1 件の削除・アカウント削除）がすべて `Origin` 検査を持ち、別 origin からは何も変えないこと
- `packages/nest/src/routes/auth.test.ts` の `POST /auth/logout` の "refuses a request from another origin" と、`GET /auth/callback` の "refuses a state that does not match the cookie" / "refuses a callback with no state cookie at all": 状態を変える `POST` の `Origin` 検査と、状態を変える `GET` が持つ固有の検査（OAuth の state の二重送信）

## 派生元 spec

なし（[ADR-2592](../adr/2592-nest-as-a-gallery.md) §6 と、[#2993](https://github.com/kompiro/karasu/issues/2993) の設計から起こした proactive TPL）
