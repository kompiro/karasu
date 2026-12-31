import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Button } from "@/components/ui/button";
import { useDocumentSource } from "../hooks/useDocumentSource.js";
import { usePersistedPanelWidth } from "../hooks/usePersistedPanelWidth.js";
import { useShowModelNode } from "../hooks/useShowModelNode.js";
import { useTranslation } from "../i18n/index.js";
import {
  backToDocument,
  followDocument,
  leaveDocument,
  useDocumentTrail,
  type OpenDocument,
} from "../state/open-document.js";
import { usePreview } from "../state/preview-context.js";
import { headingSlug, modelNodesOf, renderDocument } from "../utils/document-html.js";
import { InjectedHtml } from "./InjectedHtml.js";

const WIDTH_STORAGE_KEY = "karasu:document-pane-width";
const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 280;
/** What the diagram keeps beside the pane. Below the two together, the pane covers it. */
const MIN_DIAGRAM_WIDTH = 280;

/** The diagram, and beside it the project's document that is open, if any (#4479). */
export function DocumentSplit({ children }: { children: ReactNode }) {
  const splitRef = useRef<HTMLDivElement>(null);
  const document = useDocumentTrail().at(-1);
  return (
    <div className="document-split" ref={splitRef}>
      <div className="document-split-diagram">{children}</div>
      {document && <DocumentPane document={document} splitRef={splitRef} />}
    </div>
  );
}

interface DocumentPaneProps {
  document: OpenDocument;
  splitRef: RefObject<HTMLDivElement | null>;
}

function DocumentPane({ document: open, splitRef }: DocumentPaneProps) {
  const { t } = useTranslation();
  const trail = useDocumentTrail();
  const { systemView, displayRoot } = usePreview();
  const { systems } = systemView;
  const bodyRef = useRef<HTMLDivElement>(null);
  const loaded = useDocumentSource(open.path, displayRoot);
  const nodes = useMemo(() => modelNodesOf(systems), [systems]);
  const html = useMemo(
    () => (loaded?.source ? renderDocument(loaded.source, loaded.path, nodes) : ""),
    [loaded, nodes],
  );
  const showNode = useShowModelNode(splitRef);

  // Focus follows each step: the link that led here is no longer there.
  useLayoutEffect(() => {
    bodyRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [open]);
  // Once for each step, when its text is there. A changed file keeps the reader's place.
  const placed = useRef<OpenDocument | null>(null);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof loaded?.source !== "string" || placed.current === open) return;
    placed.current = open;
    const slug = headingSlug(open.heading);
    const heading = slug && body.querySelector(`[data-heading="${CSS.escape(slug)}"]`);
    if (open.scrollTop === undefined && heading) heading.scrollIntoView({ block: "start" });
    else body.scrollTop = open.scrollTop ?? 0;
  }, [open, loaded]);

  const clamp = useCallback(
    (width: number) => {
      const split = splitRef.current?.clientWidth;
      if (!split) return Math.max(MIN_WIDTH, width);
      const covers = split < MIN_WIDTH + MIN_DIAGRAM_WIDTH;
      const max = covers ? split : split - MIN_DIAGRAM_WIDTH;
      return Math.max(MIN_WIDTH, Math.min(width, max));
    },
    [splitRef],
  );
  const measureStart = useCallback(
    (e: MouseEvent) =>
      e.currentTarget.parentElement?.getBoundingClientRect().width ?? DEFAULT_WIDTH,
    [],
  );
  const resize = usePersistedPanelWidth({
    storageKey: WIDTH_STORAGE_KEY,
    defaultWidth: DEFAULT_WIDTH,
    clamp,
    measureStart,
    handle: "left",
  });
  const width = resize.width ?? DEFAULT_WIDTH;
  // The facet overview, in the corner of the diagram, stands clear of the pane.
  useLayoutEffect(() => {
    const column = splitRef.current?.parentElement;
    column?.style.setProperty("--document-pane-width", `${width}px`);
    return () => void column?.style.removeProperty("--document-pane-width");
  }, [splitRef, width]);

  /** Follows the pane's own link under `target`; the browser follows the web's. */
  const follow = (target: EventTarget): boolean => {
    const link = (target as Element).closest('[role="link"]');
    const path = link?.getAttribute("data-document-path");
    if (link && path) {
      const heading = link.getAttribute("data-document-heading") ?? "";
      followDocument(path, heading, bodyRef.current?.scrollTop ?? 0);
      return true;
    }
    const ref = link?.getAttribute("data-model-node");
    const node = nodes.find((candidate) => candidate.ref === ref);
    if (node) showNode(node);
    return node !== undefined;
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      leaveDocument();
    } else if (e.key === "Enter" && follow(e.target)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const shownPath =
    displayRoot && open.path.startsWith(`${displayRoot}/`)
      ? open.path.slice(displayRoot.length + 1)
      : open.path;

  return (
    <aside
      className="document-pane"
      aria-label={t("documentPane.label")}
      style={{ width }}
      onKeyDown={handleKeyDown}
    >
      <div
        className="document-pane-handle"
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t("documentPane.resize")}
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        data-dragging={resize.isDragging || undefined}
        onMouseDown={resize.onMouseDown}
        onDoubleClick={resize.onDoubleClick}
        onKeyDown={resize.onKeyDown}
      />
      <div className="document-pane-bar">
        {trail.length > 1 && <Button onClick={backToDocument}>{t("documentPane.back")}</Button>}
        <span className="document-pane-path" title={shownPath}>
          {shownPath}
        </span>
        <button
          className="node-detail-close"
          onClick={leaveDocument}
          aria-label={t("documentPane.close")}
        >
          ×
        </button>
      </div>
      <div
        className="document-pane-body"
        ref={bodyRef}
        tabIndex={-1}
        onClick={(e) => follow(e.target)}
      >
        {loaded?.source === null ? (
          <p role="status">{t("documentPane.notFound", { path: shownPath })}</p>
        ) : (
          <InjectedHtml className="document-body" html={html} />
        )}
      </div>
    </aside>
  );
}
