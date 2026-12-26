import process from "node:process";
import type { TestTerminal } from "../terminal.ts";
import {
  isLibraryBuilt,
  type Placement,
  type RenderedImage,
  Terminal,
} from "./libghostty.ts";

export { isLibraryBuilt };

export function shouldSkipGhosttyTests(): boolean {
  return !isLibraryBuilt() && !process.env.CI;
}

export const SKIP_REASON =
  "libghostty-vt is not built, run `pnpm build:libghostty` (needs Zig)";
export type { Placement, RenderedImage };

export class GhosttyTerminal implements TestTerminal {
  private readonly terminal: Terminal;

  constructor({ cols = 100, rows = 50 } = {}) {
    this.terminal = new Terminal({
      columns: cols,
      rows,
      cellWidth: 9,
      cellHeight: 18,
    });
  }

  async write(data: string): Promise<void> {
    this.terminal.write(data);
  }

  async onData(callback: (data: string) => void): Promise<() => void> {
    return this.terminal.onData(callback);
  }

  async getCols(): Promise<number> {
    return this.terminal.columns;
  }

  async getRows(): Promise<number> {
    return this.terminal.rows;
  }

  async resize(cols: number, rows: number): Promise<void> {
    this.terminal.resize(cols, rows);
  }

  async getBufferLine(line: number): Promise<string> {
    return this.terminal.lineText(line);
  }

  async getBufferAsString(): Promise<string> {
    let text = "";
    for (let y = 0; y <= this.terminal.cursor().y; y++) {
      text += `${this.terminal.lineText(y)}\n`;
    }
    return text;
  }

  async cellsContainGraphics(
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<Array<{ x: number; y: number; hasGraphic: boolean }>> {
    const images = this.terminal.renderedImages();
    const results: Array<{ x: number; y: number; hasGraphic: boolean }> = [];
    for (let row = y; row < y + height; row++) {
      for (let col = x; col < x + width; col++) {
        results.push({
          x: col,
          y: row,
          hasGraphic: images.some(
            (image) =>
              col >= image.column &&
              col < image.column + image.columns &&
              row >= image.row &&
              row < image.row + image.rows,
          ),
        });
      }
    }
    return results;
  }

  renderedImages(): RenderedImage[] {
    return this.terminal.renderedImages();
  }

  placements(): Placement[] {
    return this.terminal.placements();
  }

  hasImage(imageId: number): boolean {
    return this.terminal.hasImage(imageId);
  }

  dispose(): void {
    this.terminal.dispose();
  }
}
