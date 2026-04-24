import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
    const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    return join(appData, "Orbasy", "print-driver");
  }
  const xdg = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return join(xdg, "orbasy", "print-driver");
}

const CONFIG_DIR = resolveConfigDir();
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

let cached: DriverConfig | null = null;

export async function loadConfig(): Promise<DriverConfig> {
  if (cached) return cached;
  if (!existsSync(CONFIG_FILE)) {
    cached = {};
    return cached;
  }
  try {
    const raw = await readFile(CONFIG_FILE, "utf-8");
    const parsed = JSON.parse(raw) as DriverConfig;
    cached = parsed;
    return parsed;
  } catch {
    cached = {};
    return cached;
  }
}

export async function saveConfig(next: DriverConfig): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  await writeFile(CONFIG_FILE, JSON.stringify(next, null, 2), "utf-8");
  cached = next;
}

export async function updateConfig(
  patch: Partial<DriverConfig>,
): Promise<DriverConfig> {
  const current = await loadConfig();
  const next: DriverConfig = { ...current, ...patch };
  await saveConfig(next);
  return next;
}

export async function clearAuthToken(): Promise<void> {
  const current = await loadConfig();
  const next: DriverConfig = { ...current };
  delete next.authToken;
  await saveConfig(next);
}

export function getConfigPath(): string {
  return CONFIG_FILE;
}
