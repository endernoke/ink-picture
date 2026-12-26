import { test as base, expect } from "@playwright/test";
import {
  createTestContext,
  runFixture,
  type TerminalProcess,
  type TestContext,
} from "./terminal";

const test = base.extend<{ ctx: TestContext }>({
  ctx: async ({ browser }, use: (context: TestContext) => Promise<void>) => {
    const context = await createTestContext(browser);
    await use(context);
    await context.page.close();
  },
});

for (const mode of ["legacy", "concurrent"]) {
  test(`usePosition follows every kind of layout change (${mode} mode)`, async ({
    ctx,
  }) => {
    const ps = await runFixture(
      "position-tracking.tsx",
      mode === "concurrent" ? ["--concurrent"] : [],
      ctx.terminalProxy,
    );

    // The fixture reports "[key] col,row in appWidth x appHeight renders=N"
    const step = async (key: string, expected: string) => {
      await ps.write(key);
      await expect
        .poll(() => ctx.terminalProxy.getBufferAsString(), { timeout: 5000 })
        .toContain(expected);
    };

    // The element's own state moves it
    await step("s", "[s] 0,2 in 100x6");
    // Its parent moves it, without re-rendering it
    await step("p", "[p] 3,5 in 100x9");
    // Changes elsewhere in the tree: another branch, the root, a later sibling
    await step("c", "[c] 3,9 in 100x13");
    await step("o", "[o] 3,10 in 100x14");
    await step("b", "[b] 3,10 in 100x19");
    // A commit that moves nothing does not re-render the element
    await step("t", "[t] 3,10 in 100x19 renders=0");
    // Terminal resize, which happens without any React commit
    await ps.resize(80, 50);
    await step("r", "[r] 3,10 in 80x19");
    // Several changes at once, then a rapid series
    await step("m", "[m] 1,5 in 80x9");
    await step("q", "[q] 1,15 in 80x19");

    await ps.kill();
  });
}

test.describe("sixel image across layout changes", () => {
  // The fixture prints 5 lines before the app, so the image is on rows 5-6
  const imageRow = 5;

  const hasGraphics = async (ctx: TestContext, row: number, height: number) => {
    const cells = await ctx.terminalProxy.cellsContainGraphics(
      0,
      row,
      4,
      height,
    );
    return cells.filter((cell) => cell.hasGraphic).length;
  };

  const start = async (ctx: TestContext): Promise<TerminalProcess> => {
    const ps = await runFixture(
      "layout-changes.tsx",
      ["--src", "../../examples/images/house.png", "--gap", "1"],
      ctx.terminalProxy,
    );
    await ps.waitUntilReady();
    await expect
      .poll(() => hasGraphics(ctx, imageRow, 2), { timeout: 10000 })
      .toBe(8);
    return ps;
  };

  // A second commit can land after Ink wrote the first one's frame but before
  // the image was repainted for it. Painting then with the newer layout would
  // put the image above the app.
  test("never paints outside the app when it grows twice in a row", async ({
    ctx,
  }) => {
    const ps = await start(ctx);

    await ps.write("g");
    await expect
      .poll(() => ctx.terminalProxy.getBufferAsString(), { timeout: 5000 })
      .toMatch(/label0\s*\n__READY__\s*\n$/);
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(await hasGraphics(ctx, 0, imageRow)).toBe(0);
    expect(await hasGraphics(ctx, imageRow, 2)).toBe(8);

    await ps.kill();
  });

  test.fixme("skips a repaint that a newer layout pass has superseded", {
    annotation: {
      type: "not covered",
      description:
        "Needs a stdout that delays its write callback by a few milliseconds, as a custom stream (e.g. over SSH) might. The pty calls back right after a write, so a second commit never lands between Ink's frame and the repaint, and the double-growth test above passes even without the guard in useOnInkRender. Reproduced once with a fake stdout: growing the app twice painted the image 3 rows above the app; a second commit that unmounted, moved or re-rendered the image did not misplace anything.",
    },
  }, async () => {});

  test("erases the rows the image was painted on", async ({ ctx }) => {
    const ps = await start(ctx);

    // Move the image relative to the bottom of the app, so the erase has to
    // travel a different distance than the first paint did
    await ps.write("m");
    await expect
      .poll(() => ctx.terminalProxy.getBufferAsString(), { timeout: 5000 })
      .toMatch(/label0\s*\n__READY__\s*\n$/);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await hasGraphics(ctx, imageRow, 2)).toBe(8);

    await ps.write("u");
    await expect
      .poll(() => hasGraphics(ctx, 0, imageRow + 2), { timeout: 5000 })
      .toBe(0);

    await ps.kill();
  });
});
