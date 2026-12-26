import { test as base, expect } from "@playwright/test";
import {
  GhosttyTerminal,
  SKIP_REASON,
  shouldSkipGhosttyTests,
} from "./ghostty/terminal";
import { runFixture } from "./terminal";

const test = base.extend<{ terminal: GhosttyTerminal }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring
  terminal: async ({}, use) => {
    const terminal = new GhosttyTerminal();
    await use(terminal);
    terminal.dispose();
  },
});

test.skip(shouldSkipGhosttyTests, SKIP_REASON);

const image = ["--src", "../../examples/images/house.png"];
const PLACEHOLDER = "\u{10EEEE}";

/** The rows of the screen that hold placeholder cells, as [row, count] */
async function placeholderRows(terminal: GhosttyTerminal, rows: number) {
  const found: Array<[number, number]> = [];
  for (let y = 0; y < rows; y++) {
    const line = await terminal.getBufferLine(y);
    const count = line.split(PLACEHOLDER).length - 1;
    if (count > 0) {
      found.push([y, count]);
    }
  }
  return found;
}

test("detects kitty graphics support", async ({ terminal }) => {
  const ps = await runFixture("terminal-info-provider", [], terminal);
  await ps.waitForExit();
  expect(ps.output.includes("kitty")).toBe(true);
});

test.describe("kitty", () => {
  test("renders image", async ({ terminal }) => {
    const ps = await runFixture(
      "simple-image.tsx",
      [...image, "--protocol", "kitty", "--keepalive"],
      terminal,
    );
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toHaveLength(1);

    expect(terminal.renderedImages()[0]).toMatchObject({
      kind: "FIXED",
      layer: "ABOVE_TEXT",
      column: 0,
      row: 0,
      columns: 4,
      rows: 2,
    });
    expect(terminal.placements()).toHaveLength(1);

    await ps.kill();
  });

  test("moves its placement when the layout shifts", async ({ terminal }) => {
    const ps = await runFixture(
      "layout-shift.tsx",
      [...image, "--protocol", "kitty"],
      terminal,
    );
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toMatchObject([{ row: 0 }]);
    const before = terminal.renderedImages()[0];

    // After 2 seconds the sibling above the image grows from 0 to 3 rows.
    // The old placement must be gone, not left behind next to a new one.
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toMatchObject([{ row: 3 }]);
    expect(terminal.renderedImages()[0]).toMatchObject({
      imageId: before?.imageId,
      placementId: before?.placementId,
      column: 0,
      columns: 4,
      rows: 2,
    });
    expect(terminal.placements()).toHaveLength(1);

    await ps.kill();
  });

  test("deletes the image from the terminal on unmount", async ({
    terminal,
  }) => {
    // Unmounts the image after 2 seconds, then exits
    const ps = await runFixture(
      "background-color.tsx",
      [...image, "--protocol", "kitty"],
      terminal,
    );
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toHaveLength(1);
    const imageId = terminal.renderedImages()[0]?.imageId ?? 0;
    expect(terminal.hasImage(imageId)).toBe(true);

    await ps.waitForExit();
    expect(terminal.renderedImages()).toHaveLength(0);
    expect(terminal.placements()).toHaveLength(0);
    // Not only the placement: the image data is freed too
    expect(terminal.hasImage(imageId)).toBe(false);
  });

  // Nothing deletes the image when the app exits without unmounting it
  test("keeps the image after exit", async ({ terminal }) => {
    const ps = await runFixture(
      "simple-image.tsx",
      [...image, "--protocol", "kitty"],
      terminal,
    );
    await ps.waitForExit();
    expect(terminal.renderedImages()).toMatchObject([
      { column: 0, row: 0, columns: 4, rows: 2 },
    ]);
  });

  // The image is 2 rows tall and has one row below it, in an app that is
  // `appHeight` rows tall. The terminal has 50 rows.
  for (const { label, appHeight, row } of [
    { label: "app height < terminal height", appHeight: "4", row: 1 },
    { label: "app height >= terminal height", appHeight: "50", row: 47 },
  ]) {
    test(`places the image at its row with ${label}`, async ({ terminal }) => {
      const ps = await runFixture(
        "vertical-offset.tsx",
        [...image, "--protocol", "kitty", "--appHeight", appHeight],
        terminal,
      );
      await expect
        .poll(() => terminal.renderedImages(), { timeout: 10000 })
        .toMatchObject([{ column: 0, row, columns: 4, rows: 2 }]);
      await ps.kill();
    });
  }

  test("places image in React production build", async ({ terminal }) => {
    const ps = await runFixture(
      "vertical-offset.tsx",
      [...image, "--protocol", "kitty", "--appHeight", "4"],
      terminal,
      { NODE_ENV: "production" },
    );
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toMatchObject([{ column: 0, row: 1, columns: 4, rows: 2 }]);
    await ps.kill();
  });
});

test.describe("kittyVirtual", () => {
  test("draws the image in placeholder cells", async ({ terminal }) => {
    const ps = await runFixture(
      "simple-image.tsx",
      [...image, "--protocol", "kittyVirtual", "--keepalive"],
      terminal,
    );
    // One run of placeholder cells per row
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toHaveLength(2);

    expect(terminal.placements()).toMatchObject([
      { virtual: true, columns: 4, rows: 2 },
    ]);
    expect(terminal.renderedImages()).toMatchObject([
      { kind: "VIRTUAL", column: 0, row: 0, columns: 4, rows: 1 },
      { kind: "VIRTUAL", column: 0, row: 1, columns: 4, rows: 1 },
    ]);
    expect(await placeholderRows(terminal, 5)).toEqual([
      [0, 4],
      [1, 4],
    ]);

    await ps.kill();
  });

  test("moves with the text when the layout shifts", async ({ terminal }) => {
    const ps = await runFixture(
      "layout-shift.tsx",
      [...image, "--protocol", "kittyVirtual"],
      terminal,
    );
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toMatchObject([{ row: 0 }, { row: 1 }]);

    // After 2 seconds the sibling above the image grows from 0 to 3 rows
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toMatchObject([
        { row: 3, column: 0, columns: 4 },
        { row: 4, column: 0, columns: 4 },
      ]);
    expect(terminal.placements()).toHaveLength(1);

    await ps.kill();
  });

  test("deletes the image from the terminal on unmount", async ({
    terminal,
  }) => {
    // Unmounts the image after 2 seconds, then exits
    const ps = await runFixture(
      "background-color.tsx",
      [...image, "--protocol", "kittyVirtual"],
      terminal,
    );
    await expect
      .poll(() => terminal.renderedImages(), { timeout: 10000 })
      .toHaveLength(2);
    const imageId = terminal.renderedImages()[0]?.imageId ?? 0;
    expect(terminal.hasImage(imageId)).toBe(true);

    await ps.waitForExit();
    expect(terminal.renderedImages()).toHaveLength(0);
    expect(terminal.placements()).toHaveLength(0);
    expect(terminal.hasImage(imageId)).toBe(false);
    // No placeholder cells are left behind without an image
    expect(await placeholderRows(terminal, 10)).toEqual([]);
  });
});
