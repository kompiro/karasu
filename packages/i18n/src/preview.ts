/**
 * Phrases of the preview column: its toolbar, the drill-path row and the Share
 * dialog. Kept apart from `types.ts` / `en.ts` / `ja.ts` for the same
 * line-budget reason as `first-run.ts`, and joined with it in
 * `catalog-parts.ts`.
 */

export type PreviewTranslations = {
  // Preview toolbar — export controls
  "preview.export.svg.label": string;
  "preview.export.svg.ariaLabel": string;
  "preview.export.options.ariaLabel": string;
  "preview.export.drillDown.label": string;
  "preview.export.allDiagrams.label": string;
  "preview.export.drawio.label": string;
  "preview.export.drawio.title": string;
  "preview.export.drawio.failed": (params: { detail: string }) => string;

  // Preview toolbar — view-state toggles and window-opening controls
  "preview.orgTree.label": string;
  "preview.orgTree.ariaLabel": string;
  "preview.teamDependencies.label": string;
  "preview.teamDependencies.ariaLabel": string;
  "preview.entities.label": string;
  "preview.entities.ariaLabel": string;
  "preview.allLayers.label": string;
  "preview.allLayers.ariaLabel": string;
  "preview.allLayers.frameTitle": string;
  "preview.openAllViews.label": string;
  "preview.openAllViews.ariaLabel": string;
  "preview.fit.label": string;
  "preview.fit.ariaLabel": string;
  "preview.focus.label": string;
  "preview.focus.ariaLabel": string;
  "preview.focus.exit.label": string;
  "preview.focus.exit.ariaLabel": string;
  "preview.exportError.dismiss.label": string;
  "preview.exportError.dismiss.ariaLabel": string;

  // Preview toolbar — Group by (system-view team grouping, #1858)
  "preview.facets.label": string;
  "preview.facets.active": (params: { count: number }) => string;
  "preview.groupBy.label": string;
  "preview.groupBy.none": string;
  "preview.groupBy.team": string;
  "preview.groupBy.boundary": string;
  "preview.groupBy.domain": string;
  "preview.groupBy.collapseAll": string;
  "preview.groupBy.expandAll": string;
  "preview.expansion.overloadHint": string;

  // Preview toolbar of the diagram an MCP host shows in the conversation (#4331)
  "preview.mcp.saveKrs.label": string;
  "preview.mcp.saveKrs.ariaLabel": string;
  "preview.mcp.fullScreen.label": string;
  "preview.mcp.fullScreen.ariaLabel": string;
  "preview.mcp.notDrawn": string;

  // Preview toolbar — Share (inline URL sharing, karasu-nest)
  "preview.share.label": string;
  "preview.share.ariaLabel": string;
  "preview.share.dialog.title": string;
  "preview.share.dialog.description": string;
  "preview.share.dialog.privateLabel": string;
  "preview.share.dialog.privateHint": string;
  "preview.share.dialog.privateUrlAriaLabel": string;
  "preview.share.dialog.unfurlLabel": string;
  "preview.share.dialog.unfurlHint": string;
  "preview.share.dialog.unfurlUrlAriaLabel": string;
  "preview.share.dialog.hostedHint": (params: { host: string }) => string;
  "preview.share.dialog.oversizeWarning": string;
  "preview.share.dialog.includeTargetLabel": string;
  "preview.share.dialog.includeTargetHint": string;
  "preview.share.dialog.generating": string;
  "preview.share.dialog.copy": string;
  "preview.share.dialog.copied": string;
  "preview.share.dialog.close": string;
  "preview.share.restoreFailed": string;

  // Preview toolbar — documentation links dropdown (in-app Reference + docs site)
  "preview.docs.label": string;
  "preview.docs.ariaLabel": string;
  "preview.docs.reference.label": string;
  "preview.docs.site.label": string;
  "preview.docs.site.ariaLabel": string;

  // The location prefix on a diagnostic / warning in the open document (#2715).
  // A finding in another file is shown as `<path>:N` and needs no label.
  "preview.location.line": (params: { line: number }) => string;
  // The link on a diagnostic's ID, to the catalog on the docs site (#3712).
  "preview.diagnosticId.ariaLabel": (params: { id: string }) => string;
  // The diagnostics panel's header, which opens and closes the list (#3179).
  "preview.diagnostics.title": string;
  "preview.diagnostics.ariaLabel": (params: {
    errors: number;
    warnings: number;
    infos: number;
  }) => string;

  // Accessible names of what a card of the diagram draws to be pressed (#4495).
  // Core fills in the {name}, {count} and {team}.
  "canvasControl.details": string;
  "canvasControl.deploy": string;
  "canvasControl.documents": string;
  "canvasControl.links": string;
  "canvasControl.team": string;
};

