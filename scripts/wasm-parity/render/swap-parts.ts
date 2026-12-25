import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../../..");
export const PORT = join(ROOT, "packages/core-wasm/src/index.js");
const ICONS = join(ROOT, "packages/core/src/shapes/shape-registry.ts");

/** Code of a module that has `setIcons`. The port has the icons of core; it is given those a test registers. */
export const iconsForPort = `
import * as registry from ${JSON.stringify(ICONS)};
const iconsNow = () =>
  registry.getRegisteredShapeNames().flatMap((name) => registry.getIconDef(name) ?? []);
const iconsOfCore = new Set(iconsNow());
const giveIcons = () => setIcons(iconsNow().filter((icon) => !iconsOfCore.has(icon)));
`;

/** These look inside the TypeScript placement: they count or intercept calls the port does not make. */
export const LOOK_INSIDE = [
  "**/aspect-search-corpus.test.ts",
  "**/collapse-corpus.test.ts",
  "**/routing-corpus.test.ts",
];
