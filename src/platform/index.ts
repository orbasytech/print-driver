import type { PrinterBackend } from "./types.js";

export type { DeviceInfo, PrinterBackend } from "./types.js";
export { PrinterError } from "./errors.js";
export type { PrinterErrorCode } from "./errors.js";

let cached: PrinterBackend | undefined;

export async function getPrinterBackend(): Promise<PrinterBackend> {
  if (cached) return cached;
  if (process.platform === "win32") {
    const { spoolerBackend } = await import("./spooler-backend.js");
    cached = spoolerBackend;
  } else {
    const { cupsBackend } = await import("./cups-backend.js");
    cached = cupsBackend;
  }
  return cached;
}
