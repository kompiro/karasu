import {
  isDocumentUrl,
  isSafeLinkUrl,
  nodePathMatchesSuffix,
  parseNodePathRefId,
  resolvePath,
  type KrsNode,
  type SystemOfPath,
} from "@karasu-tools/core";
import { modelPathRef } from "./node-card.js";
import { renderMarkdownWith } from "./render-markdown.js";

/** A node a document can name, by its path in the model. */
export interface ModelNode {
  path: readonly string[];
  /** The path as `nodePathRefId` text. */
  ref: string;
  kind: string;
}

/** Every node of the model, once: two blocks of one system write one node. */
export function modelNodesOf(systems: readonly (KrsNode & SystemOfPath)[]): ModelNode[] {
  const nodes = new Map<string, ModelNode>();
  const walk = (node: KrsNode, parent: readonly string[]): void => {
    const path = [...parent, node.id];
    const ref = modelPathRef(path, systems);
    if (!nodes.has(ref)) nodes.set(ref, { path: parseNodePathRefId(ref), ref, kind: node.kind });
    for (const child of node.children) walk(child, path);
  };
  for (const system of systems) walk(system, []);
  return [...nodes.values()];
}

/**
 * The one node that `text` names by the rule of `.krs` references: an id, or the
 * end of a path. `undefined` when there are several, rather than a guess, and for a
 * system, which has no card to show.
 */
export function nodeNamed(text: string, nodes: readonly ModelNode[]): ModelNode | undefined {
  const reference = parseNodePathRefId(text);
  const named = nodes.filter(({ path }) => nodePathMatchesSuffix(reference, path));
  return named.length === 1 && named[0].kind !== "system" ? named[0] : undefined;
}

/** A heading as a link writes it after `#`: GitHub's spelling, of the raw text too. */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replaceAll(" ", "-");
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The document and heading `href` leads to from the document at `from`, if it is one. */
function documentTarget(href: string, from: string): { path: string; heading: string } | null {
  const hash = href.indexOf("#");
  const file = decoded(hash === -1 ? href : href.slice(0, hash));
  const heading = hash === -1 ? "" : decoded(href.slice(hash + 1));
  if (file === "") return heading === "" ? null : { path: from, heading };
  return isDocumentUrl(file) ? { path: resolvePath(from, file), heading } : null;
}

/**
 * Makes `element` a link that the pane answers. It gets no `href`: a middle click
 * would open a page of the app's origin that does not exist.
 */
function asPaneLink(element: Element): void {
  element.setAttribute("role", "link");
  element.setAttribute("tabindex", "0");
}

/** The attributes the pane reads; an author's own never get this far. */
const PANE_ATTRIBUTES = [
  ...["role", "tabindex", "target", "rel", "class"],
  ...["data-heading", "data-document-path", "data-document-heading", "data-model-node"],
];

/**
 * HTML for the document at `path`, whose links work in the pane: to another document
 * and to a heading there, to the web, and from an id in a code span to its node.
 */
export function renderDocument(source: string, path: string, nodes: readonly ModelNode[]): string {
  return renderMarkdownWith(source, PANE_ATTRIBUTES, (body) => {
    const used = new Map<string, number>();
    for (const heading of body.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
      const slug = headingSlug(heading.textContent ?? "");
      const before = used.get(slug) ?? 0;
      used.set(slug, before + 1);
      heading.setAttribute("data-heading", before === 0 ? slug : `${slug}-${before}`);
    }
    for (const link of body.querySelectorAll("a")) {
      const href = link.getAttribute("href") ?? "";
      const target = documentTarget(href, path);
      if (target) {
        link.removeAttribute("href");
        link.setAttribute("data-document-path", target.path);
        link.setAttribute("data-document-heading", target.heading);
        asPaneLink(link);
      } else if (isSafeLinkUrl(href)) {
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
      } else {
        link.replaceWith(...link.childNodes);
      }
    }
    for (const code of body.querySelectorAll("code")) {
      if (code.closest("pre, a")) continue;
      const node = nodeNamed(code.textContent ?? "", nodes);
      if (!node) continue;
      const link = body.ownerDocument.createElement("a");
      link.setAttribute("class", "document-node");
      link.setAttribute("data-model-node", node.ref);
      asPaneLink(link);
      code.replaceWith(link);
      link.append(code);
    }
  });
}
