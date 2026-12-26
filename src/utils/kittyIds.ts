/**
 * Allocates image IDs for the kitty graphics protocol.
 *
 * IDs are picked at random rather than counted up, so that two processes
 * sharing a terminal (or one run after another, since images can be left on
 * screen at exit) are unlikely to pick the same ID. Transmitting to an ID that
 * is already in use would replace the other image.
 *
 * The range stays below 2^24 so that an ID fits in the 24-bit foreground color
 * that Unicode placeholders use to carry it.
 */

const MIN_ID = 1 << 20;
const MAX_ID = 1 << 24; // exclusive

const idsInUse = new Set<number>();

/** Returns an ID that no other live image in this process is using. */
export function acquireKittyId(): number {
  if (idsInUse.size >= MAX_ID - MIN_ID) {
    throw new Error("Kitty ID overflow: all image IDs are in use");
  }

  let id: number;
  do {
    id = MIN_ID + Math.floor(Math.random() * (MAX_ID - MIN_ID));
  } while (idsInUse.has(id));

  idsInUse.add(id);
  return id;
}

/** Makes an ID available again. Call it once the image has been deleted. */
export function releaseKittyId(id: number): void {
  idsInUse.delete(id);
}
