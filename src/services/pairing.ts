import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  addOrReplacePairing,
  listPairings,
  noteTokenUsed,
  type Pairing,
} from "./config-store.js";

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

interface PendingCode {
  code: string;
  expiresAt: number;
  attempts: number;
}

let pending: PendingCode | null = null;

function generateCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export async function isPaired(): Promise<boolean> {
  const pairings = await listPairings();
  return pairings.length > 0;
}

export function ensurePairingCode(): string {
  const now = Date.now();
  if (pending && pending.expiresAt > now) {
    return pending.code;
  }
  pending = { code: generateCode(), expiresAt: now + CODE_TTL_MS, attempts: 0 };
  return pending.code;
}

export function rotatePairingCode(): string {
  pending = null;
  return ensurePairingCode();
}

export function clearPairingCode(): void {
  pending = null;
}

export function hasPendingCode(): boolean {
  return pending !== null && pending.expiresAt > Date.now();
}

export interface PairResult {
  token: string;
  label: string;
}

export async function consumePairingCode(
  code: string,
  label: string,
): Promise<PairResult | null> {
  if (!pending) return null;
  if (pending.expiresAt < Date.now()) {
    pending = null;
    return null;
  }
  if (pending.code !== code) {
    pending.attempts += 1;
    if (pending.attempts >= MAX_CODE_ATTEMPTS) {
      pending = null;
    }
    return null;
  }
  pending = null;
  const token = generateToken();
  await addOrReplacePairing({ token, label });
  return { token, label };
}

function tokensMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function validateToken(token: string): Promise<Pairing | null> {
  const pairings = await listPairings();
  let matched: Pairing | null = null;
  for (const pairing of pairings) {
    if (tokensMatch(pairing.token, token)) {
      matched = pairing;
    }
  }
  if (matched) noteTokenUsed(matched.token);
  return matched;
}
