import {
  resolveContainerChain,
  type EntityViewCompileResult,
  type SystemCompileResult,
  type SystemNode,
} from "@karasu-tools/core";
import { useMemo, useRef } from "react";

/** What a system compile says about the entity view of its level. */
type Compiled = Pick<SystemCompileResult, "diagnostics" | "entityView">;

/** The list shown under the entity view: its own, or the project's while there is none. */
const findingsOf = ({ entityView, diagnostics }: Compiled) =>
  entityView?.diagnostics ?? diagnostics;

const hasErrors = (compiled: Compiled) =>
  findingsOf(compiled).some(({ severity }) => severity === "error");

/**
 * Which entity view to show for a compile (#4533). As the usecase view does, it
 * keeps the last drawing of a level while the project has errors. It is remembered
 * apart from that one, because in a compare the two can disagree: this is the
 * "after" side alone, so an error on the "before" side does not hold it back.
 */
export function useLastEntityView() {
  const last = useRef<{ key: string; view: EntityViewCompileResult | undefined } | null>(null);
  return useMemo(
    () => ({
      /** Takes note of a compile of the level `key` that is going to be shown. */
      remember(key: string, compiled: Compiled): void {
        if (!hasErrors(compiled)) last.current = { key, view: compiled.entityView };
      },
      /**
       * The view to show for `compiled`. With errors it is the last drawing of the
       * level, under the findings of now. A level that was never drawn is left empty.
       */
      shown(key: string, compiled: Compiled): EntityViewCompileResult | undefined {
        if (!hasErrors(compiled)) return compiled.entityView;
        const kept =
          last.current?.key === key
            ? last.current.view
            : compiled.entityView && { ...compiled.entityView, svg: "" };
        return kept && { ...kept, diagnostics: findingsOf(compiled) };
      },
    }),
    [],
  );
}

/** Whether `viewPath` names a domain that owns entities, in the model as compiled. */
function ownsEntities(systems: readonly SystemNode[], viewPath: readonly string[]): boolean {
  const container = resolveContainerChain(systems, [...viewPath])?.ancestorChain.at(-1);
  return container?.kind === "domain" && container.children.some(({ kind }) => kind === "entity");
}

/**
 * Whether the level on `viewPath` has an entity view: what the toggle and the
 * shared link ask. The model answers it, and not the drawing, which is of the
 * level before while the next one compiles. An error can take the entities out of
 * the model while their last drawing, of this level, is still shown.
 */
export function useHasEntityView(
  systems: readonly SystemNode[],
  viewPath: readonly string[],
  /** The level that the drawing on screen is of; `null` when it is another file's. */
  drawnLevel: readonly string[] | null,
  entityView: EntityViewCompileResult | undefined,
): boolean {
  return useMemo(() => {
    const isDrawn =
      entityView !== undefined && JSON.stringify(drawnLevel) === JSON.stringify(viewPath);
    return isDrawn || ownsEntities(systems, viewPath);
  }, [systems, viewPath, drawnLevel, entityView]);
}
