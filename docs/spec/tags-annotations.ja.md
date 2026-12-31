# タグ・アノテーション リファレンス

> [English](tags-annotations.md) · **日本語**（このファイル）

## タグ（`[...]`）

タグは**アーキテクチャ上の意味**を宣言する。スタイルはタグを受けて変わる。
タグは意味の宣言であり、見た目の直接指定ではない。見た目の制御は `.krs.style` で行う。

**名前は kebab-case 識別子として lex される。** `[my-team-internal-tag]` は `my-team-internal-tag` という 1 つのタグであり、open vocabulary を受けるすべてのポジション — annotation 名（`@my-mark`）、`capability` 名、legend の `ref` 対象 — で同じ規則が成り立つ。断片が keyword と同綴りでもよい（`[legacy-system]` は 1 つのタグ）。断片が数字で始まってもよい（`[team-1]`、`[3d-secure]`、`[2026-q3]`）。`.krs.style` はハイフンを識別子に natively 含め、数字で始まる語も同じ規則で読むので、`.krs` に書いたタグと `.krs.style` に書いたセレクタは同じ名前に着地する。（#2509、#2707、#2849）

> Related TPLs: [TPL-2509](../test-perspectives/TPL-2509-kebab-name-positions-share-one-lexical-rule.md) — kebab-case 名ポジションは 1 つの字句ヘルパーを共有する。新しい名前ポジションは `.krs` / `.krs.style` 両面でハイフン入り名を検証する。

<!-- gen:reference:tags — DO NOT EDIT. Generated from packages/core/src/builtins/reference-data.ts; run `pnpm gen:reference`. -->

| タグ          | 意味                                                                                                                                | デフォルト描画への影響                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `[external]`  | システム境界の外側                                                                                                                  | 枠線を破線、色をグレー系に                            |
| `[index]`     | 正本を高速に検索するために導出された二次インデックス（役割。正本そのものには付けない — vector DB / ElasticSearch でも正本なら不要） | database ノードに `index` バッジを付与                |
| `[cache]`     | 正本ではなく、失っても再構築（再計算・再取得・再ログイン）で回復できるストア。TTL を持つのが典型                                    | database / storage ノードに `cache` バッジを付与      |
| `[analytics]` | 分析・集計のために正本から取り込んだ派生ストア（DWH / データレイク）                                                                | database / storage ノードに `analytics` バッジを付与  |
| `[async]`     | 非同期通信（エッジ用）                                                                                                              | 破線矢印                                              |
| `[sync]`      | 同期通信（エッジ用、デフォルト）                                                                                                    | 実線矢印（デフォルト）                                |
| `[human]`     | 人間の利用者                                                                                                                        | user ノードにのみ使用。デフォルトスタイルへの影響なし |
| `[ai]`        | AIエージェント                                                                                                                      | user ノードにのみ使用。デフォルトスタイルへの影響なし |
| `[mobile]`    | モバイルネイティブアプリ（client）                                                                                                  | `client` ノード用の認識済み form-factor タグ          |
| `[web]`       | ブラウザ SPA（client）                                                                                                              | `client` ノード用の認識済み form-factor タグ          |
| `[desktop]`   | デスクトップアプリ（client）                                                                                                        | `client` ノード用の認識済み form-factor タグ          |
| `[cli]`       | コマンドラインツール / SDK（client）                                                                                                | `client` ノード用の認識済み form-factor タグ          |
| `[device]`    | IoT / 専用端末 / KIOSK（client）                                                                                                    | `client` ノード用の認識済み form-factor タグ          |
| `[extension]` | ホストアプリのプラグイン — Chrome / VS Code / Figma 等（client）                                                                    | `client` ノード用の認識済み form-factor タグ          |
| `[embed]`     | 第三者サイトに埋め込まれるウィジェット / SDK（client）                                                                              | `client` ノード用の認識済み form-factor タグ          |
| `[table]`     | テーブル系リソース（シェイプ: cylinder）                                                                                            | 円柱が載ったカード                                    |
| `[queue]`     | キュー系リソース（シェイプ: queue）                                                                                                 | 横向き円柱が載ったカード                              |
| `[api]`       | API系リソース（シェイプ: hexagon）                                                                                                  | hexagon シェイプで描画                                |
| `[storage]`   | ストレージ系リソース（シェイプ: cloud）                                                                                             | 雲が載ったカード                                      |

<!-- /gen:reference:tags -->

> `client` 用の 7 つの form-factor タグは karasu が **認識** している。Icon Mode はそれぞれを kind 固有のアイコンで描画する（#823 Phase 2）。レイアウトヒント（Phase 6）は今後の追加である。ツール語彙の外のタグはパースされるが**効果を持たない**。下記「非 builtin のタグ名は効果を持たない」を参照。

