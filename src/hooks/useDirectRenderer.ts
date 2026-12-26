import type { DOMElement } from "ink";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cursorForward, cursorUp } from "../utils/ansiEscapes.js";
import bgColorize from "../utils/bgColorize.js";
import { addInkLayoutListener } from "../utils/inkLayoutListener.js";
import { useOnInkRender } from "./useOnInkRender.js";
import { computePosition, type Position } from "./usePosition.js";
import { defaultVisibility } from "./useVisibility.js";

interface DirectRendererOptions {
  containerRef: RefObject<DOMElement | null>;
  enabled: boolean;
  imageOutput: string;
  stdout: NodeJS.WriteStream;
  backgroundColor?: string;
}

function moveCursorTo(pos: Position, stream: NodeJS.WriteStream) {
  stream.write(
    cursorUp(pos.appHeight - pos.row, {
      appHeight: pos.appHeight,
      terminalHeight: stream.rows,
    }),
  );
  stream.write("\r");
  stream.write(cursorForward(pos.col));
}

function writeImageToStdout(
  pos: Position,
  output: string,
  stream: NodeJS.WriteStream,
) {
  stream.write("\x1b7");
  moveCursorTo(pos, stream);
  stream.write(output);
  stream.write("\x1b8");
}

function eraseArea(
  area: Position,
  stream: NodeJS.WriteStream,
  backgroundColor: string | undefined,
) {
  const blank = " ".repeat(area.width);

  stream.write("\x1b7");
  moveCursorTo(area, stream);
  for (let i = 0; i < area.height; i++) {
    stream.write("\r");
    stream.write(cursorForward(area.col));
    stream.write(backgroundColor ? bgColorize(blank, backgroundColor) : blank);
    stream.write("\n");
  }
  stream.write("\x1b8");
}

function isSamePlace(a: Position, b: Position) {
  return (
    a.col === b.col &&
    a.row === b.row &&
    a.width === b.width &&
    a.height === b.height &&
    a.appHeight === b.appHeight
  );
}

/**
 * Paints `imageOutput` over the container after every frame Ink writes.
 * Returns whether the image is currently on screen.
 */
export function useDirectRenderer(options: DirectRendererOptions): boolean {
  const { containerRef } = options;
  const [displayed, setDisplayed] = useState(false);
  const shouldCleanupRef = useRef(true);
  const paintedRef = useRef<Position | undefined>(undefined);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const writeNow = useCallback(() => {
    const opt = optionsRef.current;
    if (!opt.enabled) return;
    // Read the layout at paint time, so the image always lands where the
    // frame Ink just wrote has it.
    const position = computePosition(opt.containerRef.current);
    if (!position) return;
    if (
      defaultVisibility(position, opt.stdout.rows, opt.stdout.columns) !==
      "full"
    ) {
      setDisplayed(false);
      return;
    }

    writeImageToStdout(position, opt.imageOutput, opt.stdout);
    paintedRef.current = position;
    setDisplayed(true);
  }, []);

  // Repaint after every frame Ink writes, since Ink clears the terminal on
  // each render cycle, wiping any direct-to-stdout image output.
  useOnInkRender(containerRef, writeNow);

  const erasePainted = useCallback(() => {
    const painted = paintedRef.current;
    if (!painted) return;
    paintedRef.current = undefined;

    const opt = optionsRef.current;
    eraseArea(painted, opt.stdout, opt.backgroundColor);
  }, []);

  // When the image moves, erase it from where it was painted. Ink skips
  // writing a frame whose text is unchanged, which would leave the old image
  // on screen. This runs synchronously in the layout pass, before Ink writes,
  // while the cursor is still where the last paint measured from.
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    return addInkLayoutListener(node, () => {
      const painted = paintedRef.current;
      if (!painted) return;

      const position = computePosition(containerRef.current);
      if (position && isSamePlace(position, painted)) return;

      erasePainted();
    });
  }, [containerRef, erasePainted]);

  // Erase the image when this component re-renders or unmounts
  // biome-ignore lint/correctness/useExhaustiveDependencies: the image output is the trigger, not an input
  useLayoutEffect(() => {
    return () => {
      if (!shouldCleanupRef.current) return;
      erasePainted();
    };
  }, [options.imageOutput, erasePainted]);

  useEffect(() => {
    function onExit() {
      shouldCleanupRef.current = false;
    }
    function onSigInt() {
      shouldCleanupRef.current = false;
      process.exit();
    }
    process.on("exit", onExit);
    process.on("SIGINT", onSigInt);
    process.on("SIGTERM", onSigInt);

    return () => {
      process.removeListener("exit", onExit);
      process.removeListener("SIGINT", onSigInt);
      process.removeListener("SIGTERM", onSigInt);
    };
  }, []);

  return displayed;
}
