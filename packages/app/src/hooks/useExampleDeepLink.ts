import { useEffect, useRef } from "react";

/**
 * Deep-link (#1646): `?example=<slug>&lang=<lang>` opens a gallery example once
 * on load (the gallery's "Open in the app" button builds this link). slug/lang
 * are validated inside openExample; an unknown one surfaces an error banner.
 */
export function useExampleDeepLink(openExample: (slug: string, lang: string) => Promise<void>) {
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    const params = new URLSearchParams(window.location.search);
    const slug = params.get("example");
    if (!slug) return;
    handled.current = true;
    void openExample(slug, params.get("lang") ?? "en");
  }, [openExample]);
}
