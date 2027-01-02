import {
  synthesizeSharePayload,
  normalizePath,
  isSafeRelativePath,
  type FileSystemProvider,
  type DirEntry,
} from "@karasu-tools/core";
import { bindTranslate } from "@karasu-tools/i18n";
import { describeUnfurlOverflow, encodeShare, fitsUnfurlPayload } from "../utils/inline-share.js";

/**
 * Translator for the plain-text bodies this resolver returns. The words live
 * in `@karasu-tools/i18n` (`permalink.*`); the route has no locale source yet,
 * so every body is English (#3838).
 */
const t = bindTranslate("en");

/**
 * Repo-backed + ref-pinned permalink resolver for karasu-nest (Phase 2).
 *
 * Turns a permalink path `<owner>/<repo>[/<path>]@<ref>` into an inline share
 * payload by fetching the repo's committed `.krs` from GitHub raw at the pinned
 * ref and flattening it (imports inlined) through the existing
 * `synthesizeSharePayload`. The thin Cloudflare Pages Function
 * (`functions/r/[[path]].ts`) 302-redirects the result to the existing `/s`
 * page, so this whole surface reuses the inline-share render path — no new
 * package, DB, render layer, or anchor grammar (design:
 * docs/adr/1828-repo-backed-ref-pinned-permalink.md, Issue #1828).
 *
 * Framework-agnostic (mirrors share-render.ts / share-page.ts): the `fetch`
 * used to reach GitHub is injected, so the logic is unit-testable without the
 * Workers runtime or the network.
 *
 * Scope (v1, per the design doc's decided points):
 * - **public repos only** — the service holds no GitHub token (BYOK,
 *   ADR-9017); private repos are a follow-up.
 * - **`@<ref>` optional** — omitted → default branch `HEAD` (mutable, "read this
 *   repo now"); `@<branch>` / `@<sha>` pin a ref (`@<sha>` = immutable, the ADR
 *   permalink form). Every form is a single raw fetch — no GitHub API hop (avoids
 *   the unauthenticated 60 req/h/IP rate limit). Immutability for ADR permalinks
 *   is an authoring-convention + `adr:check-permalinks` concern, not enforced here.
 * - **whole-model open** — the deep `#krs-<view>-<id>` anchor and the
 *   SHA-keyed cache are separate follow-up slices (c). This slice opens the
 *   whole model.
 * - **directory / wildcard imports are not resolved** — GitHub has no cheap
 *   directory listing without an API hop, so `readDir` is unsupported here;
 *   explicit-file imports (`import "..."`, `@import`, named imports) work.
 *
 * Security (TPL-168): the untrusted `<owner>/<repo>/<path>@<ref>`
 * segments cross a trust boundary into a fetch URL. Each segment is
 * charset-validated and `..`/traversal is rejected before the raw URL is built,
 * and the host is hard-pinned to `raw.githubusercontent.com` (SSRF is
 * structurally impossible — the host is never taken from input).
 */

const PLAIN = "text/plain; charset=utf-8";

/** GitHub raw host — hard-pinned; never derived from input (SSRF guard). */
const RAW_HOST = "https://raw.githubusercontent.com";

/**
 * Default entry file names tried in order when the permalink omits a path.
 * `index.krs` first (the only name the app opens — app convention), then
 * `karasu.krs`.
 */
const DEFAULT_ENTRIES = ["index.krs", "karasu.krs"] as const;

/** GitHub owner (user / org): alphanumeric + hyphen, no slash. Shared with the bare-route guard. */
export const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
/**
 * GitHub repo name: alphanumeric, dot, underscore, hyphen. Shared with the bare-route guard.
 * `.` and `..` are refused: GitHub issues neither, and in the raw URL they are dot
 * segments, not names.
 */
export const REPO_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;
/**
 * ref: a full/short commit SHA, or a slash-free branch/tag name. Slash-bearing
 * refs are not supported in v1 (they collide with the path grammar and SHA is
 * the required permalink form anyway). `.` and `..` are refused as in
 * {@link REPO_RE}.
 */
const REF_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;

interface ParsedRepoPermalink {
  owner: string;
  repo: string;
  /** Explicit `.krs` path, or null to fall back to DEFAULT_ENTRIES. */
  filePath: string | null;
  ref: string;
}

type ParseResult = { ok: true; value: ParsedRepoPermalink } | { ok: false; message: string };

/** Literal ref that GitHub raw resolves to the repo's default branch. */
const DEFAULT_REF = "HEAD";

