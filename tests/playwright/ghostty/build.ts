// Builds the libghostty-vt shared library that the kitty tests run against.
//
// libghostty-vt ships no prebuilt library for Linux or macOS with kitty
// graphics enabled (the WebAssembly builds have it compiled out), so it is
// built from the official source tarballs with Zig.
//
// For Windows there is an official prebuilt DLL, which is downloaded instead.
//
// Usage: node tests/playwright/ghostty/build.ts [--force]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { libraryPath, VERSION } from "./paths.ts";

// From https://release.files.ghostty.org/libghostty-vt/<VERSION>/SHA256SUMS.
// Update these together with VERSION in paths.ts.
const TARBALLS = {
  [`libghostty-vt-${VERSION}.tar.gz`]:
    "e6bc7f1299b57c74c61fbf8d8a05cc102974d0a848731dae568bb7a362eee570",
  [`libghostty-vt-${VERSION}-deps.tar.gz`]:
    "a4165a3ad16193a0740eb77d1b1379d43cfd90f42d42a89bf74ce21794eb5ac8",
};

const WINDOWS_PACKAGES: Record<string, { name: string; sha256: string }> = {
  x64: {
    name: `ghostty-vt-${VERSION}-x86_64-windows-gnu`,
    sha256: "60682358c929102311e06f73581359bbf2f14deeb6aa146ceb56d013755a2d7c",
  },
  arm64: {
    name: `ghostty-vt-${VERSION}-aarch64-windows-gnu`,
    sha256: "23186ef7ae9984d3a490f576694b24f8519144fefc88b4dc56192356e7e04d3e",
  },
};

const BASE_URL = `https://release.files.ghostty.org/libghostty-vt/${VERSION}`;

function requiredZigVersion(sourceDir: string): string {
  const zon = fs.readFileSync(path.join(sourceDir, "build.zig.zon"), "utf8");
  const match = zon.match(/\.minimum_zig_version\s*=\s*"([^"]+)"/);
  if (!match?.[1]) {
    throw new Error("Could not find minimum_zig_version in build.zig.zon");
  }
  return match[1];
}

function checkZig(required: string): void {
  let actual: string;
  try {
    actual = execFileSync("zig", ["version"], { encoding: "utf8" }).trim();
  } catch {
    throw new Error(
      `Zig ${required} is needed to build libghostty-vt ${VERSION}, but \`zig\` was not found. Install it from https://ziglang.org/download/ or with a version manager such as zvm.`,
    );
  }
  // Major and minor must match exactly; any patch at least as new is accepted
  const [wantMajor, wantMinor, wantPatch] = required.split(".").map(Number);
  const [major, minor, patch] = actual.split(/[.-]/).map(Number);
  if (
    major !== wantMajor ||
    minor !== wantMinor ||
    (patch ?? 0) < (wantPatch ?? 0)
  ) {
    throw new Error(
      `libghostty-vt ${VERSION} needs Zig ${wantMajor}.${wantMinor}.x (>= ${required}), but \`zig version\` is ${actual}.`,
    );
  }
}

async function download(name: string, sha256: string, to: string) {
  const response = await fetch(`${BASE_URL}/${name}`);
  if (!response.ok) {
    throw new Error(`Downloading ${name} failed: HTTP ${response.status}`);
  }
  const data = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(data).digest("hex");
  if (actual !== sha256) {
    throw new Error(
      `Checksum mismatch for ${name}: expected ${sha256}, got ${actual}`,
    );
  }
  fs.writeFileSync(to, data);
}

async function downloadWindowsLibrary(work: string): Promise<string> {
  const windowsPackage = WINDOWS_PACKAGES[process.arch];
  if (!windowsPackage) {
    throw new Error(
      `libghostty-vt has no prebuilt Windows library for ${process.arch}`,
    );
  }
  const { name, sha256 } = windowsPackage;
  console.log(`Downloading ${name}.zip`);
  const archive = path.join(work, `${name}.zip`);
  await download(`${name}.zip`, sha256, archive);
  const systemTar = path.join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "tar.exe",
  );
  execFileSync(fs.existsSync(systemTar) ? systemTar : "tar", [
    "-xf",
    archive,
    "-C",
    work,
  ]);
  return path.join(work, name, "bin", "ghostty-vt.dll");
}

/** Builds the library with Zig. Returns its path inside `work`. */
async function buildFromSource(work: string, file: string): Promise<string> {
  for (const [name, sha256] of Object.entries(TARBALLS)) {
    console.log(`Downloading ${name}`);
    const archive = path.join(work, name);
    await download(name, sha256, archive);
    execFileSync("tar", ["-xzf", archive, "-C", work]);
  }

  const sourceDir = path.join(work, `libghostty-vt-${VERSION}`);
  checkZig(requiredZigVersion(sourceDir));

  console.log("Building");
  const prefix = path.join(work, "out");
  execFileSync(
    "zig",
    [
      "build",
      "--prefix",
      prefix,
      "--system",
      path.join(work, `libghostty-vt-${VERSION}-deps`),
      "-Doptimize=ReleaseFast",
      "-Dcpu=baseline",
    ],
    {
      cwd: sourceDir,
      stdio: "inherit",
      // Must be an empty directory, see PACKAGING-LIBGHOSTTY.md
      env: {
        ...process.env,
        ZIG_GLOBAL_CACHE_DIR: path.join(work, "zig-cache"),
      },
    },
  );

  // The unversioned name is a symlink; return what it points to
  return fs.realpathSync(path.join(prefix, "lib", file));
}

async function main() {
  const target = libraryPath();
  if (fs.existsSync(target) && !process.argv.includes("--force")) {
    console.log(`libghostty-vt ${VERSION} is already built: ${target}`);
    return;
  }

  // Resolved because Zig relative paths may break when the temporary directory is behind a symlink
  const work = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "libghostty-vt-")),
  );
  try {
    const built =
      process.platform === "win32"
        ? await downloadWindowsLibrary(work)
        : await buildFromSource(work, path.basename(target));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(built, target);
    console.log(`Installed ${target}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
