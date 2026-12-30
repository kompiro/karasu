import { useId, useMemo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { ghostKeyName, isSafeLinkUrl } from "@karasu-tools/core";
import type { DomainEdgeDetail } from "@karasu-tools/core";
import { useTranslation } from "../i18n/index.js";
import type { EdgeDetails, SingleEdgeDetail } from "../utils/edge-detail.js";
import {
  DetailPanelFrame,
  RelationsSection,
  type DetailPanelPlace,
  type Relations,
} from "./DetailPanelFrame.js";
import { InjectedHtml } from "./InjectedHtml.js";

type EdgeDetailPanelProps = DetailPanelPlace &
  EdgeDetails & {
    /** The canvas of the edge's two cards. Absent, there is none to open. */
    relations?: Relations;
  };

/** The details of an edge: its label, description and links, then the domain edges folded into it. */
export function EdgeDetailPanel({
  edge,
  domainEdges,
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
  const count = domainEdges && t("edgeDetail.domainEdges.count", { count: domainEdges.length });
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

      {domainEdges && (
        <div className="node-detail-section">
          {edge && <div className="node-detail-section-title">{count}</div>}
          <DomainEdgeList domainEdges={domainEdges} />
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
    const raw = marked.parse(edge.description, { async: false }) as string;
    return DOMPurify.sanitize(raw);
  }, [edge.description]);
  // Same trust boundary as NodeDetailPanel: the parser keeps a disallowed-scheme link in
  // the AST and warns, so the href surface is where it must be excluded (#1525).
  const links = edge.links.filter((link) => isSafeLinkUrl(link.url));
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
          <ul className="node-detail-links">
            {links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noopener noreferrer">
                  {link.label || link.url} ↗
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

const MARKERS = { added: "+", removed: "-" } as const;

function DomainEdgeList({ domainEdges }: { domainEdges: DomainEdgeDetail[] }) {
  return (
    <ul className="edge-detail-list">
      {domainEdges.map((e) => (
        <li
          key={`${e.fromDomainId}->${e.toDomainId}#${e.label ?? ""}`}
          className={`edge-detail-item ${e.diffState ? `edge-detail-item--${e.diffState}` : ""}`.trim()}
        >
          {e.diffState && (
            <span className="edge-detail-marker" aria-hidden="true">
              {e.diffState === "added" || e.diffState === "removed" ? MARKERS[e.diffState] : " "}
            </span>
          )}
          <span className="edge-detail-route">
            {e.fromDomainLabel} → {e.toDomainLabel}
          </span>
          {e.label && <span className="edge-detail-label-text">"{e.label}"</span>}
        </li>
      ))}
    </ul>
  );
}