/**
 * Parse a permalink path (the part after the `/r/` route prefix), e.g.
 * `kompiro/karasu` (default branch), `kompiro/karasu@<sha>`, or
 * `kompiro/karasu/docs/arch.krs@main`.
 *
 * `@<ref>` is **optional**: when omitted the ref defaults to `HEAD` (the repo's
 * default branch — `raw.githubusercontent.com/<owner>/<repo>/HEAD/…` resolves it
 * with no GitHub API hop). This is the mutable "read this repo now" form; an ADR
 * permalink should pin `@<sha>` for immutability (enforced by the ADR authoring
 * convention + `adr:check-permalinks`, not here). When `@` IS present the ref is
 * required (an empty ref after `@` is an error). The ref is split on the LAST
 * `@`. Returns a typed error (never throws) so the caller maps it to a 400.
 */
export function parseRepoPermalink(rawPath: string): ParseResult {
  const path = rawPath.replace(/^\/+/, "").replace(/\/+$/, "");
  if (path === "") return { ok: false, message: t("permalink.parse.empty") };

  const at = path.lastIndexOf("@");
  let left: string;
  let ref: string;
  if (at === -1) {
    left = path;
    ref = DEFAULT_REF; // no `@` → default branch HEAD
  } else {
    left = path.slice(0, at);
    ref = path.slice(at + 1);
    if (ref === "") {
      return { ok: false, message: t("permalink.parse.emptyRef") };
    }
    if (!REF_RE.test(ref)) {
      return { ok: false, message: t("permalink.parse.invalidRef", { ref }) };
    }
  }

  const segments = left.split("/");
  if (segments.length < 2) {
    return { ok: false, message: t("permalink.parse.shape") };
  }
  const [owner, repo, ...rest] = segments;
  if (!OWNER_RE.test(owner))
    return { ok: false, message: t("permalink.parse.invalidOwner", { owner }) };
  if (!REPO_RE.test(repo))
    return { ok: false, message: t("permalink.parse.invalidRepo", { repo }) };

  let filePath: string | null = null;
  if (rest.length > 0) {
    filePath = rest.join("/");
    // Reject traversal / absolute / backslash paths before it reaches a URL.
    if (!isSafeRelativePath(filePath)) {
      return { ok: false, message: t("permalink.parse.invalidPath", { path: filePath }) };
    }
    if (!filePath.endsWith(".krs")) {
      return { ok: false, message: t("permalink.parse.notKrs", { path: filePath }) };
    }
  }

  return { ok: true, value: { owner, repo, filePath, ref } };
}

/**
 * After this many files, no SVG file is fetched: its node is drawn as a box. A Worker may
 * make 50 requests for one answer, and one over that would fail the whole model for the
 * sake of an icon. Core reads the SVG files last, so what is left is a margin (#4501).
 */
const MAX_READS_BEFORE_SVG = 40;

/** Thrown by the provider so `synthesizeSharePayload` propagates a missing file. */
class FileNotFoundError extends Error {}

/**
 * A read-only FileSystemProvider backed by GitHub raw at a fixed owner/repo/ref.
 * `readFile` maps a repo-relative path to `raw.githubusercontent.com/...` and
 * fetches it; results are memoized so an import diamond fetches each file once.
 * Write / directory operations are unsupported (repo-backed is read-only, and
 * directory listing would need a rate-limited API hop — out of v1 scope).
 */
export class GitHubRawFileSystemProvider implements FileSystemProvider {
  private readonly cache = new Map<string, Promise<string>>();
  private failure: unknown = null;

  constructor(
    private readonly owner: string,
    private readonly repo: string,
    private readonly ref: string,
    private readonly fetchImpl: typeof fetch,
  ) {}

  /**
   * Canonicalize a repo-relative path (fold `.`/`..`, strip leading slashes),
   * rejecting anything that escapes the repo root (defense in depth — a resolved
   * import must stay inside the repo).
   */
  private normalizeRepoPath(path: string): string {
    const normalized = normalizePath(path).replace(/^\/+/, "");
    if (normalized === ".." || normalized.startsWith("../")) {
      throw new FileNotFoundError(`Path escapes repository root: ${path}`);
    }
    return normalized;
  }

  private rawUrl(normalized: string): string {
    // Percent-encode each segment so a path with spaces / reserved chars still
    // forms a valid URL (owner/repo/ref are already charset-validated). `/`
    // stays a separator because encoding is per-segment.
    const encoded = normalized.split("/").map(encodeURIComponent).join("/");
    return `${RAW_HOST}/${this.owner}/${this.repo}/${this.ref}/${encoded}`;
  }

