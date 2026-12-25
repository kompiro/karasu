import { applyKrsPatch, Parser } from "@karasu-tools/core";

/**
 * Puts each part (one or more top-level `domain` blocks) in the place of the
 * domain with the same id in `krs`. A host without subagents or a file system
 * digs one domain at a time, so the merge that `reverse-architecture` leaves to
 * a script of the agent's own is done here, and in the view for the drawing.
 */
export function assemble(krs: string, parts: readonly string[] = []): string {
  let model = krs;
  parts.forEach((part, i) => {
    const { domains } = Parser.parse(part).value;
    if (domains.length === 0) {
      throw new Error(`parts[${i}] has no top-level domain block`);
    }
    for (const domain of domains) {
      const block = part.slice(domain.loc.start.offset, domain.loc.end.offset + 1);
      const patched = applyKrsPatch(model, "replace", domain.id, block);
      if (!patched.ok) {
        throw new Error(
          `parts[${i}]: domain ${domain.id} is not in krs. Declare it there first, inside its service.`,
        );
      }
      model = patched.source;
    }
  });
  return model;
}
