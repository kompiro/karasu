import { describe, it, expect } from "vitest";
import {
  barePermalinkCacheKey,
  bareTargetForLegacyPrefix,
  canonicalPermalink,
  classifyResolveOutcome,
  decodePathname,
  errorCacheControl,
  guardBarePath,
  hasExplicitRef,
  matchBarePermalink,
  NEGATIVE_CACHE_CONTROL,
  redirectCacheControl,
} from "./bare-route.js";
import { FUNCTION_ROUTE_SEGMENTS, SPA_ROUTE_SEGMENTS, STATIC_ROUTE_SEGMENTS } from "../routes.js";

describe("matchBarePermalink", () => {
  it("matches a bare owner/repo (ref omitted → default branch)", () => {
    expect(matchBarePermalink("/kompiro/karasu")).toEqual({ owner: "kompiro", repo: "karasu" });
  });

  it("matches an explicit path and ref", () => {
    expect(matchBarePermalink("/kompiro/karasu/examples/en/hato/index.krs@abc123")).toEqual({
      owner: "kompiro",
      repo: "karasu",
    });
  });

  it("splits the ref on the LAST @, so an @ inside the path does not shift the repo", () => {
    expect(matchBarePermalink("/kompiro/karasu/a@b/c.krs@main")).toEqual({
      owner: "kompiro",
      repo: "karasu",
    });
  });

  it("declines a single segment — nothing to address a repo with", () => {
    expect(matchBarePermalink("/nope")).toBeNull();
    expect(matchBarePermalink("/")).toBeNull();
    expect(matchBarePermalink("")).toBeNull();
  });

  it("tolerates a trailing slash", () => {
    expect(matchBarePermalink("/kompiro/karasu/")).toEqual({ owner: "kompiro", repo: "karasu" });
  });

  it("declines owners GitHub could never issue", () => {
    // Dots and underscores are legal in a repo name but not in an owner, so a
    // root-level static file can never be read as `<owner>/…`.
    expect(matchBarePermalink("/favicon.svg/x")).toBeNull();
    expect(matchBarePermalink("/-lead-hyphen/repo")).toBeNull();
    expect(matchBarePermalink("/trail-/repo")).toBeNull();
    expect(matchBarePermalink("/under_score/repo")).toBeNull();
  });

  it("declines a repo name outside GitHub's charset", () => {
    expect(matchBarePermalink("/kompiro/re po")).toBeNull();
    expect(matchBarePermalink("/kompiro/re:po")).toBeNull();
    expect(matchBarePermalink("/kompiro/./x.krs")).toBeNull();
    expect(matchBarePermalink("/kompiro/../x.krs")).toBeNull();
  });

  // The guard's whole job is to keep the catch-all from swallowing paths that
  // belong to something else — the failure this route could otherwise cause is
  // "a page that worked yesterday now 404s" (TPL-1961).
  describe("declines every reserved top-level segment", () => {
    const reserved = [...SPA_ROUTE_SEGMENTS, ...FUNCTION_ROUTE_SEGMENTS, ...STATIC_ROUTE_SEGMENTS];
    it.each(reserved)("declines /%s/<rest>", (segment) => {
      expect(matchBarePermalink(`/${segment}/anything`)).toBeNull();
      expect(matchBarePermalink(`/${segment}/anything@main`)).toBeNull();
    });
  });

  it("declines the SPA project route, the one live path shaped like owner/repo", () => {
    // Reached on reload / bookmark / share, so it hits the server for real.
    expect(matchBarePermalink("/projects/my-project")).toBeNull();
  });
});

describe("decodePathname", () => {
  it("decodes percent-encoding so %40 is seen as the ref separator", () => {
    // Without this the guard reads `karasu%40abc` as a repo name and the ref is
    // silently lost — the permalink resolves against the default branch instead.
    const decoded = decodePathname("/kompiro/karasu%40abc123");
    expect(decoded).toBe("/kompiro/karasu@abc123");
    expect(hasExplicitRef(decoded!)).toBe(true);
  });

  it("returns null for malformed encoding rather than throwing", () => {
    expect(decodePathname("/%ZZ/bad")).toBeNull();
  });
});

describe("guardBarePath", () => {
  it("matches the decoded path, so a %40 ref separator is seen", () => {
    expect(guardBarePath("/kompiro/karasu%40abc123")).toEqual({
      decoded: "/kompiro/karasu@abc123",
      match: { owner: "kompiro", repo: "karasu" },
    });
  });

  it("declines malformed encoding and reserved segments", () => {
    expect(guardBarePath("/%ZZ/bad")).toBeNull();
    expect(guardBarePath("/%70rojects/x")).toBeNull();
  });
});

