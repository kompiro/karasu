import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

// `packages/i18n/src/diagnostics/` holds one file per rule family (#3929), joined
// with object spreads. A spread keeps the last of two equal keys without an
// error, so a message or a renderer written in two families would leave one of
// them unused.
const DIR = join(import.meta.dirname, "../../packages/i18n/src/diagnostics");

const families = await Promise.all(
  readdirSync(DIR).map(
    async (file) => (await import(pathToFileURL(join(DIR, file)).href)) as Record<string, object>,
  ),
);

describe("diagnostic families", () => {
  it.each(["En", "Ja", "Warnings", "Diagnostics"])("hold each key of *%s once", (suffix) => {
    const keys = families.flatMap((family) =>
      Object.entries(family)
        .filter(([name]) => name.endsWith(suffix))
        .flatMap(([, entries]) => Object.keys(entries)),
    );
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });
});
