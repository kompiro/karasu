/** Calls `callback` when the visitor comes back to this tab. Returns the end of it. */
export function onTabShown(callback: () => void): () => void {
  const check = () => {
    if (document.visibilityState === "visible") callback();
  };
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}