describe("barePermalinkCacheKey", () => {
  /** The key as the Cache API sees it: parsed, so dot segments would be folded. */
  const key = (decoded: string) =>
    new URL(barePermalinkCacheKey("https://a.example", canonicalPermalink(decoded))).href;

  it("ignores the slashes around the path", () => {
    expect(key("/o/r/")).toBe(key("/o/r"));
    expect(key("//o/r//")).toBe(key("/o/r"));
  });

  it("folds what the resolver and GitHub fold: `//` and `./` in the file path, the case of owner, repo and a full SHA", () => {
    const plain = key("/o/r/a/x.krs@main");
    expect(key("/o/r/a//x.krs@main")).toBe(plain);
    expect(key("/o/r/./a/./x.krs@main")).toBe(plain);
    expect(key("/O/R/a/x.krs@main")).toBe(plain);
    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(key(`/o/r@${sha.toUpperCase()}`)).toBe(key(`/o/r@${sha}`));
  });

  it("gives every permalink that can have its own answer its own key", () => {
    const paths = [
      "/o/r",
      "/o/r@HEAD",
      "/o/r/X.krs@main",
      "/o/r@main",
      "/o/r@Main",
      "/o/r@abc1234",
      "/o/r@ABC1234",
      "/o/r/x.krs@main",
      "/o/r//x.krs@main",
      "/o/r/.@main",
      "/o/r/x.krs/.@main",
      "/o/r/a/../x.krs@main",
      "/o/r/a\\..\\x.krs@main",
      "/o/r/%2e%2e/x.krs@main",
      "/o/r/x%2Ekrs@main",
      "/o/r/x.krs?y@main",
      "/o/r/x.krs#y@main",
      "/o/r/a b.krs@main",
      "/o/r/a+b.krs@main",
      "/o/r/a%20b.krs@main",
      "/o/r/a\tb.krs@main",
      "/o/r/ab.krs@main",
      "/o/r/é.krs@main",
      "/o/r/e\u0301.krs@main",
    ];
    expect(new Set(paths.map(key)).size).toBe(paths.length);
  });

  it("keeps origins apart, because the redirect target names the origin", () => {
    expect(barePermalinkCacheKey("https://a.example", "o/r")).not.toBe(
      barePermalinkCacheKey("https://b.example", "o/r"),
    );
  });
});

describe("classifyResolveOutcome", () => {
  it("redirects a resolved model", () => {
    expect(classifyResolveOutcome({ status: 200 }, false)).toBe("redirect");
  });

  it("signposts a 404 — the repo was searched and had no .krs", () => {
    // Not a failure: this is where karasu-nest takes over (ADR-2249), so the
    // visitor gets the state and a next step.
    expect(classifyResolveOutcome({ status: 404 }, false)).toBe("signpost");
  });

  it("passes a 400 back to the SPA instead of signposting it", () => {
    // A 400 means the path never parsed as a permalink — `/docs/getting-started/intro`
    // does not end in `.krs`. Signposting it would invent a repository out of a
    // URL and tell the visitor their docs page has no architecture model.
    expect(classifyResolveOutcome({ status: 400 }, false)).toBe("passthrough");
  });

  it.each([400, 404] as const)("shows the error for %i when a ref WAS pinned", (status) => {
    // An explicit @<ref> means the visitor meant a permalink; swallowing that
    // into a friendly page — or into the SPA — hides the diagnosis they need,
    // including when the ref itself is what is malformed.
    expect(classifyResolveOutcome({ status }, true)).toBe("error");
  });

  it.each([500, 502] as const)("never signposts a transient failure (%i)", (status) => {
    // Rendering "no model here" during a GitHub outage would disguise an
    // outage as an absence, and a real permalink would look empty.
    expect(classifyResolveOutcome({ status }, false)).toBe("error");
    expect(classifyResolveOutcome({ status }, true)).toBe("error");
  });
});

describe("redirectCacheControl", () => {
  it("caches a full-SHA redirect immutably", () => {
    expect(redirectCacheControl(true)).toContain("immutable");
  });

  it("lets the edge hold a mutable redirect but makes the browser revalidate", () => {
    const value = redirectCacheControl(false);
    expect(value).toContain("s-maxage=60");
    expect(value).toContain("max-age=0");
    expect(value).not.toContain("immutable");
  });
});

describe("errorCacheControl", () => {
  it.each([500, 502] as const)("never caches a transient failure (%i)", (status) => {
    expect(errorCacheControl(status)).toBe("no-store");
  });

  it.each([400, 404, 413] as const)("lets the edge hold a deterministic error (%i)", (status) => {
    // A pinned ref with no `.krs` costs GitHub raw fetches; uncached, a crawler
    // walking `/<owner>/<repo>@<ref>` paths amplifies them (TPL-1961).
    expect(errorCacheControl(status)).toBe(NEGATIVE_CACHE_CONTROL);
    expect(NEGATIVE_CACHE_CONTROL).toMatch(/^public, s-maxage=\d+/);
  });
});

describe("bareTargetForLegacyPrefix", () => {
  it("drops the retired /r/ prefix", () => {
    expect(bareTargetForLegacyPrefix("/r/kompiro/karasu@abc")).toBe("/kompiro/karasu@abc");
    expect(bareTargetForLegacyPrefix("/r/kompiro/karasu/a/b.krs")).toBe("/kompiro/karasu/a/b.krs");
  });

  it("sends a bare /r to the root rather than an empty Location", () => {
    expect(bareTargetForLegacyPrefix("/r")).toBe("/");
    expect(bareTargetForLegacyPrefix("/r/")).toBe("/");
  });

  it("leaves an owner that merely starts with r alone", () => {
    expect(bareTargetForLegacyPrefix("/rails/rails")).toBe("/rails/rails");
  });
});
