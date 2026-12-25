import type { DOMElement } from "ink";
import { type RefObject, useCallback, useEffect, useState } from "react";
import { addInkLayoutListener } from "../utils/inkLayoutListener.js";

export type Position = {
  /**
   * Column position (x-coordinate) in terminal cells.
   */
  col: number;
  /**
   * Row position (y-coordinate) in terminal cells.
   */
  row: number;
  /**
   * Element width in terminal cells.
   */
  width: number;
  /**
   * Element height in terminal cells.
   */
  height: number;
  /**
   * Application width in terminal cells.
   */
  appWidth: number;
  /**
   * Application height in terminal cells.
   */
  appHeight: number;
};

/**
 * Compute the position and dimensions of a mounted element from the current
 * Yoga layout. This is always in sync with the layout Ink renders from.
 */
export function computePosition(node: DOMElement | null): Position | undefined {
  if (!node?.yogaNode) {
    return undefined;
  }

  // Calculate absolute position by traversing up the tree
  let col = 0;
  let row = 0;
  let appWidth = 0;
  let appHeight = 0;
  let currentNode: DOMElement | undefined = node;

  while (currentNode) {
    if (currentNode.yogaNode) {
      col += currentNode.yogaNode.getComputedLeft();
      row += currentNode.yogaNode.getComputedTop();
      appWidth = currentNode.yogaNode.getComputedWidth();
      appHeight = currentNode.yogaNode.getComputedHeight();
    }

    currentNode = currentNode.parentNode;
  }

  return {
    col,
    row,
    width: node.yogaNode.getComputedWidth(),
    height: node.yogaNode.getComputedHeight(),
    appWidth,
    appHeight,
  };
}

/**
 * Get the current position and dimensions of a mounted component in terminal cells.
 *
 * @param ref - React ref pointing to a Box component
 * @returns Position object with col, row, width, and height
 */
const usePosition = (
  ref: RefObject<DOMElement | null>,
): Position | undefined => {
  const [position, setPosition] = useState<Position | undefined>(undefined);

  const updatePosition = useCallback(() => {
    const newPosition = computePosition(ref.current);
    if (!newPosition) {
      return;
    }

    setPosition((previousPosition) => {
      // Only update if position actually changed to avoid unnecessary re-renders
      if (
        !previousPosition ||
        previousPosition.col !== newPosition.col ||
        previousPosition.row !== newPosition.row ||
        previousPosition.width !== newPosition.width ||
        previousPosition.height !== newPosition.height ||
        previousPosition.appWidth !== newPosition.appWidth ||
        previousPosition.appHeight !== newPosition.appHeight
      ) {
        return newPosition;
      }

      return previousPosition;
    });
  }, [ref]);

  // Calculate position after every render
  // This captures layout changes caused by the component's own re-renders
  useEffect(() => {
    updatePosition();
  });

  // Layout can also change without this component re-rendering (a sibling or
  // parent changes, or the terminal is resized), so recompute on every layout
  // pass of the app.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    return addInkLayoutListener(node, updatePosition);
  }, [ref, updatePosition]);

  return position;
};

export default usePosition;
