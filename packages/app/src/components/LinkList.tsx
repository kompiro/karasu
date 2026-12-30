import { isSafeLinkUrl, type LinkEntry } from "@karasu-tools/core";
import { Button } from "@/components/ui/button";
import { openDocument } from "../state/open-document.js";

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
  return (
    <ul className={className}>
      {links.map(({ url, label, document }) => {
        if (document?.status === "found") {
          return (
            <li key={url}>
              <Button
                className="max-w-full whitespace-normal text-left"
                onClick={() => openDocument(document.path)}
              >
                📖 {label || url}
              </Button>
            </li>
          );
        }
        if (document) {
          return (
            <li key={url} className="linked-document--closed">
              📖 {label ? `${label} (${url})` : url}
            </li>
          );
        }
        return isSafeLinkUrl(url) ? (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer">
              {label || url} ↗
            </a>
          </li>
        ) : null;
      })}
    </ul>
  );
}
