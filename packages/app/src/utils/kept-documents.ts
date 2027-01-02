import { documentLinksOf, Parser } from "@karasu-tools/core";

/** What one model links to, and whether it parsed without an error. */
function readModel(path: string, content: string): { documents: string[]; broken: boolean } {
  try {
    const { value, diagnostics } = Parser.parse(content, path);
    return {
      documents: documentLinksOf(value).map(({ document }) => document.path),
      broken: diagnostics.some((d) => d.severity === "error"),
    };
  } catch {
    return { documents: [], broken: true };
  }
}

/**
 * The documents of `previous` to keep although `karasu serve` no longer sends them
 * (`next`): it sends what the models link to, and an error in a half-edited model can hide
 * its links. The open document stays then, as the last valid diagram does. One that a
 * model still links to is gone from the disk, and is not kept.
 */
export function keptDocuments(
  next: ReadonlyMap<string, string>,
  previous: ReadonlyMap<string, string>,
): Map<string, string> {
  const absent = [...previous].filter(([path]) => path.endsWith(".md") && !next.has(path));
  if (absent.length === 0) return new Map();
  const models = [...next]
    .filter(([path]) => path.endsWith(".krs"))
    .map(([path, content]) => readModel(path, content));
  if (!models.some((model) => model.broken)) return new Map();
  const linked = new Set(models.flatMap((model) => model.documents));
  return new Map(absent.filter(([path]) => !linked.has(path)));
}
