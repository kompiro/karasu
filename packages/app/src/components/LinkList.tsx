import { isSafeLinkUrl, type LinkEntry } from "@karasu-tools/core";
import { Button } from "@/components/ui/button";
import { openDocument } from "../state/open-document.js";
import { useDisplayRoot } from "../state/preview-context.js";
import { closedDocumentText, readableDocumentsOf } from "../utils/linked-documents.js";

interface LinkListProps {
  links: readonly Pick<LinkEntry, "url" | "label" | "document">[];
  className: string;
}

/**
 * The links of a node, an edge or a facet. A document of the project opens beside the
 * diagram when the host said it can open it, and is a name and a path otherwise.
 *
 * The parser keeps disallowed-scheme links in the AST (so Format doesn't delete the
 * author's source) but warns; the href-render surface is where they must be excluded.
 * React does not block javascript: hrefs, so this scheme filter is the actual XSS
 * gate, not just defense in depth (#1525).
 */
export function LinkList({ links, className }: LinkListProps) {
  const displayRoot = useDisplayRoot();
  // One block can write a link twice.
  const rows = new Map(
    links.map((link) => [`${link.document?.path ?? link.url}\n${link.label ?? ""}`, link]),
  );
  return (
    <ul className={className}>
      {[...rows].map(([key, link]) => {
        const { url, label, document } = link;
        const [readable] = readableDocumentsOf([link], displayRoot);
        if (readable) {
          return (
            <li key={key}>
              <Button
                className="max-w-full whitespace-normal text-left"
                onClick={() => openDocument(readable.path)}
              >
                📖 {readable.title}
              </Button>
            </li>
          );
        }
        if (document) {
          return (
            <li key={key} className="linked-document--closed">
              {closedDocumentText(link)}
            </li>
          );
        }
        return isSafeLinkUrl(url) ? (
          <li key={key}>
            <a href={url} target="_blank" rel="noopener noreferrer">
              {label || url} ↗
            </a>
          </li>
        ) : null;
      })}
    </ul>
  );
}
