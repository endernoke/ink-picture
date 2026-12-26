// API reference: https://lib.ghostty.org/vt/<VERSION>/
import * as fs from "node:fs";
import koffi from "koffi";
import { PNG } from "pngjs";
import { libraryPath, VERSION } from "./paths.ts";

// Opaque handles and native addresses. koffi hands these back as a number or
// a BigInt depending on the value, and takes either.
const HANDLE = "uintptr_t";
// Scratch memory owned by us (a Node Buffer) that the library reads or fills
const BUFFER = "void *";

interface TypeInfo {
  size: number;
  values?: Record<string, number>;
  fields?: Record<string, { offset: number }>;
}

const Point = koffi.struct("GhosttyPoint", {
  tag: "int32_t",
  // GhosttyPointCoordinate { uint16_t x; uint32_t y; }, packed into the union
  coordinate: "uint64_t",
  reserved: "uint64_t",
});
// Referred to by name in the callback prototypes below
koffi.struct("GhosttyString", {
  ptr: HANDLE,
  len: "size_t",
});

const WritePtyFn = koffi.proto(
  "void GhosttyTerminalWritePtyFn(uintptr_t terminal, uintptr_t userdata, uintptr_t data, size_t len)",
);
const SizeFn = koffi.proto(
  "bool GhosttyTerminalSizeFn(uintptr_t terminal, uintptr_t userdata, uintptr_t out)",
);
const XtversionFn = koffi.proto(
  "GhosttyString GhosttyTerminalXtversionFn(uintptr_t terminal, uintptr_t userdata)",
);
const DecodePngFn = koffi.proto(
  "bool GhosttySysDecodePngFn(uintptr_t userdata, uintptr_t allocator, uintptr_t data, size_t len, uintptr_t out)",
);

// koffi does not export these types by name
type KoffiLibrary = ReturnType<typeof koffi.load>;
type KoffiType = string | ReturnType<typeof koffi.pointer>;

function bind(lib: KoffiLibrary) {
  const fn = (name: string, result: string, args: KoffiType[]) =>
    lib.func(name, result, args);
  return {
    typeJson: fn("ghostty_type_json", "str", []),
    buildInfo: fn("ghostty_build_info", "int", ["int", BUFFER]),
    alloc: fn("ghostty_alloc", HANDLE, [HANDLE, "size_t"]),
    sysSetDecodePng: fn("ghostty_sys_set", "int", [
      "int",
      koffi.pointer(DecodePngFn),
    ]),

    terminalNew: fn("ghostty_terminal_new", "int", [
      HANDLE,
      BUFFER,
      "uint16_t",
      "uint16_t",
    ]),
    terminalFree: fn("ghostty_terminal_free", "void", [HANDLE]),
    terminalResize: fn("ghostty_terminal_resize", "int", [
      HANDLE,
      "uint16_t",
      "uint16_t",
      "uint32_t",
      "uint32_t",
    ]),
    terminalSetWritePty: fn("ghostty_terminal_set", "int", [
      HANDLE,
      "int",
      koffi.pointer(WritePtyFn),
    ]),
    terminalSetSize: fn("ghostty_terminal_set", "int", [
      HANDLE,
      "int",
      koffi.pointer(SizeFn),
    ]),
    terminalSetXtversion: fn("ghostty_terminal_set", "int", [
      HANDLE,
      "int",
      koffi.pointer(XtversionFn),
    ]),
    terminalWrite: fn("ghostty_terminal_vt_write", "void", [
      HANDLE,
      BUFFER,
      "size_t",
    ]),
    terminalGet: fn("ghostty_terminal_get", "int", [HANDLE, "int", BUFFER]),

    gridRef: fn("ghostty_terminal_grid_ref", "int", [HANDLE, Point, BUFFER]),
    gridRefCell: fn("ghostty_grid_ref_cell", "int", [BUFFER, BUFFER]),
    gridRefStyle: fn("ghostty_grid_ref_style", "int", [BUFFER, BUFFER]),
    gridRefGraphemes: fn("ghostty_grid_ref_graphemes", "int", [
      BUFFER,
      BUFFER,
      "size_t",
      BUFFER,
    ]),

    graphicsGet: fn("ghostty_kitty_graphics_get", "int", [
      HANDLE,
      "int",
      BUFFER,
    ]),
    graphicsImage: fn("ghostty_kitty_graphics_image", HANDLE, [
      HANDLE,
      "uint32_t",
    ]),
    graphicsImageGet: fn("ghostty_kitty_graphics_image_get", "int", [
      HANDLE,
      "int",
      BUFFER,
    ]),
    placementIteratorNew: fn(
      "ghostty_kitty_graphics_placement_iterator_new",
      "int",
      [HANDLE, BUFFER],
    ),
    placementIteratorFree: fn(
      "ghostty_kitty_graphics_placement_iterator_free",
      "void",
      [HANDLE],
    ),
    placementNext: fn("ghostty_kitty_graphics_placement_next", "bool", [
      HANDLE,
    ]),
    placementGet: fn("ghostty_kitty_graphics_placement_get", "int", [
      HANDLE,
      "int",
      BUFFER,
    ]),

    renderStateNew: fn("ghostty_render_state_new", "int", [HANDLE, BUFFER]),
    renderStateFree: fn("ghostty_render_state_free", "void", [HANDLE]),
    renderStateUpdate: fn("ghostty_render_state_update", "int", [
      HANDLE,
      HANDLE,
    ]),
    renderStateGet: fn("ghostty_render_state_get", "int", [
      HANDLE,
      "int",
      BUFFER,
    ]),
    imageIteratorNew: fn("ghostty_render_state_image_iterator_new", "int", [
      HANDLE,
      BUFFER,
    ]),
    imageIteratorFree: fn("ghostty_render_state_image_iterator_free", "void", [
      HANDLE,
    ]),
    imageIteratorNext: fn("ghostty_render_state_image_iterator_next", "bool", [
      HANDLE,
    ]),
    imageGet: fn("ghostty_render_state_image_get", "int", [
      HANDLE,
      "int",
      BUFFER,
    ]),
  };
}

