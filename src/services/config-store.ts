import { homedir } from "node:os";
import { join } from "node:path";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { env } from "../config/env.js";

export interface StoredPrinter {
  kind: "spooler";
  name: string;
  manufacturer?: string;
}

export interface Pairing {
  token: string;
  label: string;
  printer?: StoredPrinter;
  createdAt: string;
  lastUsedAt?: string;
}

export interface DriverConfig {
  configVersion: number;
  pairings: Pairing[];
  allowedOrigins: string[];
}

export const CONFIG_VERSION = 3;

const LAST_USED_PERSIST_THROTTLE_MS = 60 * 1000;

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

function normalizePrinter(raw: unknown): StoredPrinter | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const record: Record<string, unknown> = { ...raw };
  if (record.kind !== "spooler") return undefined;
  if (typeof record.name !== "string" || record.name.length === 0) {
    return undefined;
  }
  return {
    kind: "spooler",
    name: record.name,
    manufacturer:
      typeof record.manufacturer === "string" ? record.manufacturer : undefined,
  };
}

function normalizePairing(raw: unknown): Pairing | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const record: Record<string, unknown> = { ...raw };
  if (typeof record.token !== "string" || record.token.length === 0) {
    return undefined;
  }
  const label =
    typeof record.label === "string" && record.label.length > 0
      ? record.label
      : "legacy";
  const createdAt =
    typeof record.createdAt === "string"
      ? record.createdAt
      : new Date().toISOString();
  const pairing: Pairing = {
    token: record.token,
    label,
    createdAt,
  };
  const printer = normalizePrinter(record.defaultPrinter ?? record.printer);
  if (printer) pairing.printer = printer;
  if (typeof record.lastUsedAt === "string") {
    pairing.lastUsedAt = record.lastUsedAt;
  }
  return pairing;
}

function normalizeOrigins(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const origins = raw
    .filter((o): o is string => typeof o === "string")
    .map((o) => o.trim())
    .filter(Boolean);
  return origins.length > 0 ? origins : undefined;
}

// Migra o formato legado (single-token: authToken + defaultPrinter no topo) para
// pairings[] (v2) e mescla novos defaults de origin do env em configs pré-v3.
// Idempotente: um config já na versão atual passa reto — inclusive remoções
// deliberadas de origins default feitas pelo usuário.
function migrate(raw: Record<string, unknown>): DriverConfig {
  const pairings: Pairing[] = [];
  const seenTokens = new Set<string>();

  if (Array.isArray(raw.pairings)) {
    for (const entry of raw.pairings) {
      const pairing = normalizePairing(entry);
      if (pairing && !seenTokens.has(pairing.token)) {
        seenTokens.add(pairing.token);
        pairings.push(pairing);
      }
    }
  }

  if (typeof raw.authToken === "string" && !seenTokens.has(raw.authToken)) {
    const legacy: Pairing = {
      token: raw.authToken,
      label: "legacy",
      createdAt: new Date().toISOString(),
    };
    const printer = normalizePrinter(raw.defaultPrinter);
    if (printer) legacy.printer = printer;
    seenTokens.add(raw.authToken);
    pairings.push(legacy);
  }

  const storedVersion =
    typeof raw.configVersion === "number" ? raw.configVersion : 0;
  const storedOrigins = normalizeOrigins(raw.allowedOrigins);
  let allowedOrigins: string[];
  if (!storedOrigins) {
    allowedOrigins = [...env.allowedOrigins];
  } else if (storedVersion < CONFIG_VERSION) {
    allowedOrigins = [...new Set([...storedOrigins, ...env.allowedOrigins])];
  } else {
    allowedOrigins = storedOrigins;
  }

  return { configVersion: CONFIG_VERSION, pairings, allowedOrigins };
}

let cache: DriverConfig | null = null;
let loadPromise: Promise<DriverConfig> | null = null;
let writeTail: Promise<void> = Promise.resolve();
const lastPersistedAt = new Map<string, number>();

function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const result = writeTail.then(() => fn());
  writeTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function writeToDisk(config: DriverConfig): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  const tmpFile = CONFIG_FILE + TMP_SUFFIX;
  await writeFile(tmpFile, JSON.stringify(config, null, 2), "utf-8");
  if (process.platform !== "win32") {
    await chmod(tmpFile, 0o600);
  }
  await rename(tmpFile, CONFIG_FILE);
}

async function initConfig(): Promise<DriverConfig> {
  let raw: Record<string, unknown> = {};
  if (existsSync(CONFIG_FILE)) {
    try {
      const parsed: unknown = JSON.parse(await readFile(CONFIG_FILE, "utf-8"));
      if (typeof parsed === "object" && parsed !== null) {
        raw = { ...parsed };
      }
    } catch {
      raw = {};
    }
  }

  const migrated = migrate(raw);
  const needsRewrite =
    raw.configVersion !== CONFIG_VERSION ||
    "authToken" in raw ||
    "defaultPrinter" in raw ||
    !Array.isArray(raw.allowedOrigins);

  cache = migrated;
  if (needsRewrite) {
    await writeToDisk(migrated);
  }
  return migrated;
}