> **shape タグは infra ブロックキーワードをミラーする — 別物ではなく対応関係にある。** infra ブロックの **キーワード**（`database` 配下の `table`、`queue` 配下の `queue-item`、`storage` 配下の `bucket`）は、system 図上の **共有ストアノード（実体）を宣言**する。usecase の `resource` は、その usecase が読み書きする対象への **操作参照**であり、`resource` が dot 記法で infra leaf を参照する（`resource OrderDB.OrderTable`）と、karasu は **参照先 infra sub-resource の kind から対応する shape タグを推論**する（`table` → `[table]`/cylinder, `queue-item` → `[queue]`, `bucket` → `[storage]`）。つまり参照は、指し示すストアと同じ形で描画される。だから shape タグ `[table]` / `[queue]` / `[storage]` は infra sub-resource kind を**意図的にミラー**している。参照する infra leaf が無い `resource` には、純粋な shape ヒントとして手書きで付けることもできる。`[api]`（hexagon）だけは infra 側に対応 kind が無く、API 系 resource 用の手書き専用 shape。同じ語が 2 つの位置に現れても **衝突しない**: キーワードは **宣言の先頭**でノードの _kind_ を決め、`[...]` タグは `resource` への **接尾辞**で _shape_ だけを決める — 両者は resource 参照で結ばれた相補的なレイヤーである。[syntax.md](./syntax.md) の _Infra layer_ 節も参照。shape タグを複数持つ `resource` の組み込みの形は、最初に書いたタグで決まる（`resource Orders [table, api]` は円柱）。shape mode・Icon Mode・Outline で同じになる。自分のスタイルシートのルールはこの影響を受けず、タグが 1 つのノードと同じくふつうのカスケードで決まる。shape mode では、詳細度が組み込みの `resource[table]`（11）以上の自分のルール（`#Orders` や `resource[api]`）は組み込みの選択に勝つが、`resource { … }`（1）や `[api]`（10）は負ける。ノードの別々のタグに書いた自分のルール同士（`resource[table]` と `resource[api]`）は宣言の順で決まる。Icon Mode では同点なら icon theme が勝つので、別のアイコンを選べるのは詳細度が 11 より高いルール（`#Orders` のような id のルールや、注釈を加えたルール）だけである。
>
> Related TPLs: [TPL-1415](../test-perspectives/TPL-1415-shared-vocabulary-dual-representation.md) — infra sub-kind → shape タグの推論（`INFRA_SUB_KIND_TO_TAG`）と shape タグ表は、同じ語彙の 2 つの表現であり整合し続けなければならない。

> **`database [index]`** は `database` ノードを、正本（system of record）ではなく **派生の検索 / 二次インデックス** — ElasticSearch / OpenSearch クラスタ、あるいは pgvector / Pinecone / Weaviate などの vector store — として印付ける。データベースの絵はそのままに `index` バッジを付与する。**具体的な技術は物理層**の `store { type "ElasticSearch 8"; realizes SearchIndex }` に置き、エンジンを載せ替えても論理モデルが揺れないようにする。同じストアが正本かつ index を兼ねる場合（例: Postgres + pgvector）は `[index]` タグを付けないだけでよい。**`[index]` は技術ではなく役割を表す**: 正本（system of record）を高速に検索するための index として導出した二次ストアにタグ付けする。Vector DB / ElasticSearch 等を使っている場合でも、それが正本なら `[index]` は付けない。背景: [ADR-316](../adr/316-database-as-first-class-node.md), Issue #1718。
>
> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — `[index]` はラベルだけでなく効果（`index` バッジ）を伴う必要がある、受理されるタグである。

### ストアの役割タグ — 1 つの軸、4 つの状態

`[index]` / `[cache]` / `[analytics]` は 1 つの軸を成す。**そのストアがどういう意味で正本（system of record）ではないか**である。タグ無しは正本そのものを指すので、4 状態でストアの役割は言い切れる。

| タグ          | どういう非正本か                                         | 適用先                 |
| ------------- | -------------------------------------------------------- | ---------------------- |
| _(タグ無し)_  | 正本（system of record）                                 | すべてのストア         |
| `[index]`     | 検索のための導出                                         | `database`             |
| `[cache]`     | 失っても再構築（再計算・再取得・再ログイン）で回復できる | `database` / `storage` |
| `[analytics]` | 分析のために正本から取り込んだ                           | `database` / `storage` |

**`[cache]` の判定は 1 問に畳まれる — このストアが消えたら業務データが失われるか。** 失われるならそれは正本なのでタグを付けない。セッションストア、Redis キャッシュ、Cloudflare KV はいずれも該当する。CDN のオリジンキャッシュ、生成済みサムネイルやレンダリング済み成果物、エクスポートの一時置き場も同じく該当する（`[cache]` が `storage` にも適用できるのはこのためである）。判定軸が**導出ではなく揮発性**である点に注意する: セッションストアは何かの写しではなく**そのセッションの正本**であり、導出コピーに限定するとこの最も典型的な用途が漏れる。`[index]`（導出 ∧ 検索用）はこの定義の内側に矛盾なく収まる。

`[analytics]` は DWH / データレイク側を指す。正本から分析・集計のために取り込んだストアである。データレイクはオブジェクトストレージ（S3 / GCS 上の Parquet 等）で実現されるのが典型なので `storage` にも適用できる。他システムから取り込んだ、この system 内に正本を持たないデータを含む場合も「この system の正本ではない」ことに変わりはなく、付与してよい。名前が製品カテゴリではなく役割なのは意図的である — `[warehouse]` は物（Snowflake / BigQuery）の言い換えに寄り、`[analytics]` は何のための導出かを名指す。`[index]` と同じ語形である。

**3 つとも共有ストア系の診断の対象外になる。** `shared-infra-fan-in` と `cross-domain-store-access` が述べているのは共有された**正本**についてであり、1 つの検索インデックス・1 つのキャッシュ・1 つの DWH を複数サービスが読むのは通常の形であって Database-per-Service の smell ではない。

**この軸はどこで止まるか。** 役割タグが表すのは**同一 kind 内での、正本かどうかの違いだけ**である。技術の違い（graph / time-series / column-oriented）は物理層の `store { type "…" }` に、運用配置の違い（read replica / シャード）は物理層に置くかモデル化しない。`[kv]` / `[graph]` / `[timeseries]` / `[replica]` が組み込みタグでなく `tag-not-builtin` の警告対象であるのはこのためである。新しい役割タグの可否も `[cache]` と同じ 1 問に畳まれる — それは正本かどうかの話か。

