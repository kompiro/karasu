import { useTranslation } from "../i18n/index.js";
import edgeHoverCss from "../styles/components/edge-hover.css?raw";
import { attachEdgeMarkDim } from "./focus-canvas/node-focus.js";

/**
 * The all-layers diagram, drawn into a sandboxed iframe. This file is the
 * only one lint lets set `srcDoc` (#2800): a new surface that draws a
 * diagram goes through `PreviewPane`, not another raw iframe.
 *
 * The app's stylesheet does not reach in here, so the edge hover rules go in
 * with the diagram, under the class they are scoped to (#3253). They are the
 * frame's, not the SVG's: an exported file stays as core built it.
 */
export function AllLayersFrame({ svg }: { svg: string }) {
  const { t } = useTranslation();
  return (
    <iframe
      srcDoc={`<style>${edgeHoverCss}</style><div class="preview-container">${svg}</div>`}
      // Every new `srcDoc` loads a new document, so the listeners go with the old one.
      onLoad={(e) => {
        // eslint-disable-next-line no-restricted-properties -- this file owns the frame; it listens in it and injects nothing
        const doc = e.currentTarget.contentDocument;
        if (doc) attachEdgeMarkDim(doc);
      }}
      sandbox="allow-same-origin"
      style={{ width: "100%", height: "100%", border: "none" }}
      title={t("preview.allLayers.frameTitle")}
    />
  );
}
