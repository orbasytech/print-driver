import type { StoredPrinter } from "../services/config-store.js";

export type DeviceInfo = StoredPrinter;

export interface PrinterBackend {
  id: "windows-spooler" | "cups";
  listPrinters(): Promise<DeviceInfo[]>;
  sendBytes(printer: StoredPrinter, bytes: Uint8Array): Promise<void>;
  probe(printer: StoredPrinter): Promise<DeviceInfo>;
}
