/**
 * Validators for messages received from the webview over `onDidReceiveMessage`.
 *
 * The webview is a trust boundary: although it is sandboxed, the messages it
 * posts cross into the extension-host process. A buggy or compromised webview
 * (or a future webview change) can send unknown message types, non-numeric
 * request ids, or hostile URLs. `parseWebviewMessage` lets the message handler
 * treat every incoming payload as tainted and reject anything that does not
 * match the protocol's shape. The paths a message carries are only checked to
 * be strings here; `host-files.ts` decides whether they may be read.
 *
 * Kept free of any `vscode` import so it can be unit-tested without mocking
 * the extension host.
 */

import { isSafeLinkUrl, type DeclaredPath } from "@karasu-tools/core";
import {
  MAX_WRITE_LENGTH,
  type HostFsOp,
  type WebviewMessage,
} from "@karasu-tools/app/vscode-webview-protocol";

const FS_OPS: readonly HostFsOp[] = ["readFile", "readDir", "exists", "documentStatus"];

/**
 * True when `url` is a well-formed string with a scheme allowed for
 * `vscode.env.openExternal`. Delegates to core's canonical link-scheme
 * allowlist (`isSafeLinkUrl`, see `packages/core/src/parser/link-url.ts`) —
 * the same list the viewer uses to decide which links to render — so a link
 * can never render in the panel yet be rejected on click, or vice versa.
 * Rejecting `file:`, `javascript:`, and custom-protocol URLs prevents a
 * hostile webview message from opening them through the extension host.
 */
export function isAllowedExternalUrl(url: unknown): url is string {
  return typeof url === "string" && isSafeLinkUrl(url);
}

/**
 * True when `value` is a usable node id: a non-empty string. A non-string
 * value (e.g. a number posted by a buggy webview) must be rejected at the
 * trust boundary rather than asserted away by a type annotation.
 */
export function isNodeId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * A node's full path (`DeclaredPath`): which tree it walks, and one id per
 * step. A step may be empty, as the parser accepts `service ""`.
 */
function isDeclaredPath(value: unknown): value is DeclaredPath {
  if (typeof value !== "object" || value === null) return false;
  const { tree, segments } = value as Record<string, unknown>;
  return (
    (tree === "model" || tree === "org") &&
    Array.isArray(segments) &&
    segments.length > 0 &&
    segments.every((segment) => typeof segment === "string")
  );
}

/** A request id the host can echo back: a positive safe integer. */
function isRequestId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isBoundedString(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_WRITE_LENGTH;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * The message the webview posted, rebuilt from the fields the protocol names,
 * or `null` when it does not match any message (#3312). Rebuilding rather than
 * casting drops any extra field a hostile webview attached.
 */
export function parseWebviewMessage(data: unknown): WebviewMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  switch (m.type) {
    case "ready":
      return { type: "ready" };
    case "fs":
      if (!isRequestId(m.id) || !isNonEmptyString(m.path)) return null;
      if (m.op === "writeFile") {
        // A write carries the whole new text; bound it, and the base it was
        // computed from, so a hostile page cannot hand the host gigabytes.
        if (!isBoundedString(m.content)) return null;
        if (m.base !== undefined && !isBoundedString(m.base)) return null;
        return {
          type: "fs",
          id: m.id,
          op: "writeFile",
          path: m.path,
          content: m.content,
          base: m.base,
        };
      }
      if (!FS_OPS.includes(m.op as HostFsOp)) return null;
      return { type: "fs", id: m.id, op: m.op as HostFsOp, path: m.path };
    case "revealNode":
      if (!isNodeId(m.nodeId) || !isNonEmptyString(m.filePath)) return null;
      if (m.path === undefined) {
        return { type: "revealNode", nodeId: m.nodeId, filePath: m.filePath };
      }
      if (!isDeclaredPath(m.path)) return null;
      return {
        type: "revealNode",
        nodeId: m.nodeId,
        filePath: m.filePath,
        path: { tree: m.path.tree, segments: [...m.path.segments] },
      };
    case "openExternal":
      if (!isAllowedExternalUrl(m.url)) return null;
      return { type: "openExternal", url: m.url };
    default:
      return null;
  }
}