  async readFile(path: string): Promise<string> {
    // Key the memo on the normalized path so `./x.krs` and `x.krs` share a fetch.
    const normalized = this.normalizeRepoPath(path);
    let pending = this.cache.get(normalized);
    if (!pending) {
      if (/\.svg$/i.test(normalized) && this.cache.size >= MAX_READS_BEFORE_SVG) {
        throw new FileNotFoundError(`No request left for: ${normalized}`);
      }
      pending = this.fetchRaw(normalized);
      this.cache.set(normalized, pending);
    }
    return pending;
  }

  private async fetchRaw(normalized: string): Promise<string> {
    try {
      return await this.requestRaw(normalized);
    } catch (err) {
      if (!(err instanceof FileNotFoundError)) this.failure ??= err;
      throw err;
    }
  }

  /**
   * Rethrow the first read that failed for a reason other than a missing file.
   * `ImportResolver` catches a failed import and carries on without the file, so
   * without this an outage would pass for a complete model (and, for a pinned
   * SHA, be cached for a year).
   */
  assertNoFailedRead(): void {
    if (this.failure !== null) throw this.failure;
  }

  private async requestRaw(normalized: string): Promise<string> {
    const res = await this.fetchImpl(this.rawUrl(normalized));
    if (res.status === 404) {
      throw new FileNotFoundError(`Not found: ${normalized}`);
    }
    if (!res.ok) {
      // Non-404 upstream failure (e.g. GitHub 5xx / rate limit) — distinct from
      // a genuinely missing file so the caller can return 502, not 404.
      const err = new Error(`GitHub raw fetch failed (${res.status}) for ${normalized}`);
      (err as Error & { upstreamStatus?: number }).upstreamStatus = res.status;
      throw err;
    }
    return res.text();
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.readFile(path);
      return true;
    } catch (err) {
      if (err instanceof FileNotFoundError) return false;
      throw err;
    }
  }

  // --- unsupported (read-only, no directory listing in v1) ------------------
  async writeFile(): Promise<void> {
    throw new Error("GitHubRawFileSystemProvider is read-only.");
  }
  async delete(): Promise<void> {
    throw new Error("GitHubRawFileSystemProvider is read-only.");
  }
  async mkdir(): Promise<void> {
    throw new Error("GitHubRawFileSystemProvider is read-only.");
  }
  async readDir(): Promise<DirEntry[]> {
    // Directory / wildcard imports need a listing, which GitHub only exposes via
    // a rate-limited API hop — out of v1 scope. `ImportResolver` catches this,
    // emits a `directory-not-found` diagnostic, and continues, so such a model
    // degrades gracefully (opens without the directory's files) rather than 500.
    throw new Error("Directory listing is not supported for repo-backed permalinks (v1).");
  }
}

/**
 * Every status {@link resolveRepoPermalink} answers with. A closed union so a
 * caller that decides per status (the bare route's fallthrough and cache
 * decisions) has to be revisited when a status is added (TPL-1961).
 */
export type ResolveStatus = 200 | 400 | 404 | 413 | 500 | 502;

export interface ResolveResult {
  status: ResolveStatus;
  /** Present on 200: the `encodeShare` payload for `/s?s=<payload>`. */
  encodedPayload?: string;
  /**
   * True when the ref pins an immutable commit (a **full 40-char hex SHA**). The
   * caller uses this to pick the cache TTL: a full-SHA response is safe to cache
   * `immutable`; a `HEAD`/branch/tag — or an *abbreviated* SHA, which we can't
   * tell apart from a hex-looking branch without a GitHub API hop — is treated
   * as mutable (short shared-cache TTL only). Full-40-hex is unambiguously a
   * commit (matches the `@<sha>` ADR-permalink convention, #1959), so it never
   * over-caches a branch.
   */
  immutable?: boolean;
  /** Present on non-200: a plain-text reason. */
  message?: string;
  contentType: string;
}

/**
 * Status returned when the resolved model encodes past {@link fitsUnfurlPayload}.
 *
 * No HTTP status names this exactly: 413 and 414 both describe an oversized
 * *request*, whereas here the request is small and it is the `/s?s=` URL we
 * would have to hand back that is too long. 413 is used because "too large" is
 * the actual cause and is what an operator reading logs needs to see.
 */
const STATUS_PAYLOAD_TOO_LARGE = 413;

