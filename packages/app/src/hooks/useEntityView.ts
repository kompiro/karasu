import {
  resolveContainerChain,
  type EntityViewCompileResult,
  type SystemCompileResult,
  type SystemNode,
} from "@karasu-tools/core";
import { useMemo, useRef, useState } from "react";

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
      /**
       * Takes note of a compile of the level `key` that is going to be shown, unless it
       * has errors. Returns whether it did.
       */
      remember(key: string, compiled: Compiled): boolean {
        if (hasErrors(compiled)) return false;
        last.current = { key, view: compiled.entityView };
        return true;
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
      /**
       * The picture to export for the one on screen: with no domain folded (#4541). Asked
       * of the last compile, as an edit inside a folded domain can leave `svg` as it was.
       */
      exportOf(svg: string): string {
        const view = last.current?.view;
        return (view?.svg === svg && view.folds?.renderUnfolded()) || svg;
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

const isSameLevel = (a: readonly string[] | null, b: readonly string[]) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether the level on `viewPath` has an entity view: what the toggle and the
 * shared link ask. The model answers it while the drawing on screen is still of
 * the level before. Once it is of this level, the drawing answers: an error can
 * leave it with entities that the model has lost, or without those the model has
 * gained, and then the toggle would show nothing.
 */
export function useHasEntityView(
  systems: readonly SystemNode[],
  viewPath: readonly string[],
  /** The level that the drawing on screen is of; `null` when it is another file's. */
  drawnLevel: readonly string[] | null,
  entityView: EntityViewCompileResult | undefined,
): boolean {
  return useMemo(() => {
    if (isSameLevel(drawnLevel, viewPath)) return entityView !== undefined;
    return ownsEntities(systems, viewPath);
  }, [systems, viewPath, drawnLevel, entityView]);
}

/**
 * Whether the pane shows the entity view, given whether the reader has it on. A
 * link can turn it on or off and change the level at once; the drawing is then of
 * the level before until the next one compiles, and the pane stays as it was, so
 * that no other drawing of that level shows in between.
 */
export function useIsEntityViewDrawn(
  isOpen: boolean,
  drawing: {
    viewPath: readonly string[];
    /** The level on screen, as in `useHasEntityView`; left out when it always is `viewPath`. */
    svgViewPath?: readonly string[] | null;
  },
): boolean {
  const { viewPath, svgViewPath = viewPath } = drawing;
  const level = JSON.stringify(viewPath);
  const isSettled = isSameLevel(svgViewPath, viewPath);
  const [last, setLast] = useState({ level, isOpen, isDrawn: isOpen });
  const isDrawn =
    !isSettled && (last.level !== level || last.isOpen === isOpen) ? last.isDrawn : isOpen;
  if (last.level !== level || last.isOpen !== isOpen || last.isDrawn !== isDrawn)
    setLast({ level, isOpen, isDrawn });
  return isDrawn;
}
