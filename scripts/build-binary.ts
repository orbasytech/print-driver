import { execSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const BIN_DIR = join(ROOT, "bin");
const HELPER_DIR = join(ROOT, "helper");
const HELPER_BINARY = "orbasy-print-helper.exe";

interface Target {
  platform: "linux" | "windows";
  pkgTarget: string;
  binaryName: string;
  outDir: string;
  needsGoHelper: boolean;
}

const TARGETS: Record<"linux" | "windows", Target> = {
  linux: {
    platform: "linux",
    pkgTarget: "node22-linux-x64",
    binaryName: "orbasy-print-driver",
    outDir: "linux-x64",
    needsGoHelper: false,
  },
  windows: {
    platform: "windows",
    pkgTarget: "node22-win-x64",
    binaryName: "orbasy-print-driver.exe",
    outDir: "win-x64",
    needsGoHelper: true,
  },
};

function run(cmd: string, cwd: string = ROOT): void {
  console.log(`$ ${cmd}`);
  execSync(cmd, { stdio: "inherit", cwd });
}

function ensureClean(dir: string): void {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

function buildAndCopyHelper(outDir: string): void {
  if (!existsSync(join(HELPER_DIR, "go.mod"))) {
    throw new Error(`Helper Go não encontrado em ${HELPER_DIR}`);
  }
  console.log("Building Go helper (orbasy-print-helper.exe)...");
  const helperOut = join(HELPER_DIR, HELPER_BINARY);
  run(
    `go build -buildvcs=false -ldflags="-s -w" -o ${HELPER_BINARY} .`,
    HELPER_DIR,
  );
  if (!existsSync(helperOut)) {
    throw new Error(`Helper não foi gerado em ${helperOut}`);
  }
  const dest = join(outDir, HELPER_BINARY);
  copyFileSync(helperOut, dest);
  console.log(`✓ Copied Go helper to ${dest}`);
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

  if (target.needsGoHelper) {
    const origGoos = process.env.GOOS;
    const origGoarch = process.env.GOARCH;
    if (!origGoos && !origGoarch) {
      process.env.GOOS = "windows";
      process.env.GOARCH = "amd64";
    }
    try {
      buildAndCopyHelper(outDir);
    } finally {
      if (origGoos === undefined) delete process.env.GOOS;
      else process.env.GOOS = origGoos;
      if (origGoarch === undefined) delete process.env.GOARCH;
      else process.env.GOARCH = origGoarch;
    }
  }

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
