import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const BIN_DIR = join(ROOT, "bin");

interface Target {
  platform: "linux" | "windows";
  pkgTarget: string;
  binaryName: string;
  prebuildDir: string;
  outDir: string;
}

const TARGETS: Record<"linux" | "windows", Target> = {
  linux: {
    platform: "linux",
    pkgTarget: "node20-linux-x64",
    binaryName: "orbasy-print-driver",
    prebuildDir: "linux-x64",
    outDir: "linux-x64",
  },
  windows: {
    platform: "windows",
    pkgTarget: "node20-win-x64",
    binaryName: "orbasy-print-driver.exe",
    prebuildDir: "win32-x64",
    outDir: "win-x64",
  },
};

function run(cmd: string): void {
  console.log(`$ ${cmd}`);
  execSync(cmd, { stdio: "inherit", cwd: ROOT });
}

function ensureClean(dir: string): void {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

function packageTarget(target: Target): void {
  console.log(`\n=== Packaging for ${target.platform} (${target.pkgTarget}) ===`);
  const outDir = join(BIN_DIR, target.outDir);
  ensureClean(outDir);
  const outputPath = join(outDir, target.binaryName);

  run(
    [
      "npx pkg",
      "dist/server.js",
      `--target ${target.pkgTarget}`,
      `--output "${outputPath}"`,
      "--public",
      "--compress GZip",
    ].join(" "),
  );

  const candidatePrebuilds = [
    join(ROOT, "node_modules", "usb", "prebuilds", target.prebuildDir),
    join(ROOT, "..", "..", "node_modules", "usb", "prebuilds", target.prebuildDir),
  ];
  const prebuildSrc = candidatePrebuilds.find((p) => existsSync(p));
  if (!prebuildSrc) {
    throw new Error(
      `Prebuild for ${target.prebuildDir} not found. Tried: ${candidatePrebuilds.join(", ")}`,
    );
  }
  const prebuildDest = join(outDir, "prebuilds", target.prebuildDir);
  mkdirSync(dirname(prebuildDest), { recursive: true });
  cpSync(prebuildSrc, prebuildDest, { recursive: true });
  console.log(`✓ Copied native prebuild to ${prebuildDest}`);

  const platformAssets = join(ROOT, "platform", target.platform);
  if (existsSync(platformAssets)) {
    cpSync(platformAssets, outDir, { recursive: true });
    console.log(`✓ Copied platform assets from ${platformAssets}`);
  }
}

function main(): void {
  const arg = process.argv[2];
  run("npm run build");

  const targets: Target[] =
    arg === "linux"
      ? [TARGETS.linux]
      : arg === "windows"
        ? [TARGETS.windows]
        : [TARGETS.linux, TARGETS.windows];

  ensureClean(BIN_DIR);
  for (const target of targets) packageTarget(target);

  console.log(`\nDone. Artifacts under ${BIN_DIR}`);
}

main();
