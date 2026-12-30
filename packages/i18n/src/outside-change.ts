/**
 * Phrases of the web app's question about a file that changed outside the tab
 * while an edit of it was not saved (#4075). Joined with the catalogs in
 * `catalog-parts.ts`.
 */

export type OutsideChangeTranslations = {
  "outsideChange.title": (params: { file: string }) => string;
  "outsideChange.description": string;
  "outsideChange.mine": string;
  "outsideChange.outside": string;
  "outsideChange.keepMine": string;
  "outsideChange.keepOutside": string;
  /** The outside version changed once more before the answer: it is asked again. */
  "outsideChange.changedAgain": string;
  /** The answer could not be carried out: the store failed. */
  "outsideChange.failed": (params: { file: string }) => string;
  "outsideChange.copyMine": string;
  "outsideChange.copied": string;
};

export const outsideChangeEn: OutsideChangeTranslations = {
  "outsideChange.title": ({ file }) => `"${file}" was changed outside this tab`,
  "outsideChange.description":
    "Your last edit here is not saved yet. Which version do you want to keep?",
  "outsideChange.mine": "− Here (not saved)",
  "outsideChange.outside": "+ Changed outside",
  "outsideChange.keepMine": "✎ Overwrite with mine",
  "outsideChange.keepOutside": "↻ Load the other",
  "outsideChange.changedAgain":
    "The other version changed again. Check the difference before you choose.",
  "outsideChange.failed": ({ file }) =>
    `"${file}" could not be read or saved. Try again, or copy your version first.`,
  "outsideChange.copyMine": "⧉ Copy mine",
  "outsideChange.copied": "✓ Copied",
};

export const outsideChangeJa: Partial<OutsideChangeTranslations> = {
  "outsideChange.title": ({ file }) => `「${file}」がこのタブの外で変更されました`,
  "outsideChange.description": "ここでの最後の編集は、まだ保存されていません。どちらを残しますか？",
  "outsideChange.mine": "− ここの内容（未保存）",
  "outsideChange.outside": "+ 外での変更",
  "outsideChange.keepMine": "✎ ここの内容で上書きする",
  "outsideChange.keepOutside": "↻ 外での変更を読み込む",
  "outsideChange.changedAgain":
    "外での変更が、さらに変わりました。差分を見直してから選んでください。",
  "outsideChange.failed": ({ file }) =>
    `「${file}」を読み書きできませんでした。もう一度試すか、先にここの内容をコピーしてください。`,
  "outsideChange.copyMine": "⧉ ここの内容をコピー",
  "outsideChange.copied": "✓ コピーしました",
};