export const previewEn: PreviewTranslations = {
  // Preview toolbar — export controls
  "preview.export.svg.label": "↓ Export SVG",
  "preview.export.svg.ariaLabel": "Export SVG",
  "preview.export.options.ariaLabel": "Export options",
  "preview.export.drillDown.label": "Export Drill-down SVG",
  "preview.export.allDiagrams.label": "Export All Diagrams SVG",
  "preview.export.drawio.label": "Export draw.io (mxGraph XML)",
  "preview.export.drawio.title":
    "Export to draw.io (mxGraph XML) — a layout escape hatch you can polish in diagrams.net",
  "preview.export.drawio.failed": ({ detail }) => `⚠ draw.io export failed: ${detail}`,

  // View-state toggles and window-opening controls
  "preview.orgTree.label": "Tree View",
  "preview.orgTree.ariaLabel": "Toggle org tree view",
  "preview.teamDependencies.label": "Dependencies",
  "preview.teamDependencies.ariaLabel": "Toggle derived team dependencies",
  "preview.entities.label": "Entities",
  "preview.entities.ariaLabel": "Toggle entity view",
  "preview.allLayers.label": "Show All Layers",
  "preview.allLayers.ariaLabel": "Toggle all layers",
  "preview.allLayers.frameTitle": "Full diagram view",
  "preview.openAllViews.label": "Open All Views",
  "preview.openAllViews.ariaLabel": "Open all views in new window",
  "preview.fit.label": "⤢ Fit",
  "preview.fit.ariaLabel": "Fit the whole diagram in the pane",
  "preview.focus.label": "Focus",
  "preview.focus.ariaLabel": "Enter focus mode",
  "preview.focus.exit.label": "Exit Focus",
  "preview.focus.exit.ariaLabel": "Exit focus mode",
  "preview.exportError.dismiss.label": "Dismiss",
  "preview.exportError.dismiss.ariaLabel": "Dismiss export error",

  // Group by (system-view team grouping, #1858)
  "preview.facets.label": "Facets",
  "preview.facets.active": ({ count }) => `◎ Facets (${count})`,
  "preview.groupBy.label": "Group by",
  "preview.groupBy.none": "None",
  "preview.groupBy.team": "Team",
  "preview.groupBy.boundary": "Boundary",
  "preview.groupBy.domain": "Domain",
  "preview.groupBy.collapseAll": "Collapse all",
  "preview.groupBy.expandAll": "Expand all",
  "preview.expansion.overloadHint":
    "Many containers expanded — Collapse all to return to the overview",

  // Share (inline URL sharing, karasu-nest)
  "preview.mcp.saveKrs.label": "↓ Save .krs",
  "preview.mcp.saveKrs.ariaLabel": "Save .krs",
  "preview.mcp.fullScreen.label": "⛶ Full screen",
  "preview.mcp.fullScreen.ariaLabel": "Full screen",
  "preview.mcp.notDrawn": "The model could not be put together, so there is no diagram.",
  "preview.share.label": "🔗 Share",
  "preview.share.ariaLabel": "Share this diagram",
  "preview.share.dialog.title": "Share this diagram",
  "preview.share.dialog.description":
    "Anyone with a link can view this diagram — the content is encoded in the URL itself. Pick the link that fits how you want to share.",
  "preview.share.dialog.privateLabel": "Private link",
  "preview.share.dialog.privateHint":
    "Never sent to a server. But link previews (Slack, X, …) won't show the diagram.",
  "preview.share.dialog.privateUrlAriaLabel": "Private shareable URL",
  "preview.share.dialog.unfurlLabel": "Link with preview",
  "preview.share.dialog.unfurlHint":
    "Unfurls with the diagram in Slack, X, etc. The shared content is sent to the server (and may appear in logs).",
  "preview.share.dialog.unfurlUrlAriaLabel": "Shareable URL with preview",
  "preview.share.dialog.hostedHint": ({ host }) =>
    `These links open on ${host}, so whoever you send them to does not need karasu running.`,
  "preview.share.dialog.oversizeWarning":
    "This project is too large for a preview link. The private link still works.",
  "preview.share.dialog.includeTargetLabel": "Link to the current view",
  "preview.share.dialog.includeTargetHint":
    "The link opens drilled to where you are now (and highlights the focused element), instead of the whole model.",
  "preview.share.dialog.generating": "Generating link…",
  "preview.share.dialog.copy": "⧉ Copy",
  "preview.share.dialog.copied": "✓ Copied to clipboard",
  "preview.share.dialog.close": "Close",
  "preview.share.restoreFailed":
    "This shared link could not be restored. Opening a new project instead.",

  // Documentation links dropdown (in-app Reference + external docs site)
  "preview.docs.label": "📖 Docs",
  "preview.docs.ariaLabel": "Documentation links",
  "preview.docs.reference.label": "↗ Reference",
  "preview.docs.site.label": "↗ Documentation site",
  "preview.docs.site.ariaLabel": "Open the documentation site in a new tab",
  "preview.location.line": ({ line }) => `Line ${line}`,
  "preview.diagnosticId.ariaLabel": ({ id }) => `${id}: open the diagnostics catalog in a new tab`,
  "preview.diagnostics.title": "Diagnostics",
  "preview.diagnostics.ariaLabel": ({ errors, warnings, infos }) =>
    `Diagnostics: errors ${errors}, warnings ${warnings}, info ${infos}`,
  "canvasControl.details": "Details of {name}",
  "canvasControl.deploy": "Show {name} in the Deploy view",
  "canvasControl.documents": "Documents of {name}",
  "canvasControl.links": "Links of {name}: {count}",
  "canvasControl.team": "Show {team} in the Org view",
};

