// Models an independent review wrote, each with a rule no other input reached (#4257).
import { InMemoryFileSystemProvider } from "../../../packages/core/src/fs/in-memory-provider.ts";
import {
  compile,
  renderEntityView,
} from "../../../packages/core/src/compile/compile.ts";
import { compileSystemDiff } from "../../../packages/core/src/compile/compile-diff.ts";
import type { DisplayMode } from "../../../packages/core/src/renderer/layout-types.ts";

export interface ReviewedCase {
  /** Its name, by which `reviewed-changes.ts` changes the call of some. */
  name?: string;
  /** The rule: `from` in `file` of the core, which `to` would break. */
  file: string;
  from: string;
  to: string;
  krs: string;
  style?: string;
  /** The model this one is compared with; `rev`: the other way round. */
  before?: string;
  rev?: boolean;
  /** The entity whose view is drawn. */
  entity?: string[];
  /** The viewer's settings, with lists for sets. */
  options: Record<string, unknown>;
}

const SETS = ["collapsedCategories", "collapsedGroups", "expandedContainers"];

export async function drawReviewed(reviewed: ReviewedCase): Promise<void> {
  const { krs, style = "", before, rev, entity } = reviewed;
  const options = Object.fromEntries(
    Object.entries(reviewed.options).map(([name, value]) => [
      name,
      SETS.includes(name) ? new Set(value as string[]) : value,
    ]),
  );
  if (entity !== undefined) {
    renderEntityView(
      krs,
      entity,
      style,
      reviewed.options.displayMode as DisplayMode | undefined,
    );
    return;
  }
  if (before === undefined) {
    compile(krs, { ...options, styleSource: style });
    return;
  }
  const fs = new InMemoryFileSystemProvider();
  const styled = '@import "../s.krs.style"\n';
  await fs.writeFile("b/index.krs", styled + before);
  await fs.writeFile("a/index.krs", styled + krs);
  await fs.writeFile("s.krs.style", style);
  const [beforeEntryPath, afterEntryPath] = rev
    ? ["a/index.krs", "b/index.krs"]
    : ["b/index.krs", "a/index.krs"];
  await compileSystemDiff({ ...options, beforeEntryPath, afterEntryPath, fs });
}
