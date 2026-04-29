import { homedir } from "node:os";
import { join } from "node:path";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export interface StoredPrinter {
  kind: "spooler";
  name: string;
  manufacturer?: string;
}

export interface DriverConfig {
  authToken?: string;
  defaultPrinter?: StoredPrinter;
}

function resolveConfigDir(): string {
  if (process.platform === "win32") {
    const programData = process.env.ProgramData ?? "C:\\ProgramData";
    const sharedDir = join(programData, "Orbasy", "print-driver");
    if (existsSync(sharedDir)) return sharedDir;
    const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    return join(appData, "Orbasy", "print-driver");
  }
  const xdg = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return join(xdg, "orbasy", "print-driver");
}

const CONFIG_DIR = resolveConfigDir();
const CONFIG_FILE = join(CONFIG_DIR, "config.json");
const TMP_SUFFIX = ".tmp";

interface RawDriverConfig {
  authToken?: string;
  defaultPrinter?: Record<string, unknown>;
}

function normalizePrinter(raw: Record<string, unknown> | undefined): StoredPrinter | undefined {
  if (!raw) return undefined;
  if (raw.kind !== "spooler") return undefined;
  if (typeof raw.name !== "string" || raw.name.length === 0) return undefined;
  return {
    kind: "spooler",
    name: raw.name,
    manufacturer: typeof raw.manufacturer === "string" ? raw.manufacturer : undefined,
  };
}

export async function loadConfig(): Promise<DriverConfig> {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    const raw = await readFile(CONFIG_FILE, "utf-8");
    const parsed = JSON.parse(raw) as RawDriverConfig;
    const config: DriverConfig = {};
    if (typeof parsed.authToken === "string") {
      config.authToken = parsed.authToken;
    }
    const printer = normalizePrinter(parsed.defaultPrinter);
    if (printer) {
      config.defaultPrinter = printer;
    }
    return config;
  } catch {
    return {};
  }
}

export async function saveConfig(next: DriverConfig): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  const tmpFile = CONFIG_FILE + TMP_SUFFIX;
  await writeFile(tmpFile, JSON.stringify(next, null, 2), "utf-8");
  if (process.platform !== "win32") {
    await chmod(tmpFile, 0o600);
  }
  await rename(tmpFile, CONFIG_FILE);
}

export async function updateConfig(
  patch: Partial<DriverConfig>,
): Promise<DriverConfig> {
  const current = await loadConfig();
  const next: DriverConfig = { ...current, ...patch };
  await saveConfig(next);
  return next;
}

export async function clearPairingState(): Promise<void> {
  await saveConfig({});
}

export function getConfigPath(): string {
  return CONFIG_FILE;
}

export async function migrateLegacyPrinterConfig(): Promise<boolean> {
  if (!existsSync(CONFIG_FILE)) return false;
  try {
    const raw = await readFile(CONFIG_FILE, "utf-8");
    const parsed = JSON.parse(raw) as RawDriverConfig;
    if (!parsed.defaultPrinter) return false;
    const normalized = normalizePrinter(parsed.defaultPrinter);
    if (normalized) return false;

    const next: DriverConfig = {};
    if (typeof parsed.authToken === "string") next.authToken = parsed.authToken;
    await saveConfig(next);
    return true;
  } catch {
    return false;
  }
}
