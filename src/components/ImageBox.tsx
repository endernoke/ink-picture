import { Box, type DOMElement, Newline, Text } from "ink";
import React, { forwardRef } from "react";

export interface ImageBoxProps {
  width: number | string;
  height: number | string;
  alt?: string;
  error?: boolean;
  loaded?: boolean;
  displayed?: boolean;
  children?: React.ReactNode;
}

function Placeholder({
  alt,
  error,
  loaded,
}: Pick<ImageBoxProps, "alt" | "error" | "loaded">) {
  if (alt) {
    return <Text color="gray">{alt}</Text>;
  }
  if (error) {
    return (
      <Text color="red">
        X<Newline />
        Load failed
      </Text>
    );
  }
  if (loaded) {
    return <Text color="gray">Image</Text>;
  }
  return <Text color="gray">Loading image...</Text>;
}

const ImageBox = forwardRef<DOMElement, ImageBoxProps>(function ImageBox(
  { width, height, alt, error, loaded, displayed = true, children },
  ref,
) {
  // Text-based protocols pass the image as children. The others draw it
  // themselves, so once it is on screen there is nothing to render here.
  const isImageShown = loaded && (children ? true : displayed);

  return (
    <Box ref={ref} flexDirection="column" width={width} height={height}>
      {isImageShown ? (
        children
      ) : (
        <Box
          flexDirection="column"
          alignItems="center"
          justifyContent="center"
          overflow="hidden"
        >
          <Placeholder alt={alt} error={error} loaded={loaded} />
        </Box>
      )}
    </Box>
  );
});

export default ImageBox;
