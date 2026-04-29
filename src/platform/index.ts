import { cupsBackend } from "./cups-backend.js";
import { spoolerBackend } from "./spooler-backend.js";
import type { PrinterBackend } from "./types.js";

export type { DeviceInfo, PrinterBackend } from "./types.js";
export { PrinterError } from "./errors.js";
export type { PrinterErrorCode } from "./errors.js";

export function getPrinterBackend(): PrinterBackend {
  return process.platform === "win32" ? spoolerBackend : cupsBackend;
}
