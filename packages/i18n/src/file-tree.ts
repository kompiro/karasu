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
};

export const fileTreeEn: FileTreeTranslations = {
  "fileTree.inlineInput.ariaLabel": "Name",
  "fileTree.inlineInput.nameTaken": ({ name }) => `"${name}" already exists. Choose another name.`,
  "fileTree.inlineInput.moveIntoItself": ({ name }) =>
    `"${name}" cannot be moved into itself. Choose another name.`,
};

export const fileTreeJa: Partial<FileTreeTranslations> = {
  "fileTree.inlineInput.ariaLabel": "名前",
  "fileTree.inlineInput.nameTaken": ({ name }) =>
    `"${name}" はすでにあります。別の名前にしてください。`,
  "fileTree.inlineInput.moveIntoItself": ({ name }) =>
    `"${name}" をその中に移すことはできません。別の名前にしてください。`,
};