export async function loadConfig(): Promise<DriverConfig> {
  if (cache) return cache;
  loadPromise ??= initConfig();
  cache = await loadPromise;
  return cache;
}

export function getConfigPath(): string {
  return CONFIG_FILE;
}

function clonePairing(pairing: Pairing): Pairing {
  const copy: Pairing = {
    token: pairing.token,
    label: pairing.label,
    createdAt: pairing.createdAt,
  };
  if (pairing.printer) copy.printer = { ...pairing.printer };
  if (pairing.lastUsedAt) copy.lastUsedAt = pairing.lastUsedAt;
  return copy;
}

export async function listPairings(): Promise<Pairing[]> {
  const config = await loadConfig();
  return config.pairings.map(clonePairing);
}

export async function findPairingByToken(
  token: string,
): Promise<Pairing | undefined> {
  const config = await loadConfig();
  const found = config.pairings.find((p) => p.token === token);
  return found ? clonePairing(found) : undefined;
}

export async function getAllowedOrigins(): Promise<string[]> {
  const config = await loadConfig();
  return config.allowedOrigins.length > 0
    ? [...config.allowedOrigins]
    : [...env.allowedOrigins];
}

export interface NewPairing {
  token: string;
  label: string;
  printer?: StoredPrinter;
}

// Substitui o pairing de mesmo label (preservando a impressora já escolhida),
// senão adiciona. Evita tokens órfãos ao re-parear o mesmo app.
export async function addOrReplacePairing(input: NewPairing): Promise<void> {
  await withWriteLock(async () => {
    const config = await loadConfig();
    const existing = config.pairings.find((p) => p.label === input.label);
    if (existing) lastPersistedAt.delete(existing.token);
    const printer = input.printer ?? existing?.printer;
    const next: Pairing = {
      token: input.token,
      label: input.label,
      createdAt: new Date().toISOString(),
    };
    if (printer) next.printer = printer;
    config.pairings = config.pairings.filter((p) => p.label !== input.label);
    config.pairings.push(next);
    await writeToDisk(config);
  });
}

export async function revokePairingByToken(token: string): Promise<boolean> {
  return withWriteLock(async () => {
    const config = await loadConfig();
    const before = config.pairings.length;
    config.pairings = config.pairings.filter((p) => p.token !== token);
    const changed = config.pairings.length !== before;
    if (changed) {
      lastPersistedAt.delete(token);
      await writeToDisk(config);
    }
    return changed;
  });
}

export async function revokePairingByLabel(label: string): Promise<boolean> {
  return withWriteLock(async () => {
    const config = await loadConfig();
    const target = config.pairings.find((p) => p.label === label);
    if (!target) return false;
    lastPersistedAt.delete(target.token);
    config.pairings = config.pairings.filter((p) => p.label !== label);
    await writeToDisk(config);
    return true;
  });
}

export async function clearAllPairings(): Promise<void> {
  await withWriteLock(async () => {
    const config = await loadConfig();
    config.pairings = [];
    lastPersistedAt.clear();
    await writeToDisk(config);
  });
}

export async function setPrinterForToken(
  token: string,
  printer: StoredPrinter,
): Promise<boolean> {
  return withWriteLock(async () => {
    const config = await loadConfig();
    const pairing = config.pairings.find((p) => p.token === token);
    if (!pairing) return false;
    pairing.printer = printer;
    await writeToDisk(config);
    return true;
  });
}

export async function clearPrinterForToken(token: string): Promise<boolean> {
  return withWriteLock(async () => {
    const config = await loadConfig();
    const pairing = config.pairings.find((p) => p.token === token);
    if (!pairing?.printer) return false;
    delete pairing.printer;
    await writeToDisk(config);
    return true;
  });
}

export async function getPrinterForToken(
  token: string,
): Promise<StoredPrinter | undefined> {
  const config = await loadConfig();
  const pairing = config.pairings.find((p) => p.token === token);
  return pairing?.printer ? { ...pairing.printer } : undefined;
}

// Atualiza lastUsedAt em memória sempre; persiste no disco no máximo 1x/janela
// por token, evitando uma escrita de config a cada requisição autenticada.
export function noteTokenUsed(token: string): void {
  if (!cache) return;
  const pairing = cache.pairings.find((p) => p.token === token);
  if (!pairing) return;
  const now = Date.now();
  pairing.lastUsedAt = new Date(now).toISOString();
  const last = lastPersistedAt.get(token) ?? 0;
  if (now - last >= LAST_USED_PERSIST_THROTTLE_MS) {
    lastPersistedAt.set(token, now);
    void withWriteLock(async () => {
      if (cache) await writeToDisk(cache);
    }).catch(() => undefined);
  }
}

export async function flushConfig(): Promise<void> {
  await writeTail;
}
