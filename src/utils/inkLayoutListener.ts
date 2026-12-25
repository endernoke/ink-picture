import type { DOMElement } from "ink";

/**
 * Subscribes to layout passes of the Ink app that contains `node`.
 *
 * Ink calls these listeners right after it recomputes the Yoga layout: on
 * every React commit anywhere in the app and on terminal resize, in every
 * React build. It is the mechanism behind Ink's own `useBoxMetrics`, but the
 * `addLayoutListener` helper is not exported, so the listener set on the root
 * node is used directly.
 */
export function addInkLayoutListener(
  node: DOMElement,
  listener: () => void,
): () => void {
  let root = node;
  while (root.parentNode) {
    root = root.parentNode;
  }
  if (root.nodeName !== "ink-root") {
    return () => {};
  }

  root.internal_layoutListeners ??= new Set();
  root.internal_layoutListeners.add(listener);

  return () => {
    root.internal_layoutListeners?.delete(listener);
  };
}
