import { homedir } from "node:os";
import { join } from "node:path";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export interface StoredPrinter {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  manufacturer?: string;
  product?: string;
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

export async function loadConfig(): Promise<DriverConfig> {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    const raw = await readFile(CONFIG_FILE, "utf-8");
    return JSON.parse(raw) as DriverConfig;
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
