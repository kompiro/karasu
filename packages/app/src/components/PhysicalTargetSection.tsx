import type { NodeMetadata } from "@karasu-tools/core";
import { useTranslation } from "../i18n/index.js";
import { isShownLink } from "../utils/linked-documents.js";
import { LinkList } from "./LinkList.js";

/** What a node names in the physical layer: an entity its table, a resource a client's storage. */
export function PhysicalTargetSection({ metadata }: { metadata: NodeMetadata }) {
  const { t } = useTranslation();
  return (
    <>
      {metadata.mappedTable && <MappedTable table={metadata.mappedTable} />}
      {metadata.clientStorage && (
        <div className="node-detail-section">
          <div className="node-detail-section-title">{t("nodeDetail.clientStorage.title")}</div>
          <div className="node-detail-client-storage">
            {t("nodeDetail.clientStorage.value", metadata.clientStorage)}
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The table of an entity: its name and what it links to. Its description and its columns
 * stay with the table (#4532).
 */
function MappedTable({ table }: { table: NonNullable<NodeMetadata["mappedTable"]> }) {
  const { t } = useTranslation();
  const { ref, label, kind, status } = table;
  const links = table.links.filter(isShownLink);
  return (
    <div className="node-detail-section node-detail-mapped-table">
      <div className="node-detail-section-title">{t("nodeDetail.mappedTable.title", { kind })}</div>
      <div className="node-detail-prop">
        <code>{ref}</code>
        {label && ` ${label}`}
        {status === "missing" && ` (${t("nodeDetail.mappedTable.missing")})`}
      </div>
      {links.length > 0 && <LinkList className="node-detail-links" links={links} />}
    </div>
  );
}
