import { randomBytes, randomInt } from "node:crypto";
import { loadConfig, updateConfig } from "./config-store.js";

const CODE_TTL_MS = 5 * 60 * 1000;

interface PendingCode {
  code: string;
  expiresAt: number;
}

let pending: PendingCode | null = null;

function generateCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export async function isPaired(): Promise<boolean> {
  const config = await loadConfig();
  return Boolean(config.authToken);
}

export function ensurePairingCode(): string {
  const now = Date.now();
  if (pending && pending.expiresAt > now) {
    return pending.code;
  }
  const code = generateCode();
  pending = { code, expiresAt: now + CODE_TTL_MS };
  return code;
}

export function rotatePairingCode(): string {
  pending = null;
  return ensurePairingCode();
}

export function clearPairingCode(): void {
  pending = null;
}

export interface PairResult {
  token: string;
}

export async function consumePairingCode(code: string): Promise<PairResult | null> {
  if (!pending) return null;
  if (pending.expiresAt < Date.now()) {
    pending = null;
    return null;
  }
  if (pending.code !== code) return null;
  pending = null;
  const token = generateToken();
  await updateConfig({ authToken: token });
  return { token };
}

export async function validateToken(token: string): Promise<boolean> {
  const config = await loadConfig();
  if (!config.authToken) return false;
  const a = Buffer.from(config.authToken);
  const b = Buffer.from(token);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
