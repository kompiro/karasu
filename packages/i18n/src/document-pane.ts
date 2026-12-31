/**
 * Phrases of the web app's pane that shows a document of the project beside the
 * diagram (#4479). Joined with the other parts in `catalog-parts.ts`.
 */

export type DocumentPaneTranslations = {
  "documentPane.label": string;
  "documentPane.back": string;
  "documentPane.close": string;
  "documentPane.resize": string;
  "documentPane.notFound": (params: { path: string }) => string;
};

export const documentPaneEn: DocumentPaneTranslations = {
  "documentPane.label": "Document",
  "documentPane.back": "← Back",
  "documentPane.close": "Close the document",
  "documentPane.resize": "Resize the document",
  "documentPane.notFound": ({ path }) => `"${path}" was not found in this project.`,
};

export const documentPaneJa: Partial<DocumentPaneTranslations> = {
  "documentPane.label": "文書",
  "documentPane.back": "← 戻る",
  "documentPane.close": "文書を閉じる",
  "documentPane.resize": "文書の幅を変える",
  "documentPane.notFound": ({ path }) => `"${path}" はこのプロジェクトに見つかりません。`,
};
