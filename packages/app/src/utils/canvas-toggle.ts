import type { CategoryId } from "@karasu-tools/core";

interface CanvasToggles {
  onCategoryToggle?: (category: CategoryId) => void;
  onGroupToggle?: (groupId: string) => void;
  onExpandToggle?: (serviceId: string) => void;
}

/** Answers a press on a ⊕/⊖ of the diagram; `false` when `target` is in none that acts. */
export function pressCanvasToggle(target: Element, toggles: CanvasToggles): boolean {
  const { onCategoryToggle, onGroupToggle, onExpandToggle } = toggles;
  const valueOf = (name: string) => target.closest(`[${name}]`)?.getAttribute(name);

  // On an open category, or on the stub of a collapsed one (#1821).
  const category = valueOf("data-collapse-category");
  if (onCategoryToggle && (category === "external" || category === "infra")) {
    onCategoryToggle(category);
    return true;
  }
  // On the frame of a group, by the key of the group (#1858).
  const groupId = valueOf("data-collapse-group");
  if (onGroupToggle && groupId) {
    onGroupToggle(groupId);
    return true;
  }
  // On a service, or on the frame of one that is expanded in place (#1921).
  const serviceId = valueOf("data-expand-node");
  if (onExpandToggle && serviceId) {
    onExpandToggle(serviceId);
    return true;
  }
  return false;
}
