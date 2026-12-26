import { useStdout } from "ink";
import React, { useMemo } from "react";
import useBackgroundColor from "../../hooks/useBackgroundColor.js";
import { useDirectRenderer } from "../../hooks/useDirectRenderer.js";
import { useImage } from "../../hooks/useImage.js";
import { useMeasuredSize } from "../../hooks/useMeasuredSize.js";
import { useTerminalInfo } from "../../InkPictureProvider.js";
import { renderITerm2 } from "../../renderers/iterm2.js";
import ImageBox from "../ImageBox.js";
import type { ImageProps } from "./protocol.js";

function ITerm2Image(props: ImageProps) {
  const terminalInfo = useTerminalInfo();
  const { stdout } = useStdout();
  const { src, width, height, alt, objectFit } = props;

  const { containerRef, resolvedWidth, resolvedHeight } = useMeasuredSize(
    width,
    height,
  );

  const inheritedBackgroundColor = useBackgroundColor(containerRef);

  const pixelWidth = resolvedWidth * (terminalInfo?.cellWidth ?? 0);
  const pixelHeight = resolvedHeight * (terminalInfo?.cellHeight ?? 0);

  const { imageData, error } = useImage({
    src,
    pixelWidth,
    pixelHeight,
    mode: "png",
    objectFit,
  });

  const imageOutput = useMemo(() => {
    if (!imageData) return undefined;
    return renderITerm2(imageData, { width: pixelWidth, height: pixelHeight });
  }, [imageData, pixelWidth, pixelHeight]);

  const displayed = useDirectRenderer({
    containerRef,
    enabled: !!imageOutput,
    imageOutput: imageOutput ?? "",
    stdout,
    backgroundColor: inheritedBackgroundColor,
  });

  return (
    <ImageBox
      ref={containerRef}
      width={width}
      height={height}
      alt={alt}
      error={error}
      loaded={!!imageOutput}
      displayed={displayed}
    />
  );
}

export default ITerm2Image;
