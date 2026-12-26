# Development

This document covers the internal architecture and implementation details of ink-picture.

## Architecture overview

ink-picture renders images using two strategies: **text-based protocols** that produce Ink-compatible output, and **graphical protocols** that write escape sequences directly to `stdout`. `kittyVirtual` sits between the two: it shows real pixels, but is rendered like a text-based protocol (see [Kitty with Unicode placeholders](#kitty-with-unicode-placeholders-kittyvirtual)).

### Text-based protocols

Text-based protocols (`ascii`, `braille`, `halfBlock`) generate plain strings of visible characters and ANSI color codes. These are rendered as Ink `<Text>` children within the component tree, so they participate in Ink's normal layout and rendering cycle. This means:

- They are automatically clipped by Ink's layout engine if they overflow their container.
- They are cleared and re-rendered each frame alongside the rest of the Ink output.
- They don't require any coordination with the terminal cursor position.

### Graphical protocols

Graphical protocols (`sixel`, `kitty`, `iterm2`) write escape sequences directly to `stdout` outside of Ink's normal rendering. Because Ink doesn't know about these writes, several challenges arise:

1. The terminal cursor must be moved to the target position before writing the image data.
   `useDirectRenderer` (used by Sixel and iTerm2) and the `KittyImage` component use ANSI cursor up sequence to move the cursor to the target position, and save/restore sequences to return the cursor to its original position after painting.

since the terminal cursor cannot be positioned outside the viewport, graphical protocol output is skipped when the image is not fully visible, otherwise it would cause image dislocation.

2. Images must be repainted after each React render.
   By default, Ink clears the terminal buffer before rendering each frame, which removes any sixel and iterm2 images even if their positions are unchanged. Images will be cleared by Ink on **every re-render in the component tree**, and clearing happens without the image component knowing or re-rendering.

To solve this, `useOnInkRender` subscribes to Ink's layout listeners (`utils/inkLayoutListener.ts`). Ink calls these on its root DOM node right after it recomputes the Yoga layout, which happens on every commit anywhere in the app and on terminal resize, each of which is followed by Ink writing a frame. `useDirectRenderer` uses this to repaint sixel and iTerm2 images at their current positions.

The listener set (`internal_layoutListeners` on the root node) is an internal Ink field: it is declared on the exported `DOMElement` type and powers Ink's public `useBoxMetrics` hook, but the `addLayoutListener` helper itself is not exported. It is used instead of React's `<Profiler>` because Profiler callbacks never fire in production builds of React (`NODE_ENV=production`), and because it covers the whole app rather than only a provider's subtree. The "production build of React" Playwright tests guard this.

The repaint does not happen inside the commit. Ink throttles its output (`maxFps`, 30 by default), so the frame for a commit can reach the terminal tens of milliseconds after the commit. Painting before that write positions the image relative to where the _previous_ frame left the cursor, which is wrong whenever the app's height changed (most visibly on the first frame, when the cursor is still at the top). Painting is therefore deferred until Ink's `waitUntilRenderFlush()` (from `useApp()`) resolves. This forces Ink to flush its throttled frame early while a sixel or iTerm2 image is mounted. If another layout pass happens while a paint is waiting, that paint is skipped: the layout it would read no longer matches the frame it waited for, and the later pass paints once its own frame is written. This is why Ink 7+ is required.

Note that repainting on every commit does not apply to the kitty renderer because kitty graphics do not share the same buffer as text by design. Clearing text or writing characters over kitty images does not clear them. `KittyImage` subscribes to the same per-frame callback, but only rewrites its placement when the image or its position differs from what it last placed.

3. Positions must be read from the layout, not from the last render of the image.
   Layout changes can move an image without re-rendering it (e.g. a sibling or parent changes size, or the terminal is resized). The renderers therefore keep no position in React state. `useDirectRenderer` and `KittyImage` call `computePosition()` on the container at paint time, so an image is always placed according to the layout Ink just rendered from. Nothing in the library polls on a timer.

   `usePosition` exposes the same calculation as React state, updated on every layout pass. Only `<Image>` uses it, because visibility decides which protocol component to render, and that has to be a render decision. The state can lag behind the layout for a moment during rapid changes, which is another reason the renderers do not paint from it. `tests/playwright/layout.test.ts` checks that the state follows every kind of layout change.

### `useDirectRenderer` (for Sixel and iTerm2)

Sixel and iTerm2 images share the same rendering mechanism via `useDirectRenderer`:

- Via `useOnInkRender`, it registers a callback that writes the image output to `stdout` at the element's position after every frame Ink writes, using ANSI cursor movement sequences, so images are repainted right after Ink clears the terminal.
- When the element moves, it erases the image from where it was last painted. This runs synchronously in the layout pass, before Ink writes the frame, because Ink skips writing a frame whose text is unchanged and would otherwise leave the old image on screen.
- When the image output changes or the component unmounts, it fills the image's bounding box with background-colored spaces (or plain spaces) to clean up the area.
- `useBackgroundColor` walks up the React element tree to find the nearest ancestor with a `backgroundColor` style set, so clean-up spaces match the surrounding background.

### Kitty protocol

Kitty uses a different approach:

- Images are first _uploaded_ to the terminal's image cache via transmit escape sequences, so the image data is only transmitted once per component lifecycle.
- Images are _placed_ at cursor positions with the same placement ID whenever their position changes, which would also automatically delete the old placement, achieving flicker-free movement.
- On unmount, a deletion command removes the image from the terminal's cache.

Both kitty protocols share the `useKittyImage` hook, which owns an image's lifecycle in the terminal: it acquires an ID, transmits the image, and on change or unmount deletes the image and releases the ID. IDs come from `utils/kittyIds.ts`, which picks them at random and tracks the ones in use. They are random rather than sequential so that processes sharing a terminal (or successive runs, since `kitty` leaves its image on screen at exit) are unlikely to reuse an ID and replace each other's images.

### Kitty with Unicode placeholders (`kittyVirtual`)

`kittyVirtual` uses the kitty graphics protocol's [Unicode placeholders](https://sw.kovidgoyal.net/kitty/graphics-protocol/#unicode-placeholders). It displays real pixels, but from Ink's point of view it behaves like a text-based protocol:

- The image is uploaded once, like `kitty`, together with a _virtual_ placement (`U=1`) that has a size in cells but no position on screen. This is the only direct write to `stdout`.
- The component then renders an ordinary Ink `<Text>` made of the placeholder character `U+10EEEE`, one per cell. Each cell carries its row and column as combining diacritics (`utils/kittyDiacritics.ts`), and the text's foreground color encodes the image ID. The terminal draws the matching part of the image wherever it sees these cells.
- On unmount, or when the image or its size changes, a deletion command removes the image from the terminal.

Because the placeholders are text in Ink's output, none of the challenges of the graphical protocols apply: there is no cursor positioning, no repainting after each frame and no position tracking, and the image moves, scrolls and gets cleared with the surrounding text. It is also clipped like text, so it keeps working when the image is only partially visible, where the other graphical protocols fall back to a text-based one. Every cell carries both coordinates so that a clipped image still shows the right part.

The size is limited by the number of available diacritics (`maxKittyVirtualSize` cells in each direction); larger images show the error state. When the terminal supports kitty graphics, `getBestProtocol` prefers `kittyVirtual` over `kitty`.

## Terminal capability detection

`queryTerminal` (in `src/utils/queryTerminal.ts`) sends a batch of ANSI escape sequence queries at once to the terminal when the `InkPictureProvider` mounts (usually on startup). The device attributes response sent at the end serves as a sentinel to signal response completion. A 1000ms timeout prevents indefinite waiting.

During detection, `stdin.push` is temporarily overridden to intercept the escape sequence responses, preventing them from being picked up by Ink's `useStdin`, `useInput`, or `usePaste` hooks. Any user input received during this window is pushed back into the `stdin` stream after detection completes.

## Image caching

In order to reduce flickering when an image switches protocol, an LRU cache `ImageCache` for `Jimp` image objects is used. Cached images are cloned on retrieval to avoid mutation. Caching is disabled when `cacheSize` is set to `0`.

## Project structure

```
src/
├── index.ts                    # Public exports
├── InkPictureProvider.tsx      # Context provider, terminal detection, config
├── components/
│   ├── image/
│   │   ├── index.tsx           # Main <Image> component with protocol switching
│   │   ├── protocol.ts         # ImageProps and ImageProtocol types
│   │   ├── Ascii.tsx           # ASCII renderer component
│   │   ├── Braille.tsx         # Braille renderer component
│   │   ├── HalfBlock.tsx       # Half-block renderer component
│   │   ├── Kitty.tsx           # Kitty graphics renderer component
│   │   ├── KittyVirtual.tsx    # Kitty Unicode placeholder renderer component
│   │   ├── Sixel.tsx           # Sixel renderer component
│   │   └── ITerm2.tsx          # iTerm2 renderer component
│   └── ImageBox.tsx            # Shared container with loading and error states
├── hooks/
│   ├── useBackgroundColor.ts   # Inherited background color detection
│   ├── useDirectRenderer.ts    # Stdout painting for Sixel and iTerm2 after each Ink frame
│   ├── useOnInkRender.ts       # Runs a callback after each frame Ink writes
│   ├── useImage.ts             # Image loading, caching, and resizing
│   ├── useKittyImage.ts        # Kitty image lifecycle: ID, transmission, deletion
│   ├── useMeasuredSize.ts      # Percentage dimension resolution
│   ├── usePosition.ts          # Element position tracking across layout passes
│   ├── useProtocol.ts          # Best protocol selection
│   └── useVisibility.ts        # Viewport visibility detection
├── renderers/
│   ├── index.ts                # Renderer exports
│   ├── types.ts                # PixelData and PngData types
│   ├── ascii.ts                # ASCII art generator
│   ├── braille.ts              # Braille pattern generator
│   ├── halfBlock.ts            # Half-block color generator
│   ├── kitty.ts                # Kitty escape sequence generators
│   ├── kittyVirtual.ts         # Kitty virtual placement and placeholder text generators
│   ├── iterm2.ts               # iTerm2 escape sequence generator
│   └── sixel.ts                # Sixel escape sequence generator
└── utils/
    ├── ansiEscapes.ts          # Cursor movement helpers
    ├── bgColorize.ts           # Background color ANSI formatting
    ├── getBestProtocol.ts      # Terminal-specific protocol heuristic
    ├── image.ts                # Jimp wrappers: load, resize, pixel/PNG output
    ├── imageCache.ts           # LRU image cache
    ├── kittyIds.ts             # Kitty image ID allocation
    ├── inkLayoutListener.ts    # Subscribes to Ink's layout passes (commit and resize)
    ├── kittyDiacritics.ts      # Row/column diacritics for Kitty Unicode placeholders
    └── queryTerminal.ts        # Terminal capability detection via escape queries
```

## Testing

```bash
pnpm format
pnpm lint [--fix]

pnpm test              # Full typecheck + lint + unit + browser tests
pnpm test:unit         # vitest tests
pnpm test:browser      # Terminal tests using playwright, with xterm.js and libghostty-vt
pnpm build:libghostty  # Build libghostty-vt, which the kitty tests need
```

- Unit tests (`tests/vitest/`) cover renderers, utilities, and hooks that don't require terminal escape sequence interpretation.
- Browser tests (`tests/playwright/`) spin up a real xterm.js terminal in a headless browser to test graphical protocol rendering and terminal interaction end-to-end.

### Terminal emulators used by the tests

Fixtures in `tests/playwright/fixtures/` run in a pseudo-terminal, and their output is fed to a terminal emulator whose state the tests then inspect. Two emulators are used, behind the `TestTerminal` interface in `tests/playwright/terminal.ts`:

- **xterm.js** with its image addon, in headless Chromium, for sixel, iTerm2 and general terminal behavior.
- **libghostty-vt** (the core of Ghostty, `tests/playwright/ghostty/`), for `kitty` and `kittyVirtual`. xterm.js stores kitty images in text cells instead of a seperate graphics layer, so text erases them ([xterm.js#6132](https://github.com/xtermjs/xterm.js/issues/6132)). libghostty-vt keeps kitty images on their own plane and understands placeholders, but has no sixel or iTerm2 support.

libghostty-vt is called through FFI (`koffi`). On Linux and MacOS, `pnpm build:libghostty` builds it from the official source tarballs, which are pinned by version and checksum in `tests/playwright/ghostty/`. The build artifact is cached in `tests/playwright/ghostty/.build/`.

On Windows, `pnpm build:libghostty` downloads the official prebuilt DLL. Note that Windows is untested.

Without the library, the tests that need it are skipped locally. In CI (`CI` set) they fail instead.

To update libghostty-vt, change `VERSION` in `paths.ts` and the checksums in `build.ts` (from the release's `SHA256SUMS`), and the Zig version in the GitHub workflows if the new release asks for another. Enum values and struct layouts are read from the library at runtime (`ghostty_type_json`), so only the function signatures in `libghostty.ts` are declared by hand.
