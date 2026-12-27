import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Parser, applyKrsPatch, declarationEnd, unpairedBracket } from "@karasu-tools/core";
import type { KrsNode } from "@karasu-tools/core";
import { fileArgumentOrExit } from "./path-arg.js";
import { readStdin } from "./stdin.js";

/**
 * Apply stdin .krs content to an existing .krs file.
 *
 * For each top-level block in stdin:
 *   - If a node with the same ID already exists in the target file → replace it
 *   - Otherwise → append it at the end of the file
 *
 * If the target file does not exist, it is created with the stdin content.
 * Exits with 1 and writes nothing when a bracket of the file or of stdin has no
 * partner: where a node ends is then a guess. Exits with 1 when a node could not
 * be replaced for another reason; the others are still applied.
 */
export async function apply(targetFile: string): Promise<void> {
  // Check the target before reading stdin, so a directory is reported as such
  // even when stdin is empty.
  const kind = fileArgumentOrExit(targetFile, ".krs file");
  if (kind === undefined) return;
  const incoming = await readStdin();

  if (!incoming.trim()) {
    process.stderr.write("Error: stdin is empty — pipe translated .krs content to apply\n");
    process.exit(1);
    return; // unreachable in production; allows process.exit to be mocked in tests
  }

  const targetPath = resolve(targetFile);
  const existing = kind === "file" ? readFileSync(targetPath, "utf-8") : "";

  for (const [name, text] of [
    [targetFile, existing],
    ["stdin", incoming],
  ]) {
    const unpaired = unpairedBracket(text);
    if (unpaired) {
      process.stderr.write(
        `Error: ${name}: "${unpaired.value}" at line ${unpaired.loc.line} has no partner. Nothing was applied\n`,
      );
      process.exit(1);
      return; // unreachable in production; allows process.exit to be mocked in tests
    }
  }

  let complete = true;
  const result = applyIncoming(existing, incoming, (warning) => {
    complete = false;
    process.stderr.write(warning);
  });
  writeFileSync(targetPath, result, "utf-8");
  if (!complete) process.exit(1);
}

/**
 * Apply incoming .krs blocks to an existing source string.
 * Exported for unit testing.
 */
export function applyIncoming(
  existing: string,
  incoming: string,
  warn: (warning: string) => void = (warning) => process.stderr.write(warning),
): string {
  // Parse the incoming content to find all top-level block IDs
  const incomingParsed = Parser.parse(incoming);
  const incomingTopLevel = [
    ...incomingParsed.value.systems,
    ...incomingParsed.value.services,
    ...incomingParsed.value.domains,
    ...incomingParsed.value.deploys,
  ];

  // Top-level infra (database / queue / storage) is not a target of the per-node
  // structured merge (krs-patch resolves ids in the logical/deploy/org trees, not
  // the infra collections). When the incoming output carries such a block, append
  // the whole content verbatim so paired blocks stay together — notably
  // `translate --from db`, which emits a `database` block plus a provisional
  // `domain` scaffold sharing the same id that must land side by side.
  const incomingHasTopLevelInfra =
    incomingParsed.value.databases.length > 0 ||
    incomingParsed.value.queues.length > 0 ||
    incomingParsed.value.storages.length > 0;

  if (incomingTopLevel.length === 0 || incomingHasTopLevelInfra) {
    // No recognizable structured top-level nodes (or infra present) — append as-is
    const result = applyKrsPatch(existing, "append", undefined, incoming);
    return result.ok ? result.source : existing;
  }

  // Parse existing file to know which IDs are already present (including system children)
  const existingParsed = Parser.parse(existing);
  const existingIds = new Set<string>([
    ...existingParsed.value.systems.map((n) => n.id),
    ...existingParsed.value.services.map((n) => n.id),
    ...existingParsed.value.domains.map((n) => n.id),
    ...existingParsed.value.deploys.map((d) => d.id),
  ]);
  for (const system of existingParsed.value.systems) {
    collectDescendantIds(system.children, existingIds);
  }

  // Extract individual top-level blocks from incoming source using loc offsets
  // and apply each one independently
  let current = existing;

  for (const node of incomingTopLevel) {
    const blockContent = declarationText(incoming, node);

    if (!existingIds.has(node.id)) {
      // Append as a new top-level block
      const appendResult = applyKrsPatch(current, "append", undefined, blockContent);
      if (appendResult.ok) {
        current = appendResult.source;
        // Track the newly added ID so subsequent blocks don't try to append it again
        existingIds.add(node.id);
      }
      continue;
    }

    // Node exists in target — for system nodes, check whether all incoming children
    // already exist in the target. If so, replace each child individually to preserve
    // sibling nodes (e.g. manually-added services) absent from the incoming content.
    const asSystem = incomingParsed.value.systems.find((s) => s.id === node.id);
    if (asSystem && allChildrenExistIn(asSystem.children, existingIds)) {
      for (const child of asSystem.children) {
        const childContent = declarationText(incoming, child);
        const replaceResult = applyKrsPatch(current, "replace", child.id, childContent);
        if (replaceResult.ok) {
          current = replaceResult.source;
        } else {
          warn(`Warning: could not replace node "${child.id}": ${replaceResult.error}\n`);
        }
      }
      continue;
    }

    // Replace the existing node wholesale
    const replaceResult = applyKrsPatch(current, "replace", node.id, blockContent);
    if (replaceResult.ok) {
      current = replaceResult.source;
    } else {
      warn(`Warning: could not replace node "${node.id}": ${replaceResult.error}\n`);
    }
  }

  return current;
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function declarationText(source: string, { loc }: Pick<KrsNode, "loc">): string {
  return source.slice(loc.start.offset, declarationEnd(source, loc));
}

/** Recursively adds the IDs of all descendant nodes to the given set. */
function collectDescendantIds(nodes: KrsNode[], ids: Set<string>): void {
  for (const node of nodes) {
    ids.add(node.id);
    collectDescendantIds(node.children, ids);
  }
}

/** Returns true when every child ID in the incoming list already exists in the target. */
function allChildrenExistIn(children: KrsNode[], existingIds: Set<string>): boolean {
  return children.every((child) => existingIds.has(child.id));
}
