import { kittyDiacritics } from "../utils/kittyDiacritics.js";

const placeholder = "\u{10eeee}";
export const maxKittyVirtualSize = kittyDiacritics.length;

export function makeKittyVirtualPlacement(
  imageId: number,
  columns: number,
  rows: number,
): string {
  return `\x1b_Ga=p,U=1,i=${imageId},c=${columns},r=${rows},q=2\x1b\\`;
}

export function renderKittyVirtualPlaceholders(
  imageId: number,
  columns: number,
  rows: number,
): string {
  const red = (imageId >>> 16) & 255;
  const green = (imageId >>> 8) & 255;
  const blue = imageId & 255;
  const foreground = `\x1b[38;2;${red};${green};${blue}m`;
  const columnMarks = Array.from(kittyDiacritics.slice(0, columns));
  return Array.from(kittyDiacritics.slice(0, rows), (rowMark) => {
    // Every cell carries both coordinates so clipping keeps image offsets
    const cells = columnMarks
      .map((columnMark) => placeholder + rowMark + columnMark)
      .join("");
    return `${foreground}${cells}\x1b[39m`;
  }).join("\n");
}
