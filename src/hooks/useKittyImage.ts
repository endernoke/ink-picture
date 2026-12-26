import { useStdout } from "ink";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  makeKittyDeletion,
  makeKittyTransmitChunks,
} from "../renderers/kitty.js";
import { makeKittyVirtualPlacement } from "../renderers/kittyVirtual.js";
import type { PngData } from "../renderers/types.js";
import { acquireKittyId, releaseKittyId } from "../utils/kittyIds.js";

export interface KittyImageOptions {
  /**
   * Also create a virtual placement of this size in cells, for Unicode
   * placeholders.
   */
  virtualPlacement?: { columns: number; rows: number };
  /**
   * Leave the image in the terminal when the process exits, so that it stays
   * visible in the scrollback.
   */
  keepOnExit?: boolean;
}

export interface KittyImage {
  id: number;
  imageData: PngData;
  virtualPlacement?: { columns: number; rows: number };
}

/**
 * Owns the lifecycle of an image in the terminal's kitty image store: it
 * acquires an ID, transmits the image under it, and deletes the image and
 * releases the ID when the image changes or the component unmounts.
 *
 * While a new image replaces an old one, the returned value still describes
 * the old one for one render; compare its `imageData` when that matters.
 */
export function useKittyImage(
  imageData: PngData | undefined,
  { virtualPlacement, keepOnExit = false }: KittyImageOptions = {},
): KittyImage | undefined {
  const { stdout } = useStdout();
  const [image, setImage] = useState<KittyImage>();
  const exitingRef = useRef(false);

  useEffect(() => {
    if (!keepOnExit) return;

    const onExit = () => {
      exitingRef.current = true;
    };
    const onSignal = () => {
      exitingRef.current = true;
      process.exit();
    };
    process.on("exit", onExit);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);

    return () => {
      process.removeListener("exit", onExit);
      process.removeListener("SIGINT", onSignal);
      process.removeListener("SIGTERM", onSignal);
    };
  }, [keepOnExit]);

  const columns = virtualPlacement?.columns;
  const rows = virtualPlacement?.rows;

  useLayoutEffect(() => {
    if (!imageData) {
      setImage(undefined);
      return;
    }

    const id = acquireKittyId();
    let sequence = makeKittyTransmitChunks(
      id,
      imageData.data.toString("base64"),
    ).join("");
    const placement =
      columns !== undefined && rows !== undefined
        ? { columns, rows }
        : undefined;
    if (placement) {
      sequence += makeKittyVirtualPlacement(
        id,
        placement.columns,
        placement.rows,
      );
    }
    stdout.write(sequence);
    setImage({ id, imageData, virtualPlacement: placement });

    return () => {
      releaseKittyId(id);
      if (exitingRef.current) return;

      // Always delete, whether or not the image is placed, to remove the
      // image data from the terminal.
      stdout.write(makeKittyDeletion(id));
    };
  }, [stdout, imageData, columns, rows]);

  return image;
}
