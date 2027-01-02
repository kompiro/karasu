import { describe, it, expect } from "vitest";
import { deflateSync, strToU8 } from "fflate";
import { bindTranslate } from "@karasu-tools/i18n";
import {
  encodeShare,
  decodeShare,
  buildShareUrl,
  buildShareUrls,
  describeUnfurlOverflow,
  fitsUnfurlPayload,
  readSharedProjectFromHash,
  SHARE_FRAGMENT_KEY,
} from "./inline-share.js";
import { HOSTED_APP_ORIGIN } from "./hosted-app.js";

/**
 * The unfurl budget (ADR-1783). `inline-share.ts` does not export it (TPL-2259),
 * so the tests name the documented value and check the predicate against it.
 */
const MAX_UNFURL_PAYLOAD = 8000;

const SAMPLE = `system Shop {
  service Api { label "API" }
  database Db { label "Postgres" }
  Api -> Db "reads"
}`;
const STYLE = `service { fill: #0a0; }`;

// Reproduces the first-release (PR1) payload: raw deflated .krs, base64url, no JSON.
function legacyEncode(krs: string): string {
  return btoa(String.fromCharCode(...deflateSync(strToU8(krs))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

describe("inline-share encode/decode (bundle)", () => {
  it("round-trips a .krs-only payload", () => {
    expect(decodeShare(encodeShare({ krs: SAMPLE }))).toEqual({ krs: SAMPLE });
  });

  it("round-trips a .krs + .krs.style bundle", () => {
    expect(decodeShare(encodeShare({ krs: SAMPLE, style: STYLE }))).toEqual({
      krs: SAMPLE,
      style: STYLE,
    });
  });

  it("round-trips multi-byte (Japanese) content", () => {
    const krs = `system 店舗 {\n  service 注文 { label "注文サービス 🛒" }\n}`;
    expect(decodeShare(encodeShare({ krs }))).toEqual({ krs });
  });

  it("produces a URL-safe payload (no +, /, or =)", () => {
    const encoded = encodeShare({ krs: SAMPLE.repeat(20) + "πλ∑≈ç√∫" });
    expect(encoded).not.toMatch(/[+/=]/);
  });

  it("returns null for corrupt payloads instead of throwing", () => {
    expect(decodeShare("not-a-valid-deflate-stream")).toBeNull();
    expect(decodeShare("")).toBeNull();
  });

  it("decodes a first-release raw-.krs payload (backward compatible)", () => {
    expect(decodeShare(legacyEncode(SAMPLE))).toEqual({ krs: SAMPLE });
  });
});

describe("inline-share deep permalink target (#1827)", () => {
  it("round-trips a full target (view + node + highlight + orgTree)", () => {
    const payload = {
      krs: SAMPLE,
      target: { view: "org" as const, node: "ecTeam", highlight: "Api", orgTree: true },
    };
    expect(decodeShare(encodeShare(payload))).toEqual(payload);
  });

  it("round-trips a minimal target (view only)", () => {
    const payload = { krs: SAMPLE, target: { view: "deploy" as const } };
    expect(decodeShare(encodeShare(payload))).toEqual(payload);
  });

  it("round-trips the entityView sub-mode flag (#1907)", () => {
    const payload = {
      krs: SAMPLE,
      target: { view: "system" as const, node: "Ordering", entityView: true },
    };
    expect(decodeShare(encodeShare(payload))).toEqual(payload);
  });

  it("drops a non-true entityView flag", () => {
    const encoded = encodeShare({
      krs: SAMPLE,
      target: { view: "system", node: "Ordering", entityView: false },
    });
    expect(decodeShare(encoded)).toEqual({
      krs: SAMPLE,
      target: { view: "system", node: "Ordering" },
    });
  });

  it("keeps the organization of a team, and drops one that is not a non-empty string (#4241)", () => {
    const target = { view: "org" as const, node: "T", organization: "B" };
    expect(decodeShare(encodeShare({ krs: SAMPLE, target }))).toEqual({ krs: SAMPLE, target });
    for (const organization of ["", 1, { id: "B" }, null]) {
      const encoded = encodeShare({
        krs: SAMPLE,
        // @ts-expect-error — deliberately invalid values to exercise validation
        target: { view: "org", node: "T", organization },
      });
      expect(decodeShare(encoded)).toEqual({ krs: SAMPLE, target: { view: "org", node: "T" } });
    }
  });

  it("keeps the whole-model payload when there is no target", () => {
    expect(decodeShare(encodeShare({ krs: SAMPLE }))).toEqual({ krs: SAMPLE });
  });

  it("drops a target whose view is not one of the known views (degrade, no throw)", () => {
    // Hand-craft a payload with an unknown `view` — sanitizeTarget must reject it.
    const encoded = encodeShare({
      krs: SAMPLE,
      // @ts-expect-error — deliberately invalid view to exercise validation
      target: { view: "galaxy", node: "x" },
    });
    expect(decodeShare(encoded)).toEqual({ krs: SAMPLE });
  });

  it("drops empty-string node/highlight and a non-true orgTree", () => {
    const encoded = encodeShare({
      krs: SAMPLE,
      // Field-level canonicalization: empty strings and orgTree:false are dropped.
      target: { view: "system", node: "", highlight: "", orgTree: false },
    });
    expect(decodeShare(encoded)).toEqual({ krs: SAMPLE, target: { view: "system" } });
  });

  it("readSharedProjectFromHash surfaces the target inside the payload", () => {
    const encoded = encodeShare({ krs: SAMPLE, target: { view: "system", node: "Api" } });
    expect(readSharedProjectFromHash(`#s=${encoded}`)).toEqual({
      payload: { krs: SAMPLE, target: { view: "system", node: "Api" } },
    });
  });
});

describe("buildShareUrl", () => {
  it("embeds the payload in the fragment under the s= key", () => {
    const url = buildShareUrl(
      { krs: SAMPLE, style: STYLE },
      { origin: "https://karasu-nest.example", pathname: "/" },
    );
    expect(url.startsWith(`https://karasu-nest.example/#${SHARE_FRAGMENT_KEY}=`)).toBe(true);
    // The content must live in the fragment, never the query (fragment is not
    // sent to the server — statelessness/privacy).
    expect(url).not.toContain("?");
    const hash = url.slice(url.indexOf("#"));
    expect(readSharedProjectFromHash(hash)).toEqual({ payload: { krs: SAMPLE, style: STYLE } });
  });
});

describe("buildShareUrls", () => {
  const loc = { origin: "https://karasu-nest.example", pathname: "/" };

  // #3162: `karasu serve` builds its links on the public app at `/`.
  it("points both links at the public app when given its origin and the root path", () => {
    const { fragmentUrl, unfurlUrl } = buildShareUrls(
      { krs: SAMPLE },
      { origin: HOSTED_APP_ORIGIN, pathname: "/" },
    );
    expect(fragmentUrl.startsWith(`${HOSTED_APP_ORIGIN}/#${SHARE_FRAGMENT_KEY}=`)).toBe(true);
    expect(unfurlUrl?.startsWith(`${HOSTED_APP_ORIGIN}/s?${SHARE_FRAGMENT_KEY}=`)).toBe(true);
  });

  it("returns a fragment URL (private) and an unfurl URL (query) for a small payload", () => {
    const { fragmentUrl, unfurlUrl } = buildShareUrls({ krs: SAMPLE, style: STYLE }, loc);
    // Private link: payload in the fragment, never in the query.
    expect(fragmentUrl).toContain(`/#${SHARE_FRAGMENT_KEY}=`);
    expect(fragmentUrl).not.toContain("?");
    // Unfurl link: server-visible /s?s= page.
    expect(unfurlUrl).not.toBeNull();
    expect(unfurlUrl!.startsWith(`https://karasu-nest.example/s?${SHARE_FRAGMENT_KEY}=`)).toBe(
      true,
    );
  });

  it("both URLs carry the same encoded payload (single encode)", () => {
    const { fragmentUrl, unfurlUrl } = buildShareUrls({ krs: SAMPLE }, loc);
    const fragEncoded = fragmentUrl.split(`#${SHARE_FRAGMENT_KEY}=`)[1];
    const unfurlEncoded = new URL(unfurlUrl!).searchParams.get(SHARE_FRAGMENT_KEY);
    expect(unfurlEncoded).toBe(fragEncoded);
    expect(decodeShare(fragEncoded)).toEqual({ krs: SAMPLE });
  });

  it("drops the unfurl URL (oversize) but keeps the fragment URL when the payload is too large", () => {
    // Random-ish content resists deflate so the encoded payload exceeds the cap.
    let krs = "system Big {\n";
    for (let i = 0; krs.length < MAX_UNFURL_PAYLOAD * 12; i++) {
      krs += `  service S${i} { label "svc ${i} ${(i * 2654435761) % 1000000} αβγ" }\n`;
    }
    krs += "}";
    const { fragmentUrl, unfurlUrl } = buildShareUrls({ krs }, loc);
    expect(unfurlUrl).toBeNull();
    expect(fragmentUrl).toContain(`/#${SHARE_FRAGMENT_KEY}=`);
  });
});

describe("fitsUnfurlPayload", () => {
  // The shared gate every producer of a server-visible `s=` URL must use
  // (TPL-2259). Exporting only the constant let `resolveRepoPermalink` drift
  // from `buildShareUrls` — Issue #2259.
  it("accepts exactly the cap and refuses one character past it", () => {
    expect(fitsUnfurlPayload("x".repeat(MAX_UNFURL_PAYLOAD))).toBe(true);
    expect(fitsUnfurlPayload("x".repeat(MAX_UNFURL_PAYLOAD + 1))).toBe(false);
    expect(fitsUnfurlPayload("")).toBe(true);
  });
});

describe("describeUnfurlOverflow", () => {
  // The wording lives in `@karasu-tools/i18n`; the helper only supplies the
  // limit, which `inline-share.ts` keeps private (TPL-2259).
  it("fills the catalog entry of the translator it is given with the private limit", () => {
    const en = describeUnfurlOverflow(bindTranslate("en"), "o/r@sha", 9123);
    expect(en).toBe(
      "Model too large for a permalink: o/r@sha encodes to 9123 characters, " +
        `over the ${MAX_UNFURL_PAYLOAD} a shareable URL can carry. ` +
        "Point the permalink at a narrower entry .krs, or split the model.",
    );

    const ja = describeUnfurlOverflow(bindTranslate("ja"), "o/r@sha", 9123);
    expect(ja).toContain("o/r@sha");
    expect(ja).toContain("9123");
    expect(ja).toContain(String(MAX_UNFURL_PAYLOAD));
    expect(ja).not.toBe(en);
  });
});

describe("readSharedProjectFromHash", () => {
  it("returns null when there is no share fragment", () => {
    expect(readSharedProjectFromHash("")).toBeNull();
    expect(readSharedProjectFromHash("#krs-system-root")).toBeNull();
    expect(readSharedProjectFromHash("#krs-deploy")).toBeNull();
  });

  it("flags an error for an empty or corrupt share fragment", () => {
    expect(readSharedProjectFromHash("#s=")).toEqual({ error: true });
    expect(readSharedProjectFromHash("#s=@@@not-base64@@@")).toEqual({ error: true });
  });

  it("decodes a valid share fragment with or without leading #", () => {
    const encoded = encodeShare({ krs: SAMPLE });
    expect(readSharedProjectFromHash(`#s=${encoded}`)).toEqual({ payload: { krs: SAMPLE } });
    expect(readSharedProjectFromHash(`s=${encoded}`)).toEqual({ payload: { krs: SAMPLE } });
  });
});
