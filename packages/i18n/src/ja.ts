import type { Translations } from "./types.js";
import { partsJa } from "./catalog-parts.js";

/**
 * Japanese translation map.
 *
 * Typed as `Partial<Translations>` — missing keys fall through to the
 * English value at render time. Keeping it partial lets translators
 * land keys incrementally instead of needing every key translated
 * before anything can ship.
 */
export const ja: Partial<Translations> = {
  "languageSelector.label": "言語",
  "languageSelector.english": "英語",
  "languageSelector.japanese": "日本語",

  // Theme selector
  "theme.label": "テーマ",
  "theme.system": "システム",
  "theme.light": "ライト",
  "theme.dark": "ダーク",

  // Gallery viewer (#2997): the theme and language switches on its preview toolbar.
  "viewer.theme.toLight.ariaLabel": "ライトテーマに切り替える",
  "viewer.theme.toDark.ariaLabel": "ダークテーマに切り替える",
  "viewer.locale.toEnglish.ariaLabel": "英語に切り替える",
  "viewer.locale.toJapanese.ariaLabel": "日本語に切り替える",

  // Settings pane — 表示。アイコンモードを主導線から外すため、
  // パンくず行からここへ移した（#2376）。
  "settings.display.title": "🖼 表示",
  "settings.displayMode.label": "ノードの表示",
  "settings.displayMode.shape": "シェイプカード（既定）",
  "settings.displayMode.icon": "アイコンカード",
  "settings.displayMode.hint":
    "シェイプカードは内容に合わせて大きさが変わります。アイコンカードはすべてのノードを固定サイズで描き、種別のアイコンを添えるため、文字量にかかわらずレイアウトが一定に保たれます。",

  // ProjectMode bootstrap error screen (#1530)
  "projectInit.error.title": "プロジェクトの読み込みに失敗しました。",
  "projectInit.error.hint":
    "ブラウザのストレージ (OPFS) が使用できない場合に発生することがあります（プライベートブラウジング、ストレージ容量超過など）。ブラウザの設定を確認して再読み込みしてください。",

  // Project selector
  "projectSelector.dropdown.ariaLabel": "プロジェクト",
  "projectSelector.namePlaceholder": "プロジェクト名",
  "projectSelector.new.title": "新規プロジェクト",
  "projectSelector.new.button": "+ 新規",
  "projectSelector.rename.title": "プロジェクトをリネーム",
  "projectSelector.rename.button": "✎ リネーム",
  "projectSelector.delete.title": "プロジェクトを削除",
  "projectSelector.delete.button": "✕ 削除",
  "projectSelector.delete.confirm": ({ name }) => `"${name}" を削除しますか?`,
  "projectSelector.export.title": "ZIPとしてエクスポート",
  "projectSelector.export.button": "↓ エクスポート",
  "projectSelector.import.title": "ZIPからインポート",
  "projectSelector.import.button": "↑ インポート",
  "projectSelector.translate.title": "インフラ設定を .krs に変換",
  "projectSelector.translate.button": "⇄ 変換",
  "projectSelector.ok": "OK",
  "projectSelector.cancel": "キャンセル",
  "project.error.create": ({ detail }) => `⚠ プロジェクトの作成に失敗しました: ${detail}`,
  "project.error.rename": ({ detail }) => `⚠ プロジェクト名の変更に失敗しました: ${detail}`,
  "project.error.delete": ({ detail }) => `⚠ プロジェクトの削除に失敗しました: ${detail}`,
  "project.error.export": ({ detail }) => `⚠ プロジェクトのエクスポートに失敗しました: ${detail}`,
  "project.error.import": ({ detail }) => `⚠ インポートに失敗しました: ${detail}`,
  "project.error.openExample": ({ detail }) => `⚠ example を開けませんでした: ${detail}`,
  ...partsJa,
  "project.error.list": ({ detail }) => `⚠ プロジェクトの一覧の読み取りに失敗しました: ${detail}`,
  "project.error.save": ({ file, detail }) => `⚠ ${file} の保存に失敗しました: ${detail}`,
  "project.error.snapshot": ({ detail }) => `⚠ スナップショットの取得に失敗しました: ${detail}`,
  "project.error.dismiss": "✕ 閉じる",
  "serve.error.fileNotFound": ({ file }) => `ファイルが見つかりません: ${file}`,
  "serve.error.loadFailed": "karasu serve からファイルを読み込めませんでした",

  // Translate dialog
  "translateDialog.title": "⇄ インフラ設定を .krs に変換",
  "translateDialog.description":
    "Docker Compose・Kubernetes・OpenAPI・DB スキーマのファイルを .krs の足場に変換します。",
  "translateDialog.format.label": "入力フォーマット",
  "translateDialog.format.compose": "Docker Compose",
  "translateDialog.format.k8s": "Kubernetes マニフェスト",
  "translateDialog.format.openapi": "OpenAPI spec",
  "translateDialog.format.db": "DB スキーマ (SQL)",
  "translateDialog.format.wrangler": "Cloudflare wrangler.toml",
  "translateDialog.loadHint": "下に貼り付けるか、ファイルを読み込んでください:",
  "translateDialog.loadFile": "📂 ファイルを読み込む…",
  "translateDialog.loadFile.aria": "ファイルを読み込む",
  "translateDialog.sourceContent": "変換元の内容",
  "translateDialog.advanced": "詳細オプション",
  "translateDialog.sourceName.label": "ソース名 (deploy / service / database 名の導出に使用)",
  "translateDialog.sourceName.aria": "ソース名",
  "translateDialog.service.label": "サービス名 (info.title を上書き)",
  "translateDialog.service.aria": "サービス名",
  "translateDialog.database": "データベース名",
  "translateDialog.granularity.label": "粒度",
  "translateDialog.granularity.resourceDefault": "resource (デフォルト)",
  "translateDialog.granularity.operation": "operation",
  "translateDialog.granularity.aggregateDefault": "aggregate (デフォルト)",
  "translateDialog.granularity.table": "table",
  "translateDialog.emitBindings": "usecase → resource バインディングを出力",
  "translateDialog.emitCrudDecoration": "操作を <verb>:<crud> で装飾",
  "translateDialog.system.label": "system ブロックでラップ (任意)",
  "translateDialog.system.aria": "システム名",
  "translateDialog.mapFile.label": "karasu.map.yaml の内容 (任意 — realizes を解決)",
  "translateDialog.mapFile.aria": "karasu.map.yaml の内容",
  "translateDialog.result": "生成された .krs",
  "translateDialog.close": "閉じる",
  "translateDialog.download": "↓ .krs をダウンロード",
  "translateDialog.copy": "⧉ .krs をコピー",
  "translateDialog.translate": "⇄ 変換",
  "translateDialog.copyFailed":
    "クリップボードにコピーできませんでした。テキストを選択して手動でコピーしてください。",
  "translateDialog.loadFailed": "選択したファイルを読み込めませんでした。",

  // NodeDetailPanel
  "nodeDetail.close": "閉じる",
  "edgeDetail.close": "閉じる",
  "edgeDetail.domainEdges.count": ({ count }) => `ドメインエッジ ${count} 本`,
  "edgeDetail.foldedRelations.count": ({ count }) => `関連 ${count} 本`,
  "edgeDetail.label.title": "🏷 ラベル",
  "edgeDetail.links.title": "🔗 リンク",
  // Focus canvas (#3031)
  "focusCanvas.relations": ({ count }) => `⇄ 関係 ${count}`,
  "focusCanvas.counts": ({ incoming, outgoing }) => `入 ${incoming} · 出 ${outgoing}`,
  "focusCanvas.back": "← 戻る",
  "focusCanvas.close": "✕ 閉じる",
  "focusCanvas.smaller": "− 縮小",
  "focusCanvas.larger": "＋ 拡大",
  "preview.controls": "図。矢印キーでボタンの間を動けます。",
  "focusCanvas.controls": "ノードと線。矢印キーでその間を動けます。",
  "focusCanvas.region": "フォーカスキャンバス",
  "focusCanvas.drillDown": "↓ 下の階層へ",
  "focusCanvas.details": ({ name }) => `${name} の詳細`,
  "nodeDetail.links.title": "🔗 リンク",
  "nodeDetail.openDeployView": "🚀 Deploy 図で確認 →",
  "nodeDetail.jumpToEditor": "↗ エディタへジャンプ",
  "vscodePreview.iconMode.label": "◇ アイコン表示",
  "vscodePreview.iconMode.ariaLabel": "アイコンカードの表示を切り替える",
  "vscodePreview.jumpHint": "ⓘ で詳細 · Cmd/Ctrl+クリックでジャンプ",
  "nodeDetail.annotationDiff.title": "⇄ アノテーション差分",
  "nodeDetail.resources.title": "📦 ストレージリソース",
  "nodeDetail.capabilities.title": "🔐 ケイパビリティ",
  "nodeDetail.migration.title": "🕒 移行 intent",
  "nodeDetail.migration.until": "until",
  "nodeDetail.migration.from": "from",

  // Empty-state placeholders (rendered inside SVG by core renderers)
  "emptyState.deploy.title": "deploy ブロックが定義されていません",
  "emptyState.deploy.hint": ".krs ファイルに deploy ブロックを追加してください",
  "emptyState.deploy.jobBand": "定期実行ジョブ",
  "emptyState.deploy.unclassified": "未分類",
  "emptyState.org.noTeams": "team が定義されていません",
  "emptyState.system.noNodes": "表示するノードがありません",
  "emptyState.org.placeholder": "org 図がありません",
  "emptyState.system.noDiagram": "図がありません",
  "emptyState.teamDependency.none": "チーム依存は導出されませんでした",
  "emptyState.teamDependency.unowned": "所有チームに解決しなかった端点が {count} 件あります",
  "emptyState.teamDependency.overlap": "囲みを跨いで所有されているノードが {count} 件あります",
  "canvasControl.expand": "{name} を展開",
  "canvasControl.collapse": "{name} を畳む",
  "canvasControl.edgeList": "{from} から {to} への関連: {label}",
  "canvasControl.foldedInside": "内側の関連: {count} 本",
  "canvasControl.infra": "インフラ",
  "canvasControl.external": "外部システム",

  // Built-in annotation badge labels (must match reference-data ja labels)
  "badge.deprecated": "非推奨",
  "badge.new": "NEW",
  "badge.experimental": "実験的",
  "badge.draft": "下書き",
  "badge.planned": "予定",
  "badge.migrationTarget": "移行先",

  // ReferencePanel
  "referencePanel.unsupportedMessage": "Tags & Annotations はこのダイアグラムでは未対応です。",
  "referencePanel.builtin.description":
    "組み込みのデフォルトテーマ — すべてのダイアグラム種別に適用される（カスケード優先度は最低）",
  "referencePanel.samples.description": "system + deploy + organization をまとめたサンプル",
  "referencePanel.copy.label": "コピー",
  "referencePanel.copy.copied": "コピーしました！",
  "referencePanel.experimental.badge": "実験的",
  "referencePanel.experimental.hint":
    "この記法は後方互換をまだ約束していない。実利用の証拠が promotion gate を通るまで experimental のまま。",
  "referencePanel.grouping.construct": "構文",
  "referencePanel.grouping.description": "説明",
  "referencePanel.grouping.membership": "所属の書き方",
  "referencePanel.grouping.properties": "プロパティ",
  "referencePanel.icons.heading": "組み込みアイコン",
  "referencePanel.icons.drawing": "アイコン",
  "referencePanel.icons.name": "アイコン名",
  "referencePanel.icons.example": "書き方",
  "referencePanel.signpost.description":
    "ここにあるのは「何が書けるか」。「いつ使うか」はガイド、「どう描かれるか」は Examples ギャラリーにある。",
  "referencePanel.signpost.guide.label": "ガイド ↗",
  "referencePanel.signpost.guide.ariaLabel": "ガイドを新しいタブで開く",
  "referencePanel.signpost.cookbook.label": "記法クックブック ↗",
  "referencePanel.signpost.cookbook.ariaLabel": "記法クックブックを新しいタブで開く",
  "referencePanel.signpost.examples.label": "Examples ギャラリー ↗",
  "referencePanel.signpost.examples.ariaLabel": "Examples ギャラリーを新しいタブで開く",

  // ファセット所属一覧パネル（#2177）
  "facetOverview.title": "ファセット所属一覧",
  "facetOverview.close": "ファセット所属一覧を閉じる",
  "facetOverview.open": "所属一覧",
  "facetOverview.derivedNote":
    "コンパイルのたびにモデルから導出している。所属は要素側に書かれており、この一覧は著述されないので古くなりようがない。",
  "facetOverview.memberCount": ({ count }) => `${count} 要素`,
  "facetOverview.noMembers": "このファセットを宣言している要素はない。",
  "facetOverview.undeclared": "参照されているが宣言されていない。",
  "facetOverview.highlightHint": "このファセットを図で強調する",
};
