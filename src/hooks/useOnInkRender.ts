import { type DOMElement, useApp } from "ink";
import { type RefObject, useEffect } from "react";
import { addInkLayoutListener } from "../utils/inkLayoutListener.js";

/**
 * Runs `listener` after every frame Ink writes for the app that contains
 * `ref`: on every commit anywhere in the app and on terminal resize.
 *
 * Ink throttles its output, so the frame is written later than the layout
 * pass that triggers it. Listeners paint relative to the cursor, so they wait
 * for that write; otherwise they would paint against the previous frame.
 */
export function useOnInkRender(
  ref: RefObject<DOMElement | null>,
  listener: () => void,
): void {
  const { waitUntilRenderFlush } = useApp();

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    let active = true;
    let latestPass = 0;
    const removeListener = addInkLayoutListener(node, () => {
      const pass = ++latestPass;
      // If another layout pass happened while waiting, the layout no longer
      // matches the frame this wait was for, and a listener that reads it
      // would paint in the wrong place. That later pass runs the listener
      // once its own frame is written.
      const run = () => {
        if (active && pass === latestPass) listener();
      };
      void waitUntilRenderFlush().then(run, run);
    });

    return () => {
      active = false;
      removeListener();
    };
  }, [ref, listener, waitUntilRenderFlush]);
}
