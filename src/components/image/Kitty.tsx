import { useStdout } from "ink";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useImage } from "../../hooks/useImage.js";
import { useMeasuredSize } from "../../hooks/useMeasuredSize.js";
import { useOnInkRender } from "../../hooks/useOnInkRender.js";
import { computePosition, type Position } from "../../hooks/usePosition.js";
import { defaultVisibility } from "../../hooks/useVisibility.js";
import { useTerminalInfo } from "../../InkPictureProvider.js";
import {
  makeKittyDeletion,
  makeKittyPlacement,
  makeKittyTransmitChunks,
} from "../../renderers/kitty.js";
import { cursorForward, cursorUp } from "../../utils/ansiEscapes.js";
import generateKittyId from "../../utils/generateKittyId.js";
import ImageBox from "../ImageBox.js";
import type { ImageProps } from "./protocol.js";

function KittyImage(props: ImageProps) {
  const terminalInfo = useTerminalInfo();
  const { stdout } = useStdout();
  const { src, width, height, alt, objectFit } = props;

  const { containerRef, resolvedWidth, resolvedHeight } = useMeasuredSize(
    width,
    height,
  );

  const pixelWidth = resolvedWidth * (terminalInfo?.cellWidth ?? 0);
  const pixelHeight = resolvedHeight * (terminalInfo?.cellHeight ?? 0);

  const { imageData, error } = useImage({
    src,
    pixelWidth,
    pixelHeight,
    mode: "png",
    objectFit,
  });

  const [imageId, setImageId] = useState<number | undefined>(undefined);
  const [displayed, setDisplayed] = useState(false);
  const shouldCleanupRef = useRef(true);

  useEffect(() => {
    if (!imageData) return;

    const id = generateKittyId();
    const base64Data = imageData.data.toString("base64");
    const chunks = makeKittyTransmitChunks(id, base64Data);
    for (const chunk of chunks) {
      stdout.write(chunk);
    }
    setImageId(id);
  }, [imageData, stdout.write]);

  const imageIdRef = useRef(imageId);
  imageIdRef.current = imageId;
  const lastPlacementRef = useRef<
    { imageId: number; position: Position; terminalRows: number } | undefined
  >(undefined);

  // Kitty placements survive Ink's redraws, so unlike sixel and iTerm2 the
  // placement is only rewritten when the image or its position changed. It is
  // checked after every frame Ink writes, against the layout at that moment,
  // because the placement is positioned relative to the cursor.
  const place = useCallback(() => {
    const id = imageIdRef.current;
    if (!id) return;

    const position = computePosition(containerRef.current);
    if (!position) return;

    if (defaultVisibility(position, stdout.rows, stdout.columns) !== "full") {
      if (lastPlacementRef.current) {
        stdout.write(makeKittyDeletion(lastPlacementRef.current.imageId, 1));
        lastPlacementRef.current = undefined;
      }
      setDisplayed(false);
      return;
    }

    setDisplayed(true);

    const last = lastPlacementRef.current;
    if (
      last &&
      last.imageId === id &&
      last.terminalRows === stdout.rows &&
      last.position.col === position.col &&
      last.position.row === position.row &&
      last.position.appHeight === position.appHeight
    ) {
      return;
    }

    stdout.write("\x1b7");
    stdout.write(
      cursorUp(position.appHeight - position.row, {
        appHeight: position.appHeight,
        terminalHeight: stdout.rows,
      }),
    );
    stdout.write("\r");
    stdout.write(cursorForward(position.col));

    stdout.write(makeKittyPlacement(id, 1));

    stdout.write("\x1b8");

    lastPlacementRef.current = {
      imageId: id,
      position,
      terminalRows: stdout.rows,
    };
  }, [containerRef, stdout]);

  useOnInkRender(containerRef, place);

  const onExit = useCallback(() => {
    shouldCleanupRef.current = false;
  }, []);

  const onSigInt = useCallback(() => {
    shouldCleanupRef.current = false;
    process.exit();
  }, []);

  useEffect(() => {
    process.on("exit", onExit);
    process.on("SIGINT", onSigInt);
    process.on("SIGTERM", onSigInt);

    return () => {
      process.removeListener("exit", onExit);
      process.removeListener("SIGINT", onSigInt);
      process.removeListener("SIGTERM", onSigInt);
      if (!shouldCleanupRef.current) return;
      if (!imageId) return;

      // We always delete during unmount regardless of whether the image is placed
      // in order to remove the image data from the terminal
      stdout.write(makeKittyDeletion(imageId));
    };
  }, [imageId, onExit, onSigInt, stdout.write]);

  return (
    <ImageBox
      ref={containerRef}
      width={width}
      height={height}
      alt={alt}
      error={error}
      loaded={!!imageId}
      displayed={displayed}
    />
  );
}

export default KittyImage;
