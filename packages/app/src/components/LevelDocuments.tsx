import { resolveContainerChain, UNASSIGNED_SYSTEM_ID } from "@karasu-tools/core";
import { Button } from "@/components/ui/button";
import { openDocument } from "../state/open-document.js";
import { usePreview } from "../state/preview-context.js";
import { closedDocumentText, readableDocumentsOf } from "../utils/linked-documents.js";

/**
 * The documents of the level on screen, on the drill-path row. Inside a node its own
 * card is not drawn, and a system never has one, so no card offers them there. A system
 * has no detail panel either, so what cannot be opened is named here too.
 */
export function LevelDocuments() {
  const { systemView, displayRoot } = usePreview();
  const { systems, viewPath } = systemView;
  const level =
    viewPath.length === 0
      ? systems.filter(({ id }) => id !== UNASSIGNED_SYSTEM_ID)
      : (resolveContainerChain(systems, viewPath)?.ancestorChain.slice(-1) ?? []);
  const documents = new Map(
    level
      .flatMap((node) => readableDocumentsOf(node.properties.links, displayRoot))
      .map((document) => [document.path, document]),
  );
  const closed = new Set(
    level
      .filter(({ kind }) => kind === "system")
      .flatMap(({ properties }) => properties.links ?? [])
      .filter(({ document }) => document && document.status !== "found")
      .map(closedDocumentText),
  );
  if (documents.size === 0 && closed.size === 0) return null;
  return (
    <div className="level-documents">
      {[...documents.values()].map(({ path, title }) => (
        <Button key={path} onClick={() => openDocument(path)}>
          📖 {title}
        </Button>
      ))}
      {[...closed].map((text) => (
        <span key={text} className="linked-document--closed">
          {text}
        </span>
      ))}
    </div>
  );
}
