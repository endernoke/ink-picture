Read DEVELOPMENT.md for implementation decisions and explanations.

After making non-trivial changes, always run linter and tests, and fix any issues that arise.
Prefer using commands (`biome format`, `biome lint --fix`) over manual edits to fix formatting and lint issues.

Add new tests after implementing new features. In general:

- Tests that don't require the terminal interpreting escape sequences should go under `tests/vitest`
- tests that require a full-fledged terminal environment should go under `tests/playwright`, which spins up a real xterm.js terminal to run tests
- tests of the kitty graphics protocol (`kitty`, `kittyVirtual`) should run against libghostty-vt instead of xterm.js (see `tests/playwright/kitty.test.ts` and "Terminal emulators used by the tests" in DEVELOPMENT.md). Build it once with `pnpm build:libghostty`

If tests fail because of issues in the test environment, report it to the user, and do not change library code to satisfy test behavior on your own.
