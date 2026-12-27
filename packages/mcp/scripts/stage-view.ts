/**
 * Puts the diagram where the Worker's entry imports it (`build:view`): the
 * page `packages/app`'s `build:mcp-view` wrote, and a hash of it. The hash goes
 * into the diagram's `ui://` address, because a host may keep showing the page
 * it once read from an address (#4285).
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

export function stageView(built: string, outDir: string): string {
  const html = readFileSync(built);
  const hash = createHash("sha256").update(html).digest("hex").slice(0, 12);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "view.html"), html);
  writeFileSync(join(outDir, "view-hash.txt"), hash);
  return hash;
}

if (import.meta.main) {
  const hash = stageView(resolve(ROOT, "../app/dist-mcp/view.html"), join(ROOT, "view"));
  process.stdout.write(`Staged the diagram ${hash}\n`);
}
