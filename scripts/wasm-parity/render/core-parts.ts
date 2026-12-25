// The parts of a core checkout the units need, from its loaded modules.
import type { CoreParts, PortFrame } from "./units.ts";

interface Registry {
  getRegisteredShapeNames(): string[];
  getShapePortFrame(name: string): ((width: number, height: number) => PortFrame) | undefined;
}

/** `registry` must have its built-in shapes: they register when `renderer/shapes.ts` loads. */
export function corePartsOf(
  ports: { BBOX_PORT_FRAME: PortFrame },
  registry: Registry,
  resolveStyles: (nodes: never[], sheets: never[]) => object,
): CoreParts {
  const shapes = registry.getRegisteredShapeNames().flatMap((name) => {
    const frame = registry.getShapePortFrame(name);
    return frame ? [[name, frame] as const] : [];
  });
  return {
    bbox: ports.BBOX_PORT_FRAME,
    shapes: new Map(shapes),
    blankStyles: { ...resolveStyles([], []) },
    layoutOf: (draw) => {
      placed.last = undefined;
      draw();
      if (placed.last === undefined) throw new Error("render() did not call layout()");
      return placed.last;
    },
  };
}

/**
 * The source of `compile/compile-diff.ts` with its functions answering at once: they wait
 * for nothing but the two files, which `fs.resolve()` of the unit has already.
 */
export function diffAtOnce(source: string): string {
  const files = "new ImportResolver(fs)";
  if (source.split(files).length !== 3)
    throw new Error("compile-diff.ts reads its files otherwise");
  return source
    .replaceAll(files, "fs")
    .replace(/\b(?:async|await) /g, "")
    .replace(/\bPromise\.(?:all|resolve)\(/g, "((value) => value)(");
}

/** Where a `layout()` changed by `keepLayouts` leaves its answer. */
const placed: { last: unknown } = ((
  globalThis as { __karasuPlaced?: { last: unknown } }
).__karasuPlaced ??= { last: undefined });

/**
 * The source of `renderer/layout.ts`, with `layout()` leaving a copy of its answer:
 * `render()` returns the SVG only, and goes on changing the placement it draws.
 */
export function keepLayouts(source: string): string {
  const head = /function layout\(/g;
  if (source.match(head)?.length !== 1) throw new Error("layout.ts has no single layout()");
  return `${source.replace(head, "function layout__original(")}
function layout(...args) {
  const answer = layout__original(...args);
  globalThis.__karasuPlaced.last = structuredClone(answer);
  return answer;
}
`;
}
