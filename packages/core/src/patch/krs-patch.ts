import { Parser } from "../parser/parser.js";
import type { Diagnostic, KrsNode, DeployBlock, OrganizationBlock, OrgNode } from "../types/ast.js";
import { TokenType } from "../types/tokens.js";
import type { SourceRange } from "../types/tokens.js";
import { declarationEnd, replaceDeclaration, unpairedBracket } from "./declaration-end.js";

export type PatchOperation = "append" | "replace" | "remove" | "insert-child";

type PatchResult = { ok: true; source: string } | { ok: false; error: string };

/** Minimal shape shared by KrsNode and DeployBlock for offset-based patching. */
interface LocatedNode {
  id: string;
  loc: SourceRange;
}

/**
 * Apply a structural patch to a .krs source string.
 *
 * - append:       appends `content` as a new top-level block at the end of the file
 * - replace:      finds the node with `targetNodeId` in the AST and replaces its source range
 * - remove:       finds the node with `targetNodeId` in the AST and removes its source range
 * - insert-child: inserts `content` as the last child of the node with `targetNodeId`,
 *                 automatically indenting relative to the parent's closing `}`;
 *                 a node without a block gets one
 *
 * Searches all diagram types: logical nodes (systems, services, domains), deploy blocks and
 * their child nodes, and org nodes (organizations, teams, members).
 * Returns an error if the same ID is found in more than one diagram type, or if
 * a bracket in the file has no partner or the node misses its `{`, since its range
 * may then cover other nodes.
 */
