import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { StoredPrinter } from "../services/config-store.js";
import { PrinterError, type PrinterErrorCode } from "./errors.js";
import type { DeviceInfo, PrinterBackend } from "./types.js";

const CUPS_BIN_PATHS = [
  "/usr/bin/lpstat",
  "/usr/local/bin/lpstat",
  "/opt/homebrew/bin/lpstat",
];

function detectCupsBinDir(): string | null {
  for (const path of CUPS_BIN_PATHS) {
    if (existsSync(path)) {
      return path.replace(/\/lpstat$/, "");
    }
  }
  return null;
}

const CUPS_BIN_DIR = detectCupsBinDir();

function cupsCmd(name: string): string {
  return CUPS_BIN_DIR ? `${CUPS_BIN_DIR}/${name}` : name;
}

function ensureCupsAvailable(): void {
  if (!CUPS_BIN_DIR) {
    throw new PrinterError(
      "TRANSFER_FAILED",
      "CUPS não está instalado. Instale o pacote do sistema (Debian/Ubuntu: sudo apt install cups · Fedora: sudo dnf install cups).",
    );
  }
}

interface ProcResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function runCmd(cmd: string, args: string[], stdin?: Uint8Array): Promise<ProcResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args);
    let stdoutText = "";
    let stderrText = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdoutText += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrText += chunk.toString("utf8");
    });
    child.on("error", (error) => reject(error));
    child.stdin.on("error", () => {
      // EPIPE pode acontecer se o processo encerrar antes de drenar o stdin.
      // O resultado real vem pelo evento "close" + stderr.
    });
    child.on("close", (code) => {
      resolve({
        exitCode: code ?? -1,
        stdout: stdoutText,
        stderr: stderrText.trim(),
      });
    });
    if (stdin) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

function classifyStderr(stderr: string): PrinterErrorCode {
  const text = stderr.toLowerCase();
  if (
    /(unknown destination|does not exist|no destinations added|not accepting jobs)/u.test(
      text,
    )
  ) {
    return "NOT_FOUND";
  }
  if (/(not authorized|forbidden|permission denied)/u.test(text)) {
    return "ACCESS_DENIED";
  }
  if (/(server-error-busy|currently printing|currently being used)/u.test(text)) {
    return "BUSY";
  }
  if (/(connection refused|cups.*not running|server.*not responding)/u.test(text)) {
    return "TRANSFER_FAILED";
  }
  return "TRANSFER_FAILED";
}

function defaultMessage(code: PrinterErrorCode, stderr: string): string {
  const detail = stderr.length > 0 ? ` (${stderr})` : "";
  switch (code) {
    case "NOT_FOUND":
      return `Impressora não encontrada no CUPS. Verifique se ela está cadastrada em Configurações → Impressoras.${detail}`;
    case "ACCESS_DENIED":
      return `Acesso à impressora negado pelo CUPS. Verifique permissões ou inclua o usuário no grupo lp/lpadmin.${detail}`;
    case "BUSY":
      return `Impressora ocupada com outro job. Tente novamente em alguns instantes.${detail}`;
    case "TRANSFER_FAILED":
      return `Falha ao enviar bytes ao CUPS.${detail}`;
    default:
      return `Erro inesperado ao falar com o CUPS.${detail}`;
  }
}

function stderrToError(stderr: string): PrinterError {
  const code = classifyStderr(stderr);
  return new PrinterError(code, defaultMessage(code, stderr));
}

async function readManufacturer(name: string): Promise<string | undefined> {
  try {
    const result = await runCmd(cupsCmd("lpoptions"), ["-p", name]);
    if (result.exitCode !== 0) return undefined;
    const match = /printer-make-and-model='([^']+)'/u.exec(result.stdout);
    return match?.[1];
  } catch {
    return undefined;
  }
}

async function listPrinters(): Promise<DeviceInfo[]> {
  ensureCupsAvailable();
  const result = await runCmd(cupsCmd("lpstat"), ["-e"]);
  if (result.exitCode !== 0) {
    throw stderrToError(result.stderr);
  }
  const names = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const devices: DeviceInfo[] = [];
  for (const name of names) {
    const manufacturer = await readManufacturer(name);
    devices.push({ kind: "spooler", name, manufacturer });
  }
  return devices;
}

async function sendBytes(
  printer: StoredPrinter,
  bytes: Uint8Array,
): Promise<void> {
  ensureCupsAvailable();
  const result = await runCmd(
    cupsCmd("lp"),
    ["-d", printer.name, "-o", "raw", "-"],
    bytes,
  );
  if (result.exitCode !== 0) {
    throw stderrToError(result.stderr);
  }
}

async function probe(printer: StoredPrinter): Promise<DeviceInfo> {
  const all = await listPrinters();
  const match = all.find((d) => d.name === printer.name);
  if (!match) {
    throw new PrinterError(
      "NOT_FOUND",
      "Impressora configurada não está mais cadastrada no CUPS.",
    );
  }
  return match;
}

export const cupsBackend: PrinterBackend = {
  id: "cups",
  listPrinters,
  sendBytes,
  probe,
};
