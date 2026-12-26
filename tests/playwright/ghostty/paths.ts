import * as path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** The libghostty-vt release the tests run against. */
export const VERSION = "1.1.0";

const here = path.dirname(fileURLToPath(import.meta.url));

function libraryFile(): string {
  switch (process.platform) {
    case "darwin":
      return "libghostty-vt.dylib";
    case "win32":
      return "ghostty-vt.dll";
    default:
      return "libghostty-vt.so";
  }
}

/** Where `build.ts` puts the shared library for this platform. */
export function libraryPath(): string {
  return path.join(
    here,
    ".build",
    `${VERSION}-${process.platform}-${process.arch}`,
    libraryFile(),
  );
}