export function applyKrsPatch(
  source: string,
  operation: PatchOperation,
  targetNodeId?: string,
  content?: string,
): PatchResult {
  if (operation === "append") {
    if (!content) {
      return { ok: false, error: "content is required for append" };
    }
    // When source is empty (new file), do not prepend a newline separator.
    return { ok: true, source: source ? source + "\n" + content : content };
  }

  if (targetNodeId === undefined) {
    return { ok: false, error: `targetNodeId is required for ${operation}` };
  }

  if ((operation === "replace" || operation === "insert-child") && !content) {
    return { ok: false, error: `content is required for ${operation}` };
  }

  const unpaired = unpairedBracket(source);
  if (unpaired) {
    return {
      ok: false,
      error: `"${unpaired.value}" at line ${unpaired.loc.line} has no partner. Fix that before changing a node`,
    };
  }

  const parseResult = Parser.parse(source);
  const result = findNodeById(
    parseResult.value.systems,
    parseResult.value.services,
    parseResult.value.domains,
    parseResult.value.deploys,
    parseResult.value.organizations,
    targetNodeId,
  );

  if (result === null) {
    return { ok: false, error: `Node "${targetNodeId}" not found` };
  }
  if (result === "ambiguous") {
    return {
      ok: false,
      error: `Ambiguous targetNodeId "${targetNodeId}": id matches nodes in multiple diagram types`,
    };
  }
  const node = result;

  const start = node.loc.start.offset;
  const end = declarationEnd(source, node.loc);

  if (missesOpeningBrace(parseResult.diagnostics, node.loc)) {
    return {
      ok: false,
      error: `Node "${targetNodeId}" is missing a "{". Fix that before changing it`,
    };
  }

  if (operation === "replace") {
    return { ok: true, source: replaceDeclaration(source, node.loc, content!) };
  }

  if (operation === "insert-child") {
    if (source[node.loc.end.offset] !== "}") {
      const indent = lineIndent(source, start);
      const child = applyChildIndent(content!.trim(), indent + "  ");
      return {
        ok: true,
        source: `${source.slice(0, end)} {\n${child}\n${indent}}${source.slice(end)}`,
      };
    }

    // loc.end.offset points to the closing `}` of the parent node (inclusive).
    const closingBrace = node.loc.end.offset;
    const beforeClose = source.slice(0, closingBrace);
    const afterClose = source.slice(closingBrace); // starts with `}`

    const closingIndent = lineIndent(source, closingBrace);
    const childIndent = closingIndent + "  ";

    const indentedContent = applyChildIndent(content!.trim(), childIndent);

    // Strip trailing horizontal whitespace (the indentation of the closing `}`)
    // so we don't leave a whitespace-only line before the inserted child.
    const trimmedBeforeClose = beforeClose.replace(/[ \t]+$/, "");
    // Empty blocks (`system Foo {}`) have no newline before `}` — add one.
    const needsNewline = !trimmedBeforeClose.endsWith("\n");
    return {
      ok: true,
      source:
        trimmedBeforeClose +
        (needsNewline ? "\n" : "") +
        indentedContent +
        "\n" +
        closingIndent +
        afterClose,
    };
  }

  // operation === "remove"
  return { ok: true, source: cutRange(source, start, end) };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Whether the parser missed the `{` of the node or of one inside it. The next
 * node's block is then read as its own, so the brackets can still pair up.
 */
export function missesOpeningBrace(diagnostics: readonly Diagnostic[], loc: SourceRange): boolean {
  return diagnostics.some(
    (d) =>
      d.code === "token-type-mismatch" &&
      d.params.expected === String(TokenType.LeftBrace) &&
      d.loc !== undefined &&
      d.loc.start.offset > loc.start.offset &&
      d.loc.start.offset <= loc.end.offset,
  );
}

/** The indentation of the line that holds `offset`, up to `offset` at most. */
function lineIndent(source: string, offset: number): string {
  const line = source.slice(0, offset).split("\n").at(-1)!;
  return line.match(/^\s*/)![0];
}

/**
 * Cut `start`..`end` out of `source`. A node alone on its lines takes them with
 * it, and one of the two blank lines it stood between; what shares a line with
 * it stays on that line. No two lines are ever joined: a line that ends in a
 * comment would take the next one into it.
 */
function cutRange(source: string, start: number, end: number): string {
  const lead = source.slice(0, start).split("\n").at(-1)!;
  const before = source.slice(0, start - lead.length);
  const after = source.slice(end);
  const restOfLine = after.match(/^[ \t]*(\r?\n|$)/);

  if (lead.trim() !== "") {
    const keepsWordsApart = /^(\s|$)/.test(after);
    return before + (keepsWordsApart ? lead.trimEnd() : lead) + after;
  }
  if (!restOfLine) return before + lead + after.trimStart();

  const rest = after.slice(restOfLine[0].length);
  if (before.trim() === "") return before + rest.replace(/^([ \t]*\r?\n)+/, "");
  const betweenBlankLines =
    /\n[ \t]*\r?\n$/.test(before) && (rest === "" || /^[ \t]*\r?\n/.test(rest));
  return (betweenBlankLines ? before.replace(/[ \t]*\r?\n$/, "") : before) + rest;
}

/**
 * Normalize `content` indentation and prepend `childIndent` to every line.
 * The minimum indentation among non-empty lines is stripped first so that
 * content pasted with arbitrary leading whitespace is handled correctly.
 */
function applyChildIndent(content: string, childIndent: string): string {
  const lines = content.split("\n");
  const nonEmptyLines = lines.filter((l) => l.trim());
  if (nonEmptyLines.length === 0) return content;

  const minIndentLen = Math.min(...nonEmptyLines.map((l) => (l.match(/^(\s*)/)?.[1] ?? "").length));
  return lines
    .map((line) => (line.trim() ? childIndent + line.slice(minIndentLen) : ""))
    .join("\n");
}

/**
 * Search across all diagram types. Returns "ambiguous" if the same ID is found in more
 * than one diagram type (logical / deploy / org), null if not found at all.
 */
function findNodeById(
  systems: KrsNode[],
  services: KrsNode[],
  domains: KrsNode[],
  deploys: DeployBlock[],
  organizations: OrganizationBlock[],
  id: string,
): LocatedNode | null | "ambiguous" {
  const logicalMatch = findInLogical([...systems, ...services, ...domains], id);
  const deployMatch = findInDeploys(deploys, id);
  const orgMatch = findInOrgs(organizations, id);

  const matches = [logicalMatch, deployMatch, orgMatch].filter((m): m is LocatedNode => m !== null);
  if (matches.length === 0) return null;
  if (matches.length > 1) return "ambiguous";
  return matches[0];
}

function findInLogical(roots: KrsNode[], id: string): LocatedNode | null {
  for (const root of roots) {
    const found = searchNode(root, id);
    if (found !== null) return found;
  }
  return null;
}

function findInDeploys(deploys: DeployBlock[], id: string): LocatedNode | null {
  for (const deploy of deploys) {
    if (deploy.id === id) return deploy;
    for (const node of deploy.nodes) {
      if (node.id === id) return node;
    }
  }
  return null;
}

function findInOrgs(organizations: OrganizationBlock[], id: string): LocatedNode | null {
  for (const org of organizations) {
    if (org.id === id) return org;
    for (const team of org.teams) {
      const found = searchOrgNode(team, id);
      if (found !== null) return found;
    }
  }
  return null;
}

function searchNode(node: KrsNode, id: string): KrsNode | null {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = searchNode(child, id);
    if (found !== null) return found;
  }
  return null;
}

function searchOrgNode(node: OrgNode, id: string): LocatedNode | null {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = searchOrgNode(child, id);
    if (found !== null) return found;
  }
  return null;
}
