import { WebUSB } from "usb";
import type { StoredPrinter } from "./config-store.js";

const webusb = new WebUSB({ allowAllDevices: true });

export interface DeviceInfo {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  manufacturer?: string;
  product?: string;
}

interface PrintTarget {
  interfaceNumber: number;
  endpointNumber: number;
}

export class PrinterError extends Error {
  constructor(
    public code: PrinterErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PrinterError";
  }
}

export type PrinterErrorCode =
  | "NO_BULK_OUT"
  | "NOT_FOUND"
  | "ACCESS_DENIED"
  | "TRANSFER_FAILED"
  | "BUSY";

function findPrintTarget(device: USBDevice): PrintTarget | null {
  const config = device.configuration ?? device.configurations[0];
  if (!config) return null;
  for (const iface of config.interfaces) {
    const alternate = iface.alternates[0];
    if (!alternate) continue;
    for (const endpoint of alternate.endpoints) {
      if (endpoint.direction === "out" && endpoint.type === "bulk") {
        return {
          interfaceNumber: iface.interfaceNumber,
          endpointNumber: endpoint.endpointNumber,
        };
      }
    }
  }
  return null;
}

function cleanDescriptor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.replace(/\0+/gu, "").trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toDeviceInfo(device: USBDevice): DeviceInfo {
  return {
    vendorId: device.vendorId,
    productId: device.productId,
    serialNumber: cleanDescriptor(device.serialNumber ?? undefined),
    manufacturer: cleanDescriptor(device.manufacturerName ?? undefined),
    product: cleanDescriptor(device.productName ?? undefined),
  };
}

export async function listPrinters(): Promise<DeviceInfo[]> {
  const devices = await webusb.getDevices();
  const result: DeviceInfo[] = [];
  for (const device of devices) {
    if (!findPrintTarget(device)) continue;
    result.push(toDeviceInfo(device));
  }
  return result;
}

async function resolveDevice(filter: StoredPrinter): Promise<USBDevice> {
  const devices = await webusb.getDevices();
  const match = devices.find(
    (d) =>
      d.vendorId === filter.vendorId &&
      d.productId === filter.productId &&
      (!filter.serialNumber || d.serialNumber === filter.serialNumber),
  );
  if (!match) {
    throw new PrinterError(
      "NOT_FOUND",
      "Impressora configurada não está conectada. Verifique o cabo USB e tente novamente.",
    );
  }
  return match;
}

function wrapUsbError(error: unknown): PrinterError {
  if (error instanceof PrinterError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/LIBUSB_ERROR_ACCESS|access denied|permission/i.test(message)) {
    return new PrinterError(
      "ACCESS_DENIED",
      "Acesso à impressora negado. No Linux verifique permissões (udev) ou desconecte o driver usblp.",
    );
  }
  if (/LIBUSB_ERROR_BUSY|busy/i.test(message)) {
    return new PrinterError(
      "BUSY",
      "Impressora ocupada por outro processo. Feche outros apps que usem a impressora e tente novamente.",
    );
  }
  if (/LIBUSB_ERROR_NO_DEVICE|NotFoundError|no such device/i.test(message)) {
    return new PrinterError(
      "NOT_FOUND",
      "Impressora desconectada durante a operação.",
    );
  }
  return new PrinterError("TRANSFER_FAILED", `Falha ao imprimir: ${message}`);
}

export async function sendBytesToPrinter(
  filter: StoredPrinter,
  bytes: Uint8Array,
): Promise<void> {
  const device = await resolveDevice(filter);

  try {
    if (!device.opened) await device.open();
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }
    const target = findPrintTarget(device);
    if (!target) {
      throw new PrinterError(
        "NO_BULK_OUT",
        "Impressora sem endpoint USB bulk OUT. Verifique se o dispositivo é realmente uma impressora.",
      );
    }
    await device.claimInterface(target.interfaceNumber);
    try {
      const CHUNK = 4096;
      for (let offset = 0; offset < bytes.length; offset += CHUNK) {
        const slice = bytes.slice(offset, offset + CHUNK);
        await device.transferOut(target.endpointNumber, slice);
      }
    } finally {
      try {
        await device.releaseInterface(target.interfaceNumber);
      } catch {
        // cleanup best-effort: interface pode já estar liberada ou device removido
      }
      try {
        await device.close();
      } catch {
        // cleanup best-effort: device pode ter sido desconectado durante a transferência
      }
    }
  } catch (error) {
    throw wrapUsbError(error);
  }
}

export async function probePrinter(filter: StoredPrinter): Promise<DeviceInfo> {
  const device = await resolveDevice(filter);
  return toDeviceInfo(device);
}
