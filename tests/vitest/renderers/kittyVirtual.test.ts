import { Box, renderToString, Text } from "ink";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import {
  makeKittyVirtualPlacement,
  renderKittyVirtualPlaceholders,
} from "../../../src/renderers/kittyVirtual.js";

describe("Kitty virtual images", () => {
  it("creates an invisible placement with the requested cell dimensions", () => {
    expect(makeKittyVirtualPlacement(0x123456, 4, 3)).toBe(
      "\x1b_Ga=p,U=1,i=1193046,c=4,r=3,q=2\x1b\\",
    );
  });

  it("writes the exact RGB image ID and both coordinates for every cell", () => {
    const grid = renderKittyVirtualPlaceholders(0x123456, 2, 2);

    expect(grid.split("\n")).toEqual([
      "\x1b[38;2;18;52;86m\u{10eeee}\u0305\u0305\u{10eeee}\u0305\u030d\x1b[39m",
      "\x1b[38;2;18;52;86m\u{10eeee}\u030d\u0305\u{10eeee}\u030d\u030d\x1b[39m",
    ]);
  });

  it("retains the source coordinates after Ink clips the first row and column", () => {
    const grid = renderKittyVirtualPlaceholders(0x123456, 4, 3);
    const clipped = renderToString(
      createElement(
        Box,
        { width: 3, height: 2, overflow: "hidden" },
        createElement(
          Box,
          { position: "absolute", left: -1, top: -1, width: 4, height: 3 },
          createElement(Text, null, grid),
        ),
      ),
    );

    expect(clipped.split("\n")).toEqual([
      "\x1b[38;2;18;52;86m\u{10eeee}\u030d\u030d\u{10eeee}\u030d\u030e\u{10eeee}\u030d\u0310\x1b[39m",
      "\x1b[38;2;18;52;86m\u{10eeee}\u030e\u030d\u{10eeee}\u030e\u030e\u{10eeee}\u030e\u0310\x1b[39m",
    ]);
  });
});