/**
 * A ref is treated as immutable only when it is a full 40-char hex commit SHA.
 * Abbreviated SHAs (7–39 hex) are indistinguishable from a hex-looking branch
 * name without resolving against GitHub, so they are conservatively treated as
 * mutable — safe (merely under-cached), never stale.
 */
export function isImmutableRef(ref: string): boolean {
  return /^[0-9a-f]{40}$/i.test(ref);
}

/**
 * Resolve a repo permalink path to an inline share payload.
 *
 * @param rawPath the path after the `/r/` prefix (`<owner>/<repo>[/<path>]@<ref>`)
 * @param fetchImpl injected fetch (the Workers runtime passes global `fetch`)
 *
 * Status: 200 (payload), 400 (bad permalink), 404 (no `.krs` at the ref),
 * 413 (the model encodes past {@link fitsUnfurlPayload}), 502 (upstream
 * GitHub failure), 500 (unexpected). A directory/wildcard import degrades
 * gracefully (opens without those files), not an error.
 */
export async function resolveRepoPermalink(
  rawPath: string,
  fetchImpl: typeof fetch,
): Promise<ResolveResult> {
  const parsed = parseRepoPermalink(rawPath);
  if (!parsed.ok) {
    return { status: 400, message: parsed.message, contentType: PLAIN };
  }
  const { owner, repo, filePath, ref } = parsed.value;
  const fs = new GitHubRawFileSystemProvider(owner, repo, ref, fetchImpl);

  try {
    const entry = await resolveEntry(fs, filePath);
    if (entry === null) {
      const tried = filePath ?? DEFAULT_ENTRIES.join(" / ");
      return {
        status: 404,
        message: t("permalink.notFound.message", { source: `${owner}/${repo}@${ref}`, tried }),
        contentType: PLAIN,
      };
    }
    let encodedPayload = encodeShare(await synthesizeSharePayload(entry, fs));
    fs.assertNoFailedRead();
    if (!fitsUnfurlPayload(encodedPayload)) {
      // Without the SVG files of its `shape`s, the model may still fit: their nodes are
      // then boxes, and the reader is told (#4501).
      encodedPayload = encodeShare(
        await synthesizeSharePayload(entry, fs, { withoutShapeFiles: true }),
      );
    }
    if (!fitsUnfurlPayload(encodedPayload)) {
      // The caller would put this straight into `Location: /s?s=…`, and `/s`
      // echoes it again into the `/render?s=…` OGP image URL — both travel in a
      // request line bounded by Cloudflare's 16 KB URL limit. Refuse with a
      // diagnostic instead of emitting a link that fails as a 414 or a crawler
      // timeout, neither of which names the cause (Issue #2259).
      //
      // Degrading to a `Location: /#s=…` fragment redirect (what the client
      // does) is NOT equivalent here: per RFC 9110 §10.2.2 a Location that
      // carries its own fragment suppresses inheritance, so the incoming
      // `#krs-…` deep anchor would be silently dropped (TPL-1827). The
      // rejected alternatives are recorded on Issue #2259.
      return {
        status: STATUS_PAYLOAD_TOO_LARGE,
        message: describeUnfurlOverflow(t, `${owner}/${repo}@${ref}`, encodedPayload.length),
        contentType: PLAIN,
      };
    }
    return {
      status: 200,
      encodedPayload,
      immutable: isImmutableRef(ref),
      contentType: PLAIN,
    };
  } catch (err) {
    const upstream = (err as { upstreamStatus?: number }).upstreamStatus;
    if (typeof upstream === "number") {
      return {
        status: 502,
        message: t("permalink.upstream.message", { status: upstream }),
        contentType: PLAIN,
      };
    }
    return {
      status: 500,
      message: t("permalink.failed.message", {
        source: `${owner}/${repo}@${ref}`,
        detail: (err as Error).message,
      }),
      contentType: PLAIN,
    };
  }
}

/**
 * Pick the entry file: the explicit path if given, else the first existing
 * DEFAULT_ENTRIES name. Returns null when nothing resolves. A FileNotFound on
 * an explicit path returns null (→ 404); other errors propagate (→ 502/500).
 */
async function resolveEntry(
  fs: GitHubRawFileSystemProvider,
  filePath: string | null,
): Promise<string | null> {
  if (filePath !== null) {
    return (await fs.exists(filePath)) ? filePath : null;
  }
  for (const candidate of DEFAULT_ENTRIES) {
    if (await fs.exists(candidate)) return candidate;
  }
  return null;
}