/** Copies `length` bytes of native memory at `address`. */
type Address = number | bigint;

function readMemory(address: Address, length: number): Buffer {
  if (length === 0) {
    return Buffer.alloc(0);
  }
  return Buffer.copyBytesFrom(
    new Uint8Array(koffi.view(BigInt(address), length)),
  );
}

function writeMemory(address: Address, data: Uint8Array): void {
  new Uint8Array(koffi.view(BigInt(address), data.length)).set(data);
}

class Library {
  readonly fn: ReturnType<typeof bind>;
  private readonly types: Record<string, TypeInfo>;

  constructor(file: string) {
    this.fn = bind(koffi.load(file));
    this.types = JSON.parse(this.fn.typeJson()).types;

    const enabled = Buffer.alloc(8);
    this.fn.buildInfo(this.enum("GhosttyBuildInfo", "KITTY_GRAPHICS"), enabled);
    if (!enabled[0]) {
      throw new Error(`${file} was built without kitty graphics support`);
    }

    // The library does not decode PNG itself. This is process-wide and stays
    // registered for the life of the process.
    const layout = this.type("GhosttySysImage");
    const decodePng = koffi.register(
      (
        _userdata: Address,
        allocator: Address,
        data: Address,
        length: Address,
        out: Address,
      ) => {
        try {
          const png = PNG.sync.read(readMemory(data, Number(length)));
          const pixels: Address = this.fn.alloc(allocator, png.data.length);
          if (!pixels) {
            return false;
          }
          writeMemory(pixels, png.data);
          const image = Buffer.alloc(layout.size);
          image.writeUInt32LE(png.width, this.offset(layout, "width"));
          image.writeUInt32LE(png.height, this.offset(layout, "height"));
          image.writeBigUInt64LE(BigInt(pixels), this.offset(layout, "data"));
          image.writeBigUInt64LE(
            BigInt(png.data.length),
            this.offset(layout, "data_len"),
          );
          writeMemory(out, image);
          return true;
        } catch (error) {
          // The application gets an error reply to its transmission
          console.error("libghostty: decoding a PNG failed", error);
          return false;
        }
      },
      koffi.pointer(DecodePngFn),
    );
    this.check(
      this.fn.sysSetDecodePng(
        this.enum("GhosttySysOption", "DECODE_PNG"),
        decodePng,
      ),
      "ghostty_sys_set(DECODE_PNG)",
    );
  }

  type(name: string): TypeInfo {
    const info = this.types[name];
    if (!info) {
      throw new Error(`libghostty-vt ${VERSION} has no type ${name}`);
    }
    return info;
  }

  enum(type: string, name: string): number {
    const value = this.type(type).values?.[name];
    if (value === undefined) {
      throw new Error(`libghostty-vt ${VERSION} has no ${type}.${name}`);
    }
    return value;
  }

  enumName(type: string, value: number): string {
    const values = this.type(type).values ?? {};
    return Object.keys(values).find((key) => values[key] === value) ?? "";
  }

  offset(layout: TypeInfo, field: string): number {
    const info = layout.fields?.[field];
    if (!info) {
      throw new Error(`libghostty-vt ${VERSION} struct has no field ${field}`);
    }
    return info.offset;
  }

