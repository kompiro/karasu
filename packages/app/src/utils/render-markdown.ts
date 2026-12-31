import DOMPurify from "dompurify";
import { Marked, TextRenderer, type Tokens } from "marked";

/** Leaves the entities the Markdown wrote. */
const escapeHtml = (text: string): string =>
  text.replace(/&(?!#?\w+;)|[<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const literal = (text: string): string => text.replaceAll("&", "&amp;");

/** Code, an escaped character and an autolink are the characters they are written with. */
class AlternativeText extends TextRenderer {
  codespan({ text }: Tokens.Codespan): string {
    return literal(text);
  }
  text(token: Tokens.Text | Tokens.Escape): string {
    return token.type === "escape" ? literal(token.text) : token.text;
  }
  link(token: Tokens.Link): string {
    return token.autolink ? literal(token.text) : super.link(token);
  }
}

const markdown = new Marked({
  async: false,
  renderer: {
    // An image reads as its alternative text: a description is text beside the diagram.
    image({ text, tokens }) {
      return escapeHtml(tokens ? this.parser.parseInline(tokens, new AlternativeText()) : text);
    },
    // A task list keeps its marks without a form control.
    checkbox: ({ checked }) => (checked ? "☑ " : "☐ "),
  },
});

/** What Markdown produces, and the inline HTML that has no Markdown of its own. */
const ALLOWED_TAGS = [
  ...["h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr", "blockquote", "pre", "code"],
  ...["ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td"],
  ...["a", "strong", "em", "del", "b", "i", "s", "sub", "sup", "kbd"],
];
const ALLOWED_ATTR = ["href", "title", "align", "start"];

const ALLOWLIST = { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false };

/**
 * HTML for Markdown written in a `.krs` file, which may come from someone else
 * (TPL-168). An allowlist, so an element or attribute that Markdown does not
 * produce never reaches the app.
 */
export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(markdown.parse(source) as string, ALLOWLIST);
}

/**
 * The same with `change` applied to the sanitized elements. What it adds is the
 * app's own: `attributes` are let through only here, after the author's were taken off.
 */
export function renderMarkdownWith(
  source: string,
  attributes: readonly string[],
  change: (body: HTMLElement) => void,
): string {
  const fragment = DOMPurify.sanitize(markdown.parse(source) as string, {
    ...ALLOWLIST,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!fragment) return "";
  const body = fragment.ownerDocument.createElement("div");
  body.append(fragment);
  change(body);
  return DOMPurify.sanitize(body, {
    ...ALLOWLIST,
    ALLOWED_ATTR: [...ALLOWED_ATTR, ...attributes],
  });
}
