import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { StoredPrinter } from "../services/config-store.js";
import { PrinterError, type PrinterErrorCode } from "./errors.js";
import type { DeviceInfo, PrinterBackend } from "./types.js";

const HELPER_BINARY = "orbasy-print-helper.exe";

interface HelperListEntry {
  name: string;
  manufacturer?: string;
  isDefault?: boolean;
}

function resolveHelperPath(): string {
  const candidates = [
    join(dirname(process.execPath), HELPER_BINARY),
    join(process.cwd(), HELPER_BINARY),
    join(process.cwd(), "bin", "win-x64", HELPER_BINARY),
  ];
  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  return candidates[0] ?? HELPER_BINARY;
}

const HELPER_PATH = resolveHelperPath();

interface HelperResult {
  exitCode: number;
  stdout: Buffer;
  stderr: string;
}

function runHelper(args: string[], stdin?: Uint8Array): Promise<HelperResult> {
  return new Promise((resolve, reject) => {
    if (!existsSync(HELPER_PATH)) {
      reject(
        new PrinterError(
          "TRANSFER_FAILED",
          `Helper de impressão não encontrado em ${HELPER_PATH}. Reinstale o driver.`,
        ),
      );
      return;
    }
    const child = spawn(HELPER_PATH, args, { windowsHide: true });
    const stdoutChunks: Buffer[] = [];
    let stderrText = "";

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      stderrText += chunk.toString("utf8");
    });
    child.on("error", (error) => reject(error));
    child.stdin.on("error", () => {
      // EPIPE pode acontecer se o helper encerrar antes de drenar o stdin.
      // O resultado real vem pelo evento "close" + stderr.
    });
    child.on("close", (code) => {
      resolve({
        exitCode: code ?? -1,
        stdout: Buffer.concat(stdoutChunks),
        stderr: stderrText.trim(),
      });
    });

    if (stdin) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

const EXIT_CODE_MAP: Record<number, PrinterErrorCode> = {
  1: "NOT_FOUND",
  2: "ACCESS_DENIED",
  3: "BUSY",
  4: "TRANSFER_FAILED",
  5: "TRANSFER_FAILED",
};

function defaultMessage(code: PrinterErrorCode, stderr: string): string {
  const detail = stderr.length > 0 ? ` (${stderr})` : "";
  switch (code) {
    case "NOT_FOUND":
      return `Impressora não encontrada no Windows. Verifique se ela está instalada em "Dispositivos e Impressoras".${detail}`;
    case "ACCESS_DENIED":
      return `Acesso à impressora negado pelo Windows.${detail}`;
    case "BUSY":
      return `Impressora ocupada por outro trabalho. Tente novamente em alguns instantes.${detail}`;
    case "TRANSFER_FAILED":
      return `Falha ao enviar bytes para a impressora.${detail}`;
    default:
      return `Erro inesperado do helper de impressão.${detail}`;
  }
}

function exitToError(exitCode: number, stderr: string): PrinterError {
  const code = EXIT_CODE_MAP[exitCode] ?? "TRANSFER_FAILED";
  return new PrinterError(code, defaultMessage(code, stderr));
}

function entryToDeviceInfo(entry: HelperListEntry): DeviceInfo {
  return {
    kind: "spooler",
    name: entry.name,
    manufacturer: entry.manufacturer,
  };
}

async function listPrinters(): Promise<DeviceInfo[]> {
  const result = await runHelper(["--list"]);
  if (result.exitCode !== 0) {
    throw exitToError(result.exitCode, result.stderr);
  }
  const text = result.stdout.toString("utf8").trim();
  if (text.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new PrinterError(
      "TRANSFER_FAILED",
      `Resposta inválida do helper: ${message}`,
    );
  }
  if (!Array.isArray(parsed)) return [];
  const entries: DeviceInfo[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.name !== "string" || record.name.length === 0) continue;
    entries.push(
      entryToDeviceInfo({
        name: record.name,
        manufacturer:
          typeof record.manufacturer === "string" ? record.manufacturer : undefined,
        isDefault: record.isDefault === true,
      }),
    );
  }
  return entries;
}

async function sendBytes(
  printer: StoredPrinter,
  bytes: Uint8Array,
): Promise<void> {
  const result = await runHelper(["--print", "--name", printer.name], bytes);
  if (result.exitCode !== 0) {
    throw exitToError(result.exitCode, result.stderr);
  }
}

async function probe(printer: StoredPrinter): Promise<DeviceInfo> {
  const all = await listPrinters();
  const match = all.find((d) => d.name === printer.name);
  if (!match) {
    throw new PrinterError(
      "NOT_FOUND",
      "Impressora configurada não está mais instalada no Windows.",
    );
  }
  return match;
}

export const spoolerBackend: PrinterBackend = {
  id: "windows-spooler",
  listPrinters,
  sendBytes,
  probe,
};