  check(result: number, what: string): void {
    if (result !== 0) {
      throw new Error(
        `${what} failed: ${this.enumName("GhosttyResult", result) || result}`,
      );
    }
  }

  /** Calls a `*_new(allocator, &handle)` constructor. */
  create(
    construct: (allocator: bigint, out: Buffer) => number,
    what: string,
  ): bigint {
    const out = Buffer.alloc(8);
    this.check(construct(0n, out), what);
    return out.readBigUInt64LE(0);
  }
}

let library: Library | undefined;

export function isLibraryBuilt(): boolean {
  return fs.existsSync(libraryPath());
}

function loadLibrary(): Library {
  if (!library) {
    if (!isLibraryBuilt()) {
      throw new Error(
        `libghostty-vt ${VERSION} is not built. Run \`pnpm build:libghostty\` (needs Zig).`,
      );
    }
    library = new Library(libraryPath());
  }
  return library;
}

export type Color = { palette: number } | { rgb: [number, number, number] };

export interface Cell {
  /** The cell's grapheme cluster, or "" for an empty cell */
  text: string;
  foreground: Color | null;
  background: Color | null;
}

/** An image as a renderer would draw it, clipped to the viewport. */
export interface RenderedImage {
  imageId: number;
  placementId: number;
  /** "FIXED" for a direct placement, "VIRTUAL" for Unicode placeholder cells */
  kind: string;
  /** "BELOW_BG", "BELOW_TEXT" or "ABOVE_TEXT" */
  layer: string;
  column: number;
  row: number;
  columns: number;
  rows: number;
  pixelWidth: number;
  pixelHeight: number;
}

/** A placement as kitty graphics storage holds it, whether visible or not. */
export interface Placement {
  imageId: number;
  placementId: number;
  /** Created with `U=1`: shown only where placeholder cells reference it */
  virtual: boolean;
  columns: number;
  rows: number;
  z: number;
}

export interface TerminalOptions {
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
}

export class Terminal {
  private readonly lib = loadLibrary();
  private readonly handle: bigint;
  private readonly callbacks: bigint[] = [];
  private renderState: bigint | undefined;
  private listeners = new Set<(data: string) => void>();
  private size: TerminalOptions;
  private disposed = false;

  constructor(options: TerminalOptions) {
    const { lib } = this;
    this.size = { ...options };
    this.handle = lib.create(
      (allocator, out) =>
        lib.fn.terminalNew(allocator, out, options.columns, options.rows),
      "ghostty_terminal_new",
    );
    this.applySize();

    const option = (name: string) => lib.enum("GhosttyTerminalOption", name);

    // Replies to queries (device attributes, size reports, kitty graphics...)
    const writePty = koffi.register(
      (
        _terminal: Address,
        _userdata: Address,
        data: Address,
        length: Address,
      ) => {
        const reply = readMemory(data, Number(length)).toString("utf8");
        for (const listener of this.listeners) {
          listener(reply);
        }
      },
      koffi.pointer(WritePtyFn),
    );
    lib.check(
      lib.fn.terminalSetWritePty(this.handle, option("WRITE_PTY"), writePty),
      "ghostty_terminal_set(WRITE_PTY)",
    );

    // Needed for the pixel size reports (CSI 14 t, CSI 16 t)
    const layout = lib.type("GhosttySizeReportSize");
    const reportSize = koffi.register(
      (_terminal: Address, _userdata: Address, out: Address) => {
        const report = Buffer.alloc(layout.size);
        report.writeUInt16LE(this.size.rows, lib.offset(layout, "rows"));
        report.writeUInt16LE(this.size.columns, lib.offset(layout, "columns"));
        report.writeUInt32LE(
          this.size.cellWidth,
          lib.offset(layout, "cell_width"),
        );
        report.writeUInt32LE(
          this.size.cellHeight,
          lib.offset(layout, "cell_height"),
        );
        writeMemory(out, report);
        return true;
      },
      koffi.pointer(SizeFn),
    );
    lib.check(
      lib.fn.terminalSetSize(this.handle, option("SIZE"), reportSize),
      "ghostty_terminal_set(SIZE)",
    );

    // The string must outlive the callback, so it is allocated once natively
    const name = Buffer.from(`libghostty-vt ${VERSION}`);
    const nameAddress: Address = lib.fn.alloc(0n, name.length);
    writeMemory(nameAddress, name);
    const xtversion = koffi.register(
      () => ({ ptr: nameAddress, len: name.length }),
      koffi.pointer(XtversionFn),
    );
    lib.check(
      lib.fn.terminalSetXtversion(this.handle, option("XTVERSION"), xtversion),
      "ghostty_terminal_set(XTVERSION)",
    );

    this.callbacks.push(writePty, reportSize, xtversion);
  }

