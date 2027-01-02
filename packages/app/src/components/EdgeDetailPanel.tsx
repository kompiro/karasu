import { useId, useMemo } from "react";
import { ghostKeyName } from "@karasu-tools/core";
import type { DomainEdgeDetail, FoldedRelation } from "@karasu-tools/core";
import { useTranslation } from "../i18n/index.js";
import type { EdgeDetails, SingleEdgeDetail } from "../utils/edge-detail.js";
import { isShownLink } from "../utils/linked-documents.js";
import { renderMarkdown } from "../utils/render-markdown.js";
import {
  DetailPanelFrame,
  RelationsSection,
  type DetailPanelPlace,
  type Relations,
} from "./DetailPanelFrame.js";
import { InjectedHtml } from "./InjectedHtml.js";
import { LinkList } from "./LinkList.js";

type EdgeDetailPanelProps = DetailPanelPlace &
  EdgeDetails & {
    /** The canvas of the edge's two cards. Absent, there is none to open. */
    relations?: Relations;
  };

/** The details of an edge: its label, description and links, then the edges it stands for. */
export function EdgeDetailPanel({
  edge,
  domainEdges,
  foldedRelations,
  onClose,
  relations,
  ...place
}: EdgeDetailPanelProps) {
  const { t } = useTranslation();
  const titleId = useId();
  // The stub edge's own SVG label is authored in core (`derived-edges.ts`), which must
  // not import the translation table, so it stays English until a label is injected the
  // way `emptyStateLabels` is (docs/spec/i18n.md § core). The panel is on the app side of
  // that line and is translated.
  const count = domainEdges
    ? t("edgeDetail.domainEdges.count", { count: domainEdges.length })
    : foldedRelations && t("edgeDetail.foldedRelations.count", { count: foldedRelations.length });
  const arrow = edge?.kind === "async" ? "⇢" : "→";

  return (
    <DetailPanelFrame titleId={titleId} {...place}>
      <div className="node-detail-header">
        <span className="node-detail-icon">{edge ? arrow : "↔"}</span>
        <span id={titleId} className="node-detail-label">
          {edge ? `${ghostKeyName(edge.from)} ${arrow} ${ghostKeyName(edge.to)}` : count}
        </span>
        <button className="node-detail-close" onClick={onClose} aria-label={t("edgeDetail.close")}>
          ×
        </button>
      </div>

      {edge && <AuthoredDetails edge={edge} />}

      {count && (
        <div className="node-detail-section">
          {edge && <div className="node-detail-section-title">{count}</div>}
          <ul className="edge-detail-list">
            {domainEdges?.map((e) => (
              <ListedEdge
                key={`${e.fromDomainId}->${e.toDomainId}#${e.label ?? ""}`}
                route={`${e.fromDomainLabel} → ${e.toDomainLabel}`}
                label={e.label}
                diffState={e.diffState}
              />
            ))}
            {foldedRelations?.map((e, index) => (
              <ListedEdge
                // Two relations of one pair can be written the same. The list never reorders.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                route={`${e.fromLabel} ${e.kind === "async" ? "⇢" : "→"} ${e.toLabel}`}
                label={e.label}
                diffState={e.diffState}
                marks={e.marks}
              />
            ))}
          </ul>
        </div>
      )}

      <RelationsSection relations={relations} />
    </DetailPanelFrame>
  );
}

/** What the author wrote on the edge. */
function AuthoredDetails({ edge }: { edge: SingleEdgeDetail }) {
  const { t } = useTranslation();
  const descriptionHtml = useMemo(() => {
    if (!edge.description) return "";
    return renderMarkdown(edge.description);
  }, [edge.description]);
  const links = edge.links.filter(isShownLink);
  return (
    <>
      {edge.label && (
        <div className="node-detail-section">
          <div className="node-detail-section-title">{t("edgeDetail.label.title")}</div>
          <div className="edge-detail-label-text">{edge.label}</div>
        </div>
      )}

      {descriptionHtml && (
        <InjectedHtml className="node-detail-description" html={descriptionHtml} />
      )}

      {links.length > 0 && (
        <div className="node-detail-section">
          <div className="node-detail-section-title">{t("edgeDetail.links.title")}</div>
          <LinkList className="node-detail-links" links={links} />
        </div>
      )}
    </>
  );
}

const MARKERS = { added: "+", removed: "-" } as const;

interface ListedEdgeProps {
  route: string;
  label?: string;
  diffState?: DomainEdgeDetail["diffState"] | FoldedRelation["diffState"];
  /** The tags that say a relation is not confirmed, as the model writes them. */
  marks?: FoldedRelation["marks"];
}

/** One of the edges that a line stands for. */
function ListedEdge({ route, label, diffState, marks }: ListedEdgeProps) {
  return (
    <li className={`edge-detail-item ${diffState ? `edge-detail-item--${diffState}` : ""}`.trim()}>
      {diffState && (
        <span className="edge-detail-marker" aria-hidden="true">
          {diffState === "added" || diffState === "removed" ? MARKERS[diffState] : " "}
        </span>
      )}
      <span className="edge-detail-route">
        {route}
        {marks?.map((mark) => ` [${mark}]`).join("")}
      </span>
      {label && <span className="edge-detail-label-text">"{label}"</span>}
    </li>
  );
}
