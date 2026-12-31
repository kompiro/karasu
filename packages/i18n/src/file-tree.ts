/**
 * Phrases of the web app's file tree: the inline name input for New File /
 * New Folder / Rename. Kept apart from `types.ts` / `en.ts` / `ja.ts` for the
 * same line-budget reason as `first-run.ts`, and joined with it in
 * `catalog-parts.ts`.
 */

export type FileTreeTranslations = {
  "fileTree.inlineInput.ariaLabel": string;
  /** The submitted name belongs to another file or folder (#4058). */
  "fileTree.inlineInput.nameTaken": (params: { name: string }) => string;
  /** The submitted name is a path inside the renamed item, whose name is `name` (#4081). */
  "fileTree.inlineInput.moveIntoItself": (params: { name: string }) => string;
  /** The store failed, and the banner says so: the name input is closed by then. */
  "fileTree.error.create": (params: { name: string; detail: string }) => string;
  "fileTree.error.rename": (params: { name: string; detail: string }) => string;
  /** The detail of a failed rename: another tab edited `file` during it (#4478). */
  "fileTree.error.changedUnderBothNames": (params: { file: string }) => string;
  "fileTree.error.delete": (params: { name: string; detail: string }) => string;
};

export const fileTreeEn: FileTreeTranslations = {
  "fileTree.inlineInput.ariaLabel": "Name",
  "fileTree.inlineInput.nameTaken": ({ name }) => `"${name}" already exists. Choose another name.`,
  "fileTree.inlineInput.moveIntoItself": ({ name }) =>
    `"${name}" cannot be moved into itself. Choose another name.`,
  "fileTree.error.create": ({ name, detail }) => `⚠ Failed to create "${name}": ${detail}`,
  "fileTree.error.rename": ({ name, detail }) => `⚠ Failed to rename "${name}": ${detail}`,
  "fileTree.error.changedUnderBothNames": ({ file }) =>
    `"${file}" was changed under both names meanwhile. Nothing was overwritten or removed.`,
  "fileTree.error.delete": ({ name, detail }) => `⚠ Failed to delete "${name}": ${detail}`,
};

export const fileTreeJa: Partial<FileTreeTranslations> = {
  "fileTree.inlineInput.ariaLabel": "名前",
  "fileTree.inlineInput.nameTaken": ({ name }) =>
    `"${name}" はすでにあります。別の名前にしてください。`,
  "fileTree.inlineInput.moveIntoItself": ({ name }) =>
    `"${name}" をその中に移すことはできません。別の名前にしてください。`,
  "fileTree.error.create": ({ name, detail }) => `⚠ "${name}" の作成に失敗しました: ${detail}`,
  "fileTree.error.rename": ({ name, detail }) =>
    `⚠ "${name}" の名前の変更に失敗しました: ${detail}`,
  "fileTree.error.changedUnderBothNames": ({ file }) =>
    `"${file}" が、その間に両方の名前で変更されました。どちらも上書きせず、消していません。`,
  "fileTree.error.delete": ({ name, detail }) => `⚠ "${name}" の削除に失敗しました: ${detail}`,
};