> Related TPLs: [TPL-2172](../test-perspectives/TPL-2172-builtin-vocabulary-addition-gate.md) — 上記の停止規則は builtin 追加要望が通る 3 問の 3 番目であり、そこで生じた却下は議論をやり直さずに済むよう記録される。[TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — タグの `appliesTo` に挙げた kind はすべてバッジを持つので、自分の kind の内側で受理・無効果になることがない。

### 非 builtin のタグ名は効果を持たない

`.krs language v2.0` は tag の register を**ツール語彙**（上記の組み込み表 + 下記の[システム自動付与タグ](#システム自動付与タグsystem-assigned-tags)）に閉じる。bare `[<identifier>]` は任意の名前のままパースされるので既存ファイルはパースされ続けるが、ツール語彙の外のタグは**効果を持たず**、karasu は使用のたびに `tag-not-builtin` **warning** を出す。enforcement は warning であり parse error にはしない（[ADR-2065](../adr/2065-tags-and-facets.md)）。抑制条件は意図的に**設けない**。`.krs.style` のセレクタや `legend` の ref は名前が意図的である証跡になるが、意図があっても結果は変わらない。言語 v1.x では同じ名前を v1.0 freeze（[ADR-1314](../adr/1314-krs-spec-v1-freeze.md)）のもとで受理し、非推奨として警告していた。移行先:

- **所属やモデル固有のラベリング**（PCI スコープ、PII、「認証必須」）→ [`facet` 構文](./syntax.ja.md#横断的な所属facet): 集合を top-level で 1 度宣言し、要素に `facets <id>` を書く。
- **足りないアーキタイプ** → 組み込みタグの追加要望。それまでの間、非 builtin のタグは警告されるだけで何も描画しない。この経路の実例が [#2172](https://github.com/kompiro/karasu/issues/2172) で、`[cache]` / `[analytics]` は採用、`[kv]`（役割ではなく技術）と `[bff]`（`delivers <ClientId>` が構造として表現済み）は理由を記録して却下した。

`.krs.style` 側でそうした名前を**狙っているルール**（`[pci] { … }`）は v2.0 では**何にも一致せず**、`style-tag-selector-not-builtin` として警告される。[facet セレクタ](./style.ja.md#ファセットセレクタfacetsid)へ書き換える。両方が警告されるのは、ノード側のタグとシート側のセレクタが別々の編集だからで、片方しか報告しないと残った方が見つからない。

どの構文を選ぶかは下記[「語彙の register」](#語彙の-register--boundary--annotation--tag--facet)を参照。

> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — 非 builtin のタグ名はかつて禁止された第 4 状態（受理・無効果・文書化なし）にあった。`tag-not-builtin` はそれを状態 (2)「unknown として警告」に解消する。[TPL-2172](../test-perspectives/TPL-2172-builtin-vocabulary-addition-gate.md) — この経路で来た builtin 追加要望は 3 問（register / 既存表現の有無 / 停止規則）で裁き、却下も記録する。

### 記述例

```krs
system Shop {
  service Payment [external] {
    label "決済サービス"
  }
  service ECommerce {}
  service Inventory {}
  user Customer [human] {
    label "顧客"
  }
  user AIAgent [ai] {
    label "注文自動化エージェント"
  }

  ECommerce --> Inventory "在庫を同期する" [async]
}
```

---

## アノテーション（`@...`）

アノテーションは**ライフサイクル・状態**を表すメタ情報。タグとは別の概念。

<!-- gen:reference:annotations — DO NOT EDIT. Generated from packages/core/src/builtins/reference-data.ts; run `pnpm gen:reference`. -->

| アノテーション      | 意味                                   | デフォルト描画            |
| ------------------- | -------------------------------------- | ------------------------- |
| `@deprecated`       | 廃止予定                               | ⚠バッジ、ノードを半透明に |
| `@new`              | 新規追加                               | ✦バッジ                   |
| `@experimental`     | 実験的                                 | ⚗バッジ                   |
| `@migration_target` | 移行先                                 | →バッジ                   |
| `@planned`          | 設計上そこに置くが、まだ実在しない     | ◇バッジ                   |
| `@draft`            | 主張されているが人手で確認されていない | ✎バッジ                   |

<!-- /gen:reference:annotations -->

### 記述例

複数付与可。タグとの併用も可。

```krs
service Legacy [external] @deprecated @migration_target {
  label "旧システム"
}
service NewAPI @new @experimental {
  label "新API"
}
```

#### domain の移行期共存

`@deprecated` または `@migration_target` を `domain` に付与すると、
同一システム内で同じ ID を持つ `domain` の共存が許容される（移行期のモデリング）。
`@migration_target` が付いている方がナビゲーションの優先先になる。

```krs
system OrderSystem {
  service LegacyService {
    domain Contract @deprecated {   // 移行元 — 廃止予定
      -> Billing
    }
  }
  service NewService {
    domain Contract @migration_target {  // 移行先 — ナビゲーション優先
      -> Billing
    }
  }
}
```

> `@deprecated` 単独、または `@migration_target` 単独、どちらか一方が付いていれば重複を許容する。
> どちらにも付いていない場合はエラーのまま。

### 非 builtin のアノテーション名は効果を持たない

`.krs language v2.0` は annotation の register を上記の組み込み表に閉じる。`@<identifier>` は任意の識別子のままパースされるが、表の外の名前は**効果を持たず**、karasu は使用のたびに `annotation-not-builtin` **warning** を出す。抑制条件は**設けない**（スタイルシートのセレクタは意図の証跡になるが、意図があっても結果は変わらない）。そうした名前を狙う `.krs.style` のアノテーションセレクタは**何にも一致せず**、`style-annotation-selector-not-builtin` として警告される。styling のフックは [facet セレクタ](./style.ja.md#ファセットセレクタfacetsid)で、移行前後の書き換え例もそこにある。言語 v1.x では open な annotation 集合を [ADR-1314](../adr/1314-krs-spec-v1-freeze.md) が凍結しており、非 builtin 名は非推奨として警告していた。移行先:

- **所属やモデル固有のラベリング**（チーム所有マーク、audience ラベルなど）→ [`facet` 構文](./syntax.ja.md#横断的な所属facet)。
- **足りない lifecycle 状態** → 組み込みアノテーションの追加要望。実例は [#2172](https://github.com/kompiro/karasu/issues/2172) で、`@planned` は採用、`@canary`（数時間で終わる runtime のロールアウト状態であり karasu が扱う slowly-changing な構造の外側。`@experimental` とも重なる）と `@sunset`（`@deprecated` が既に言っている）は却下した。長期併存する canary は `@new @experimental`、新旧併存は `@migration_target` で書ける。

組み込み名の**綴り誤り**（near-miss）は未知の語ではなく書き間違いであり、**拒否される**。`annotation-possible-typo` は [error](./diagnostics.ja.md#register-と-severity) で、annotation は適用されずモデルから除かれ、メッセージが組み込み名を示す。放置すると `@depracated` は「バッジが出ない」という形でしか表面化しないためである。4 文字以下の組み込み名（`new`）から **1 編集**以内、それより長い組み込み名から **2 編集**以内の名前を綴り誤りとみなし（隣接する 2 文字の入れ替えは 1 編集と数える）、最も近い組み込み名を候補として示す。抑制条件はない。このため `@new` に近い短い名前（`@news`、`@now`）も error になる。組み込み名を書くか、組み込み名から離れた名前にするか、意味を `facet` に移す。綴り誤りにはこの error だけが付き、`annotation-not-builtin` は重ならない（言語 v1.x では info のヒントで、非推奨の warning と共存していた）。

```krs
service Billing @team_alpha   // annotation-not-builtin warning: 効果なし
```

```krs invalid
service Legacy  @depracated   // annotation-possible-typo error: @deprecated の綴り誤り
```

> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — deprecation により非 builtin 名は、従来の文書化なき open set 受理ではなく状態 (2)「unknown として警告」に保たれる。[TPL-2172](../test-perspectives/TPL-2172-builtin-vocabulary-addition-gate.md) — builtin *アノテーション*の追加要望にも同じ 3 問の gate を適用し、lifecycle register が最初のフィルタになる。

### アノテーションのパラメータ

組み込みのライフサイクルアノテーションは、移行 intent を記録する**パラメータ**を `@name(key: "value"[, key: "value"]*)` の形で持てる:

```krs
service Legacy @deprecated(until: "2026-Q3")
service NewSvc @migration_target(from: LegacyMonolith)
```

認識されるキー（組み込み限定）:

| アノテーション                  | キー         | 意味                                                       |
| ------------------------------- | ------------ | ---------------------------------------------------------- |
| `@deprecated` / `@experimental` | `until`      | 廃止 / 安定化の目標時期                                    |
| `@migration_target`             | `from`       | 移行元のノード                                             |
| `@draft`                        | `confidence` | その記述にどれだけ自信があるか — `low` / `medium` / `high` |

- **精度による graceful degradation**: `until` の値が日付（`YYYY-MM-DD`）/ 年月（`YYYY-MM`）/ 四半期（`YYYY-Qn`）としてパースできれば machine-usable（ソート / filter 可能）。それ以外の文字列（例: `"来年あたり"`）はそのまま opaque な表示専用値として保持する。opaque 値にバリデーションエラーは出さない。
- **実行時評価はしない**: `until` は記録された **intent** であって期限ではない — karasu は現在日付と比較しない（「期限超過」診断は出さない）。`job.schedule`（保持するが simulate しない）や warn-don't-error の立場と整合。
- **未対応パラメータは黙殺せず warn**: それ以外のアノテーションへのパラメータ、または未認識キーは `annotation-param-unsupported` 警告とともに破棄する（TPL-1503 — 受理する語彙は効果を持つか警告される）。独自アノテーションは当面パラメータ非対応。
- **値は文字列リテラル 1 つか裸の語 1 つ**: それ以外は警告（`annotation-param-value-unreadable`）で、何も記録しない。数字で始まる語（`until: 2026`）、キーワード（`from: system`）、ハイフンやドットでつながった並び（`until: 2026-12-31`、`from: Legacy-Monolith`、`from: Shop.Legacy`）がこれに当たる。こうした値は引用符で囲む: `until: "2026-12-31"`、`from: "Shop.Legacy"`。
- **1 つの要素でパラメータの値は 1 つ**: 同じアノテーションを 1 つの要素に 2 回書くと警告（`duplicate-annotation`）。同じパラメータに異なる 2 つの値を与えた場合も、アノテーションを繰り返したか 1 つの中で繰り返したかによらず警告（`annotation-param-conflict`）で、最初の値を保つ。要素はアノテーションとキーの組ごとに値を 1 つしか持てないためである。
- **どちらの場合も `karasu fmt` はファイルを書き換えない**: 他のライフサイクルアノテーションと同じく図の描画は止まらない。ただし formatter は AST の中身を出力するので、AST が著者の書いたものを保持していないここでは、書き換えると読めない値は裸のアノテーションになり、保った値がもう一方に上書きされる。そのため `fmt` はメッセージを出して止まる。
- パラメータはアノテーションの**名前リストを変えない**ため、`.krs.style` のアノテーションセレクタ（`@deprecated`）や継承には影響しない。
- **値の種類ごとに正準形が 1 つ**: 引用符の有無は記録されないので、`karasu fmt` は値の種類に応じた形を選ぶ。`until` / `confidence` は opaque な表示値なので引用符つきで出力し、`from` はノード参照なので他の参照と同じく id が許すかぎり裸で出力する（`from: "legacy"` は `from: legacy` に整形される。`service "A"` と同じ正規化）。

```krs
system Shop {
  service Legacy @deprecated(until: 2026-12-31)
  service Billing @deprecated(until: "2026-Q3") @deprecated(until: "2027-Q3")
}
```

`Legacy` の値はトークン 1 つではなく（`until: "2026-12-31"` と書く）、`Billing` は `until` に異なる 2 つの値を与えている。どちらも図の描画は止めないが、`karasu fmt` は止める。

> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — 未認識キー/アノテーションへの `@name(key: …)` は warn され、黙って受理されない。[TPL-1101](../test-perspectives/TPL-1101-round-trip-guarantee.md) — `fmt` はパラメータを落とさず round-trip させ（#2571 は全件落としていた）、著者が書いていない値を出力してはならない。[TPL-2707](../test-perspectives/TPL-2707-lexer-must-not-drop-what-the-parser-must-refuse.md)（引用符なしの値は拒否できるよう丸ごと parser に届かなければならない。#2707 では lexer が数字を捨て、`until: 2026-12-31` が `-` として記録された）。

### `@draft` — 主張されているが未確認

`@draft` は、**モデルがそう言っているが誰も確認していない**記述に付ける印である。手で書いていないモデルのための正直さの層で、`reverse-architecture` skill は LLM でリポジトリを `.krs` に reverse する。どこが推測かを自分で言えない生成モデルは、読み手に全体を同じ確度で信じさせてしまう（[ADR-1990](../adr/1990-karasu-nest-pivot-server-reverse.md) 決定 4）。

```krs
system Payments {
  service Ledger {
    label "Ledger"
    domain Posting
  }
  service Reconciliation @draft(confidence: "low") {
    label "Reconciliation"
    // posting と reconciliation の継ぎ目は判断が割れた
    domain Settlement @draft
  }
}
```

- **印が単位で、水準は refinement。** 裸の `@draft` で完結する。`confidence` は任意で `low` / `medium` / `high` を取り、それ以外の文字列は `until` と同じく opaque な表示専用値として保持する。レビュアーが `confidence: "ここは議論が割れた"` と書くのは実在の情報であり、弾けばその注記は機械の読めないコメントへ逃げる。
- **文書単位ではなくノード単位。** 決定 4 の裏付けとなった spike は、生成された分解の誤りが全体に散らばらず**人間でも判断の割れる継ぎ目に集中する**ことを示した。有用なのは「どの継ぎ目が怪しいか」であり、文書単位のスコアはそれを平均で消してしまう。
- **ゲートにしない。** karasu は低確度ノードの描画を拒まないし、警告も降格もしない。`until` が期限ではなく intent であるのと同じく、水準は記録された判断である。
- **消されることが目的。** `@draft` は人手レビューが削除するものであり、その削除が ADR-1990 決定 4 の人手ラチェット（[#2228](https://github.com/kompiro/karasu/issues/2228)）そのものになる。だから 1 トークン消すだけで済み、構造の変更を要求しない形にしてある。

- **印が無い = 確認済み、ではない。** karasu はレビュー状態を追跡しない。`@draft` の無いノードは単に誰も印を付けなかったノードであり、手書きモデルではそれが通常である。生成モデルでは、生成器が付けた印だけがそのモデル自身についての唯一の信号だと考える。**どこにも `@draft` の無い生成モデルは強い主張をしている**ので、疑ってよい。

`@draft` は tag でも facet でもなく lifecycle アノテーションである。レビュー過程における記述の状態を表しており、`@new` / `@experimental` と同じ register に属し、ユーザー宣言の集合ではなくツール所有の語彙である。

> Related TPLs: [TPL-1995](../test-perspectives/TPL-1995-generated-content-is-marked-at-its-seams.md) — 生成物は不確かな場所で不確かさを述べ、解決した人が印を消せる形にする。[TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — `@draft` は名前を受理するのと同じ PR で既定バッジを持つ。[TPL-2172](../test-perspectives/TPL-2172-builtin-vocabulary-addition-gate.md) — builtin アノテーション追加の 3 問 gate。

### `@planned` — 設計済み、まだ存在しない

`@planned` は、設計上そこに置くが**まだ実在しない**要素に付ける印である。他の lifecycle 状態はいずれも実在を前提にしている: `@new` は実在する新規追加、`@experimental` は実在するが不安定、`@deprecated` は実在していて廃止に向かう。「まだ無い」を言う語彙がどれにも無かった。

```krs
system Payments {
  service Ledger {
    label "Ledger"
    domain Posting
  }
  service Reconciliation @planned {
    // 設計レビューで合意済み。コードはまだ無い
    label "Reconciliation"
    domain Settlement
  }
}
```

- **図を描く瞬間はたいてい判断の瞬間であり**、判断が描くのは to-be の姿である。「ここは計画である」と言えないアーキテクチャ記録は、計画を落とす（＝その図を描いた理由ごと失う）か、出荷済みのように描くかのどちらかになる。
- **`@planned` は実在の話、`@draft` は確度の話。** `@planned` はまだ作られていないと言う（何であるかについて書き手は確信している）。`@draft` は誰も確認していないと言う（それが正しいかについて書き手が確信していない）。両立する — `@planned @draft` なサービスは、LLM が推測してまだ誰もレビューしていない提案である。
- **ゲートにしない。** 他の lifecycle アノテーションと同じく、karasu は印を記録するだけで、描画を拒んだり降格したり診断から除外したりしない。どの deploy unit も realize していない `@planned` なサービスは `unassigned-service` を出す。それはモデルの記述についての真であり、黙らせればこのアノテーションは穴を隠す手段になってしまう。
- **印を消すことが出荷。** `@draft` と同じく、削除は 1 トークンで済む。

> Related TPLs: [TPL-2172](../test-perspectives/TPL-2172-builtin-vocabulary-addition-gate.md) — `@planned` は 3 問 gate（lifecycle register / 「まだ無い」を言う既存表現の不在 / 状態の数え上げに広げない停止規則）を通り、同じ PR でバッジを持つ。[TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — その効果が `◇ 予定` バッジである。

---

## client capability

`capability <name>` は client が利用許可を要求する **デバイス / ブラウザの capability** を宣言する。構文は [`docs/spec/syntax.ja.md`](./syntax.ja.md#client-の-capability) を参照。

identifier セットは **オープン** — 任意の kebab-case 識別子を受け付け、推奨セット外の名前でも警告は出さない。これにより業界固有デバイスや社内専用機能など、ドメイン固有の capability も自由に表現できる。下記の推奨セットは、バリデータやエディタツールが想定する最も典型的なケースを網羅する。

### 推奨 capability 識別子

| グループ               | 識別子                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web / browser          | `camera`, `microphone`, `geolocation`, `notification`, `push`, `clipboard`, `webauthn`, `bluetooth`, `usb`, `midi`, `screen-wake-lock`, `accelerometer`, `gyroscope`, `storage-access` |
| Mobile（追加分）       | `contacts`, `calendar`, `photo-library`, `face-id`, `touch-id`, `background-processing`, `local-network`, `bluetooth-le-peripheral`                                                    |
| Desktop（追加分）      | `file-system-access`, `global-shortcuts`, `auto-launch`, `screen-recording`                                                                                                            |
| IoT / device（追加分） | `gpio`, `serial`, `zigbee`, `lora`, `nfc`, `rfid`                                                                                                                                      |

### 命名規約

- **kebab-case** を使用（`screen-wake-lock`, `face-id`）。
- 該当する Web Permissions API / W3C 名がある場合はそちらを優先（`geolocation`, `notification`）。
- OS 固有の識別子（`android.permission.CAMERA` 等）は避け、抽象的な機能名を使う。
- 推奨セット外の名前を使う場合は `description` を添えて、他の読者が何を指すか把握できるようにする。

### `capability` ではないもの

| 概念                                                                    | 記述する場所                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 操作に紐づくストレージ（`localStorage`, `indexedDB`, `keychain`）       | `resource <storageKind> [<Id>] "<name>"`                                                                                                                                                                                            |
| HTTP セッション / 認証クレデンシャル                                    | 別語彙。#834 で追跡                                                                                                                                                                                                                 |
| 実行時の認可（RBAC permission bundle、ライセンス / フィーチャーフラグ） | karasu はモデル化しない — [ADR-832](../adr/832-no-runtime-authz-modeling.md) 参照。`user.role` プロパティは actor-archetype ラベルであり authz primitive ではない — [ADR-1281](../adr/1281-user-role-keyword-clarification.md) 参照 |

---

## 語彙の register — boundary / annotation / tag / facet

karasu は「このラベルはどの種類か」を 4 つの register に分離する。tag と annotation の語彙は**ツール所有**であり、ユーザー拡張点は [`facet` 構文](./syntax.ja.md#横断的な所属facet)に一本化される。

| Register            | 構文                                             | 語彙                           | 答える問い                                                                  |
| ------------------- | ------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------------- |
| アーキタイプ        | tag `[...]`                                      | ツール所有（上記の組み込み表） | この要素はアーキテクチャ上**何であるか**？（`[external]`、`[index]`）       |
| lifecycle           | annotation `@...`                                | ツール所有（上記の組み込み表） | どの開発状態にあるか？（`@deprecated`、`@new`）                             |
| view 内グルーピング | `boundary`                                       | ユーザー宣言 id                | この view で peer をどうまとめるか？（[syntax.ja.md](./syntax.ja.md) 参照） |
| 集合所属            | [`facet` 構文](./syntax.ja.md#横断的な所属facet) | ユーザー宣言 id                | 外部で定義された**どの集合に属するか**？（PCI スコープ、PII、認証必須）     |

分解の実例 — PCI 対応と認証を、タグを誤用せずにモデリングする:

| 関心事の成分                                                                  | Register | 置き場                                                                                                         |
| ----------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| 要素のアーキテクチャ上の役割（検索インデックス、外部ストア）                  | tag      | 組み込みタグ — `[index]`、`[external]`                                                                         |
| 「この table はカード会員データを持つ」「この entity は PII」（規制上の所属） | facet    | top-level の `facet` 宣言に対して `facets pci` / `facets pii`                                                  |
| 「この usecase は認証必須」（ポリシーの適用範囲）                             | facet    | `facets requires_auth`。ポリシー本文は宣言の `description` / `link` に置く                                     |
| 誰が・どのプラン / 条件で呼べるか（ルールの内容）                             | prose    | `description` + ポリシー文書への `link` — モデル化しない（[ADR-832](../adr/832-no-runtime-authz-modeling.md)） |

register を分ける理由は、所属のセマンティクスがアーキタイプと異なるからである: database は PCI スコープに入っていようがいまいが database であり、対象 10 要素中 9 要素にしか所属タグが付いていない図は、監査文脈で偽の保証として読まれてしまう。したがって所属はタグの名前空間を借りず、宣言メタデータ（`label` / `description` / `link`）を持つ専用構文を得る。

> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — どの register でも、受理される語彙は効果を持つか警告される必要がある。閉じた register の診断（`tag-not-builtin` / `annotation-not-builtin`）はツール所有 register を状態 (2) に保つ。

---

## タグとアノテーションの違い

|                  | タグ                              | アノテーション                              |
| ---------------- | --------------------------------- | ------------------------------------------- |
| 表す内容         | アーキテクチャ上の位置・役割      | ライフサイクル・開発状態                    |
| 例               | `[external]`（境界の外）          | `@deprecated`（廃止予定）                   |
| スタイルへの影響 | `.krs.style` のタグセレクタで制御 | `.krs.style` のアノテーションセレクタで制御 |

---

## システム自動付与タグ（System-assigned tags）

以下のタグはユーザーが `.krs` ファイルに記述するものではなく、ツールが自動的に付与する。
`.krs.style` のタグセレクタで参照・上書きできる。

### エッジへの自動タグ

| タグ          | 付与条件                                                                                                                                                                                                                                                                                                  | デフォルトスタイル                                                                                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[implicit]`  | domain エッジから派生した暗黙のサービス間エッジ                                                                                                                                                                                                                                                           | アンバー（`#F59E0B`）。線種は元のドメインエッジの `kind` に従う（`[async]` で破線、`[sync]` で実線）                                                                                                                             |
| `[async]`     | `-->` で宣言されたエッジ                                                                                                                                                                                                                                                                                  | 破線                                                                                                                                                                                                                             |
| `[sync]`      | `->` で宣言されたエッジ                                                                                                                                                                                                                                                                                   | 実線                                                                                                                                                                                                                             |
| `[cyclic]`    | `system` の直接の子の間か、どの `system` にも入らないトップレベルの node の間の循環に入る sync エッジのすべて（行の順にも、エッジを起点の中に書いたか外に並べたかにもよらない）。service の中の domain の間など、それより下の循環は [`cyclic-dependency`](diagnostics.ja.md) の警告だけで、タグは付かない | 赤（`#EF4444`）実線。差分のビュー（`karasu diff`、app の差分モード）では付与しない。差分は変わったものを描く面なので、そこでは `edge[cyclic]` のルールはどれにも当たらず、循環は警告でだけ知らせる                               |
| `[write]`     | usecase→resource の合成エッジで、対象 resource の `operations` に `create` / `update` / `delete` が含まれる場合。`resource <ClientId>.<Id>` で参照した client の storage も対象になる（experimental、#3794）                                                                                              | `stroke-width: 2`、ラベル `"W"`                                                                                                                                                                                                  |
| `[read]`      | usecase→resource の合成エッジで read-only と分類される場合（write 動詞なし、または `operations` 省略）                                                                                                                                                                                                    | `stroke-width: 1.5`、ラベル `"R"`                                                                                                                                                                                                |
| `[inferred]`  | `translate --from db` が **Soft FK**（`REFERENCES` / `FOREIGN KEY` 宣言の無い `<stem>_id` / `<stem>_code` 列）から導いた entity 関連、または `table` → `table` エッジ（#2722）。明示 FK 由来の関連は無タグ（確認済み）                                                                                    | 暖色寄りのグレー（dark `#A8A29E` / light `#78716C`）。エッジの既定色と同じ明るさで色味だけを変え、無タグ（確認済み）のエッジと見分けられるが、より重要には見えない（#3115）。**色のみ** — 線種は `[sync]` / `[async]` が所有する |
| `[delivers]`  | service の `delivers <ClientId>` プロパティから導いた service → client のエッジ（[syntax.ja.md](./syntax.ja.md)）                                                                                                                                                                                         | 紫（dark `#A78BFA` / light `#7C3AED`）の破線                                                                                                                                                                                     |
| `[projected]` | `database` キャンバスが、両端がそのストアへ対応する `entity` 関連から導いた `table` → `table` エッジ（[syntax.ja.md](./syntax.ja.md#ストアスコープの-er-ビューdatabase-キャンバスへの-entity-関連の投影) 参照）                                                                                           | スカイブルー（dark `#38BDF8` / light `#0369A1`）。**色のみ** — 線種は `[sync]` / `[async]` が所有する                                                                                                                            |

> `[implicit]` は色（アンバー）で「派生」を表し、線種は同期/非同期の区別に使う。
> 同一サービスペア間に sync と async の両方のドメインエッジがある場合は、kind ごとに別の暗黙エッジとして派生される。
>
> system の図と deploy の図（すべての図をまとめた書き出しの中でも同じ）では、線のスタイルを、種類と両端の id で引く。2 つの system の両方や、system の中とどの `system` にも入らない node の両方など、モデルの 2 か所に `Cart` から `Payment` への同じ種類（`->` か `-->`）のエッジがあると、2 本の線は 1 つのスタイルを共有する。そのため、`[cyclic]` の赤がもう一方の組の線に出たり、循環している線に出なかったりすることがある。両方の組が deploy されて 1 つの deploy の図に並ぶと、その図は `system` の中のコンテナを system の名前で区別するので、その間の線はスタイルが見つからず、赤の無い既定のスタイルで描かれる。`cyclic-dependency` の警告は、どの場合も正しい循環を示す。差分のビューは `[cyclic]` を付けないので、この赤のずれは起きない。
>
> `[write]` / `[read]` は usecase→resource の合成エッジに対してのみ自動付与される。**明示的なエッジに手で書かないこと** — 構文上はパーサが受け付けるが、意味（対象 resource の `operations` を write-dominates 分類した結果）は合成エッジに対してしか成立しない。線幅の階層は意図的に `read (1.5) < write (2) < cyclic (2.5)` の順で、循環依存が最も目立つ軸として残るようにしている。
>
> `[inferred]` はこの表の他のタグと性質が異なる。`[implicit]` / `[read]` / `[write]` / `[projected]` は描画時に、`[cyclic]` はモデルを読み込んだ時点で同期エッジの循環から付与され、どれも **`.krs` には現れない**が、`[inferred]` は `translate --from db` が**出力ソースに書き込み**、そのまま残る。関連が実在すると確認できたら `[inferred]` を 1 つ消せば確認済みのエッジになる。
>
> `[projected]` は `[implicit]` と同じ register（描画時付与）で、その鏡像である。`[implicit]` が domain エッジを service 水準へ畳み**上げる**のに対し、`[projected]` は entity 関連を対応先の `table` leaf へ畳み**下げる**。同じキャンバス上の無タグのエッジは `.krs` に記録されたもの（手書き、または宣言 FK からの出力）なので、無タグ = **確認済み**、`[projected]` = **entity 層の断定**と読む。軸は「誰が確認したか」であって「どのツールが書いたか」ではない。

> Related TPLs: [TPL-1944](../test-perspectives/TPL-1944-inferred-tag-only-soft-fk.md) — `translate --from db` が `[inferred]` を付けるのは寄与する FK がすべて Soft FK のときだけで、明示 FK が 1 本あれば無タグ（確認済み）のまま。タグは描画上の効果を持たなければならない。[TPL-510](../test-perspectives/TPL-510-derivation-tag-semantics.md) — 派生の自動タグは、自身が所有しない `kind`（`[sync]` / `[async]`）次元と直交していなければならない。[TPL-2585](../test-perspectives/TPL-2585-partial-mapping-view-states-its-denominator.md) — `[projected]` が示す投影は任意の `table` 対応を通るので、そのビューは写らなかった分を数え、完全な ER 図であると主張しない。

### カスタマイズ例

```krs.style
edge[implicit] {
  color: purple;
  border-style: dotted;
}
```

---

## チーム連絡先コンベンション（`owns` + `link`）

誰がサービスを所有し、どう連絡するか（「このサービスのオーナーチームは？」「影響するチームに連絡したい」）を記録するには、
`organization` ブロックでチームを宣言し、`owns` でサービス / ドメインを所有させ、`team` ブロックに連絡先 `link` を添える。

> 旧仕様の `service` / `domain` に直接書く `team "..."` プロパティは **削除された**（[ADR-14](../adr/14-organization-diagram.md) の廃止計画に基づく）。オーナーチームは `organization` / `owns` から導出する。

```krs
organization Corp {
  team fintech {
    label "Fintechチーム"
    owns Payment
    link "https://slack.com/archives/C..." "Fintechチーム Slack"
    link "https://notion.so/..."          "チームページ"
  }
}

system Shop {
  service Payment { label "決済" }
}
```

### オーナーシップ（`owns`）

`team` が `owns` で所有する service / domain を列挙する。組織ビューは各 team の `owns` の参照を書かれたとおりに描く（多いときは先頭の数件と `+N more` の件数を出す）。ノードの詳細に表示するオーナーチームは、そのノードの主オーナー 1 つで、パース時に構築される ownerIndex が持つ（下の引き継ぎの規則を参照）。

### チームアノテーションと移行中の主オーナー

`team` ブロックは、service / domain と同じく `{` の前にアノテーションを書ける。

```krs
organization Corp {
  team legacy @deprecated {
    owns Payment
  }
  team payments @migration_target(from: legacy) {
    owns Payment
  }
}
```

`@migration_target` / `@deprecated` は組織ビューでチームのバッジとして描画される（システム図のノードバッジと同じ仕組み）。

逆コンウェイの引き継ぎ中は、1 つのノードを複数の team が `owns` することが正当に起こりうる。`ownerIndex` は 1:1 なので、**主オーナー**を 1 つだけ移行優先度で選ぶ — `@migration_target`（移行先）が勝ち、無印が次、`@deprecated`（移行元）が負ける。同優先度の場合は最初の宣言を保持する。これは domain の移行共存ルール（上記 _Migration annotations_ で `@migration_target` ドメインがナビゲーション先になる）と対称である。共同所有そのものは許容される事実で、`duplicate-owner-assignment` の **info** 診断で surface される — error にはならない。

> Related TPLs: [TPL-1583](../test-perspectives/TPL-1583-migration-priority-index-winner.md)（`@migration_target` 優先 / first-wins の規則は全 1:1 index で一貫させる）、[TPL-1386](../test-perspectives/TPL-1386-diagnostic-register-fact-vs-style.md)（共同所有は事実、info register に置く）。

### `link` プロパティ（チーム連絡先）

`team` ブロックに `link "<url>" "<label>"` を添える。
慣習として、ラベルに連絡先の種類を書く。人もエージェントも、モデルを読むときにラベルでリンクを読み分けられる：

| ラベルの例     | 用途                                    |
| -------------- | --------------------------------------- |
| `Slack`        | Slack チャンネル                        |
| `Teams`        | Microsoft Teams チャンネル              |
| `チームページ` | Notion や Confluence などのチームページ |
| `Runbook`      | オンコール・運用手順書                  |
