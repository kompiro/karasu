import { useCallback, useRef, useState } from "react";

/** Adds or removes `item`, or leaves it as `present` says, as `classList.toggle` does. */
export type ToggleItem<T extends string> = (item: T, present?: boolean) => void;

/**
 * A collapsed-id set with the three idioms the system view's collapse axes share
 * (Issue #1876): a clone-before-mutate `toggle`, a `replace` that swaps the whole
 * set (for the bulk Collapse-all / Expand-all toggle, #1872), and a stable sorted
 * `key` string for the recompile debounce dependency. Extracted from the
 * near-identical `collapsedCategories` (#1821) and `collapsedGroups` (#1858)
 * blocks in `useSystemView`.
 *
 * `T extends string` so the ids sort and join deterministically into `key`.
 *
 * `single` (#1921) enforces an at-most-one invariant: toggling a new id clears
 * any other member first, so the set never holds more than one element. Used by
 * the in-place expansion axis, where expanding a second container collapses the
 * first (keeping the scoped-glance node budget bounded — TPL-1223).
 *
 * `key` is exposed as a lazy getter, not an eagerly-memoized field: consumers
 * that only read `set` / `toggle` (e.g. `useOrgView`) never pay the sort+join,
 * while consumers that read it (`useSystemView`'s three axes) still get the same
 * stable string, computed once per `set` identity and cached in a ref.
 */
export function useCollapsibleSet<T extends string>(
  single = false,
): {
  /** The current collapsed set. */
  set: ReadonlySet<T>;
  /**
   * Add `item` if absent, remove it if present (clone-before-mutate). With `present`, it
   * ends in the set or out of it however often that is asked for (#4479).
   */
  toggle: ToggleItem<T>;
  /** Replace the whole set — empty when `items` is omitted (expand-all). */
  replace: (items?: Iterable<T>) => void;
  /** Sorted, comma-joined ids — a stable string key for effect dependencies. */
  readonly key: string;
} {
  const [set, setSet] = useState<ReadonlySet<T>>(new Set());
  const toggle = useCallback(
    (item: T, present?: boolean) => {
      setSet((prev) => {
        if (present === prev.has(item)) return prev;
        const next = new Set(prev);
        if (next.has(item)) next.delete(item);
        else {
          if (single) next.clear();
          next.add(item);
        }
        return next;
      });
    },
    [single],
  );
  const replace = useCallback((items?: Iterable<T>) => {
    setSet(new Set(items));
  }, []);

  // Cache the sorted key per `set` identity so repeated reads within a render
  // don't recompute, and unread renders cost nothing (the getter isn't invoked).
  const keyCache = useRef<{ set: ReadonlySet<T>; key: string } | null>(null);
  return {
    set,
    toggle,
    replace,
    get key(): string {
      if (keyCache.current?.set !== set) {
        keyCache.current = { set, key: [...set].sort().join(",") };
      }
      return keyCache.current.key;
    },
  };
}