export const previewJa: PreviewTranslations = {
  // Preview toolbar — export controls
  "preview.export.svg.label": "↓ SVG をエクスポート",
  "preview.export.svg.ariaLabel": "SVG をエクスポート",
  "preview.export.options.ariaLabel": "エクスポートのオプション",
  "preview.export.drillDown.label": "ドリルダウン SVG をエクスポート",
  "preview.export.allDiagrams.label": "全図面 SVG をエクスポート",
  "preview.export.drawio.label": "draw.io (mxGraph XML) をエクスポート",
  "preview.export.drawio.title":
    "draw.io (mxGraph XML) にエクスポート — diagrams.net でレイアウトを仕上げるための逃げ道です",
  "preview.export.drawio.failed": ({ detail }) => `⚠ draw.io エクスポートに失敗しました: ${detail}`,

  // 表示状態のトグルと別ウィンドウを開く操作
  "preview.orgTree.label": "ツリー表示",
  "preview.orgTree.ariaLabel": "組織のツリー表示を切り替える",
  "preview.teamDependencies.label": "チーム依存",
  "preview.teamDependencies.ariaLabel": "導出したチーム依存の表示を切り替える",
  "preview.entities.label": "エンティティ",
  "preview.entities.ariaLabel": "エンティティ表示を切り替える",
  "preview.allLayers.label": "全レイヤー表示",
  "preview.allLayers.ariaLabel": "全レイヤー表示を切り替える",
  "preview.allLayers.frameTitle": "全レイヤーの図",
  "preview.openAllViews.label": "全ビューを開く",
  "preview.openAllViews.ariaLabel": "全ビューを別ウィンドウで開く",
  "preview.fit.label": "⤢ 全体を表示",
  "preview.fit.ariaLabel": "全体を表示（図をペインに収める）",
  "preview.focus.label": "フォーカス",
  "preview.focus.ariaLabel": "フォーカスモードに入る",
  "preview.focus.exit.label": "フォーカス解除",
  "preview.focus.exit.ariaLabel": "フォーカスモードを抜ける",
  "preview.exportError.dismiss.label": "閉じる",
  "preview.exportError.dismiss.ariaLabel": "エクスポートエラーを閉じる",

  // グループ化（system view のチーム別グルーピング、#1858）
  "preview.facets.label": "ファセット",
  "preview.facets.active": ({ count }) => `◎ ファセット (${count})`,
  "preview.groupBy.label": "グループ化",
  "preview.groupBy.none": "なし",
  "preview.groupBy.team": "チーム",
  "preview.groupBy.boundary": "境界",
  "preview.groupBy.domain": "ドメイン",
  "preview.groupBy.collapseAll": "すべて畳む",
  "preview.groupBy.expandAll": "すべて展開",
  "preview.expansion.overloadHint": "多くのコンテナを展開中 — Collapse all で俯瞰に戻れます",

  // 共有（inline URL 共有、karasu-nest）
  "preview.mcp.saveKrs.label": "↓ .krs を保存",
  "preview.mcp.saveKrs.ariaLabel": ".krs を保存",
  "preview.mcp.fullScreen.label": "⛶ 全画面",
  "preview.mcp.fullScreen.ariaLabel": "全画面",
  "preview.mcp.notDrawn": "モデルを組み立てられなかったため、図を表示できません。",
  "preview.share.label": "🔗 Share",
  "preview.share.ariaLabel": "この図を共有",
  "preview.share.dialog.title": "この図を共有",
  "preview.share.dialog.description":
    "リンクを知っている人は誰でもこの図を閲覧できます（内容は URL 自体に埋め込まれます）。共有方法に合わせてリンクを選んでください。",
  "preview.share.dialog.privateLabel": "プライベートリンク",
  "preview.share.dialog.privateHint":
    "サーバーには送信されません。ただし Slack や X などのリンクプレビューには図が表示されません。",
  "preview.share.dialog.privateUrlAriaLabel": "プライベート共有 URL",
  "preview.share.dialog.unfurlLabel": "プレビュー付きリンク",
  "preview.share.dialog.unfurlHint":
    "Slack や X などでこの図がプレビュー表示されます。共有内容はサーバーに送信されます（ログに残る場合があります）。",
  "preview.share.dialog.unfurlUrlAriaLabel": "プレビュー付き共有 URL",
  "preview.share.dialog.hostedHint": ({ host }) =>
    `リンクは ${host} で開きます。受け取った人は karasu を動かしていなくても開けます。`,
  "preview.share.dialog.oversizeWarning":
    "このプロジェクトは大きすぎてプレビュー付きリンクを作成できません。プライベートリンクは利用できます。",
  "preview.share.dialog.includeTargetLabel": "現在の表示位置にリンクする",
  "preview.share.dialog.includeTargetHint":
    "モデル全体ではなく、今いる位置までドリルした状態（フォーカス中の要素はハイライト）でリンクを開きます。",
  "preview.share.dialog.generating": "リンクを生成中…",
  "preview.share.dialog.copy": "⧉ コピー",
  "preview.share.dialog.copied": "✓ クリップボードにコピーしました",
  "preview.share.dialog.close": "閉じる",
  "preview.share.restoreFailed":
    "この共有リンクを復元できませんでした。代わりに新しいプロジェクトを開きます。",

  // ドキュメントリンクのドロップダウン（アプリ内 Reference + 外部ドキュメントサイト）
  "preview.docs.label": "📖 Docs",
  "preview.docs.ariaLabel": "ドキュメントリンク",
  "preview.docs.reference.label": "↗ Reference",
  "preview.docs.site.label": "↗ ドキュメントサイト",
  "preview.docs.site.ariaLabel": "ドキュメントサイトを新しいタブで開く",
  "preview.location.line": ({ line }) => `${line} 行目`,
  "preview.diagnosticId.ariaLabel": ({ id }) => `${id}: 診断のカタログを新しいタブで開く`,
  "preview.diagnostics.title": "診断",
  "preview.diagnostics.ariaLabel": ({ errors, warnings, infos }) =>
    `診断: エラー ${errors}、警告 ${warnings}、情報 ${infos}`,
  "canvasControl.details": "{name} の詳細",
  "canvasControl.deploy": "{name} を Deploy ビューで表示",
  "canvasControl.documents": "{name} の文書",
  "canvasControl.links": "{name} のリンク: {count}",
  "canvasControl.team": "{team} を Org ビューで表示",
};
