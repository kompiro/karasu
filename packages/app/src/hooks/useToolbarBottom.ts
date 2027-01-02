import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Surfaces that float over the diagram cannot use a constant offset: the
 * toolbar's height depends on locale and width, so it is measured and
 * published as `--preview-toolbar-bottom` — the toolbar's bottom edge,
 * measured from the top of `.preview-column`, which is the containing block
 * those surfaces position against.
 *
 * What is published is the *offset*, not the height, because the offset is
 * what every consumer needs. Publishing the height instead is what caused
 * #2492: read as an offset it left out the diagram tab bar above the toolbar,
 * and the facet overview panel started 28px inside the toolbar. One number
 * with one meaning leaves no such choice to make.
 */
export function useToolbarBottom(): RefObject<HTMLDivElement | null> {
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const publish = () => {
      const bottom = toolbar.offsetTop + toolbar.getBoundingClientRect().height;
      toolbar.parentElement?.style.setProperty(
        "--preview-toolbar-bottom",
        `${Math.round(bottom)}px`,
      );
    };
    publish();
    // jsdom has no ResizeObserver. The one-shot publish above is enough there;
    // re-measuring on wrap is a browser-only concern.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(publish);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);
  return toolbarRef;
}
