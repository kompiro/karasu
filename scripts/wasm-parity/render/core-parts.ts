// The parts of a core checkout the units need, from its loaded modules.
import type { CoreParts, PortFrame } from "./units.ts";

interface Registry {
  getRegisteredShapeNames(): string[];
  getShapePortFrame(name: string): ((width: number, height: number) => PortFrame) | undefined;
}

/** `registry` must have its built-in shapes: they register when `renderer/shapes.ts` loads. */
export function corePartsOf(ports: { BBOX_PORT_FRAME: PortFrame }, registry: Registry): CoreParts {
  const shapes = registry.getRegisteredShapeNames().flatMap((name) => {
    const frame = registry.getShapePortFrame(name);
    return frame ? [[name, frame] as const] : [];
  });
  return { bbox: ports.BBOX_PORT_FRAME, shapes: new Map(shapes) };
}
