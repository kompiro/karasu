/**
 * The project that a one-file page carries inside itself (#4569): the sandbox
 * skill's `handover.mjs` writes it into the built page, and `main.tsx` reads it.
 * Both use this module, so the two cannot disagree about the format.
 */

/** The model's files by path, relative to the folder of `index.krs`. */
export interface EmbeddedProject {
  /** What the page calls itself. */
  name: string;
  files: Record<string, string>;
}

const ELEMENT_ID = "krs-project";

/** Where the built page takes the project. */
export const PROJECT_SLOT = "<!--KRS_PROJECT-->";

/**
 * Characters that must not be in the page as they are: controls other than tab
 * and newline, zero-width and bidirectional controls, separators that JavaScript
 * reads as a newline, and U+FFFD. Claude's file preview and its artifacts refuse
 * a page that has one of the first kinds ("not UTF-8 text", #4500).
 */
export const RAW_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- they are what it looks for
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufffd-\uffff]/g;

export function unicodeEscape(character: string): string {
  return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
}

/**
 * `page`, a build of `vite.standalone.config.ts`, with `project` in it. The text
 * comes from a repository nobody vouches for. It is JSON, in which `<`, `>` and
 * `&` are escaped, so no text can close the element or start another one.
 */
export function embedProject(page: string, project: EmbeddedProject): string {
  const parts = page.split(PROJECT_SLOT);
  if (parts.length !== 2) throw new Error("the page has no single place for the project");
  const json = JSON.stringify(project)
    .replace(/[<>&]/g, unicodeEscape)
    .replace(RAW_CHARACTERS, unicodeEscape);
  return parts.join(`<script type="application/json" id="${ELEMENT_ID}">${json}</script>`);
}

/** The project of the page; null when it has none, as the built page itself. */
export function readEmbeddedProject(doc: Document): EmbeddedProject | null {
  const text = doc.getElementById(ELEMENT_ID)?.textContent;
  return text ? (JSON.parse(text) as EmbeddedProject) : null;
}