  get columns(): number {
    return this.size.columns;
  }

  get rows(): number {
    return this.size.rows;
  }

  private applySize(): void {
    const { columns, rows, cellWidth, cellHeight } = this.size;
    this.lib.check(
      this.lib.fn.terminalResize(
        this.handle,
        columns,
        rows,
        cellWidth,
        cellHeight,
      ),
      "ghostty_terminal_resize",
    );
  }

  resize(columns: number, rows: number): void {
    this.size = { ...this.size, columns, rows };
    this.applySize();
  }

  /** Feeds output from the application into the terminal. */
  write(data: string | Uint8Array): void {
    // The application can still be writing when a test has finished
    if (this.disposed) {
      return;
    }
    // The application can still be writing when a test has finished
    if (this.disposed) {
      return;
    }
    const bytes = Buffer.from(data);
    if (bytes.length > 0) {
      this.lib.fn.terminalWrite(this.handle, bytes, bytes.length);
    }
  }

  /** Listens for what the terminal sends back to the application. */
  onData(listener: (data: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private get(name: string): Buffer {
    const out = Buffer.alloc(16);
    this.lib.check(
      this.lib.fn.terminalGet(
        this.handle,
        this.lib.enum("GhosttyTerminalData", name),
        out,
      ),
      `ghostty_terminal_get(${name})`,
    );
    return out;
  }

  cursor(): { x: number; y: number } {
    return {
      x: this.get("CURSOR_X").readUInt16LE(0),
      y: this.get("CURSOR_Y").readUInt16LE(0),
    };
  }

  /** Reads a cell of the active screen (not the scrollback). */
  cell(x: number, y: number): Cell {
    const { lib } = this;
    const ref = Buffer.alloc(lib.type("GhosttyGridRef").size);
    lib.check(
      lib.fn.gridRef(
        this.handle,
        {
          tag: lib.enum("GhosttyPointTag", "ACTIVE"),
          coordinate: BigInt(x) | (BigInt(y) << 32n),
          reserved: 0n,
        },
        ref,
      ),
      `ghostty_terminal_grid_ref(${x}, ${y})`,
    );

    const maxCodepoints = 16;
    const codepoints = Buffer.alloc(maxCodepoints * 4);
    const count = Buffer.alloc(8);
    let text = "";
    if (lib.fn.gridRefGraphemes(ref, codepoints, maxCodepoints, count) === 0) {
      for (let i = 0; i < Number(count.readBigUInt64LE(0)); i++) {
        const codepoint = codepoints.readUInt32LE(i * 4);
        if (codepoint !== 0) {
          text += String.fromCodePoint(codepoint);
        }
      }
    }

    const styleLayout = lib.type("GhosttyStyle");
    const style = Buffer.alloc(styleLayout.size);
    lib.check(lib.fn.gridRefStyle(ref, style), "ghostty_grid_ref_style");
    const color = (field: string): Color | null => {
      const offset = lib.offset(styleLayout, field);
      const tag = lib.enumName("GhosttyStyleColorTag", style[offset] ?? 0);
      if (tag === "PALETTE") {
        return { palette: style[offset + 1] ?? 0 };
      }
      if (tag === "RGB") {
        return {
          rgb: [
            style[offset + 1] ?? 0,
            style[offset + 2] ?? 0,
            style[offset + 3] ?? 0,
          ],
        };
      }
      return null;
    };
    let background = color("bg_color");

    // A cell that was erased with a background colour has no style. The colour
    // is in the cell itself: a 2-bit content tag followed by the value.
    const raw = Buffer.alloc(8);
    lib.check(lib.fn.gridRefCell(ref, raw), "ghostty_grid_ref_cell");
    const bits = raw.readBigUInt64LE(0);
    const content = Number((bits >> 2n) & 0xffffffn);
    const contentTag = lib.enumName("GhosttyCellContentTag", Number(bits & 3n));
    if (contentTag === "BG_COLOR_PALETTE") {
      background = { palette: content & 0xff };
    } else if (contentTag === "BG_COLOR_RGB") {
      background = {
        rgb: [content & 0xff, (content >> 8) & 0xff, (content >> 16) & 0xff],
      };
    }

    return { text, foreground: color("fg_color"), background };
  }

  /** The text of a row, with empty cells as spaces, as wide as the terminal. */
  lineText(y: number): string {
    let line = "";
    for (let x = 0; x < this.size.columns; x++) {
      line += this.cell(x, y).text || " ";
    }
    return line;
  }

  private graphics(): bigint {
    return this.get("KITTY_GRAPHICS").readBigUInt64LE(0);
  }

  /** Whether image data with this id is stored, placed or not. */
  hasImage(imageId: number): boolean {
    return Boolean(this.lib.fn.graphicsImage(this.graphics(), imageId));
  }

  /** Every placement in kitty graphics storage of the active screen. */
  placements(): Placement[] {
    const { lib } = this;
    const iterator = lib.create(
      lib.fn.placementIteratorNew,
      "ghostty_kitty_graphics_placement_iterator_new",
    );
    try {
      const handle = Buffer.alloc(8);
      handle.writeBigUInt64LE(iterator, 0);
      lib.check(
        lib.fn.graphicsGet(
          this.graphics(),
          lib.enum("GhosttyKittyGraphicsData", "PLACEMENT_ITERATOR"),
          handle,
        ),
        "ghostty_kitty_graphics_get(PLACEMENT_ITERATOR)",
      );

      const out = Buffer.alloc(16);
      const read = (name: string): Buffer => {
        lib.check(
          lib.fn.placementGet(
            iterator,
            lib.enum("GhosttyKittyGraphicsPlacementData", name),
            out,
          ),
          `ghostty_kitty_graphics_placement_get(${name})`,
        );
        return out;
      };

      const placements: Placement[] = [];
      while (lib.fn.placementNext(iterator)) {
        placements.push({
          imageId: read("IMAGE_ID").readUInt32LE(0),
          placementId: read("PLACEMENT_ID").readUInt32LE(0),
          virtual: read("IS_VIRTUAL")[0] !== 0,
          columns: read("COLUMNS").readUInt32LE(0),
          rows: read("ROWS").readUInt32LE(0),
          z: read("Z").readInt32LE(0),
        });
      }
      return placements;
    } finally {
      lib.fn.placementIteratorFree(iterator);
    }
  }

  /**
   * The images on screen right now. A direct placement is one entry. A virtual
   * placement has one entry per run of placeholder cells in a row.
   */
  renderedImages(): RenderedImage[] {
    const { lib } = this;
    this.renderState ??= lib.create(
      lib.fn.renderStateNew,
      "ghostty_render_state_new",
    );
    lib.check(
      lib.fn.renderStateUpdate(this.renderState, this.handle),
      "ghostty_render_state_update",
    );

    const iterator = lib.create(
      lib.fn.imageIteratorNew,
      "ghostty_render_state_image_iterator_new",
    );
    try {
      const handle = Buffer.alloc(8);
      handle.writeBigUInt64LE(iterator, 0);
      lib.check(
        lib.fn.renderStateGet(
          this.renderState,
          lib.enum("GhosttyRenderStateData", "IMAGE_ITERATOR"),
          handle,
        ),
        "ghostty_render_state_get(IMAGE_ITERATOR)",
      );

      const out = Buffer.alloc(16);
      const read = (name: string): Buffer => {
        lib.check(
          lib.fn.imageGet(
            iterator,
            lib.enum("GhosttyRenderStateImageData", name),
            out,
          ),
          `ghostty_render_state_image_get(${name})`,
        );
        return out;
      };

      const images: RenderedImage[] = [];
      while (lib.fn.imageIteratorNext(iterator)) {
        images.push({
          imageId: read("IMAGE_ID").readUInt32LE(0),
          placementId: read("KITTY_PLACEMENT_ID").readUInt32LE(0),
          kind: lib.enumName(
            "GhosttyRenderStateKittyPlacementKind",
            read("KITTY_KIND").readInt32LE(0),
          ),
          layer: lib.enumName(
            "GhosttyImageLayer",
            read("LAYER").readInt32LE(0),
          ),
          column: read("VIEWPORT_COL").readInt32LE(0),
          row: read("VIEWPORT_ROW").readInt32LE(0),
          columns: read("GRID_COLS").readUInt32LE(0),
          rows: read("GRID_ROWS").readUInt32LE(0),
          pixelWidth: read("PIXEL_WIDTH").readUInt32LE(0),
          pixelHeight: read("PIXEL_HEIGHT").readUInt32LE(0),
        });
      }
      return images;
    } finally {
      lib.fn.imageIteratorFree(iterator);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.listeners.clear();
    if (this.renderState !== undefined) {
      this.lib.fn.renderStateFree(this.renderState);
    }
    this.lib.fn.terminalFree(this.handle);
    for (const callback of this.callbacks) {
      koffi.unregister(callback);
    }
  }
}
