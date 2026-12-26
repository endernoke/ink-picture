import { Text, useStdout } from "ink";
import React, { useMemo } from "react";
import { useImage } from "../../hooks/useImage.js";
import { useKittyImage } from "../../hooks/useKittyImage.js";
import { useMeasuredSize } from "../../hooks/useMeasuredSize.js";
import { useTerminalInfo } from "../../InkPictureProvider.js";
import {
  maxKittyVirtualSize,
  renderKittyVirtualPlaceholders,
} from "../../renderers/kittyVirtual.js";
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
  const ready =
    stdout.isTTY &&
    !tooLarge &&
    imageData?.info.width === pixelWidth &&
    imageData.info.height === pixelHeight;
  const image = useKittyImage(ready ? imageData : undefined, {
    virtualPlacement: { columns: resolvedWidth, rows: resolvedHeight },
  });

  // The image in the terminal lags one render behind when the source or size
  // changes, so only show placeholders that match what was transmitted.
  const current =
    ready &&
    image?.imageData === imageData &&
    image?.virtualPlacement?.columns === resolvedWidth &&
    image.virtualPlacement.rows === resolvedHeight;
  const imageId = current ? image.id : undefined;
  const text = useMemo(
    () =>
      imageId === undefined
        ? undefined
        : renderKittyVirtualPlaceholders(
            imageId,
            resolvedWidth,
            resolvedHeight,
          ),
    [imageId, resolvedWidth, resolvedHeight],
  );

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
