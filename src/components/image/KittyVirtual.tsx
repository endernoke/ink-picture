import { Text, useStdout } from "ink";
import React, { useLayoutEffect, useState } from "react";
import { useImage } from "../../hooks/useImage.js";
import { useMeasuredSize } from "../../hooks/useMeasuredSize.js";
import { useTerminalInfo } from "../../InkPictureProvider.js";
import {
  makeKittyDeletion,
  makeKittyTransmitChunks,
} from "../../renderers/kitty.js";
import {
  makeKittyVirtualPlacement,
  maxKittyVirtualSize,
  renderKittyVirtualPlaceholders,
} from "../../renderers/kittyVirtual.js";
import type { PngData } from "../../renderers/types.js";
import generateKittyId from "../../utils/generateKittyId.js";
import ImageBox from "../ImageBox.js";
import type { ImageProps } from "./protocol.js";

function KittyVirtualImage({ src, width, height, alt, objectFit }: ImageProps) {
  const { stdout } = useStdout();
  const terminalInfo = useTerminalInfo();
  const { containerRef, resolvedWidth, resolvedHeight } = useMeasuredSize(
    width,
    height,
  );
  const tooLarge =
    resolvedWidth > maxKittyVirtualSize || resolvedHeight > maxKittyVirtualSize;
  const pixelWidth = Math.round(resolvedWidth * (terminalInfo?.cellWidth ?? 0));
  const pixelHeight = Math.round(
    resolvedHeight * (terminalInfo?.cellHeight ?? 0),
  );
  const { imageData, error } = useImage({
    src,
    pixelWidth: tooLarge ? 0 : pixelWidth,
    pixelHeight: tooLarge ? 0 : pixelHeight,
    mode: "png",
    objectFit,
  });
  const [placement, setPlacement] = useState<{
    imageData: PngData;
    columns: number;
    rows: number;
    text: string;
  }>();

  useLayoutEffect(() => {
    if (
      !stdout.isTTY ||
      tooLarge ||
      !imageData ||
      imageData.info.width !== pixelWidth ||
      imageData.info.height !== pixelHeight
    ) {
      return;
    }

    const id = generateKittyId();
    const chunks = makeKittyTransmitChunks(
      id,
      imageData.data.toString("base64"),
    );
    stdout.write(
      chunks.join("") +
        makeKittyVirtualPlacement(id, resolvedWidth, resolvedHeight),
    );
    setPlacement({
      imageData,
      columns: resolvedWidth,
      rows: resolvedHeight,
      text: renderKittyVirtualPlaceholders(id, resolvedWidth, resolvedHeight),
    });

    return () => {
      stdout.write(makeKittyDeletion(id));
    };
  }, [
    stdout,
    imageData,
    resolvedWidth,
    resolvedHeight,
    pixelWidth,
    pixelHeight,
    tooLarge,
  ]);

  const text =
    !tooLarge &&
    placement?.imageData === imageData &&
    placement?.columns === resolvedWidth &&
    placement.rows === resolvedHeight
      ? placement.text
      : undefined;

  return (
    <ImageBox
      ref={containerRef}
      width={width}
      height={height}
      alt={alt}
      error={error || tooLarge}
      loaded={!!text}
    >
      {text && <Text>{text}</Text>}
    </ImageBox>
  );
}

export default KittyVirtualImage;
